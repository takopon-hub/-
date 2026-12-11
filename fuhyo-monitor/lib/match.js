'use strict';
const { normalize } = require('./score');

// 本文に機関名か略称が含まれ、除外語を含まない機関を返す
function matchInstitutions(text, institutions) {
  const t = normalize(text);
  return institutions.filter((inst) => {
    const names = [inst.name, ...(inst.aliases || [])].map(normalize);
    if (!names.some((n) => n && t.includes(n))) return false;
    return !(inst.exclude || []).some((x) => t.includes(normalize(x)));
  });
}

module.exports = { matchInstitutions };
