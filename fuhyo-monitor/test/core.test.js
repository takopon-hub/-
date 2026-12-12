'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseRss } = require('../lib/rss');
const { buildDictionary, scoreText } = require('../lib/score');
const { matchInstitutions } = require('../lib/match');
const { detectSpike, dailySeries, summarize, DAY } = require('../lib/stats');
const { collectNews } = require('../lib/collect');
const { buildAlerts } = require('../lib/notify');
const { Store } = require('../lib/store');
const { loadInstitutions, loadKeywords, loadSettings } = require('../lib/config');

const institutions = loadInstitutions();
const dict = buildDictionary(loadKeywords());
const xml = fs.readFileSync(path.join(__dirname, 'fixtures/google-news.xml'), 'utf8');
const testInstitutions = [
  { id: 'test-shinkin', name: 'テスト信用金庫', aliases: ['テスト信金'], exclude: [] },
  { id: 'test2-shinkin', name: 'テスト第二信用金庫', aliases: [], exclude: [] },
];
const tmpStore = () => new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fuhyo-')), 'store.json'));

test('設定: 20機関、IDと名称が重複しない', () => {
  assert.strictEqual(institutions.length, 20);
  assert.strictEqual(new Set(institutions.map((i) => i.id)).size, 20);
  assert.strictEqual(new Set(institutions.map((i) => i.name)).size, 20);
  assert.deepStrictEqual([...new Set(institutions.map((i) => i.pref))].sort(), ['大分', '宮崎', '熊本', '鹿児島'].sort());
});

test('RSS: タイトル末尾の媒体名を外し、実体参照とCDATAを解く', () => {
  const items = parseRss(xml);
  assert.strictEqual(items.length, 3);
  assert.strictEqual(items[0].title, 'テスト信用金庫の元職員を着服の疑いで逮捕');
  assert.strictEqual(items[0].source, '架空日報');
  assert.strictEqual(items[0].publishedAt, '2026-12-09T03:00:00.000Z');
  assert.ok(!items[0].snippet.includes('<'));
  assert.strictEqual(items[1].title, 'テスト第二信用金庫が創業セミナー & 相談会');
});

test('照合: 名前が似た機関を取り違えない', () => {
  const ids = (t) => matchInstitutions(t, institutions).map((i) => i.id);
  assert.deepStrictEqual(ids('熊本第一信用金庫が新店舗'), ['kumamoto-daiichi-shinkin']);
  assert.deepStrictEqual(ids('大分みらい信金の決算'), ['oita-mirai-shinkin']);
  assert.deepStrictEqual(ids('鹿児島相互信用金庫と鹿児島信用金庫'), ['kagoshima-shinkin', 'kagoshima-sogo-shinkin']);
  assert.deepStrictEqual(ids('奄美大島信用金庫'), ['amami-oshima-shinkin']);
  assert.deepStrictEqual(ids('熊本県医師信用組合'), ['kumamoto-ishi-shinkumi']);
});

test('採点: 長い語を優先し二重計上しない', () => {
  const r = scoreText('A信金が経営破綻', dict);
  assert.deepStrictEqual(r.matches.map((m) => m.term), ['経営破綻']);
  assert.strictEqual(r.score, 10);
  assert.strictEqual(r.level, 'high');
  assert.strictEqual(scoreText('創業セミナーを開催', dict).level, 'none');
  assert.strictEqual(scoreText('ＡＴＭに行列', dict).score, 6);
  const r2 = scoreText('業務改善命令 と 行政処分', dict);
  assert.deepStrictEqual(r2.matches.map((m) => m.term).sort(), ['業務改善命令', '行政処分'].sort());
});

test('急増検知: 平常時が少なければ直近3件で急増、平常時が多ければ急増ではない', () => {
  const now = Date.parse('2026-12-10T00:00:00Z');
  const sp = { recentDays: 3, baselineDays: 28, minCount: 3, ratio: 3 };
  const mk = (daysAgo) => ({ level: 'low', publishedAt: new Date(now - daysAgo * DAY).toISOString() });
  assert.strictEqual(detectSpike([mk(0.5), mk(1), mk(2)], sp, now).isSpike, true);
  const steady = [...Array(28)].map((_, i) => mk(3.5 + i)).concat([mk(0.5), mk(1), mk(2)]);
  assert.strictEqual(detectSpike(steady, sp, now).isSpike, false);
  assert.strictEqual(detectSpike([mk(0.5), mk(1)], sp, now).isSpike, false);
});

test('日別集計: 日本時間の日付で数える', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const rows = dailySeries([{ level: 'high', score: 12, publishedAt: '2026-12-09T16:00:00Z' }], 3, now);
  assert.deepStrictEqual(rows.map((r) => r.date), ['2026-12-08', '2026-12-09', '2026-12-10']);
  assert.strictEqual(rows[2].risk, 1); // 12/10 01:00 JST
  assert.strictEqual(rows[2].high, 1);
});

