'use strict';

const LEVEL_JA = { high: '高', medium: '中', low: '低', none: 'なし' };
const state = { inst: '', days: 30, level: 'all', excluded: 'hide', institutions: [] };
const $ = (s) => document.querySelector(s);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
function safeUrl(u) {
  return /^https?:\/\//i.test(u || '') ? u : '';
}
function fmtTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function badge(level) {
  return `<span class="badge lv-${level}"><span class="dot" aria-hidden="true"></span>${LEVEL_JA[level]}</span>`;
}
async function api(path, opts = {}) {
  // 書き込みの要求には必ず JSON の種類を付ける(サーバーはそれ以外を受け付けない)
  if (opts.method && opts.method !== 'GET') opts.headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  const res = await fetch(path, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}
function instName(id) {
  return state.institutions.find((i) => i.id === id)?.name || id;
}

function searchLinks(inst) {
  const words = [inst.name, ...(inst.aliases || [])];
  const xq = words.map((w) => `"${w}"`).join(' OR ');
  return [
    ['X', `https://x.com/search?q=${encodeURIComponent(xq)}&f=live`],
    ['Yahoo!', `https://search.yahoo.co.jp/realtime/search?p=${encodeURIComponent(words.join(' OR '))}`],
    ['Google', `https://www.google.com/search?q=${encodeURIComponent(`"${inst.name}"`)}&tbs=qdr:w`],
  ]
    .map(([label, url]) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`)
    .join('');
}

async function loadSummary() {
  const s = await api('/api/summary');
  $('#demo-badge').hidden = !s.demo;
  $('#demo-note').hidden = !s.demo;
  if (s.version && s.version !== $('#version').textContent) $('#version').textContent = `${s.version}（画面が古い版です。Ctrl＋F5 で再読み込みしてください）`;
  $('#btn-collect').disabled = s.demo || s.collecting;
  $('#btn-collect').textContent = s.collecting
    ? `収集中… ${s.progress ? `${s.progress.done}/${s.progress.total}` : ''}`
    : '今すぐ収集';
  if (s.collecting) watchCollect();
  $('#last-collect').textContent = s.lastCollect ? `最終収集 ${fmtTime(s.lastCollect)}` : 'まだ収集していません';
  $('#kpi-high').textContent = s.institutions.filter((i) => i.level === 'high').length;
  $('#kpi-spike').textContent = s.institutions.filter((i) => i.spike.isSpike).length;
  $('#kpi-risk').textContent = s.institutions.reduce((n, i) => n + i.weekRisk, 0);
  $('#kpi-mail').textContent = s.emailEnabled ? '有効' : '無効（画面のアラートのみ）';

  const errs = s.lastErrors || [];
  $('#errors').hidden = !errs.length;
  $('#errors').textContent = errs.length
    ? `前回の収集で ${errs.length}機関の取得に失敗しました（${errs.slice(0, 3).map((e) => `${e.name}: ${e.message}`).join(' / ')}${errs.length > 3 ? ' ほか' : ''}）`
    : '';

  const rank = { high: 3, medium: 2, low: 1, none: 0 };
  const rows = [...s.institutions].sort(
    (a, b) => (b.spike.isSpike - a.spike.isSpike) || (rank[b.level] - rank[a.level]) || (b.weekScore - a.weekScore)
  );
  $('#inst-table tbody').innerHTML = rows
    .map((r) => {
      const inst = state.institutions.find((i) => i.id === r.id);
      return `<tr data-id="${esc(r.id)}" class="${r.id === state.inst ? 'selected' : ''}">
        <td class="nowrap">${esc(r.pref)}</td>
        <td><strong>${esc(r.name)}</strong></td>
        <td>${badge(r.level)}</td>
        <td class="num">${r.week}</td>
        <td class="num">${r.weekRisk}</td>
        <td class="num">${r.maxScore}</td>
        <td>${r.spike.isSpike ? `<span class="spike" title="平常時の目安 ${r.spike.expected}件">▲ 急増 ${r.spike.recent}件</span>` : '<span class="muted">-</span>'}</td>
        <td class="nowrap muted">${fmtTime(r.latestAt)}</td>
        <td class="search-links">${searchLinks(inst)}</td>
      </tr>`;
    })
    .join('');

  $('#alerts').innerHTML = s.alerts.length
    ? s.alerts
        .map((a) => {
          const url = safeUrl(a.url);
          const msg = url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(a.message)}</a>` : esc(a.message);
          return `<li><time>${fmtTime(a.createdAt)}</time>${badge(a.level)} ${msg}</li>`;
        })
        .join('')
    : '<li class="muted">アラートはまだありません。</li>';
  return s;
}

