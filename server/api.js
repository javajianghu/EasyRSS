import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb, getSetting, setSetting } from './db.js';
import { resolveFeed } from './rss.js';
import { refreshFeed, refreshAll } from './fetcher.js';
import { extractArticle, sanitizeHtml } from './content.js';
import { parseOpml, buildOpml } from './opml.js';
import { importOpml, addFeed } from './manage.js';
import { computeHighlights } from './highlights.js';
import { clampInt } from './util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIST = path.resolve(__dirname, '../web/dist');

const ARTICLE_COLS = `a.id, a.feed_id AS feedId, f.title AS feedTitle, a.title, a.link, a.author,
  a.excerpt, a.image, a.published_at AS publishedAt, a.read_at AS readAt, a.starred,
  (a.content_html != '') AS hasContent`;

function listArticles(db, { feedId, categoryId, starred, unread, q, limit = 50, offset = 0 }) {
  const where = [];
  const params = {};
  if (feedId) { where.push('a.feed_id = @feedId'); params.feedId = feedId; }
  if (categoryId) { where.push('f.category_id = @categoryId'); params.categoryId = categoryId; }
  if (starred) where.push('a.starred = 1');
  if (unread) where.push('a.read_at IS NULL');
  if (q) {
    where.push('(a.title LIKE @q OR a.excerpt LIKE @q OR a.author LIKE @q OR f.title LIKE @q)');
    params.q = `%${q}%`;
  }
  params.limit = limit;
  params.offset = offset;
  const sql = `SELECT ${ARTICLE_COLS} FROM articles a JOIN feeds f ON f.id = a.feed_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY a.published_at DESC, a.id DESC LIMIT @limit OFFSET @offset`;
  const items = db.prepare(sql).all(params);
  const countSql = `SELECT COUNT(*) c FROM articles a JOIN feeds f ON f.id = a.feed_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`;
  const total = db.prepare(countSql).get(params).c;
  return { items, total, hasMore: offset + items.length < total };
}

