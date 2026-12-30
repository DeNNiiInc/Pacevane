const panel = $('view');
const params = new URLSearchParams(location.search);
const info = row => `<p class="address">${esc(row.url)} · ${device(row)} · ${date(row)}</p>`;
const safeLink = url => /^https?:\/\//i.test(url) ? esc(url) : '';
function waterfall(network) {
  const { entries, summary } = network;
  const end = entries.reduce((max,e) => Math.max(max,e.timing.endTime ?? 0),1);
  const hasTimes = entries.some(e => Number.isFinite(e.timing.startTime));
  $('analysis').innerHTML = `<h2>${summary.totalRequests} request${summary.totalRequests === 1 ? "" : "s"} · ${bytes(summary.totalTransfer)}</h2>
    <div class="actions"><input id="filter" type="search" placeholder="Filter by URL or type" aria-label="Filter requests">
    <label><input id="group" type="checkbox"> Group by host</label><label><input id="slowest" type="checkbox"> Longest first</label></div>
    <p>${hasTimes ? 'Timeline from navigation to ' + ms(end) + '. Open a request for details.' : 'This older report has no reliable start times. Retest to see the timeline.'}</p>
    <div id="requests"></div>`;
  function draw() {
    const q = $('filter').value.toLowerCase().trim();
    const grouped = $('group').checked;
    const matches = entries.filter(e => (e.url+' '+e.resourceType).toLowerCase().includes(q));
    if ($('slowest').checked) matches.sort((a,b) => (b.timing.total ?? -1)-(a.timing.total ?? -1));
    if (grouped) matches.sort((a,b) => a.domain.localeCompare(b.domain));
    $('requests').innerHTML = matches.map((e,i) => {
      const { startTime, total } = e.timing;
      const exact = Number.isFinite(startTime) && Number.isFinite(total);
      const title = grouped && matches[i-1]?.domain !== e.domain ? `<h3>${esc(e.domain)}</h3>` : '';
      const headers = Object.entries({...e.requestHeaders,...e.responseHeaders})
        .map(([key,val]) => `<p>${esc(key)} · ${esc(val)}</p>`).join('');
      return title + `<details><summary class="request"><span>${esc(e.status || '—')} · ${esc(e.url)}</span>
        <span>${bytes(e.size.transferSize)}</span>
        <span class="track">${exact ? `<i style="left:${startTime/end*100}%;width:${total/end*100}%"></i>` : ''}</span>
        <span>${exact ? ms(total) : '—'}</span></summary>
        <p>${esc(e.url)}</p><p>${esc(e.resourceType)} · ${esc(e.protocol || 'Unknown protocol')} · ${esc(e.priority)} priority · ${bytes(e.size.resourceSize)} decoded</p>
        <p>Start ${ms(startTime)} · Connection ${esc(e.socket ?? 'unknown')}${e.connectionReused ? ' · reused' : ''}</p>${headers}</details>`;
    }).join('') || '<p>No matching requests.</p>';
  }
  $('filter').oninput = $('group').onchange = $('slowest').onchange = draw;
  draw();
}

function images(network) {
  const items = network.entries.filter(e => e.resourceType === 'Image' || e.mimeType?.startsWith('image/'))
    .sort((a,b) => b.size.transferSize - a.size.transferSize);
  const total = items.reduce((sum,e) => sum + e.size.transferSize,0);
  $('analysis').innerHTML = items.length ? `<h2>${items.length} image${items.length === 1 ? "" : "s"} · ${bytes(total)}</h2>
    <p>Average transfer ${bytes(total/items.length)}. Previews load from the original site.</p>
    <button class="btn" id="preview">Load previews</button>
    <div class="gallery">${items.map(e => `<article>${safeLink(e.url) ?
      `<a href="${safeLink(e.url)}" target="_blank" rel="noreferrer">${esc(e.url)}</a>` : 'Embedded image'}
      <p>${esc(e.mimeType)} · ${bytes(e.size.transferSize)}</p>
      ${e.size.transferSize > 102400 ? '<p class="warn">Check dimensions and compression.</p>' : ''}</article>`).join('')}</div>` : '<p>No image requests were recorded.</p>';
  if ($('preview')) $('preview').onclick = () => {
    document.querySelectorAll('article a').forEach(a => {
      const img = new Image();
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.alt = 'Image preview';
      img.onerror = () => img.replaceWith('Preview unavailable');
      img.src = a.href;
      a.before(img);
    });
    $('preview').remove();
  };
}

