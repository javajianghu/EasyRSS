import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import { UA } from './rss.js';
import { absUrl } from './util.js';

const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'LINK', 'META', 'NOSCRIPT', 'SVG', 'CANVAS', 'AUDIO', 'VIDEO', 'SOURCE', 'TRACK']);
const URL_ATTRS = new Set(['href', 'src', 'xlink:href', 'action', 'formaction', 'poster', 'background', 'srcset']);

/** 净化 HTML：去脚本/事件/危险协议，相对链接转绝对，图片懒加载。 */
export function sanitizeHtml(html, baseUrl = '') {
  if (!html) return '';
  const dom = new JSDOM(`<body>${html}</body>`);
  const doc = dom.window.document;
  const walk = (node) => {
    for (const el of Array.from(node.children)) {
      if (DROP_TAGS.has(el.tagName)) {
        el.remove();
        continue;
      }
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on') || name === 'style') {
          el.removeAttribute(attr.name);
          continue;
        }
        if (URL_ATTRS.has(name)) {
          const raw = attr.value.trim();
          if (/^javascript:/i.test(raw) || /^vbscript:/i.test(raw)) {
            el.removeAttribute(attr.name);
            continue;
          }
          if (/^data:/i.test(raw)) {
            if (!(el.tagName === 'IMG' && name === 'src' && /^data:image\//i.test(raw))) {
              el.removeAttribute(attr.name);
            }
            continue;
          }
          if (baseUrl && !/^[a-z][a-z0-9+.-]*:/i.test(raw) && !raw.startsWith('#')) {
            const abs = absUrl(baseUrl, raw);
            if (abs) el.setAttribute(attr.name, abs);
          }
        }
      }
      if (el.tagName === 'IMG') {
        el.setAttribute('loading', 'lazy');
        el.setAttribute('referrerpolicy', 'no-referrer');
      }
      if (el.tagName === 'A') {
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer');
      }
      walk(el);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

/** 抓取原文页面并用 Readability 提取正文。 */
export async function extractArticle(url) {
  let res;
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*' },
      signal: AbortSignal.timeout(20000),
      redirect: 'follow',
    });
  } catch (e) {
    return { ok: false, reason: '无法访问原文页面' };
  }
  const ctype = res.headers.get('content-type') || '';
  if (!res.ok) return { ok: false, reason: `原文页面返回 ${res.status}` };
  if (!/text\/html|application\/xhtml/i.test(ctype)) return { ok: false, reason: '原文不是网页内容' };
  const html = await res.text();
  try {
    const dom = new JSDOM(html, { url });
    const article = new Readability(dom.window.document, { charThreshold: 120 }).parse();
    if (article && article.content && article.textContent && article.textContent.trim().length > 80) {
      return {
        ok: true,
        html: sanitizeHtml(article.content, url),
        title: article.title || '',
        byline: article.byline || '',
        siteName: article.siteName || '',
      };
    }
    return { ok: false, reason: '未能从页面提取到正文' };
  } catch {
    return { ok: false, reason: '正文解析失败' };
  }
}