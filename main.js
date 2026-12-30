let user;
try {
  user = localStorage.getItem('user_uuid');
  if (!isId(user)) {
    user = crypto.randomUUID();
    localStorage.setItem('user_uuid', user);
  }
} catch { /* Tests still work when browser storage is disabled. */ }
const headers = user ? { 'x-user-uuid': user } : {};
let selection = [];
let revision = 0;
let loading = false;

$('mode').onclick = () => {
  const multiple = $('batch').hidden;
  $('batch').hidden = !multiple;
  $('test-url').hidden = multiple;
  $('test-url').required = !multiple;
  $('batch').required = multiple;
  $('mode').innerHTML = icon(multiple ? 'link' : 'list') + (multiple ? 'Single URL' : 'Multiple URLs');
  $(multiple ? 'batch' : 'test-url').focus();
};
function normalise(value) {
  try {
    const url = new URL(value.includes('://') ? value : 'https://' + value);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && url.hostname) return url.href;
  } catch { /* Display the same message for all malformed input. */ }
  throw new Error('Enter a website address, such as https://example.com.');
}

$('launcher').onsubmit = async event => {
  event.preventDefault();
  if (loading) return;
  $('error').textContent = '';
  const completed = [];
  try {
    const values = $('batch').hidden ? [$('test-url').value] : $('batch').value.split(/\r?\n/);
    const urls = values.map(v => v.trim()).filter(Boolean).map(normalise);
    const count = Number($('runs').value);
    const total = count * urls.length;
    if (!total || total > 5) throw new Error('Choose between one and five tests in total. Check the number of URLs and runs.');
    const isMobile = document.querySelector('[name=device]:checked').value === 'mobile';
    const captureFilmstrip = $('capture-filmstrip').checked;
    loading = $('settings').disabled = true;
    $('results').hidden = true;
    revision++;
    for (const url of urls) {
      for (let i = 0; i < count; i++) {
        $('status').textContent = 'Running test ' + (completed.length + 1) + ' of ' + total + ' · ' + new URL(url).hostname;
        const result = await json('/api/run-test', {
          method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ url, isMobile, captureFilmstrip })
        });
        completed.push(result);
      }
    }
  } catch (err) {
    $('error').textContent = err.message + (completed.length ? ' Completed tests are shown below.' : '');
  } finally {
    $('status').textContent = '';
    loading = $('settings').disabled = false;
    if (completed.length) {
      show(completed.at(-1), completed);
      loadHistory();
    }
  }
};

function statistics(rows) {
  if (rows.length < 2) return '';
  const picker = '<label>View test <select id="pick">' + rows.map((row,i) =>
    `<option value="${i}">${i+1} · ${esc(new URL(row.url).hostname)} · ${fmt(row.scores.performance)}</option>`).join('') + '</select></label>';
  if (rows.some(row => row.url !== rows[0].url)) return picker;
  const values = rows.map(r => r.scores.performance).filter(Number.isFinite).sort((a,b) => a-b);
  if (!values.length) return picker;
  const mid = Math.floor(values.length / 2);
  const median = values.length % 2 ? values[mid] : (values[mid-1] + values[mid])/2;
  const details = Object.keys(metrics).map(k => {
    const nums = rows.map(row => row.metrics[k]).filter(Number.isFinite);
    if (!nums.length) return '';
    const mean = nums.reduce((a,b) => a+b,0) / nums.length;
    const sd = Math.sqrt(nums.reduce((sum,n) => sum + (n-mean)**2,0) / nums.length);
    return `<p>${metrics[k]} · mean ${metric(k,mean)} · standard deviation ${metric(k,sd)}</p>`;
  }).join('');
  return picker + `<details><summary>Median performance ${fmt(median,1)} · Run statistics</summary>${details}</details>`;
}