export async function createApp(dataDir) {
  const db = await getDb(dataDir);
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10mb' }));

  const api = express.Router();
  const wrap = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      console.error('[easyrss] API 错误:', e.message);
      if (!res.headersSent) res.status(400).json({ error: e.message || '请求失败' });
    }
  };

  api.get('/state', (req, res) => {
    const categories = db.prepare('SELECT * FROM categories ORDER BY id').all();
    const feeds = db.prepare('SELECT * FROM feeds ORDER BY id').all();
    const unreadByFeed = new Map(
      db.prepare('SELECT feed_id, COUNT(*) c FROM articles WHERE read_at IS NULL GROUP BY feed_id').all().map((r) => [r.feed_id, r.c])
    );
    const totalByFeed = new Map(
      db.prepare('SELECT feed_id, COUNT(*) c FROM articles GROUP BY feed_id').all().map((r) => [r.feed_id, r.c])
    );
    const feedsOut = feeds.map((f) => ({
      id: f.id, url: f.url, title: f.title, siteUrl: f.site_url, categoryId: f.category_id,
      unread: unreadByFeed.get(f.id) || 0, total: totalByFeed.get(f.id) || 0,
      lastFetchedAt: f.last_fetched_at, error: f.error,
    }));
    const catsOut = categories.map((c) => ({
      id: c.id, name: c.name,
      unread: feedsOut.filter((f) => f.categoryId === c.id).reduce((s, f) => s + f.unread, 0),
    }));
    res.json({
      categories: catsOut,
      feeds: feedsOut,
      starredTotal: db.prepare('SELECT COUNT(*) c FROM articles WHERE starred = 1').get().c,
      unreadTotal: db.prepare('SELECT COUNT(*) c FROM articles WHERE read_at IS NULL').get().c,
      settings: {
        theme: getSetting(db, 'theme', 'system'),
        refreshMinutes: parseInt(getSetting(db, 'refreshMinutes', '30'), 10),
      },
      lastRefreshAt: parseInt(getSetting(db, 'lastRefreshAt', '0'), 10) || 0,
    });
  });

  // ---- 分类 ----
  api.post('/categories', wrap((req, res) => {
    const name = String(req.body.name || '').trim();
    if (!name) throw new Error('分类名称不能为空');
    if (name.length > 50) throw new Error('分类名称过长');
    try {
      const r = db.prepare('INSERT INTO categories (name, created_at) VALUES (?, ?)').run(name, Date.now());
      res.json({ id: r.lastInsertRowid, name });
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) throw new Error('已存在同名分类');
      throw e;
    }
  }));

  api.patch('/categories/:id', wrap((req, res) => {
    const id = Number(req.params.id);
    const name = String(req.body.name || '').trim();
    if (!name) throw new Error('分类名称不能为空');
    const r = db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(name, id);
    if (!r.changes) throw new Error('分类不存在');
    res.json({ ok: true });
  }));

  api.delete('/categories/:id', wrap((req, res) => {
    const id = Number(req.params.id);
    if (id === 1) throw new Error('默认分类不能删除');
    const tx = db.transaction(() => {
      db.prepare('UPDATE feeds SET category_id = 1 WHERE category_id = ?').run(id);
      const r = db.prepare('DELETE FROM categories WHERE id = ?').run(id);
      if (!r.changes) throw new Error('分类不存在');
    });
    tx();
    res.json({ ok: true });
  }));

  // ---- 订阅 ----
  api.post('/feeds', wrap(async (req, res) => {
    res.json(await addFeed(db, req.body));
  }));

  api.patch('/feeds/:id', wrap((req, res) => {
    const id = Number(req.params.id);
    const feed = db.prepare('SELECT * FROM feeds WHERE id = ?').get(id);
    if (!feed) throw new Error('订阅不存在');
    if (req.body.title !== undefined) {
      const t = String(req.body.title).trim();
      if (!t) throw new Error('订阅名称不能为空');
      db.prepare('UPDATE feeds SET title = ?, title_custom = 1 WHERE id = ?').run(t.slice(0, 200), id);
    }
    if (req.body.categoryId !== undefined) {
      const cat = db.prepare('SELECT id FROM categories WHERE id = ?').get(Number(req.body.categoryId));
      if (!cat) throw new Error('目标分类不存在');
      db.prepare('UPDATE feeds SET category_id = ? WHERE id = ?').run(cat.id, id);
    }
    res.json({ ok: true });
  }));

  api.delete('/feeds/:id', wrap((req, res) => {
    const r = db.prepare('DELETE FROM feeds WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) throw new Error('订阅不存在');
    res.json({ ok: true });
  }));

  api.post('/feeds/:id/refresh', wrap(async (req, res) => {
    const feed = db.prepare('SELECT * FROM feeds WHERE id = ?').get(Number(req.params.id));
    if (!feed) throw new Error('订阅不存在');
    const result = await refreshFeed(db, feed);
    res.json(result);
  }));

  api.post('/feeds/mark-all', wrap((req, res) => {
    const { feedId, categoryId, read } = req.body;
    const markRead = read !== false;
    let sql;
    const params = [];
    if (feedId) { sql = 'UPDATE articles SET read_at = ? WHERE feed_id = ?'; params.push(Number(feedId)); }
    else if (categoryId) { sql = 'UPDATE articles SET read_at = ? WHERE feed_id IN (SELECT id FROM feeds WHERE category_id = ?)'; params.push(Number(categoryId)); }
    else throw new Error('缺少 feedId 或 categoryId');
    const value = markRead ? Date.now() : null;
    if (markRead) sql += ' AND read_at IS NULL';
    else sql += ' AND read_at IS NOT NULL';
    const r = db.prepare(sql).run(value, ...params);
    res.json({ changed: r.changes });
  }));

  api.post('/refresh', wrap(async (req, res) => {
    const results = await refreshAll(db);
    res.json({ results, added: results.reduce((s, r) => s + r.added, 0) });
  }));

  // ---- 文章 ----
  api.get('/articles', wrap((req, res) => {
    const q = req.query;
    res.json(listArticles(db, {
      feedId: q.feedId ? Number(q.feedId) : undefined,
      categoryId: q.categoryId ? Number(q.categoryId) : undefined,
      starred: q.starred === '1',
      unread: q.unread === '1',
      q: q.q ? String(q.q).trim() : undefined,
      limit: clampInt(q.limit, 1, 200, 50),
      offset: clampInt(q.offset, 0, 1000000, 0),
    }));
  }));

  api.get('/articles/:id', wrap(async (req, res) => {
    const row = db.prepare(
      `SELECT ${ARTICLE_COLS}, a.content_html AS contentHtml, a.content_fetched AS contentFetched
       FROM articles a JOIN feeds f ON f.id = a.feed_id WHERE a.id = ?`
    ).get(Number(req.params.id));
    if (!row) throw new Error('文章不存在');
    res.json(row);
  }));

  api.post('/articles/:id/read', wrap((req, res) => {
    const id = Number(req.params.id);
    const read = req.body.read !== false;
    const r = db.prepare('UPDATE articles SET read_at = ? WHERE id = ?').run(read ? Date.now() : null, id);
    if (!r.changes) throw new Error('文章不存在');
    res.json({ ok: true });
  }));

  api.post('/articles/:id/star', wrap((req, res) => {
    const id = Number(req.params.id);
    const starred = req.body.starred ? 1 : 0;
    const r = db.prepare('UPDATE articles SET starred = ? WHERE id = ?').run(starred, id);
    if (!r.changes) throw new Error('文章不存在');
    res.json({ ok: true });
  }));

  api.get('/articles/:id/content', wrap(async (req, res) => {
    const row = db.prepare('SELECT * FROM articles WHERE id = ?').get(Number(req.params.id));
    if (!row) throw new Error('文章不存在');
    const force = req.query.force === '1';
    if (row.content_fetched && !force) {
      return res.json({ ok: !!row.content_html, html: row.content_html });
    }
    if (!row.link) return res.json({ ok: false, reason: '该文章没有原文链接' });
    const extracted = await extractArticle(row.link);
    if (extracted.ok) {
      db.prepare('UPDATE articles SET content_html = ?, content_fetched = 1 WHERE id = ?').run(extracted.html, row.id);
      return res.json({ ok: true, html: extracted.html, title: extracted.title });
    }
    db.prepare('UPDATE articles SET content_fetched = 1 WHERE id = ?').run(row.id);
    res.json({ ok: false, reason: extracted.reason, fallback: sanitizeHtml(row.content_html, row.link) });
  }));

  // ---- 首页 / 精选 ----
  api.get('/home', wrap((req, res) => {
    const recent = db.prepare(`SELECT ${ARTICLE_COLS} FROM articles a JOIN feeds f ON f.id = a.feed_id ORDER BY a.published_at DESC, a.id DESC LIMIT 10`).all();
    res.json({ recent, highlights: computeHighlights(db) });
  }));

  // ---- OPML ----
  api.get('/opml/export', (req, res) => {
    const categories = db.prepare('SELECT * FROM categories ORDER BY id').all();
    const feeds = db.prepare('SELECT * FROM feeds ORDER BY id').all();
    const xml = buildOpml(categories, feeds);
    res.setHeader('Content-Type', 'text/x-opml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="easyrss-subscriptions-${new Date().toISOString().slice(0, 10)}.opml"`);
    res.send(xml);
  });

  api.post('/opml/import', wrap(async (req, res) => {
    res.json(await importOpml(db, String(req.body.xml || '')));
  }));

  // ---- 设置 ----
  api.get('/settings', (req, res) => {
    res.json({
      theme: getSetting(db, 'theme', 'system'),
      refreshMinutes: parseInt(getSetting(db, 'refreshMinutes', '30'), 10),
      lastRefreshAt: parseInt(getSetting(db, 'lastRefreshAt', '0'), 10) || 0,
    });
  });

  api.patch('/settings', wrap((req, res) => {
    if (req.body.theme !== undefined) {
      if (!['light', 'dark', 'system'].includes(req.body.theme)) throw new Error('无效的主题');
      setSetting(db, 'theme', req.body.theme);
    }
    if (req.body.refreshMinutes !== undefined) {
      const m = Number(req.body.refreshMinutes);
      if (![0, 5, 15, 30, 60, 120].includes(m)) throw new Error('无效的刷新间隔');
      setSetting(db, 'refreshMinutes', m);
    }
    res.json({ ok: true });
  }));

  app.use('/api', api);

  // 生产模式：托管前端构建产物（SPA 回退）
  app.use(express.static(WEB_DIST));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(WEB_DIST, 'index.html'), (err) => {
      if (err) res.status(503).send('EasyRSS 前端尚未构建，请先运行 npm run build，或使用 npm run dev:web 开发模式。');
    });
  });

  return app;
}