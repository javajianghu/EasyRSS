import { JSDOM } from 'jsdom';
import { escapeXml } from './util.js';

/** 解析 OPML 文本，返回 [{category, title, xmlUrl, htmlUrl}]。 */
export function parseOpml(xmlText) {
  const dom = new JSDOM(xmlText, { contentType: 'text/xml' });
  const doc = dom.window.document;
  if (doc.getElementsByTagName('parsererror').length) throw new Error('OPML 文件格式不正确');
  const entries = [];
  const walk = (node, category) => {
    for (const el of Array.from(node.children)) {
      const tag = el.tagName.toLowerCase();
      if (tag === 'outline') {
        const xmlUrl = el.getAttribute('xmlUrl') || el.getAttribute('xmlurl');
        if (xmlUrl) {
          entries.push({
            category: category || '默认分类',
            title: el.getAttribute('title') || el.getAttribute('text') || '',
            xmlUrl: xmlUrl.trim(),
            htmlUrl: el.getAttribute('htmlUrl') || el.getAttribute('htmlurl') || '',
          });
        } else {
          const name = el.getAttribute('title') || el.getAttribute('text');
          walk(el, name || category);
        }
      } else if (tag === 'body') {
        walk(el, category);
      }
    }
  };
  walk(doc.documentElement, '');
  return entries;
}

/** 将分类与订阅导出为 OPML 2.0 文本。 */
export function buildOpml(categories, feeds) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    '    <title>EasyRSS 订阅导出</title>',
    `    <dateCreated>${new Date().toUTCString()}</dateCreated>`,
    '  </head>',
    '  <body>',
  ];
  const cats = new Map(categories.map((c) => [c.id, c.name]));
  const groups = new Map();
  for (const f of feeds) {
    const name = cats.get(f.category_id) || '默认分类';
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(f);
  }
  for (const [name, list] of groups) {
    lines.push(`    <outline text="${escapeXml(name)}" title="${escapeXml(name)}">`);
    for (const f of list) {
      lines.push(
        `      <outline type="rss" text="${escapeXml(f.title)}" title="${escapeXml(f.title)}" xmlUrl="${escapeXml(f.url)}" htmlUrl="${escapeXml(f.site_url || '')}"/>`
      );
    }
    lines.push('    </outline>');
  }
  lines.push('  </body>', '</opml>');
  return lines.join('\n');
}