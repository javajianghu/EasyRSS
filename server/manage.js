import { resolveFeed, normalizeFeedUrl } from './rss.js';
import { refreshFeed } from './fetcher.js';
import { parseOpml } from './opml.js';

/** 导入 OPML 文本：自动建分类、跳过重复、逐源抓取。 */
export async function importOpml(db, xml) {
  if (!String(xml || '').trim()) throw new Error('OPML 内容为空');
  const entries = parseOpml(xml);
  if (!entries.length) throw new Error('OPML 中没有找到订阅');
  const catCache = new Map(db.prepare('SELECT * FROM categories').all().map((c) => [c.name, c.id]));
  const getCat = (name) => {
    const clean = String(name || '默认分类').trim().slice(0, 50) || '默认分类';
    if (catCache.has(clean)) return catCache.get(clean);
    const r = db.prepare('INSERT INTO categories (name, created_at) VALUES (?, ?)').run(clean, Date.now());
    catCache.set(clean, r.lastInsertRowid);
    return r.lastInsertRowid;
  };
  let imported = 0, skipped = 0;
  const failed = [];
  for (const entry of entries) {
    let url;
    try { url = new URL(entry.xmlUrl).href; } catch { failed.push({ title: entry.title, url: entry.xmlUrl, reason: '地址无效' }); continue; }
    if (db.prepare('SELECT id FROM feeds WHERE url = ?').get(url)) { skipped++; continue; }
    const catId = getCat(entry.category);
    try {
      const resolved = await resolveFeed(url);
      if (db.prepare('SELECT id FROM feeds WHERE url = ?').get(resolved.feedUrl)) { skipped++; continue; }
      const title = String(entry.title || resolved.feed.title || '').trim() || new URL(resolved.feedUrl).hostname;
      const r = db.prepare(
        'INSERT INTO feeds (url, title, title_custom, site_url, category_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(resolved.feedUrl, title.slice(0, 200), entry.title ? 1 : 0, entry.htmlUrl || resolved.feed.link || '', catId, Date.now());
      await refreshFeed(db, db.prepare('SELECT * FROM feeds WHERE id = ?').get(r.lastInsertRowid));
      imported++;
    } catch (e) {
      failed.push({ title: entry.title || url, url, reason: String(e.message).slice(0, 120) });
    }
  }
  return { imported, skipped, failed, total: entries.length };
}

/** 添加单个订阅（支持网站地址自动发现），返回新订阅与新增文章数。 */
export async function addFeed(db, { url, categoryId, title }) {
  const direct = normalizeFeedUrl(url);
  if (db.prepare('SELECT id FROM feeds WHERE url = ?').get(direct)) {
    throw new Error('该订阅已存在');
  }
  const cat = categoryId ? db.prepare('SELECT id FROM categories WHERE id = ?').get(Number(categoryId)) : null;
  const resolved = await resolveFeed(direct);
  if (db.prepare('SELECT id FROM feeds WHERE url = ?').get(resolved.feedUrl)) {
    throw new Error('该订阅已存在');
  }
  const feedTitle = String(title || '').trim() || String(resolved.feed.title || '').trim() || new URL(resolved.feedUrl).hostname;
  const r = db.prepare(
    'INSERT INTO feeds (url, title, title_custom, site_url, category_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(resolved.feedUrl, feedTitle.slice(0, 200), title ? 1 : 0, resolved.feed.link || '', cat ? cat.id : 1, Date.now());
  const feed = db.prepare('SELECT * FROM feeds WHERE id = ?').get(r.lastInsertRowid);
  const result = await refreshFeed(db, feed);
  return { feed: db.prepare('SELECT * FROM feeds WHERE id = ?').get(feed.id), added: result.added };
}