// 収集中は2秒ごとに状況を確かめ、終わったら全体を読み直す
let watching = false;
function watchCollect() {
  if (watching) return;
  watching = true;
  const tick = async () => {
    try {
      const s = await api('/api/summary');
      if (s.collecting) {
        $('#btn-collect').textContent = `収集中… ${s.progress ? `${s.progress.done}/${s.progress.total}` : ''}`;
        return setTimeout(tick, 2000);
      }
      watching = false;
      refresh();
    } catch {
      setTimeout(tick, 5000);
    }
  };
  setTimeout(tick, 2000);
}

async function loadItems() {
  const q = new URLSearchParams({ days: state.days, level: state.level, excluded: state.excluded });
  if (state.inst) q.set('inst', state.inst);
  const items = await api(`/api/items?${q}`);
  $('#items-title').textContent = `記事・投稿（${state.inst ? instName(state.inst) : 'すべての機関'}、${items.length}件）`;
  $('#items-empty').hidden = items.length > 0;
  $('#items-table tbody').innerHTML = items
    .map((it) => {
      const url = safeUrl(it.url);
      const title = url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a>` : esc(it.title);
      const terms = it.matches
        .map((m) => (m.applied !== undefined && m.applied !== m.weight ? `${esc(m.term)}(${m.weight}→${m.applied})` : `${esc(m.term)}(${m.weight})`))
        .join('、');
      const adj = (it.adjustments || []).map((a) => `減点: ${esc(a.rule)}「${esc(a.word)}」×${a.factor}`);
      const neu = (it.neutralized || []).length ? [`除外語: ${it.neutralized.map(esc).join('、')}`] : [];
      const notes = [...adj, ...neu].map((s) => `<span class="adj">${s}</span>`).join('');
      const actions = [
        it.excluded ? `<button class="link" data-exclude="0" data-id="${esc(it.id)}">戻す</button>` : `<button class="link" data-exclude="1" data-id="${esc(it.id)}">誤検知</button>`,
        it.origin === 'manual' ? `<button class="link" data-del="${esc(it.id)}">削除</button>` : '',
      ].join('');
      return `<tr class="${it.excluded ? 'excluded' : ''}">
        <td class="nowrap muted">${fmtTime(it.publishedAt || it.collectedAt)}</td>
        <td class="nowrap">${esc(instName(it.institutionId))}</td>
        <td class="chan">${esc(it.channel)}${it.source ? `<br>${esc(it.source)}` : ''}</td>
        <td>${title}${it.snippet ? `<div class="terms">${esc(it.snippet.slice(0, 160))}</div>` : ''}</td>
        <td>${it.excluded ? '<span class="muted">誤検知</span>' : badge(it.level)}<div class="terms">${it.score}点</div></td>
        <td class="terms">${terms || '-'}${notes}</td>
        <td><div class="row-actions">${actions}</div></td>
      </tr>`;
    })
    .join('');
}

function niceMax(v) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v);
}

async function loadChart() {
  const q = new URLSearchParams({ days: state.days });
  if (state.inst) q.set('inst', state.inst);
  const rows = await api(`/api/timeseries?${q}`);
  $('#chart-title').textContent = `リスク該当件数の推移（日別・${state.inst ? instName(state.inst) : '全機関'}）`;

  const el = $('#chart');
  const W = el.clientWidth || 700;
  const H = el.clientHeight || 240;
  const m = { t: 10, r: 8, b: 24, l: 32 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const max = niceMax(Math.max(...rows.map((r) => r.risk), 1));
  const step = iw / rows.length;
  const bw = Math.max(2, Math.min(28, step - 2));
  const y = (v) => m.t + ih - (v / max) * ih;

  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="日別のリスク該当件数">`;
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const v = (max / ticks) * i;
    svg += `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>`;
    svg += `<g class="axis"><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${Number.isInteger(v) ? v : v.toFixed(1)}</text></g>`;
  }
  const labelEvery = Math.ceil(rows.length / 8);
  rows.forEach((r, i) => {
    const x = m.l + i * step + (step - bw) / 2;
    const h = (r.risk / max) * ih;
    const base = m.t + ih;
    const rad = Math.min(4, bw / 2, h);
    if (r.risk > 0) {
      svg += `<path class="bar" data-i="${i}" d="M${x},${base} V${base - h + rad} Q${x},${base - h} ${x + rad},${base - h} H${x + bw - rad} Q${x + bw},${base - h} ${x + bw},${base - h + rad} V${base} Z"/>`;
    }
    if ((rows.length - 1 - i) % labelEvery === 0) {
      const [, mo, d] = r.date.split('-');
      svg += `<g class="axis"><text x="${m.l + i * step + step / 2}" y="${H - 6}" text-anchor="middle">${Number(mo)}/${Number(d)}</text></g>`;
    }
    svg += `<rect class="hit" data-i="${i}" x="${m.l + i * step}" y="${m.t}" width="${step}" height="${ih}"/>`;
  });
  svg += '</svg>';
  el.innerHTML = svg;

  const tip = $('#tooltip');
  el.querySelectorAll('.hit').forEach((hit) => {
    const i = Number(hit.dataset.i);
    const r = rows[i];
    hit.addEventListener('mousemove', (ev) => {
      el.querySelectorAll('.bar').forEach((b) => b.classList.toggle('active', b.dataset.i === String(i)));
      tip.hidden = false;
      tip.innerHTML = `<strong>${r.date}</strong><br>リスク該当 ${r.risk}件（うち高 ${r.high}件）<br>記事・投稿 全${r.total}件<br>最高点 ${r.maxScore}`;
      tip.style.left = `${Math.min(ev.clientX + 12, window.innerWidth - 200)}px`;
      tip.style.top = `${ev.clientY + 12}px`;
    });
    hit.addEventListener('mouseleave', () => {
      tip.hidden = true;
      el.querySelectorAll('.bar.active').forEach((b) => b.classList.remove('active'));
    });
  });

  $('#chart-table').innerHTML = `<table><thead><tr><th>日付</th><th class="num">リスク該当</th><th class="num">うち高</th><th class="num">全件</th><th class="num">最高点</th></tr></thead><tbody>${[...rows]
    .reverse()
    .map((r) => `<tr><td>${r.date}</td><td class="num">${r.risk}</td><td class="num">${r.high}</td><td class="num">${r.total}</td><td class="num">${r.maxScore}</td></tr>`)
    .join('')}</tbody></table>`;
}

async function refresh() {
  try {
    await Promise.all([loadSummary(), loadItems(), loadChart()]);
  } catch (e) {
    $('#errors').hidden = false;
    $('#errors').textContent = `読み込みに失敗しました: ${e.message}`;
  }
}

async function init() {
  state.institutions = await api('/api/institutions');
  const opts = state.institutions.map((i) => `<option value="${esc(i.id)}">${esc(i.pref)}｜${esc(i.name)}</option>`).join('');
  $('#f-inst').insertAdjacentHTML('beforeend', opts);
  $('#manual-form select[name=institutionId]').innerHTML = opts;

  $('#f-inst').addEventListener('change', (e) => { state.inst = e.target.value; refresh(); });
  $('#f-days').addEventListener('change', (e) => { state.days = Number(e.target.value); refresh(); });
  $('#f-level').addEventListener('change', (e) => { state.level = e.target.value; loadItems(); });
  $('#f-excluded').addEventListener('change', (e) => { state.excluded = e.target.value; loadItems(); });

  $('#inst-table tbody').addEventListener('click', (e) => {
    if (e.target.closest('a')) return;
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    state.inst = state.inst === tr.dataset.id ? '' : tr.dataset.id;
    $('#f-inst').value = state.inst;
    refresh();
  });

  $('#items-table tbody').addEventListener('click', async (e) => {
    const ex = e.target.dataset?.exclude;
    if (ex !== undefined) {
      await api(`/api/items/${encodeURIComponent(e.target.dataset.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ excluded: ex === '1' }),
      });
      return refresh();
    }
    const id = e.target.dataset?.del;
    if (!id || !confirm('この登録を削除しますか？')) return;
    await api(`/api/items/${encodeURIComponent(id)}`, { method: 'DELETE' });
    refresh();
  });

  $('#btn-quit').addEventListener('click', async () => {
    if (!confirm('風評モニターを終了しますか？\n終了すると自動収集も止まります。')) return;
    await api('/api/shutdown', { method: 'POST' }).catch(() => {});
    document.body.innerHTML = `<div class="card quit-message"><h2>終了しました</h2>
      <p>このタブは閉じてかまいません。</p>
      <p>もう一度使うときは、デスクトップの「風評モニター」をダブルクリックしてください。</p></div>`;
  });

  $('#btn-collect').addEventListener('click', async () => {
    try {
      await api('/api/collect', { method: 'POST' });
    } catch (e) {
      alert(e.message);
    }
    await loadSummary();
  });

  $('#manual-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const body = Object.fromEntries(f.entries());
    try {
      const it = await api('/api/items', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      $('#manual-result').textContent = `登録しました（レベル: ${LEVEL_JA[it.level]}、${it.score}点）`;
      e.target.text.value = '';
      e.target.url.value = '';
      refresh();
    } catch (err) {
      $('#manual-result').textContent = `登録できませんでした: ${err.message}`;
    }
  });

  window.addEventListener('resize', () => loadChart());
  await refresh();
  setInterval(refresh, 5 * 60000);
}

init();
