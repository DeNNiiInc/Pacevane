const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacevane-unit-'));
process.env.PACEVANE_LOCAL_ONLY = '1';
process.env.REPORT_DIR = dir;
after(() => fs.rmSync(dir, { recursive:true, force:true, maxRetries:5 }));
const { target, csv, createApp, har } = require('../server');
const { summarize, getHistory, saveReport, TestQueue } = require('../lib/runner');
const { parseHAR, calculateTiming, groupByDomain } = require('../lib/har-parser');
const { analyzeOptimizations } = require('../lib/optimization-checker');
const { calculateCarbon, checkGreenHosting } = require('../lib/analysis/carbon-calculator');
const url = 'https://example.com/a,b';
const lhr = {
  finalDisplayedUrl:url, fetchTime:'2026-01-03T12:00:00.000Z',
  categories:{performance:{score:0.81},seo:{score:0}},
  audits:{
    'cumulative-layout-shift':{numericValue:0},
    'screenshot-thumbnails':{details:{items:[{timing:100,data:'frame'}]}},
    'network-requests':{details:{items:[{
      url,networkRequestTime:8,networkEndTime:33,transferSize:10,resourceSize:40,
      mimeType:'text/html',resourceType:'Document',statusCode:200
    }]}}
  }
};
test('HTTP page addresses only, including the length boundary',()=>{
  for (const bad of [null, 3, '', 'hello', 'file:///page','https://user@example.com', 'https://example.com/'+'x'.repeat(4096)]) assert.equal(target(bad),null);
  assert.equal(target(url),url);
  assert.equal(target('http://example.com'),'http://example.com/');
  assert.equal(target(url.padEnd(4096,'x')).length,4096);
});
test('timing retains Lighthouse milliseconds including exact zeroes and fractions',()=>{
  for (const start of [0,0.55,8,1205]) for (const duration of [-5,0,0.5,25,10000]) {
    const t = calculateTiming({networkRequestTime:start,networkEndTime:start+duration});
    assert.equal(t.startTime,start);
    assert.ok(Math.abs(t.total - Math.max(0,duration)) < 1e-6);
  }
  assert.equal(calculateTiming({rendererStartTime:15}).total,null);
  assert.equal(calculateTiming({networkRequestTime:15,networkEndTime:26,finished:false}).total,null);
});
test('device, missing data, real zeroes, rounding and filmstrip setting',()=>{
  for (const isMobile of [true,false]) for (const captureFilmstrip of [true,false]) {
    const row = summarize(lhr,{isMobile,captureFilmstrip});
    assert.equal(row.isMobile,isMobile);
    assert.equal(row.filmstrip.length,Number(captureFilmstrip));
    assert.deepEqual(row.scores,{performance:81,accessibility:null,bestPractices:null,seo:0});
    assert.equal(row.metrics.lcp,null);
    assert.equal(row.metrics.cls,0);
    assert.equal(row.url,url);
    assert.notEqual(summarize(lhr,{}).id,row.id);
  }
});
test('CSV quotes values and HAR preserves total duration and byte counts',()=>{
  const row = summarize(lhr,{});
  assert.match(csv(row),/"https:\/\/example.com\/a,b","2026-01-03T12:00:00.000Z","Desktop","81","","","0","","0",""/);
  const network = parseHAR(lhr);
  assert.equal(groupByDomain(network.entries)['example.com'].transfer,10);
  assert.equal(network.summary.byType.Document.size,40);
  assert.equal(network.summary.totalTransfer,10);
  const e = har(row,network).log.entries[0];
  assert.equal(e.time,25);
  assert.equal(e.request.url,url);
  assert.equal(e.request.method,'UNKNOWN');
  const enriched = parseHAR(lhr,[
    {method:'Network.requestWillBeSent',params:{request:{url,method:'POST'}}},
    {method:'Network.responseReceived',params:{response:{url,connectionId:4,connectionReused:true}}}
  ]);
  assert.equal(enriched.entries[0].method,'POST');
  assert.equal(enriched.entries[0].socket,4);
  assert.equal(enriched.entries[0].connectionReused,true);
  assert.equal(har(row,{entries:[{timing:{total:25000}}]}).log.entries.length,0);
  assert.equal(e.response.content.size,40);
  assert.equal(e.startedDateTime,'2026-01-03T12:00:00.008Z');
});
test('queue serialises work, caps pending items and continues after failure',{timeout:3000},async()=>{
  const q = new TestQueue();
  const order = [];
  const waiting = Array.from({length:10},(_,i)=>q.add(async()=>{
    order.push(i);
    await new Promise(resolve=>setImmediate(resolve));
    order.push(i);
    if (!i) throw new Error('intentional');
    return i;
  }));
  await assert.rejects(q.add(()=>11),{status:429});
  const done = await Promise.allSettled(waiting);
  assert.equal(done[0].status,'rejected');
  assert.equal(done.at(-1).value,9);
  assert.deepEqual(order,Array.from({length:20},(_,i)=>Math.floor(i/2)));
  assert.equal(q.pending,0);
});
test('optimisation checks omit unscored audits and show actual failures',()=>{
  assert.equal(analyzeOptimizations(lhr).summary.score,null);
  const result = analyzeOptimizations({audits:{
    'cache-insight':{score:null},'unused-javascript':{score:1},
    'render-blocking-insight':{score:0,title:'Blocking',metricSavings:{LCP:100}}
  }});
  assert.equal(result.checks[0].savings,100);
  assert.equal(result.summary.totalChecks,2);
  assert.equal(result.summary.score,50);
});
test('carbon calculations and optional lookup distinguish unknown from false',async t=>{
  assert.equal(calculateCarbon(0,false).co2,0);
  assert.ok(calculateCarbon(1e6,true).co2 < calculateCarbon(1e6,false).co2);
  for (const green of [true,false,null]) {
    const stub=t.mock.method(globalThis,'fetch',async()=>({ok:green!=null,json:async()=>({green})}));
    assert.equal(await checkGreenHosting('example.com'),green);
    stub.mock.restore();
  }
});
test('echo diagnostics use bounded Linux datagram sockets only when selected',()=>{
  const {traceArgs} = require('../lib/diagnostics/traceroute');
  const ip = '192.0.2.1';
  assert.deepEqual(traceArgs(ip,'linux','icmp'),['-I','-O','dgram','-n','-q','1','-w','2','-m','20',ip]);
  assert.deepEqual(traceArgs(ip,'linux','default'),['-n','-m','20',ip]);
  assert.deepEqual(traceArgs(ip,'win32','icmp'),['-d','-h','20',ip]);
  assert.deepEqual(traceArgs(ip,'darwin','icmp'),['-n','-m','20',ip]);
});
test('a local destination needs no route probes', async()=>{
  const {traceAndLocate} = require('../lib/diagnostics/traceroute');
  const trace = await traceAndLocate('127.0.0.1');
  assert.equal(trace.local,true);
  assert.deepEqual(trace.hops,[]);
  assert.match(trace.raw,/No network hops required/);
});
test('sample host trace ignores the heading and missing hops',()=>{
  const {parseAndLocate} = require('../lib/diagnostics/traceroute');
  const hops = parseAndLocate('Tracing route to 192.0.2.1\n  1 <1 ms 127.0.0.1\n  2 * * *\n  3 192.0.2.2 8 ms');
  assert.deepEqual(hops.map(h=>h.ip),['127.0.0.1','192.0.2.2']);
  assert.equal(parseAndLocate(' 1  2001:db8::1  1 ms')[0].ip,'2001:db8::1');
});
test('history is scoped, compact, newest first and limited to fifty',async()=>{
  const userUuid = crypto.randomUUID();
  assert.deepEqual(await getHistory(userUuid),[]);
  let row;
  for (let i=0; i<51; i++) {
    row = summarize(lhr,{captureFilmstrip:true});
    await saveReport(row,'html',{}, {},{userUuid});
  }
  const history = await getHistory(userUuid);
  assert.equal(history.length,50);
  assert.equal(history[0].id,row.id);
  assert.equal(history[0].hasFilmstrip,true);
  assert.equal(history[0].filmstrip,undefined);
  assert.deepEqual(await getHistory(crypto.randomUUID()),[]);
  assert.deepEqual(await getHistory(null),[]);
});
test('API to disk, scoped history, export identity, bulk ordering and error states',async t=>{
  const run = async (page,options)=>{
    const row = summarize({...lhr,finalDisplayedUrl:page},options);
    await saveReport(row,'<html>Report</html>',parseHAR(lhr),analyzeOptimizations(lhr),options);
    return row;
  };
  const app = createApp({run,trace:async()=>{throw Error('unavailable');}});
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const base = 'http://127.0.0.1:'+server.address().port;
  const headers = {'Content-Type':'application/json','x-user-uuid':crypto.randomUUID()};
  const get = p => fetch(base+p,{headers});
  const post = (p,data) => fetch(base+p,{method:'POST',headers,body:JSON.stringify(data)});
  for (const bad of [{}, {url:3}, {url,isMobile:'no'}, {url,captureFilmstrip:'yes'}]) {
    assert.equal((await post('/api/run-test',bad)).status,400);
  }
  for (const n of [-1,0,1.5,6]) assert.equal((await post('/api/bulk-test',{urls:[url],runCount:n})).status,400);
  const row = await (await post('/api/run-test',{url,isMobile:true})).json();
  assert.equal(row.url,url);
  assert.equal(row.isMobile,true);
  assert.deepEqual(await (await get('/reports/'+row.id+'.json')).json(),row);
  assert.equal((await (await get('/api/history')).json())[0].id,row.id);
  assert.deepEqual(await (await fetch(base+'/api/history')).json(),[]);
  const prefix = '/api/export/'+row.id+'/';
  assert.equal(await (await get(prefix+'csv')).text(),csv(row));
  assert.deepEqual(await (await get(prefix+'json')).json(),row);
  assert.equal((await (await get(prefix+'har')).json()).log.entries[0].time,25);
  assert.equal((await get(prefix+'mp4')).status,404);
  fs.writeFileSync(path.join(dir,row.id+'.har.json'),JSON.stringify({entries:[{timing:{total:25000}}]}));
  assert.equal((await get(prefix+'har')).status,422);
  assert.equal((await get('/api/compare')).status,400);
  assert.equal((await get('/reports/'+crypto.randomUUID()+'.json')).status,404);
  assert.equal((await get('/missing.js')).status,404);
  assert.equal((await get('/api/git-info')).status,200);
  assert.equal((await post('/api/traceroute',{})).status,400);
  assert.equal((await post('/api/traceroute',{host:'example.com'})).status,503);
  const batch = await (await post('/api/bulk-test',{urls:[url,url+'2'],runCount:2})).json();
  assert.equal(batch.count,4);
  assert.deepEqual(batch.results.map(r=>r.url),[url,url,url+'2',url+'2']);
});
