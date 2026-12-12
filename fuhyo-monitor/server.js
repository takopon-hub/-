'use strict';
// 風評モニター: ローカル専用サーバー(127.0.0.1でのみ待ち受け)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { ROOT, dataDir, storeFile: realStoreFile, loadInstitutions, loadKeywords, loadSettings } = require('./lib/config');
const { buildDictionary } = require('./lib/score');
const { Store } = require('./lib/store');
const { collectNews, buildItem, scoreItemText } = require('./lib/collect');
const { buildAlerts, sendEmail } = require('./lib/notify');
const { summarize, dailySeries, itemTime, DAY } = require('./lib/stats');

const settings = loadSettings();
const institutions = loadInstitutions();
const dict = buildDictionary(loadKeywords());
const DEMO = process.argv.includes('--demo');
const storeFile = DEMO ? path.join(ROOT, 'data', 'demo-store.json') : realStoreFile();
if (DEMO) require('./lib/demo').writeDemoStore(storeFile, institutions, dict);
const store = new Store(storeFile);

// 辞書を編集したときに過去の記事にも反映させるため、起動時に採点し直す
for (const it of store.data.items) Object.assign(it, scoreItemText(`${it.title} ${it.snippet}`, dict, institutions));
store.save();

let collecting = null;
let progress = null;
async function runCollect() {
  if (collecting) return collecting;
  progress = { done: 0, total: institutions.length };
  collecting = (async () => {
    const onProgress = (p) => {
      progress = { done: p.done, total: p.total };
      console.log(`[収集] ${p.done}/${p.total} ${p.name}: ${p.error ? `失敗 - ${p.error}` : `新規 ${p.found}件`}`);
    };
    const { added, errors } = await collectNews({ institutions, dict, store, settings, onProgress });
    const alerts = buildAlerts({ newItems: added, institutions, store, settings });
    store.save();
    try {
      await sendEmail(alerts, settings);
    } catch (e) {
      console.error('[通知] メール送信に失敗:', e.message);
    }
    console.log(`[収集] 新規 ${added.length}件 / アラート ${alerts.length}件 / エラー ${errors.length}件`);
    return { added: added.length, alerts: alerts.length, errors };
  })().finally(() => {
    collecting = null;
  });
  return collecting;
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => {
      s += c;
      if (s.length > 1e6) reject(new Error('too large'));
    });
    req.on('end', () => resolve(s ? JSON.parse(s) : {}));
    req.on('error', reject);
  });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

// 他のWebサイトから勝手に操作されないよう、自分のPCのブラウザからの要求だけを受け付ける
function isTrusted(req) {
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  if (!['localhost', '127.0.0.1'].includes(host)) return false;
  if (req.method === 'GET' || req.method === 'HEAD') return true;
  return String(req.headers['content-type'] || '').startsWith('application/json');
}

