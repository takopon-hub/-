'use strict';
// 依存なしの簡易RSSパーサ(Google ニュースのRSS 2.0形式を想定)

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function stripCdata(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

function stripTags(s) {
  return s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decodeEntities(stripCdata(m[1])).trim() : '';
}

function parseRss(xml) {
  const items = [];
  const re = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = re.exec(xml))) {
    const block = m[1];
    const source = tag(block, 'source');
    let title = tag(block, 'title');
    // Google ニュースはタイトル末尾に「 - 媒体名」を付けるので外す
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    const pub = Date.parse(tag(block, 'pubDate'));
    items.push({
      title,
      link: tag(block, 'link'),
      source,
      publishedAt: Number.isFinite(pub) ? new Date(pub).toISOString() : null,
      snippet: stripTags(decodeEntities(tag(block, 'description'))),
    });
  }
  return items;
}

module.exports = { parseRss, decodeEntities, stripTags };
