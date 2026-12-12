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

async function fetchText(url, fetchImpl) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': 'fuhyo-monitor/0.1' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// 収集した記事のうち新規のものを返す。照合は記事本文で行い、検索結果のずれを除く
async function collectNews({ institutions, dict, store, settings, fetchImpl = fetch, sleepMs = 1500 }) {
  const added = [];
  const errors = [];
  const now = new Date().toISOString();
  for (const inst of institutions) {
    try {
      const xml = await fetchText(newsQueryUrl(inst, settings.newsLookbackDays), fetchImpl);
      for (const raw of parseRss(xml)) {
        const hits = matchInstitutions(`${raw.title} ${raw.snippet}`, institutions);
        if (!hits.some((h) => h.id === inst.id)) continue;
        const item = buildItem({ inst, raw, origin: 'news', channel: 'ニュース', dict, now, institutions });
        if (store.add(item)) added.push(item);
      }
    } catch (e) {
      errors.push({ institutionId: inst.id, name: inst.name, message: String(e.message || e) });
    }
    if (sleepMs) await new Promise((r) => setTimeout(r, sleepMs));
  }
  store.data.lastCollect = now;
  store.data.lastErrors = errors;
  return { added, errors };
}

module.exports = { collectNews, buildItem, scoreItemText, newsQueryUrl };
