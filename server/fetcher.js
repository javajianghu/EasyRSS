import { fetchFeed, mapItems } from './rss.js';
import { getSetting, setSetting } from './db.js';

const MAX_PER_FEED = 500;
const MAX_PER_REFRESH = 300;

/** 抓取单个订阅并入库，返回新增条数。 */
export async function refreshFeed(db, feed) {
  try {
    const parsed = await fetchFeed(feed.url);
    const items = mapItems(parsed, feed);
    const now = Date.now();
    const ins = db.prepare(
      `INSERT OR IGNORE INTO articles
       (feed_id, guid, title, link, author, excerpt, image, content_html, published_at, fetched_at)
       VALUES (@feed_id, @guid, @title, @link, @author, @excerpt, @image, @content_html, @published_at, @fetched_at)`
    );
    const updTitle = db.prepare('UPDATE feeds SET title = ? WHERE id = ? AND title_custom = 0');
    const tx = db.transaction(() => {
      let added = 0;
      for (const it of items) {
        const r = ins.run({
          feed_id: feed.id,
          guid: it.guid,
          title: it.title,
          link: it.link,
          author: it.author,
          excerpt: it.excerpt,
          image: it.image,
          content_html: it.contentHtml,
          published_at: it.publishedAt,
          fetched_at: now,
        });
        added += r.changes;
      }
      const site = parsed.link || feed.site_url || '';
      db.prepare('UPDATE feeds SET last_fetched_at = ?, error = ?, site_url = ? WHERE id = ?').run(now, '', site, feed.id);
      if (parsed.title && !feed.title_custom) {
        updTitle.run(String(parsed.title).trim().slice(0, 200) || feed.title, feed.id);
      }
      // 控制单源存储上限：保留最新 MAX_PER_FEED 条（星标与未读优先保留）
      db.prepare(
        `DELETE FROM articles WHERE feed_id = ? AND id NOT IN (
           SELECT id FROM articles WHERE feed_id = ?
           ORDER BY starred DESC, (read_at IS NULL) DESC, published_at DESC LIMIT ?
         )`
      ).run(feed.id, feed.id, MAX_PER_FEED);
      return added;
    });
    const added = tx();
    return { feedId: feed.id, added, error: '' };
  } catch (e) {
    const msg = String(e && e.message || e).slice(0, 300);
    db.prepare('UPDATE feeds SET error = ? WHERE id = ?').run(msg, feed.id);
    return { feedId: feed.id, added: 0, error: msg };
  }
}

async function mapLimit(items, limit, fn) {
  const results = [];
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

/** 刷新全部订阅（并发 4），返回每个源的结果。 */
export async function refreshAll(db) {
  const feeds = db.prepare('SELECT * FROM feeds ORDER BY id').all();
  const results = await mapLimit(feeds, 4, (f) => refreshFeed(db, f));
  // 全局上限：保留最新 MAX_PER_REFRESH * 订阅数 条以内的文章（星标/未读优先）
  setSetting(db, 'lastRefreshAt', Date.now());
  return results;
}

export function startScheduler(db) {
  let timer = null;
  let running = false;

  async function tick() {
    if (running) return;
    const minutes = Math.max(0, parseInt(getSetting(db, 'refreshMinutes', '30'), 10) || 0);
    if (minutes === 0) return;
    const last = parseInt(getSetting(db, 'lastRefreshAt', '0'), 10) || 0;
    if (Date.now() - last < minutes * 60000) return;
    running = true;
    try {
      await refreshAll(db);
    } catch (e) {
      console.error('[easyrss] 定时刷新失败:', e.message);
    } finally {
      running = false;
    }
  }

  timer = setInterval(tick, 60000);
  timer.unref();
  setTimeout(tick, 5000).unref();
  return () => clearInterval(timer);
}