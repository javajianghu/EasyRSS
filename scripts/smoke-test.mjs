/**
 * EasyRSS 离线集成测试：
 * 启动本地模拟源（RSS / Atom / 网站发现 / 原文页），再启动 EasyRSS API，
 * 覆盖添加订阅、已读/星标、分类、OPML、搜索、正文提取、昨日推荐等。
 * 运行：npm test
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.EASYRSS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'easyrss-test-'));
const { createApp } = await import('../server/api.js');

let passed = 0, failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

const DAY = 86400000;
const now = Date.now();
const yesterdayNoon = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 1); return d.getTime() + 12 * 3600000; })();

const LONG_TEXT = '这是一段足够长的正文内容，用于通过阅读器的最小长度阈值。'.repeat(40);

function rssXml(siteBase) {
  const items = [];
  for (let i = 0; i < 12; i++) {
    const pub = new Date(now - i * 3600000).toUTCString();
    items.push(`
      <item>
        <title>今日文章 ${i + 1}</title>
        <link>${siteBase}/article/${i + 1}</link>
        <guid>today-${i + 1}</guid>
        <pubDate>${pub}</pubDate>
        <description>今日文章 ${i + 1} 的摘要内容。</description>
      </item>`);
  }
  for (let i = 0; i < 3; i++) {
    const pub = new Date(yesterdayNoon + i * 3600000).toUTCString();
    items.push(`
      <item>
        <title>昨日深度 ${i + 1}</title>
        <link>${siteBase}/yesterday/${i + 1}</link>
        <guid>yesterday-${i + 1}</guid>
        <pubDate>${pub}</pubDate>
        <content:encoded><![CDATA[<p>${LONG_TEXT}</p><img src="/img/pic.png">]]></content:encoded>
      </item>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
    <channel>
      <title>测试科技源</title>
      <link>${siteBase}</link>
      <description>测试用订阅源</description>
      ${items.join('')}
    </channel>
  </rss>`;
}

function atomXml(siteBase) {
  const entries = [];
  for (let i = 0; i < 2; i++) {
    entries.push(`
      <entry>
        <title>Atom 文章 ${i + 1}</title>
        <link href="${siteBase}/atom/${i + 1}"/>
        <id>atom-${i + 1}</id>
        <updated>${new Date(now - i * 7200000).toISOString()}</updated>
        <summary>Atom 摘要 ${i + 1}</summary>
      </entry>`);
  }
  return `<?xml version="1.0" encoding="utf-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <title>测试 Atom 源</title>
    <id>urn:test:atom</id>
    <updated>${new Date(now).toISOString()}</updated>
    ${entries.join('')}
  </feed>`;
}

function feed3Xml(siteBase) {
  const items = [];
  for (let i = 0; i < 2; i++) {
    items.push(`
      <item>
        <title>导入文章 ${i + 1}</title>
        <link>${siteBase}/article/import-${i + 1}</link>
        <guid>import-${i + 1}</guid>
        <pubDate>${new Date(now - (i + 5) * 3600000).toUTCString()}</pubDate>
        <description>导入文章的摘要。</description>
      </item>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0">
    <channel>
      <title>导入源</title>
      <link>${siteBase}</link>
      <description>OPML 导入用订阅源</description>
      ${items.join('')}
    </channel>
  </rss>`;
}

// ---- 模拟站点 ----
const mock = http.createServer((req, res) => {
  const base = `http://127.0.0.1:${mock.address().port}`;
  const send = (type, body) => { res.writeHead(200, { 'Content-Type': type }); res.end(body); };
  if (req.url === '/feed.xml') return send('application/rss+xml', rssXml(base));
  if (req.url === '/atom.xml') return send('application/atom+xml', atomXml(base));
  if (req.url === '/feed3.xml') return send('application/rss+xml', feed3Xml(base));
  if (req.url === '/blog') {
    return send('text/html', `<html><head><title>测试博客</title>
      <link rel="alternate" type="application/rss+xml" href="/feed.xml"></head>
      <body><h1>博客首页</h1></body></html>`);
  }
  if (req.url.startsWith('/article/') || req.url.startsWith('/yesterday/') || req.url.startsWith('/atom/')) {
    return send('text/html', `<html><head><title>原文页面</title></head>
      <body><nav>导航栏</nav><article><h1>原文标题</h1><p>${LONG_TEXT}</p><p>${LONG_TEXT}</p></article>
      <footer>页脚</footer></body></html>`);
  }
  res.writeHead(404); res.end('not found');
});
await new Promise((r) => mock.listen(0, '127.0.0.1', r));
const MOCK = `http://127.0.0.1:${mock.address().port}`;

// ---- EasyRSS 服务 ----
const app = await createApp(process.env.EASYRSS_DATA);
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

async function api(method, p, body) {
  const res = await fetch(BASE + '/api' + p, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

console.log('\n== 基础状态 ==');
let r = await api('GET', '/state');
check('初始状态可用', r.status === 200 && r.data.categories.length === 1 && r.data.categories[0].name === '默认分类');

console.log('\n== 添加订阅 ==');
r = await api('POST', '/feeds', { url: MOCK + '/feed.xml' });
check('添加 RSS 订阅', r.status === 200 && r.data.added === 15, JSON.stringify(r.data).slice(0, 200));
const feedId = r.data.feed && r.data.feed.id;
r = await api('POST', '/feeds', { url: MOCK + '/feed.xml' });
check('重复订阅被拒绝', r.status === 400);
r = await api('POST', '/feeds', { url: MOCK + '/blog' });
// 博客主页的 <link rel=alternate> 指向已添加的 feed.xml，应触发同源去重
check('网站自动发现 + 同源去重', r.status === 400 && /已存在/.test(r.data.error || ''), JSON.stringify(r.data).slice(0, 200));
r = await api('POST', '/feeds', { url: MOCK + '/atom.xml' });
check('添加 Atom 订阅', r.status === 200 && r.data.added === 2, JSON.stringify(r.data).slice(0, 200));

console.log('\n== 文章列表与首页 ==');
r = await api('GET', '/articles?limit=200');
check('文章总数 17', r.data.total === 17, `total=${r.data.total}`);
const sorted = r.data.items.every((a, i, arr) => i === 0 || arr[i - 1].publishedAt >= a.publishedAt);
check('按时间倒序（最新在上）', sorted);
const first = r.data.items[0];
r = await api('GET', '/home');
check('首页最近 10 条', r.data.recent.length === 10);
check('昨日推荐非空（稀有更新+长文）', r.data.highlights.length >= 1, JSON.stringify(r.data.highlights).slice(0, 150));

console.log('\n== 已读 / 星标 ==');
r = await api('GET', `/articles/${first.id}`);
check('文章详情含订阅源内容', r.status === 200 && r.data.title === first.title);
r = await api('POST', `/articles/${first.id}/read`, { read: true });
check('标记已读', r.status === 200);
r = await api('GET', '/state');
check('未读总数减一', r.data.unreadTotal === 16, `unread=${r.data.unreadTotal}`);
r = await api('POST', `/articles/${first.id}/read`, { read: false });
check('标记未读恢复', r.status === 200);
r = await api('POST', `/articles/${first.id}/star`, { starred: true });
check('设为星标', r.status === 200);
r = await api('GET', '/articles?starred=1');
check('精选列表包含该文章', r.data.total === 1 && r.data.items[0].id === first.id);
r = await api('GET', '/state');
check('精选计数为 1', r.data.starredTotal === 1);

console.log('\n== 正文提取 ==');
r = await api('GET', `/articles/${first.id}/content`);
check('抓取原文正文成功', r.status === 200 && r.data.ok === true && r.data.html.includes('足够长的正文'), JSON.stringify(r.data).slice(0, 150));
check('正文已净化（无脚本/导航）', !/<script|<nav/i.test(r.data.html || ''));

console.log('\n== 分类操作 ==');
r = await api('POST', '/categories', { name: '科技' });
check('新建分类', r.status === 200);
const catId = r.data.id;
r = await api('PATCH', `/feeds/${feedId}`, { categoryId: catId, title: '我的科技源' });
check('移动订阅并改名', r.status === 200);
r = await api('GET', '/state');
const movedFeed = r.data.feeds.find((f) => f.id === feedId);
check('订阅已归入新分类且名称生效', movedFeed.categoryId === catId && movedFeed.title === '我的科技源');
r = await api('GET', `/articles?categoryId=${catId}&limit=200`);
check('按分类查询文章', r.data.total === 15);
r = await api('POST', '/feeds/mark-all', { feedId, read: true });
check('全部已读', r.data.changed === 15);
r = await api('GET', '/state');
check('该订阅未读清零', r.data.feeds.find((f) => f.id === feedId).unread === 0);
r = await api('POST', '/feeds/mark-all', { feedId, read: false });
check('全部未读', r.data.changed === 15);
r = await api('PATCH', `/categories/${catId}`, { name: '科技数码' });
check('重命名分类', r.status === 200);
r = await api('DELETE', `/categories/${catId}`);
check('删除分类（订阅回默认）', r.status === 200);
r = await api('GET', '/state');
check('订阅回到默认分类', r.data.feeds.find((f) => f.id === feedId).categoryId === 1);
r = await api('DELETE', '/categories/1');
check('默认分类不可删除', r.status === 400);

console.log('\n== 搜索 ==');
r = await api('GET', '/articles?q=' + encodeURIComponent('昨日深度'));
check('标题搜索命中 3 条', r.data.total === 3, `total=${r.data.total}`);

console.log('\n== OPML ==');
r = await api('GET', '/opml/export');
const opmlText = typeof r.data === 'string' ? r.data : JSON.stringify(r.data);
check('导出包含订阅', opmlText.includes('feed.xml') && opmlText.includes('opml'));
const importXml = `<?xml version="1.0"?><opml version="2.0"><head><title>t</title></head><body>
  <outline text="导入分组"><outline type="rss" text="导入源" xmlUrl="${MOCK}/feed3.xml"/></outline>
  <outline type="rss" text="重复源" xmlUrl="${MOCK}/feed.xml"/>
</body></opml>`;
r = await api('POST', '/opml/import', { xml: importXml });
check('导入：新增未订阅源、跳过重复', r.status === 200 && r.data.imported === 1 && r.data.skipped === 1, JSON.stringify(r.data).slice(0, 200));
r = await api('GET', '/state');
check('导入自动建分类', r.data.categories.some((c) => c.name === '导入分组'));
const importedFeed = r.data.feeds.find((f) => f.url.endsWith('/feed3.xml'));
check('导入源归入新分类', !!importedFeed && importedFeed.categoryId !== 1);
r = await api('DELETE', `/feeds/${importedFeed.id}`);
check('清理导入源', r.status === 200);

console.log('\n== 刷新与删除 ==');
r = await api('POST', `/feeds/${feedId}/refresh`);
check('单源刷新无新增（去重）', r.status === 200 && r.data.added === 0);
r = await api('POST', '/refresh');
check('全量刷新可用', r.status === 200 && Array.isArray(r.data.results));
const atomFeed = (await api('GET', '/state')).data.feeds.find((f) => f.url.endsWith('/atom.xml'));
r = await api('DELETE', `/feeds/${atomFeed.id}`);
check('删除订阅', r.status === 200);
r = await api('GET', '/articles?limit=200');
check('删除后文章级联清理', r.data.total === 15, `total=${r.data.total}`);

console.log('\n== 设置 ==');
r = await api('PATCH', '/settings', { theme: 'dark', refreshMinutes: 15 });
check('更新设置', r.status === 200);
r = await api('GET', '/settings');
check('设置读回一致', r.data.theme === 'dark' && r.data.refreshMinutes === 15);

// ---- 收尾 ----
server.close();
mock.close();
const { getDb } = await import('../server/db.js');
(await getDb()).close();
console.log(`\n结果：${passed} 通过，${failed} 失败`);
process.exit(failed ? 1 : 0);