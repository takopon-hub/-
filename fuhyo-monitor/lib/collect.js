'use strict';
// Google ニュースRSSから機関ごとの記事を集める
const { parseRss } = require('./rss');
const { matchInstitutions } = require('./match');
const { scoreText } = require('./score');
const { Store } = require('./store');

function newsQueryUrl(inst, lookbackDays) {
  const names = [inst.name, ...(inst.aliases || [])].map((n) => `"${n}"`).join(' OR ');
  const q = `(${names}) when:${lookbackDays}d`;
  return `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=ja&gl=JP&ceid=JP:ja`;
}

// 採点。記事に名前が出る機関の数も数え、複数機関をまとめた記事は減点する
function scoreItemText(text, dict, institutions) {
  const institutionCount = institutions ? matchInstitutions(text, institutions).length : 0;
  return scoreText(text, dict, { institutionCount });
}

function buildItem({ inst, raw, origin, channel, dict, now, institutions }) {
  const text = `${raw.title} ${raw.snippet || ''}`;
  const { score, level, matches, adjustments, neutralized } = scoreItemText(text, dict, institutions);
  return {
    id: Store.itemId(inst.id, raw.title || raw.snippet, raw.link),
    institutionId: inst.id,
    title: raw.title,
    url: raw.link || '',
    source: raw.source || '',
    snippet: raw.snippet || '',
    publishedAt: raw.publishedAt || null,
    collectedAt: now,
    origin,
    channel,
    score,
    level,
    matches,
    adjustments,
    neutralized,
    excluded: false,
  };
}

// 通信エラーを、担当者が対処を判断できる日本語にする
function explainError(e) {
  const code = e?.cause?.code || e?.code || '';
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return '応答がありません(10秒で打ち切り)。ネットワークが遮断されている可能性があります';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'news.google.com の名前解決に失敗しました。インターネットに接続できていない可能性があります';
  if (code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT')
    return `接続できません(${code})。職場のプロキシやセキュリティソフトで遮断されている可能性があります`;
  if (/certificate|CERT|SELF_SIGNED/i.test(`${code} ${e?.cause?.message || ''}`)) return '証明書の検証に失敗しました。セキュリティソフトが通信を検査している可能性があります';
  return `${e?.message || e}${code ? ` (${code})` : ''}`;
}

async function fetchText(url, fetchImpl) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': 'fuhyo-monitor/0.1' }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// 収集した記事のうち新規のものを返す。照合は記事本文で行い、検索結果のずれを除く
async function collectNews({ institutions, dict, store, settings, fetchImpl = fetch, sleepMs = 1000, onProgress = () => {} }) {
  const added = [];
  const errors = [];
  const now = new Date().toISOString();
  for (const [i, inst] of institutions.entries()) {
    let found = 0;
    let error = null;
    try {
      const xml = await fetchText(newsQueryUrl(inst, settings.newsLookbackDays), fetchImpl);
      for (const raw of parseRss(xml)) {
        const hits = matchInstitutions(`${raw.title} ${raw.snippet}`, institutions);
        if (!hits.some((h) => h.id === inst.id)) continue;
        const item = buildItem({ inst, raw, origin: 'news', channel: 'ニュース', dict, now, institutions });
        if (store.add(item)) {
          added.push(item);
          found++;
        }
      }
    } catch (e) {
      error = explainError(e);
      errors.push({ institutionId: inst.id, name: inst.name, message: error });
    }
    onProgress({ done: i + 1, total: institutions.length, name: inst.name, found, error });
    if (sleepMs) await new Promise((r) => setTimeout(r, sleepMs));
  }
  store.data.lastCollect = now;
  store.data.lastErrors = errors;
  return { added, errors };
}

module.exports = { explainError, collectNews, buildItem, scoreItemText, newsQueryUrl };
