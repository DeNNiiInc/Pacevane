const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { parseHAR } = require('./har-parser');
const { analyzeOptimizations } = require('./optimization-checker');
const { calculateCarbon, checkGreenHosting } = require('./analysis/carbon-calculator');

const reportDir = path.resolve(process.env.REPORT_DIR || path.join(__dirname, '../reports'));
const historyDir = path.join(reportDir, '.history');

class TestQueue {
  tail = Promise.resolve();
  pending = 0;

  async add(task) {
    if (this.pending >= 10) throw Object.assign(new Error('Queue full'), { status: 429 });
    this.pending++;
    const result = this.tail.then(task);
    this.tail = result.catch(() => {});
    try { return await result; }
    finally { this.pending--; }
  }
}
const queue = new TestQueue();

async function audit(url, { isMobile, captureFilmstrip }) {
  const [{ default: lighthouse }, launcher, { default: desktop }] = await Promise.all([
    import('lighthouse'), import('chrome-launcher'), import('lighthouse/core/config/desktop-config.js')
  ]);
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pacevane-'));
  let chrome;
  try {
    chrome = await launcher.launch({
      userDataDir,
      chromePath: process.env.CHROME_PATH || undefined,
      chromeFlags: ['--headless', '--mute-audio', '--disable-dev-shm-usage']
    });
    const result = await lighthouse(url, { port: chrome.port, output: 'html', logLevel: 'error' }, {
      extends: 'lighthouse:default',
      settings: {
        ...(isMobile ? {} : desktop.settings),
        throttlingMethod: 'provided',
        onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
        skipAudits: captureFilmstrip ? [] : ['screenshot-thumbnails', 'final-screenshot']
      }
    });
    if (!result?.lhr || result.lhr.runtimeError) throw new Error('Page could not be measured');
    return result;
  } finally {
    try { await chrome?.kill(); } catch { console.warn('Could not stop Chrome'); }
    await fs.rm(userDataDir, { recursive: true, force: true, maxRetries: 10 })
      .catch(() => console.warn('Could not remove temporary Chrome profile'));
  }
}

function summarize(lhr, { isMobile = false, captureFilmstrip = false }) {
  const { audits, categories } = lhr;
  const score = key => categories[key]?.score == null ? null : Math.round(categories[key].score * 100);
  const metric = key => audits[key]?.numericValue ?? null;
  const items = key => audits[key]?.details?.items || [];
  return {
    id: randomUUID(), url: lhr.finalDisplayedUrl || lhr.finalUrl || lhr.requestedUrl,
    timestamp: lhr.fetchTime, isMobile, userAgent: lhr.environment?.networkUserAgent || lhr.userAgent,
    scores: {
      performance: score('performance'), accessibility: score('accessibility'),
      bestPractices: score('best-practices'), seo: score('seo')
    },
    metrics: {
      lcp: metric('largest-contentful-paint'), cls: metric('cumulative-layout-shift'),
      tbt: metric('total-blocking-time'), fcp: metric('first-contentful-paint'),
      speedIndex: metric('speed-index'), tti: metric('interactive')
    },
    filmstrip: captureFilmstrip ? items('screenshot-thumbnails') : [],
    details: {
      lcpElement: items('largest-contentful-paint-element')[0] || items('lcp-breakdown-insight').find(x => x.type === 'node') || null,
      clsShifts: items('layout-shifts'), longTasks: items('long-tasks')
    }
  };
}

// The compact index keeps screenshots and full audit details out of history responses.
async function getHistory(userUuid) {
  if (!userUuid) return [];
  let local = [];
  try {
    local = JSON.parse(await fs.readFile(path.join(historyDir, userUuid + '.json'), 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const db = require('./db');
  if (!db.pool) return local;
  try {
    const { rows } = await db.pool.query(
      'SELECT id,url,timestamp,is_mobile AS "isMobile",scores,metrics - \'details\' AS metrics FROM test_results WHERE user_uuid=$1 ORDER BY timestamp DESC LIMIT 50',
      [userUuid]);
    return [...new Map([...rows, ...local].map(row => [row.id, row])).values()]
      .sort((a,b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, 50);
  } catch {
    console.warn('PostgreSQL unavailable. Using local history.');
    return local;
  }
}

async function saveReport(summary, report, network, checks, { userUuid, userIp }) {
  const { id, url, timestamp, isMobile, scores, metrics, filmstrip } = summary;
  await fs.mkdir(historyDir, { recursive: true });
  const base = path.join(reportDir, id);
  await Promise.all([
    fs.writeFile(base + '.html', report),
    fs.writeFile(base + '.har.json', JSON.stringify(network)),
    fs.writeFile(base + '.optimizations.json', JSON.stringify(checks)),
    fs.writeFile(base + '.json', JSON.stringify(summary))
  ]);
  if (!userUuid) return;
  const row = { id, url, timestamp, isMobile, scores, metrics, hasFilmstrip: filmstrip.length > 0 };
  const history = [row, ...await getHistory(userUuid)].slice(0, 50);
  const file = path.join(historyDir, userUuid + '.json');
  await fs.writeFile(file + '.tmp', JSON.stringify(history));
  await fs.rename(file + '.tmp', file);
  const db = require('./db');
  if (db.pool) {
    await db.pool.query(
      'INSERT INTO test_results (id,url,user_uuid,user_ip,is_mobile,scores,metrics,filmstrip,timestamp) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [id, url, userUuid, userIp, isMobile, scores, { ...metrics, carbon: summary.carbon, details: summary.details }, JSON.stringify(filmstrip), timestamp]
    ).catch(() => console.warn('PostgreSQL write failed. Report saved locally.'));
  }
}

function runTest(url, options = {}) {
  return queue.add(async () => {
    const { lhr, report, artifacts } = await audit(url, options);
    const summary = summarize(lhr, options);
    const network = parseHAR(lhr, artifacts?.DevtoolsLog);
    const transferSize = network.summary.totalTransfer;
    const isGreen = process.env.GREEN_HOSTING_LOOKUP === '1'
      ? await checkGreenHosting(new URL(summary.url).hostname) : null;
    summary.carbon = { ...calculateCarbon(transferSize, isGreen), transferSize, isGreen };
    await saveReport(summary, report, network, analyzeOptimizations(lhr), options);
    return summary;
  });
}

module.exports = { runTest, getHistory, reportDir, TestQueue, summarize, saveReport };