test('収集: 本文に機関名がある記事だけを新規として保存し、高レベルはアラートになる', async () => {
  const store = tmpStore();
  const settings = loadSettings();
  const fetchImpl = async () => ({ ok: true, text: async () => xml });
  const targets = testInstitutions;
  const { added, errors } = await collectNews({ institutions: targets, dict, store, settings, fetchImpl, sleepMs: 0 });
  assert.strictEqual(errors.length, 0);
  assert.deepStrictEqual(added.map((a) => a.institutionId).sort(), ['test-shinkin', 'test2-shinkin']);
  const again = await collectNews({ institutions: targets, dict, store, settings, fetchImpl, sleepMs: 0 });
  assert.strictEqual(again.added.length, 0, '同じ記事は二重に保存しない');
  const alerts = buildAlerts({ newItems: added, institutions: targets, store, settings, now: Date.parse('2026-12-10T00:00:00Z') });
  assert.strictEqual(alerts.filter((a) => a.kind === 'item').length, 1);
  assert.match(alerts[0].message, /テスト信用金庫/);
});

test('収集: 取得に失敗した機関はエラーとして記録し、他の機関は続ける', async () => {
  const store = tmpStore();
  let n = 0;
  const fetchImpl = async () => (n++ === 0 ? { ok: false, status: 503 } : { ok: true, text: async () => xml });
  const targets = [testInstitutions[1], testInstitutions[0]];
  const { added, errors } = await collectNews({ institutions: targets, dict, store, settings: loadSettings(), fetchImpl, sleepMs: 0 });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0].message, /503/);
  assert.strictEqual(added.length, 1);
});

test('機関別サマリー: 急増した機関はレベルを中以上にする', () => {
  const now = Date.now();
  const inst = institutions[0];
  const items = [0.2, 0.5, 1].map((d) => ({ institutionId: inst.id, level: 'low', score: 3, publishedAt: new Date(now - d * DAY).toISOString() }));
  const s = summarize([inst], items, loadSettings(), now)[0];
  assert.strictEqual(s.spike.isSpike, true);
  assert.strictEqual(s.level, 'medium');
  assert.strictEqual(s.weekRisk, 3);
});

test('誤検知対策: 評価用の見出しがすべて期待どおりに判定される', () => {
  const { cases } = require('./fixtures/headlines.json');
  const wrong = cases.filter((c) => {
    const lv = scoreText(c.text, dict).level;
    const alarming = lv === 'medium' || lv === 'high';
    return c.expect === 'risk' ? !alarming : alarming;
  });
  assert.deepStrictEqual(wrong.map((c) => c.text), []);
});

test('誤検知対策: 除外語と文脈の減点は理由を残す', () => {
  const r = scoreText('〇〇信用金庫、本店にAEDを取り付け', dict);
  assert.deepStrictEqual(r.neutralized, ['を取り付け']);
  const r2 = scoreText('〇〇信用金庫の職員、特殊詐欺を未然に防ぎ感謝状', dict);
  assert.strictEqual(r2.adjustments[0].rule, '被害防止への協力');
  assert.strictEqual(r2.matches[0].weight, 3);
  assert.strictEqual(r2.matches[0].applied, 0.3);
});

test('誤検知対策: 被害が出ている注意喚起は減点しない', () => {
  const r = scoreText('〇〇信用金庫の偽サイトで被害が発生、注意を呼びかけ', dict);
  assert.deepStrictEqual(r.adjustments, []);
  assert.strictEqual(r.score, 4);
});

test('誤検知対策: 3機関以上が並ぶ記事は半分の点にする', () => {
  const text = '熊本信用金庫、大分信用金庫、鹿児島信用金庫が合併を検討';
  const { scoreItemText } = require('../lib/collect');
  const r = scoreItemText(text, dict, institutions);
  assert.strictEqual(r.adjustments[0].rule, '複数機関の記事');
  assert.strictEqual(r.score, 1);
  assert.strictEqual(scoreItemText('熊本信用金庫が合併を検討', dict, institutions).score, 2);
});

test('誤検知マーク: 印を付けた項目は件数・急増・日別集計に数えない', () => {
  const now = Date.now();
  const inst = institutions[0];
  const items = [0.2, 0.5, 1].map((d, i) => ({
    institutionId: inst.id, level: 'high', score: 10, excluded: i > 0, publishedAt: new Date(now - d * DAY).toISOString(),
  }));
  const s = summarize([inst], items, loadSettings(), now)[0];
  assert.strictEqual(s.week, 1);
  assert.strictEqual(s.spike.isSpike, false);
  assert.strictEqual(dailySeries(items, 3, now).reduce((n, r) => n + r.total, 0), 1);
});

test('収集: 機関ごとに進み具合を知らせ、通信エラーは日本語で説明する', async () => {
  const { explainError } = require('../lib/collect');
  const progress = [];
  const fetchImpl = async () => {
    const e = new TypeError('fetch failed');
    e.cause = { code: 'ECONNREFUSED' };
    throw e;
  };
  const { errors } = await collectNews({
    institutions: testInstitutions, dict, store: tmpStore(), settings: loadSettings(), fetchImpl, sleepMs: 0,
    onProgress: (p) => progress.push(p),
  });
  assert.deepStrictEqual(progress.map((p) => `${p.done}/${p.total}`), ['1/2', '2/2']);
  assert.match(errors[0].message, /プロキシ/);
  const t = new Error('timeout');
  t.name = 'TimeoutError';
  assert.match(explainError(t), /10秒/);
});