let server = null;

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  if (!isTrusted(req)) return send(res, 403, { error: 'forbidden' });

  if (req.method === 'GET' && p === '/api/summary') {
    return send(res, 200, {
      institutions: summarize(institutions, store.data.items, settings),
      alerts: store.data.alerts.slice(0, 50),
      lastCollect: store.data.lastCollect,
      lastErrors: store.data.lastErrors,
      collecting: !!collecting,
      progress: collecting ? progress : null,
      emailEnabled: !!settings.notify.email?.enabled,
      demo: DEMO,
      version: require('./package.json').version,
      totalItems: store.data.items.length,
      excludedItems: store.data.items.filter((it) => it.excluded).length,
    });
  }
  if (req.method === 'GET' && p === '/api/institutions') {
    return send(res, 200, institutions);
  }
  if (req.method === 'GET' && p === '/api/items') {
    const inst = url.searchParams.get('inst');
    const minLevel = url.searchParams.get('level') || 'all';
    const showExcluded = url.searchParams.get('excluded') === 'show';
    const days = Number(url.searchParams.get('days') || 30);
    const since = Date.now() - days * DAY;
    const rank = { none: 0, low: 1, medium: 2, high: 3 };
    const items = store.data.items
      .filter((it) => (!inst || it.institutionId === inst) && itemTime(it) >= since)
      .filter((it) => showExcluded || !it.excluded)
      .filter((it) => minLevel === 'all' || rank[it.level] >= rank[minLevel])
      .sort((a, b) => itemTime(b) - itemTime(a))
      .slice(0, 500);
    return send(res, 200, items);
  }
  if (req.method === 'GET' && p === '/api/timeseries') {
    const inst = url.searchParams.get('inst');
    const days = Math.min(Number(url.searchParams.get('days') || 30), 365);
    const items = store.data.items.filter((it) => !inst || it.institutionId === inst);
    return send(res, 200, dailySeries(items, days));
  }
  if (req.method === 'POST' && p === '/api/items') {
    const b = await readBody(req);
    const inst = institutions.find((i) => i.id === b.institutionId);
    const text = String(b.text || '').trim();
    if (!inst || !text) return send(res, 400, { error: '機関と内容は必須です' });
    const posted = Date.parse(b.postedAt);
    const item = buildItem({
      inst,
      raw: {
        title: text.slice(0, 120),
        snippet: text.length > 120 ? text : '',
        link: String(b.url || ''),
        source: String(b.source || ''),
        publishedAt: Number.isFinite(posted) ? new Date(posted).toISOString() : null,
      },
      origin: 'manual',
      channel: String(b.channel || 'SNS'),
      dict,
      now: new Date().toISOString(),
      institutions,
    });
    if (!store.add(item)) return send(res, 409, { error: '同じ内容がすでに登録されています' });
    const alerts = buildAlerts({ newItems: [item], institutions, store, settings });
    store.save();
    sendEmail(alerts, settings).catch((e) => console.error('[通知] メール送信に失敗:', e.message));
    return send(res, 201, item);
  }
  if (req.method === 'PATCH' && p.startsWith('/api/items/')) {
    const it = store.data.items.find((x) => x.id === p.split('/').pop());
    if (!it) return send(res, 404, { error: '見つかりません' });
    const b = await readBody(req);
    it.excluded = !!b.excluded;
    it.excludedAt = it.excluded ? new Date().toISOString() : null;
    store.save();
    return send(res, 200, it);
  }
  if (req.method === 'DELETE' && p.startsWith('/api/items/')) {
    const id = p.split('/').pop();
    const it = store.data.items.find((x) => x.id === id);
    if (!it || it.origin !== 'manual') return send(res, 404, { error: '手動登録した項目だけ削除できます' });
    store.data.items = store.data.items.filter((x) => x.id !== id);
    store.save();
    return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && p === '/api/shutdown') {
    send(res, 200, { ok: true });
    console.log('[終了] 画面の「終了」ボタンで終了しました');
    setTimeout(() => process.exit(0), 300);
    return;
  }
  if (req.method === 'POST' && p === '/api/collect') {
    if (DEMO) return send(res, 400, { error: 'デモでは収集しません' });
    runCollect().catch((e) => console.error('[収集] 失敗:', e));
    return send(res, 202, { started: true });
  }

  if (req.method === 'GET') {
    const file = path.join(ROOT, 'public', p === '/' ? 'index.html' : p);
    if (!file.startsWith(path.join(ROOT, 'public') + path.sep) || !fs.existsSync(file)) {
      res.writeHead(404);
      return res.end('not found');
    }
    // 入れ替え後に古い画面が残らないよう、ブラウザに保存させない
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    return fs.createReadStream(file).pipe(res);
  }
  send(res, 404, { error: 'not found' });
}

if (require.main === module) {
  // デモは本番と別のポートで動かし、両方を同時に起動しても取り違えないようにする
  const port = DEMO ? settings.port + 1 : settings.port;
  server = http.createServer((req, res) => handle(req, res).catch((e) => send(res, 500, { error: String(e.message || e) })));
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.error(`\n[起動できません] ポート ${port} はすでに使われています。`);
      console.error(`風評モニターが別の画面ですでに起動している可能性があります。`);
      console.error(`開いている黒い画面をすべて閉じてから、もう一度起動してください。\n`);
    } else {
      console.error('[起動できません]', e.message);
    }
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    if (DEMO) {
      console.log(`風評モニター(デモ): http://localhost:${port}/`);
      console.log('[デモ] 架空のサンプルデータで表示しています。収集はしません');
      return;
    }
    console.log(`風評モニター 版${require('./package.json').version}: http://localhost:${port}/ (${settings.collectIntervalHours}時間ごとに自動収集)`);
    console.log(`[データ] ${dataDir()}`);
    console.log('[収集] 開始します。20機関を順に取得するため1分ほどかかります');
    runCollect().catch((e) => console.error('[収集] 失敗:', e));
    setInterval(() => runCollect().catch((e) => console.error('[収集] 失敗:', e)), settings.collectIntervalHours * 3600000);
  });
}

module.exports = { handle };
