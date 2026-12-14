import Parser from 'rss-parser';
import { sha1, decodeEntities, stripHtml, textExcerpt, absUrl } from './util.js';

export const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 EasyRSS/1.0';

const parser = new Parser({
  timeout: 15000,
  headers: {
    'User-Agent': UA,
    Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
  },
  customFields: {
    item: [
      ['content:encoded', 'contentEncoded'],
      ['dc:creator', 'dcCreator'],
    ],
  },
});

export function normalizeFeedUrl(input) {
  let url = String(input || '').trim();
  if (!url) throw new Error('请输入订阅地址');
  if (url.startsWith('feed://')) url = 'https://' + url.slice(7);
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  try {
    return new URL(url).href;
  } catch {
    throw new Error('订阅地址格式不正确');
  }
}

export async function fetchFeed(url) {
  try {
    return await parser.parseURL(url);
  } catch (e) {
    const msg = String(e && e.message || e);
    if (/status code 404/i.test(msg)) throw new Error('订阅地址不存在（404）');
    if (/status code 403/i.test(msg)) throw new Error('订阅源拒绝访问（403）');
    if (/timeout|ETIMEDOUT|ESOCKETTIMEDOUT/i.test(msg)) throw new Error('连接订阅源超时');
    if (/ENOTFOUND|ECONNREFUSED|EAI_AGAIN/i.test(msg)) throw new Error('无法连接到该地址');
    throw new Error('无法解析该地址为订阅源：' + msg.slice(0, 120));
  }
}

/** 从网站 HTML 中发现 RSS/Atom 订阅源；失败时尝试常见路径。 */
export async function discoverFeed(siteUrl) {
  const res = await fetch(siteUrl, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*' },
    signal: AbortSignal.timeout(15000),
    redirect: 'follow',
  });
  const html = await res.text();
  const tags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of tags) {
    if (/type\s*=\s*["']application\/(rss|atom)\+xml["']/i.test(tag)) {
      const m = tag.match(/href\s*=\s*["']([^"']+)["']/i);
      if (m) {
        const found = absUrl(siteUrl, decodeEntities(m[1]));
        if (found) return found;
      }
    }
  }
  const origin = new URL(siteUrl).origin;
  for (const p of ['/feed', '/feed.xml', '/rss.xml', '/atom.xml', '/index.xml', '/rss']) {
    try {
      await fetchFeed(origin + p);
      return origin + p;
    } catch {
      /* 继续尝试下一个 */
    }
  }
  throw new Error('未在该网站找到订阅源，请直接粘贴 RSS 地址');
}

/** 输入可以是订阅源地址，也可以是网站地址（自动发现）。 */
export async function resolveFeed(inputUrl) {
  const url = normalizeFeedUrl(inputUrl);
  try {
    const feed = await fetchFeed(url);
    return { feedUrl: url, feed };
  } catch (e) {
    const discovered = await discoverFeed(url);
    const feed = await fetchFeed(discovered);
    return { feedUrl: discovered, feed };
  }
}

function pickContent(item) {
  const candidates = [item.contentEncoded, item.content, item['content:encoded'], item.description, item.summary];
  for (const c of candidates) {
    if (c && stripHtml(c).length > 0) return decodeEntities(String(c));
  }
  for (const c of candidates) {
    if (c && String(c).trim()) return decodeEntities(String(c));
  }
  return '';
}

function pickImage(item, contentHtml, baseUrl) {
  if (item.enclosure && item.enclosure.url && /^image\//i.test(item.enclosure.type || '')) {
    return absUrl(baseUrl, item.enclosure.url);
  }
  const m = String(contentHtml).match(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i);
  if (m) return absUrl(baseUrl, decodeEntities(m[1]));
  if (item.enclosure && item.enclosure.url && /\.(png|jpe?g|gif|webp)(\?|$)/i.test(item.enclosure.url)) {
    return absUrl(baseUrl, item.enclosure.url);
  }
  return '';
}

export function mapItems(feed, feedRow) {
  const now = Date.now();
  const items = feed.items || [];
  return items.map((item) => {
    const contentHtml = pickContent(item);
    const title = decodeEntities(stripHtml(item.title || '')).trim() || '（无标题）';
    const link = item.link || feed.link || feedRow.site_url || feedRow.url;
    const publishedAt = Date.parse(item.isoDate || item.pubDate || '') || now;
    const guid = String(item.guid || item.id || item.link || sha1(title + '|' + publishedAt));
    return {
      guid,
      title,
      link,
      author: decodeEntities(stripHtml(item.creator || item.dcCreator || item.author || '')).trim(),
      excerpt: textExcerpt(contentHtml, 160),
      image: pickImage(item, contentHtml, link),
      contentHtml,
      publishedAt,
    };
  });
}