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
  return { terms, levels: keywords.levels };
}

function levelOf(score, levels) {
  if (score >= levels.high) return 'high';
  if (score >= levels.medium) return 'medium';
  if (score >= levels.low) return 'low';
  return 'none';
}

// 長い語から照合し、一致した部分は伏せて短い語の二重計上を防ぐ
function scoreText(text, dict) {
  let rest = normalize(text);
  const matches = [];
  for (const t of dict.terms) {
    if (!t.term || !rest.includes(t.term)) continue;
    matches.push({ term: t.label, category: t.category, weight: t.weight });
    rest = rest.split(t.term).join('\u0000');
  }
  const score = matches.reduce((s, m) => s + m.weight, 0);
  return { score, level: levelOf(score, dict.levels), matches };
}

module.exports = { buildDictionary, scoreText, levelOf, normalize };
