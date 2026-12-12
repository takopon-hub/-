'use strict';
// 集計: 日別件数、機関別サマリー、急増検知

const DAY = 86400000;
const LEVEL_RANK = { none: 0, low: 1, medium: 2, high: 3 };

function itemTime(item) {
  return Date.parse(item.publishedAt || item.collectedAt);
}

// 日本時間の日付キー(YYYY-MM-DD)
function dayKey(ms) {
  return new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
}

function isRisk(item) {
  return !item.excluded && item.level && item.level !== 'none';
}

// 担当者が誤検知とした項目は集計から外す
function active(items) {
  return items.filter((it) => !it.excluded);
}

function dailySeries(items, days, now = Date.now()) {
  const keys = [];
  for (let i = days - 1; i >= 0; i--) keys.push(dayKey(now - i * DAY));
  const rows = new Map(keys.map((k) => [k, { date: k, total: 0, risk: 0, high: 0, maxScore: 0 }]));
  for (const it of active(items)) {
    const row = rows.get(dayKey(itemTime(it)));
    if (!row) continue;
    row.total++;
    if (isRisk(it)) row.risk++;
    if (it.level === 'high') row.high++;
    row.maxScore = Math.max(row.maxScore, it.score || 0);
  }
  return [...rows.values()];
}

// 直近recentDays日のリスク件数が、過去baselineDays日の平均ペースのratio倍以上ならば急増
function detectSpike(items, spike, now = Date.now()) {
  const recentStart = now - spike.recentDays * DAY;
  const baseStart = recentStart - spike.baselineDays * DAY;
  let recent = 0;
  let base = 0;
  for (const it of items) {
    if (!isRisk(it)) continue;
    const t = itemTime(it);
    if (t >= recentStart && t <= now) recent++;
    else if (t >= baseStart && t < recentStart) base++;
  }
  const expected = (base / spike.baselineDays) * spike.recentDays;
  const isSpike = recent >= spike.minCount && recent >= spike.ratio * Math.max(expected, 0.5);
  return { recent, expected: Math.round(expected * 10) / 10, isSpike };
}

function summarize(institutions, items, settings, now = Date.now()) {
  const weekAgo = now - 7 * DAY;
  return institutions.map((inst) => {
    const mine = active(items).filter((it) => it.institutionId === inst.id);
    const week = mine.filter((it) => itemTime(it) >= weekAgo);
    const spike = detectSpike(mine, settings.spike, now);
    let level = week.reduce((lv, it) => (LEVEL_RANK[it.level] > LEVEL_RANK[lv] ? it.level : lv), 'none');
    if (spike.isSpike && LEVEL_RANK[level] < LEVEL_RANK.medium) level = 'medium';
    const latest = mine.reduce((a, it) => (!a || itemTime(it) > itemTime(a) ? it : a), null);
    return {
      id: inst.id,
      name: inst.name,
      type: inst.type,
      pref: inst.pref,
      week: week.length,
      weekRisk: week.filter(isRisk).length,
      weekScore: week.reduce((s, it) => s + (it.score || 0), 0),
      maxScore: week.reduce((m, it) => Math.max(m, it.score || 0), 0),
      level,
      spike,
      latestAt: latest ? new Date(itemTime(latest)).toISOString() : null,
    };
  });
}

module.exports = { active, isRisk, dailySeries, detectSpike, summarize, dayKey, itemTime, LEVEL_RANK, DAY };
