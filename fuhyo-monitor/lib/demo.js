'use strict';
// 画面確認用のサンプルデータ。すべて架空で、タイトルに【サンプル】と付ける
const fs = require('fs');
const path = require('path');
const { buildItem } = require('./collect');

const TEMPLATES = [
  { t: '{name}、地元中小企業向けの創業支援セミナーを開催', ch: 'ニュース' },
  { t: '{name}が新店舗をオープン 地域密着の窓口を拡充', ch: 'ニュース' },
  { t: '{name}、中間決算を発表 預金残高は前年並み', ch: 'ニュース' },
  { t: '{name}でシステム障害 一部ATMが一時利用できない状態に', ch: 'ニュース' },
  { t: '{name}の元職員を着服の疑いで逮捕', ch: 'ニュース' },
  { t: '{name}を名乗る不審なメールに注意 フィッシング詐欺か', ch: 'ニュース' },
  { t: '{name}って危ないらしいって聞いたけど本当?', ch: 'X' },
  { t: '{name}の窓口に行列ができてた。何かあった?', ch: 'X' },
  { t: '{name}がつぶれるって噂が回ってるけどデマだよね', ch: '掲示板' },
  { t: '{name}の職員、特殊詐欺を未然に防ぎ警察署から感謝状', ch: 'ニュース' },
  { t: '{name}を名乗る不審なメールにご注意 フィッシング詐欺に注意喚起', ch: 'ニュース' },
  { t: '{name}が本店にAEDを取り付け', ch: 'ニュース' },
];

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}

function writeDemoStore(file, institutions, dict, now = Date.now()) {
  const rand = rng(42);
  const items = [];
  const DAY = 86400000;
  for (const inst of institutions) {
    const n = 4 + Math.floor(rand() * 8);
    for (let i = 0; i < n; i++) {
      const tpl = rand() < 0.7 ? TEMPLATES[Math.floor(rand() * 3)] : TEMPLATES[3 + Math.floor(rand() * 9)];
      const at = new Date(now - Math.floor(rand() * 60) * DAY - Math.floor(rand() * DAY)).toISOString();
      items.push({ inst, tpl, at });
    }
  }
  // 1機関だけ直近に口コミが急増している想定
  const target = institutions.find((i) => i.id === 'amakusa-shinkin') || institutions[0];
  for (let i = 0; i < 6; i++) {
    items.push({ inst: target, tpl: TEMPLATES[6 + (i % 3)], at: new Date(now - Math.floor(rand() * 2.5 * DAY)).toISOString() });
  }
  const out = [];
  items.forEach(({ inst, tpl, at }, idx) => {
    const raw = {
      title: `【サンプル】${tpl.t.replace('{name}', inst.name)}`,
      link: '',
      source: tpl.ch === 'ニュース' ? 'サンプル新聞' : '',
      snippet: '',
      publishedAt: at,
    };
    const item = buildItem({ inst, raw, origin: tpl.ch === 'ニュース' ? 'news' : 'manual', channel: tpl.ch, dict, now: at, institutions });
    item.id = `demo-item-${idx}`;
    out.push(item);
  });
  const alerts = out
    .filter((it) => it.level === 'high')
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, 8)
    .map((it, i) => ({
      id: `demo-${i}`,
      createdAt: it.publishedAt,
      kind: 'item',
      level: 'high',
      institutionId: it.institutionId,
      itemId: it.id,
      message: `【高】${institutions.find((x) => x.id === it.institutionId).name}: ${it.title}`,
    }));
  alerts.unshift({ id: 'demo-spike', createdAt: new Date(now).toISOString(), kind: 'spike', level: 'medium', institutionId: target.id, message: `【急増】${target.name}: 直近3日のリスク該当が急増(サンプル)` });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ items: out, alerts, lastCollect: new Date(now).toISOString(), lastErrors: [], notifiedSpikes: {} }));
}

module.exports = { writeDemoStore };
