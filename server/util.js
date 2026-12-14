import crypto from 'node:crypto';

export function sha1(s) {
  return crypto.createHash('sha1').update(String(s)).digest('hex');
}

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…',
  mdash: '—', ndash: '–', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201C', rdquo: '\u201D',
  middot: '·', bull: '•', copy: '©', reg: '®', trade: '™', times: '×', divide: '÷',
  deg: '°', plusmn: '±', laquo: '«', raquo: '»', ensp: ' ', emsp: ' ', thinsp: ' ',
};

function safeCodePoint(code) {
  return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
}

export function decodeEntities(s = '') {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeCodePoint(parseInt(d, 10)))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED_ENTITIES[n.toLowerCase()] ?? m);
}

export function stripHtml(html = '') {
  return decodeEntities(String(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function textExcerpt(html = '', n = 150) {
  const text = stripHtml(html);
  return text.length > n ? text.slice(0, n) + '…' : text;
}

export function absUrl(base, href) {
  if (!href) return '';
  try {
    return new URL(href, base || undefined).href;
  } catch {
    return '';
  }
}

export function escapeXml(s = '') {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function clampInt(v, min, max, fallback) {
  const n = parseInt(v, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}