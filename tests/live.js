// Explicit opt-in. Uses a fresh browser profile and the owner's public site.
const { chromium, firefox, webkit } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = 'https://pacevane.webcreations.nexus';
const target = new URL(process.env.PACEVANE_TEST_URL || 'https://webcreations.nexus/');
assert.ok(target.protocol === 'https:' && !target.username && !target.password);
const url = target.href;
const password = process.env.PACEVANE_TEST_KEY;
delete process.env.PACEVANE_TEST_KEY;
assert.ok(password, 'Provide PACEVANE_TEST_KEY in the environment');
const httpCredentials = { username:'owner', password, origin:base };
const issues = [];

async function check(page, path, selector) {
  const res = await page.goto(base + path);
  assert.equal(res.status(),200,path);
  await page.waitForSelector(selector);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1), path);
}

async function video(page) {
  await page.click('#play');
  await page.waitForFunction(()=>document.querySelector('video')?.duration>0, null, {timeout:90000});
}

async function run() {
  const redirect = await fetch(base.replace('https:', 'http:') + '/?test=1',{redirect:'manual'});
  assert.equal(redirect.status,308);
  assert.equal(redirect.headers.get('location'),base+'/?test=1');
  for (const path of ['/', '/main.js', '/api/history', '/reports/example.html', '/api/export/id/json']) {
    assert.equal((await fetch(base+path)).status,401,path);
  }
  for (const path of ['/api/run-test','/api/bulk-test','/api/traceroute']) {
    assert.equal((await fetch(base+path,{method:'POST'})).status,401,path);
  }
  console.log('HTTPS redirect and anonymous access checks passed');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({httpCredentials, reducedMotion:'reduce'});
    page.setDefaultTimeout(20000);
    page.on('pageerror',err=>issues.push(err.message));
    await check(page,'/','.empty');
    assert.equal(await page.locator('footer a:visible').count(),5);
    await page.fill('#test-url','invalid url');
    await page.click('#run-btn');
    await page.waitForSelector('#error:not(:empty)');
    await page.click('#mode');
    await page.fill('#batch',url+'\n'+url);
    await page.selectOption('#runs','3');
    await page.click('#run-btn');
    await page.waitForSelector('#error:not(:empty)');
    await check(page,'/waterfall.html?id=invalid','#view:text("Choose a saved test")');
    await check(page,'/traceroute.html','#host');
    await page.fill('#host',new URL(url).hostname);
    const tracing = page.waitForResponse(r=>r.url().endsWith('/api/traceroute'),{timeout:75000});
    await page.press('#host','Enter');
    const trace = await tracing;
    const route = await trace.json();
    if (trace.status()===503) {
      await page.waitForSelector('#trace:text("Trace unavailable")');
      console.warn('Live traceroute unavailable. Error display verified.');
      process.exitCode = 1;
    } else {
      assert.equal(trace.status(),200);
      assert.ok(route.output && (route.hops.length || (route.local && /Local destination/.test(route.output))));
      await page.waitForSelector('#trace h2');
      if (route.hops.some(h=>h.lat!=null)) await page.waitForSelector('.leaflet-container');
      console.log('Trace passed',route.hops.length,'hops');
    }
    console.log('Dashboard, validation and empty history passed');
    if (process.argv.includes('--smoke')) return;
    await check(page,'/','.empty');
    const rows = [];
    for (const mobile of [false,true]) {
      await page.click(mobile ? '.segment label:last-child' : '.segment label:first-child');
      await page.fill('#test-url',url);
      const pending = page.waitForResponse(r=>r.url().endsWith('/api/run-test'),{timeout:180000});
      await page.click('#run-btn');
      const res = await pending;
      assert.equal(res.status(),200,'Live Lighthouse audit');
      const row = await res.json();
      assert.equal(row.isMobile,mobile);
      assert.equal(new URL(row.url).hostname,new URL(url).hostname);
      assert.ok(row.filmstrip.length && row.metrics.lcp>0);
      await page.waitForSelector('#insights details');
      await page.waitForSelector('button[data-id="'+row.id+'"]');
      rows.push(row);
      console.log(mobile?'Mobile':'Desktop','audit passed',row.filmstrip.length,'frames');
    }
    const [a,b] = rows;
    await page.click('#repeat');
    assert.equal(await page.inputValue('#test-url'),url);
    await page.reload();
    await page.click('button[data-id="'+a.id+'"]');
    await page.waitForSelector('a[href="/api/export/'+a.id+'/csv"]');
    await video(page);
    for (const format of ['csv','har','json']) {
      const getting = page.waitForEvent('download');
      await page.click('a[download][href$="/'+format+'"]');
      const data = fs.readFileSync(await (await getting).path(),'utf8');
      if (format==='csv') assert.ok(data.includes(a.url));
      if (format==='json') assert.deepEqual(JSON.parse(data),a);
      if (format==='har') assert.ok(JSON.parse(data).log.entries.length);
    }
    await check(page,'/reports/'+a.id+'.html','.lh-report');
    await check(page,'/waterfall.html?id='+a.id,'#filter');
    await page.check('#slowest');
    await page.fill('#filter',new URL(url).hostname);
    await page.check('#group');
    await page.locator('.request').first().click();
    await page.waitForSelector('#requests details[open]');
    await check(page,'/images.html?id='+a.id,'#preview');
    await page.click('#preview');
    await page.waitForFunction(()=>[...document.querySelectorAll('article img')].some(i=>i.naturalWidth));
    await check(page,'/vitals.html?id='+a.id,'#analysis code');
    await check(page,'/','.history-row');
    await page.check('input[value="'+a.id+'"]');
    await page.click('#clear');
    assert.ok(await page.isDisabled('#compare'));
    for (const row of rows) await page.check('input[value="'+row.id+'"]');
    await page.click('#compare');
    await page.waitForSelector('table');
    await video(page);
    console.log('History, exports, reports, analysis, comparison and videos passed');
    await check(page,'/','.history-row');
    await page.click('.switch');
    await page.click('#mode');
    const second = new URL(url);
    second.searchParams.set('pacevane','2');
    await page.fill('#batch',url+'\n'+second.href);
    await page.click('#run-btn');
    await page.waitForSelector('#pick',{timeout:300000});
    assert.equal(await page.locator('#pick option').count(),2);
    await page.selectOption('#pick','0');
    assert.equal(await page.locator('.strip').count(),0);
    await page.click('#mode');
    await page.fill('#test-url',url);
    await page.selectOption('#runs','3');
    await page.click('#run-btn');
    await page.waitForFunction(()=>document.querySelectorAll('#pick option').length===3,null,{timeout:450000});
    await page.waitForSelector('summary:text("Median performance")');
    console.log('Batch, no filmstrip and three-run statistics passed');
    for (const engine of [firefox,webkit]) {
      const other = await engine.launch();
      try {
        const tab = await other.newPage({httpCredentials,viewport:{width:390,height:844}});
        tab.on('pageerror',err=>issues.push(err.message));
        await check(tab,'/?id='+a.id,'#insights details');
        await check(tab,'/compare.html?test1='+a.id+'&test2='+b.id,'table');
        for (const name of ['waterfall','images','vitals'])
          await check(tab,'/'+name+'.html?id='+a.id,'#analysis > *');
        await check(tab,'/traceroute.html','#host');
        console.log(engine.name(),'mobile pages passed');
      } finally { await other.close(); }
    }
  } finally {
    await browser.close();
    assert.deepEqual(issues,[]);
  }
}
run().catch(err=>{ console.error(err); process.exitCode=1; });