function vitals(row) {
  const { longTasks=[], clsShifts=[], lcpElement } = row.details || {};
  const node = lcpElement?.node || lcpElement || {};
  $('analysis').innerHTML = `<h2>Page load</h2><p>Lab measurements from one navigation. A dash means the measurement was unavailable.</p>
    ${Object.entries(metrics).map(([k,v]) => `<p><b>${metric(k,row.metrics[k])}</b> · ${v}</p>`).join('')}
    <h3>Largest element</h3><code>${esc(node.snippet || node.nodeLabel || 'No element recorded.')}</code>
    <h3>Layout shifts · ${clsShifts.length}</h3>
    ${clsShifts.map(s => `<p>${esc(s.node?.snippet || s.node?.nodeLabel || 'Page')} · score ${fmt(s.score,4)}</p>`).join('')}
    <h3>Long tasks · ${longTasks.length}</h3>
    ${longTasks.map(t => `<p>${ms(t.duration)} at ${ms(t.startTime)} · ${esc(t.url || 'Main thread')}</p>`).join('')}`;
}

async function comparison() {
  const a = params.get('test1'), b = params.get('test2');
  if (!isId(a) || !isId(b) || a === b) throw new Error('Choose two different tests from Recent tests.');
  const [first, second] = await Promise.all([report(a),report(b)]);
  const render = (k, name, score) => {
    const [x,y] = [first,second].map(row => score ? row.scores[k] : row.metrics[k]);
    const format = n => score ? fmt(n) : metric(k,n);
    const d = x == null || y == null ? null : y-x;
    return `<tr><th scope="row">${name}</th><td>${format(x)}</td><td>${format(y)}</td>
      <td class="${!d ? '' : (score ? d>0 : d<0) ? 'good' : 'bad'}">${d > 0 ? '+' : d < 0 ? '−' : ''}${format(d == null ? null : Math.abs(d))}</td></tr>`;
  };
  panel.innerHTML = `<a href="/?id=${a}">Test A</a>${info(first)}<a href="/?id=${b}">Test B</a>${info(second)}
    <table><thead><tr><th>Measurement</th><th>A</th><th>B</th><th>B − A</th></tr></thead>
    <tbody>${Object.entries(names).map(([k,v])=>render(k,v,true)).join('')}
    ${Object.entries(metrics).map(([k,v])=>render(k,v,false)).join('')}</tbody></table>
    <div id="video">${first.filmstrip?.length && second.filmstrip?.length ? '<button class="btn" id="play">Compare videos</button>' : 'Video comparison needs a filmstrip from both tests.'}</div>`;
  if ($('play')) $('play').onclick = () => video('/api/compare?test1='+a+'&test2='+b, $('video'));
}

function trace() {
  panel.innerHTML = `<form><label for="host">Hostname</label><div class="row"><input required id="host" placeholder="example.com" maxlength="253"><button class="primary">Trace route</button></div></form>
    <div role="status" id="trace"></div>`;
  panel.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const button = panel.querySelector('button');
    button.disabled = true;
    $('trace').textContent = 'Tracing the route from this server. This can take up to a minute.';
    try {
      const data = await json('/api/traceroute',{ method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({host:$('host').value.trim()}) });
      $('trace').innerHTML = '<h2>Route</h2>' + data.hops.map(h => `<p>${esc(h.ip)} · ${esc([h.city,h.country].filter(Boolean).join(', ') || 'Location unknown')}</p>`).join('') +
        '<pre>'+esc(data.output)+'</pre><div id="map"></div>';
      const points = data.hops.filter(h => h.lat != null && h.lon != null);
      if (points.length) {
        const L = await import('/assets/leaflet/leaflet-src.esm.js');
        const map = L.map('map').setView([20,0],2);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors'}).addTo(map);
        const line = L.polyline(points.map(h=>[h.lat,h.lon]),{color:'#066787'}).addTo(map);
        for (const h of points) L.circleMarker([h.lat,h.lon]).addTo(map).bindTooltip(esc(h.ip));
        map.fitBounds(line.getBounds(),{maxZoom:8,padding:[20,20]});
      }
    } catch (err) { $('trace').textContent = err.message; }
    finally { button.disabled = false; }
  };
}

async function openView() {
  if (isTrace) return trace();
  if (location.pathname.endsWith('compare.html')) return comparison();
  const id = params.get('id');
  const row = await report(id);
  panel.innerHTML = `<a href="/?id=${id}">Open test results</a>${info(row)}${links(id)}<div id="analysis"></div>`;
  if (location.pathname.endsWith('vitals.html')) return vitals(row);
  const network = await report(id,'.har');
  if (location.pathname.endsWith('images.html')) images(network);
  else waterfall(network);
}
openView().catch(err => { panel.textContent = err.message; });