async function show(row, rows=[row]) {
  const current = ++revision;
  const { id, scores, carbon, filmstrip, url } = row;
  window.history.replaceState(null, '', '/?id=' + id);
  const panel = $('results');
  const score = scores.performance;
  const grade = score == null ? '—' : score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : score >= 50 ? 'E' : 'F';
  panel.innerHTML = `${statistics(rows)}
    <div class="section-title"><h2>Test results</h2><button class="plain" id="repeat">${icon('refresh')}Retest</button></div>
    <p class="address">${esc(url)} · ${device(row)} · ${date(row)}</p>
    <div class="scores"><strong class="grade ${tone(score)}" aria-label="Performance grade ${grade}">${grade}</strong>
    ${Object.entries(names).map(([k,v]) => `<div><strong class="${tone(scores[k])}">${fmt(scores[k])}</strong>${v}</div>`).join('')}</div>
    <div class="metrics">${Object.entries(metrics).filter(([k]) => k !== 'tti' || row.metrics.tti != null).map(([k,v]) =>
      `<div><b>${metric(k,row.metrics[k])}</b>${v}</div>`).join('')}</div>
    ${links(id)}
    <div id="insights">Loading recommendations…</div>
    ${filmstrip?.length ? `<details open><summary>Filmstrip · ${filmstrip.length} frame${filmstrip.length === 1 ? "" : "s"}</summary>
      <div class="strip" role="region" tabindex="0" aria-label="Page load frames">${filmstrip.map(f => `<figure><img alt="Page at ${fmt(f.timing)} ms" src="${esc(f.data)}"><figcaption>${ms(f.timing)}</figcaption></figure>`).join('')}</div>
      <div id="video"><button class="btn" id="play">${icon('film')}Prepare video</button></div></details>` : ''}
    <p>${carbon ? 'Estimated CO₂ per load · ' + (carbon.co2 === 0 && carbon.transferSize > 0 ? '&lt;0.001' : fmt(carbon.co2,3)) + ' g (' + esc(carbon.rating) + ')' + (carbon.isGreen == null ? '' : carbon.isGreen ? ' · Green hosting' : ' · Green hosting unconfirmed') : ''}</p>
    <div class="actions downloads">Download ${['csv','har','json'].map(ext => `<a href="/api/export/${id}/${ext}" download>${ext.toUpperCase()}</a>`).join('')}</div>`;
  panel.hidden = false;
  if ($('pick')) {
    $('pick').value = rows.indexOf(row);
    $('pick').onchange = event => show(rows[event.target.value], rows);
  }
  $('repeat').onclick = () => {
    if (!$('batch').hidden) $('mode').click();
    $('test-url').value = url;
    document.querySelector('[name=device][value=' + device(row).toLowerCase() + ']').checked = true;
    $('runs').value = '1';
    $('capture-filmstrip').checked = !!filmstrip?.length;
    $('test-url').focus();
    $('launcher').scrollIntoView({block:'center'});
  };
  if ($('play')) $('play').onclick = () => video('/api/export/'+id+'/mp4', $('video'));
  panel.focus({preventScroll:true});
  panel.scrollIntoView({block:'start'});
  try {
    const [network, opt] = await Promise.all([report(id,'.har'), report(id,'.optimizations')]);
    if (current !== revision) return;
    const { totalRequests, totalTransfer, byType } = network.summary;
    if (network.entries.length && network.entries.every(e => !Number.isFinite(e.timing.startTime))) {
      panel.querySelector('a[href$="/har"]').replaceWith('Retest for HAR');
    }
    $('insights').innerHTML = `<details open><summary>Recommendations · ${opt.checks.length}</summary>
      ${opt.checks.map(c => `<p><b>${esc(c.title)}</b> · ${esc(c.description)}</p>`).join('') || '<p>No recommendations from the selected checks. See the full report for details.</p>'}</details>
      <details><summary>Content breakdown · ${fmt(totalRequests)} request${totalRequests === 1 ? "" : "s"} · ${bytes(totalTransfer)}</summary>
      ${Object.entries(byType).map(([key,item]) => `<p>${esc(key)} · ${item.count} request${item.count === 1 ? "" : "s"} · ${bytes(item.transfer)} transferred · ${bytes(item.size)} decoded</p>`).join('')}</details>`;
  } catch { if (current === revision) $('insights').textContent = 'Detailed analysis is unavailable for this test.'; }
}

function updateSelection() {
  $('compare').disabled = selection.length !== 2;
  $('clear').hidden = selection.length === 0;
  $('compare').innerHTML = icon('compare') + 'Compare' + (selection.length ? ' (' + selection.length + '/2)' : '');
  document.querySelectorAll('.history-row input').forEach(box => {
    box.checked = selection.includes(box.value);
    box.disabled = !box.checked && selection.length === 2;
  });
}
$('clear').onclick = () => { selection = []; updateSelection(); };
$('compare').onclick = () => location.assign('/compare.html?test1='+selection[0]+'&test2='+selection[1]);
$('history-list').onchange = e => {
  const box = e.target;
  selection = box.checked ? [...selection, box.value] : selection.filter(id => id !== box.value);
  updateSelection();
};
$('history-list').onclick = async e => {
  const id = e.target.closest('button')?.dataset.id;
  if (!id || loading) return;
  const current = ++revision;
  try {
    const row = await report(id);
    if (current === revision) { $('error').textContent = ''; show(row); }
  } catch (err) { $('error').textContent = err.message; $('error').scrollIntoView(); }
};
async function loadHistory() {
  const list = $('history-list');
  try {
    if (!user) throw new Error('Browser storage is unavailable. Download reports before leaving this page.');
    const rows = await json('/api/history',{headers});
    list.innerHTML = rows.length ? rows.map(row => `<div class="history-row">
      <label class="check"><input type="checkbox" value="${row.id}" aria-label="Compare ${esc(row.url)} on ${device(row)} at ${date(row)}"></label>
      <button class="plain" data-id="${row.id}" title="${esc(row.url)}">${esc(row.url)}</button>
      <span>${icon(row.isMobile?'mobile':'desktop')}${device(row)}</span>
      <span class="${tone(row.scores.performance)}">${fmt(row.scores.performance)}/100</span>
      <time>${date(row)}</time><a href="/waterfall.html?id=${row.id}">Waterfall</a>
      <a href="/reports/${row.id}.html" target="_blank" rel="noopener">Report ↗</a></div>`).join('') :
      `<div class="empty">${icon('speed')}<div><b>No tests yet</b><p>Run a test to save it here. Select two results to compare them.</p></div></div>`;
    selection = selection.filter(id => rows.some(r => r.id === id));
    updateSelection();
  } catch (err) { list.textContent = err.message; }
}
loadHistory();
const saved = new URLSearchParams(location.search).get('id');
if (isId(saved)) report(saved).then(row => { if (!revision) show(row); }).catch(err => { $('error').textContent = err.message; });
