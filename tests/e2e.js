const { chromium, firefox, webkit } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { once } = require('node:events');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'pacevane-e2e-'));
process.env.REPORT_DIR = dir;
process.env.GREEN_HOSTING_LOOKUP = '0';
process.env.PACEVANE_LOCAL_ONLY = '1';
const { createApp } = require('../server');
let navigations = 0;
const fixture = http.createServer((req,res) => {
  if (req.url === '/mark.svg') {
    res.setHeader('Content-Type','image/svg+xml');
    return res.end(fs.readFileSync(path.join(__dirname,'../assets/pacevane.svg')));
  }
  if (req.url === '/') navigations++;
  res.setHeader('Content-Type','text/html');
  res.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width">
    <title>Test page</title><style>body{background:#10213a;color:white;font:24px system-ui;padding:10%}</style>
    <main><h1>Loading test</h1><img src="/mark.svg" width="180" height="180" alt="Pacevane"></main>
    <script>setTimeout(()=>document.querySelector('h1').textContent='Test page loaded',350)</script></html>`);
});
const trace = async host => ({ raw:'Example route to '+host, hops:[{ ip:'192.0.2.1', city:'Example', lat:0, lon:0 }] });
const listen = async server => {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return 'http://127.0.0.1:' + server.address().port;
};
const issues = new Set();
async function inspect(page, label) {
  await page.evaluate(() => document.fonts.ready);
  await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
  const violations = await page.evaluate(async () => (await axe.run()).violations.map(v=>[v.id,v.impact,v.nodes[0].target]));
  for (const v of violations) {
    console.log(label, ...v);
    if (['critical','serious'].includes(v[1])) issues.add(label + ' ' + v[0]);
  }
  for (const width of [320,390,768,1024,1440]) {
    await page.setViewportSize({width,height:900});
    const overflow = await page.evaluate(()=>document.documentElement.scrollWidth - innerWidth);
    if (overflow>1) issues.add(label + ' overflow at '+width+' by '+overflow);
    if (process.env.SCREENSHOTS && (width===390 || width===1440)) {
      await page.screenshot({path:'test-results/'+label+'-'+width+'.png',fullPage:true,animations:'disabled'});
    }
  }
  console.log('Checked',label);
}

async function run() {
  const url = await listen(fixture) + '/';
  let app = http.createServer(createApp({trace}));
  let base = await listen(app);
  const browser = await chromium.launch({args:['--mute-audio']});
  const page = await browser.newPage({reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  page.on('pageerror', err => {console.error(err);issues.add(err.message);});
  await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({status:204}));
  try {
    await page.goto(base);
    await page.waitForSelector('.empty');
    assert.equal(await page.getByRole('link', { name:'Pacevane on GitHub' }).getAttribute('href'),
      'https://github.com/DeNNiiInc/Pacevane');
    assert.equal(await page.locator('footer a:visible').count(),5);
    await inspect(page,'home');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'test-url');
    await page.fill('#test-url','not a valid url');
    await page.press('#test-url','Enter');
    await page.waitForSelector('#error:not(:empty)');
    const rows = [];
    for (const [mobile,film] of [[false,true],[true,true],[false,false]]) {
      await page.click(mobile ? '.segment label:last-child' : '.segment label:first-child');
      if (!film) await page.click('.switch');
      await page.fill('#test-url',url);
      const response = page.waitForResponse(r=>r.url().endsWith('/api/run-test'),{timeout:120000});
      await page.press('#test-url','Enter');
      const res = await response;
      const row = await res.json();
      console.log('Lighthouse',res.status(),mobile,film,row.id,row.filmstrip?.length,row.error);
      assert.equal(res.status(),200);
      assert.equal(row.isMobile,mobile);
      assert.equal(/Mobile/.test(row.userAgent),mobile);
      assert.equal(row.filmstrip.length>0,film);
      assert.equal(row.url,url);
      assert.ok(row.metrics.lcp>0);
      rows.push(row);
      assert.equal(navigations,rows.length);
      await page.waitForSelector('#insights details');
      await page.waitForFunction(n=>document.querySelectorAll('.history-row').length===n,rows.length);
      if (rows.length===1) {
        await inspect(page,'results');
        await page.setViewportSize({width:390,height:844});
        await page.focus('.strip');
        await page.keyboard.press('ArrowRight');
        await page.waitForFunction(()=>document.querySelector('.strip').scrollLeft>0);
        await page.click('#play');
        await page.waitForSelector('video',{timeout:65000});
        await page.waitForFunction(()=>document.querySelector('video').duration>0);
        for (const format of ['csv','har','json']) {
          const download = page.waitForEvent('download');
          await page.click('a[download][href$="/'+format+'"]');
          const data = fs.readFileSync(await (await download).path(),'utf8');
          if (format==='csv') assert.ok(data.includes(row.url) && data.includes(String(row.metrics.lcp)));
          if (format==='json') assert.deepEqual(JSON.parse(data),row);
          if (format==='har') assert.ok(JSON.parse(data).log.entries.some(e=>e.request.url.endsWith('mark.svg') && e.request.method==='GET'));
        }
      }
    }
    await page.waitForSelector('#repeat');
    await page.click('#repeat');
    assert.equal(await page.inputValue('#test-url'),url);
    const [a,b,c] = rows;
    const uid = await page.evaluate(()=>localStorage.user_uuid);
    await new Promise(resolve=>app.close(resolve));
    app = http.createServer(createApp({trace}));
    base = await listen(app);
    await page.goto(base);
    await page.evaluate(value=>localStorage.user_uuid=value,uid);
    await page.reload();
    await page.waitForSelector('.history-row');
    assert.equal(await page.locator('.history-row').count(),3);
    await page.click('button[data-id="'+a.id+'"]');
    await page.waitForSelector('#insights details');
    assert.equal(await page.locator('.strip img').count(),a.filmstrip.length);
    await page.click('button[data-id="'+b.id+'"]');
    await page.waitForURL(base+'/?id='+b.id);
    await page.reload();
    await page.waitForSelector('#insights details');
    assert.match(await page.innerText('#results .address'),/Mobile/);
    assert.equal(await page.locator('#results a[download]').first().getAttribute('href'),'/api/export/'+b.id+'/csv');
    const lighthouse = await browser.newPage();
    await lighthouse.goto(base+'/reports/'+a.id+'.html');
    await lighthouse.waitForSelector('.lh-report');
    await lighthouse.close();
    for (const view of ['waterfall','images','vitals']) {
      await page.goto(base+'/'+view+'.html?id='+a.id);
      await page.waitForSelector('#analysis > *');
      await inspect(page,view);
      if (view==='waterfall') {
        await page.setViewportSize({width:390,height:844});
        assert.ok((await page.locator('#filter').boundingBox()).width >= 240);
        await page.check('#slowest');
        await page.fill('#filter','mark.svg');
        await page.check('#group');
        await page.click('.request');
        assert.equal(await page.locator('#requests details').count(),1);
      }
      if (view==='images') {
        await page.click('#preview');
        await page.waitForFunction(()=>document.querySelector('article img')?.naturalWidth>0);
      }
    }
    await page.goto(base);
    await page.check('input[value="'+a.id+'"]');
    await page.check('input[value="'+b.id+'"]');
    await page.click('#compare');
    await page.waitForSelector('table');
    await inspect(page,'compare');
    await page.click('#play');
    await page.waitForSelector('video',{timeout:65000});
    await page.waitForFunction(()=>document.querySelector('video').duration>0);
    await page.goto(base+'/compare.html?test1='+a.id+'&test2='+c.id);
    await page.waitForSelector('#video');
    assert.match(await page.innerText('#video'),/filmstrip/);
    await page.goto(base+'/traceroute.html');
    await page.fill('#host','example.com');
    await page.press('#host','Enter');
    await page.waitForSelector('.leaflet-container');
    await inspect(page,'trace');
    await page.goto(base+'/waterfall.html?id=invalid');
    await page.waitForSelector('#view:text("Choose a saved test")');
    await page.goto(base);
    await page.click('#mode');
    await page.fill('#batch',url+'\n'+url+'?b');
    await page.selectOption('#runs','3');
    await page.click('#run-btn');
    await page.waitForSelector('#error:not(:empty)');
    // Reuse measured reports for deterministic multi-run statistics and error recovery.
    let calls = 0;
    await page.route('**/api/run-test', r=>{
      const score = [75,99,85,89,90][calls++];
      if (!score) return r.fulfill({status:500,json:{error:'Deliberate failure'}});
      const body = r.request().postDataJSON();
      return r.fulfill({json:{...a,url:body.url,scores:{...a.scores,performance:score}}});
    });
    await page.selectOption('#runs','1');
    await page.click('#run-btn');
    await page.waitForSelector('#pick');
    assert.equal(await page.locator('#pick option').count(),2);
    await page.click('#mode');
    await page.fill('#test-url',url);
    await page.selectOption('#runs','3');
    await page.click('#run-btn');
    await page.waitForSelector('summary:text("Median performance 89")');
    await page.selectOption('#pick','0');
    assert.match(await page.innerText('.scores'),/85/);
    await page.selectOption('#runs','1');
    await page.click('#run-btn');
    await page.waitForSelector('#error:text("Deliberate failure")');
    assert.ok(await page.isEnabled('#run-btn'));
    if (process.env.CROSS_BROWSER) for (const engine of [firefox,webkit]) {
      const other = await engine.launch();
      try {
        const tab = await other.newPage({viewport:{width:390,height:844}});
        tab.on('pageerror', err=>issues.add(engine.name()+': '+err.message));
        for (const view of ['/?id='+a.id,'/compare.html?test1='+a.id+'&test2='+b.id,
          '/waterfall.html?id='+a.id,'/images.html?id='+a.id,'/vitals.html?id='+a.id,'/traceroute.html']) {
          await tab.goto(base+view);
          await tab.waitForSelector('#insights details, #analysis > *, table, #host');
          assert.ok(await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),view);
        }
        console.log('Checked all six pages in',engine.name());
      } finally { await other.close(); }
    }
    assert.deepEqual([...issues],[]);
    console.log('End-to-end checks passed');
  } finally {
    await browser.close();
    app.close();
    fixture.close();
  }
}
run().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>{
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:5});
});
