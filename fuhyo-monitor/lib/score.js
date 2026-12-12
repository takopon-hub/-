'use strict';
// キーワード辞書による風評リスクの採点

function normalize(text) {
  // 全角英数を半角に、空白を詰める(キーワード照合用)
  return String(text || '')
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, '');
}

function buildDictionary(keywords) {
  const terms = [];
  for (const cat of keywords.categories) {
    for (const [term, weight] of Object.entries(cat.terms)) {
      terms.push({ term: normalize(term), label: term, weight, category: cat.name });
    }
  }
  terms.sort((a, b) => b.term.length - a.term.length);
  const neutral = (keywords.neutralPhrases || []).map((p) => ({ label: p, term: normalize(p) }));
  neutral.sort((a, b) => b.term.length - a.term.length);
  const rules = (keywords.contextRules || []).map((r) => ({
    name: r.name,
    when: r.when.map((w) => ({ label: w, term: normalize(w) })),
    unless: (r.unless || []).map(normalize),
    categories: new Set(r.categories),
    factor: r.factor,
  }));
  return { terms, levels: keywords.levels, neutral, rules, multi: keywords.multiInstitution || null };
}

function levelOf(score, levels) {
  if (score >= levels.high) return 'high';
  if (score >= levels.medium) return 'medium';
  if (score >= levels.low) return 'low';
  return 'none';
}

const round1 = (n) => Math.round(n * 10) / 10;

// opts.institutionCount: 記事に名前が出てくる機関の数(複数機関の記事を減点する)
function scoreText(text, dict, opts = {}) {
  const full = normalize(text);

  // 1. 除外語を伏せる
  let rest = full;
  const neutralized = [];
  for (const n of dict.neutral) {
    if (n.term && rest.includes(n.term)) {
      neutralized.push(n.label);
      rest = rest.split(n.term).join('\u0000');
    }
  }

  // 2. 長い語から照合し、一致した部分は伏せて短い語の二重計上を防ぐ
  const matches = [];
  for (const t of dict.terms) {
    if (!t.term || !rest.includes(t.term)) continue;
    matches.push({ term: t.label, category: t.category, weight: t.weight, applied: t.weight, reasons: [] });
    rest = rest.split(t.term).join('\u0000');
  }

  // 3. 文脈による減点(同じカテゴリに複数のルールが当たったら一番強い減点だけ使う)
  const adjustments = [];
  for (const r of dict.rules) {
    const hit = r.when.find((w) => full.includes(w.term));
    if (!hit || r.unless.some((u) => full.includes(u))) continue;
    adjustments.push({ rule: r.name, word: hit.label, factor: r.factor });
    for (const m of matches) {
      if (r.categories.has(m.category) && r.factor * m.weight < m.applied) {
        m.applied = round1(m.weight * r.factor);
        m.reasons = [`${r.name}(${hit.label})`];
      }
    }
  }
  if (dict.multi && (opts.institutionCount || 0) >= dict.multi.min) {
    adjustments.push({ rule: '複数機関の記事', word: `${opts.institutionCount}機関`, factor: dict.multi.factor });
    for (const m of matches) {
      m.applied = round1(m.applied * dict.multi.factor);
      m.reasons.push('複数機関の記事');
    }
  }

  const score = round1(matches.reduce((s, m) => s + m.applied, 0));
  return { score, level: levelOf(score, dict.levels), matches, adjustments, neutralized };
}

module.exports = { buildDictionary, scoreText, levelOf, normalize };
