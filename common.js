const $ = id => document.getElementById(id);
const esc = text => String(text ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const icons = {
  speed:'M3 18a10 10 0 1 1 18 0M12 14l5-6M5 11l2 1M12 5v2M19 12l-1 1M10 15a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  history:'M3 4v6h6M3 10a9 9 0 1 1 1 7M12 7v6l4 2',
  trace:'M5 4h6a4 4 0 0 1 0 8H8a4 4 0 0 0 0 8h10M3 4a2 2 0 1 0 4 0 2 2 0 1 0-4 0M17 20a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  arrow:'M4 12h16m-7-7 7 7-7 7',
  desktop:'M2 4h20v13H2zM8 21h8M12 17v4',
  mobile:'M7 2h10v20H7zM11 19h2',
  film:'M2 4h20v16H2zM6 4v16M18 4v16M2 9h4M2 15h4M18 9h4M18 15h4',
  compare:'M7 3v18M17 3v18M3 7l4-4 4 4m2 10 4 4 4-4',
  github:'M9 22v-4c-4 1-4-2-6-3m12 7v-4a4 4 0 0 0-1-2c4-.5 7-2 7-7 0-1.5-.5-3-1.5-4 .2-1 .2-2-.2-3-2 0-3 1-4 1.5a13 13 0 0 0-6.6 0C7 2.5 6 2 4.7 2a6 6 0 0 0-.2 3A6 6 0 0 0 3 9c0 5 3 6.5 7 7a4 4 0 0 0-1 2',
  list:'M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1',
  refresh:'M20 5v6h-6m6 0a8 8 0 1 0-1 6'
};
const icon = name => '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="' + icons[name] + '"/></svg>';
const fmt = (n, digits=0) => Number.isFinite(n) ? n.toLocaleString('en-AU',{maximumFractionDigits:digits}) : '—';
const bytes = n => n >= 1048576 ? fmt(n/1048576,2)+' MB' : n >= 1024 ? fmt(n/1024,1)+' KB' : fmt(n)+' B';
const ms = n => n == null ? '—' : n >= 1000 ? fmt(n/1000,2)+' s' : fmt(n,1)+' ms';
const device = row => row.isMobile ? 'Mobile' : 'Desktop';
const date = row => new Date(row.timestamp).toLocaleString('en-AU',{dateStyle:'medium',timeStyle:'medium'});
const tone = n => n == null ? '' : n >= 90 ? 'good' : n >= 50 ? 'warn' : 'bad';
const names = {performance:'Performance',accessibility:'Accessibility',bestPractices:'Best practices',seo:'SEO'};
const metrics = {lcp:'Largest contentful paint',cls:'Cumulative layout shift',tbt:'Total blocking time',fcp:'First contentful paint',speedIndex:'Speed index',tti:'Time to interactive'};
const metric = (k,v) => k === 'cls' ? fmt(v,3) : ms(v);
async function request(url,options) {
  const res = await fetch(url,options);
  if (!res.ok) {
    const message = await res.json().catch(() => ({}));
    throw new Error(message.error || 'Could not load this report.');
  }
  return res;
}
async function json(url,options) { return (await request(url,options)).json(); }
const isId = id => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
function report(id, suffix='') {
  if (!isId(id)) throw new Error('Choose a saved test from Recent tests.');
  return json('/reports/'+id+suffix+'.json');
}
function links(id) {
  return `<div class="actions"><a class="btn" href="/vitals.html?id=${id}">Lab metrics</a>
    <a class="btn" href="/waterfall.html?id=${id}">Waterfall</a>
    <a class="btn" href="/images.html?id=${id}">Images</a>
    <a class="btn" href="/reports/${id}.html" target="_blank" rel="noopener">Lighthouse report ↗</a></div>`;
}
async function video(url, target) {
  target.textContent = 'Preparing video…';
  try {
    const src = URL.createObjectURL(await (await request(url)).blob());
    target.innerHTML = `<video controls muted playsinline src="${src}"></video><a download="pacevane.mp4" href="${src}">Download MP4</a>`;
    window.addEventListener('pagehide', () => URL.revokeObjectURL(src), {once:true});
  } catch (err) { target.textContent = err.message; }
}
const isTrace = location.pathname.endsWith('traceroute.html');
document.body.insertAdjacentHTML('afterbegin', `<a class="skip" href="#main">Skip to content</a>
<header><div class="wrap mast"><a href="/" class="logo"><img width="43" height="43" src="/assets/pacevane.svg" alt="">Pacevane</a>
<nav aria-label="Main"><a href="/" ${location.pathname==='/'?'aria-current="page"':''}>${icon('speed')}Speed test</a>
<a href="/#history">${icon('history')}History</a>
<a href="/traceroute.html" ${isTrace?'aria-current="page"':''}>${icon('trace')}Network trace</a></nav>
<a class="source" href="https://github.com/DeNNiiInc/Web-Page-Performance-Test" aria-label="Pacevane on GitHub">${icon('github')}<span>GitHub</span></a></div></header>`);
document.querySelectorAll('[data-icon]').forEach(node => node.insertAdjacentHTML('afterbegin',icon(node.dataset.icon)));
document.body.insertAdjacentHTML('beforeend', `<footer class="site-footer"><div class="wrap">
  <div class="footer-main"><div><a class="brand" href="https://webcreations.nexus/"><img src="/assets/nexus.svg" width="350" height="104" alt="Web Creations Nexus" loading="lazy"></a><p>Designed with intent.<br>Engineered for what comes next.</p></div>
  <div><p class="eyebrow">EXPLORE</p><a href="https://webcreations.nexus/services/">Our capabilities</a><a href="https://webcreations.nexus/maintenance/">Maintenance plans</a><a href="https://webcreations.nexus/about/">Our approach</a></div>
  <div><p class="eyebrow">LET’S CONNECT</p><p>Have a build in mind?<br>Start with a conversation.</p><a class="text-link" href="https://webcreations.nexus/contact/">Tell us about it <span aria-hidden="true">↗</span></a></div></div>
  <div class="footer-bottom"><span>© ${new Date().getFullYear()} Web Creations Nexus.</span><span>Websites. Applications. Infrastructure.</span></div>
</div></footer>`);
