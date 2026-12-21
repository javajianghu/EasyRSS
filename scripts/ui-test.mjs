/**
 * EasyRSS 界面集成测试（jsdom + 真实 API 服务 + 真实构建产物）：
 * 覆盖订阅列表分页后点击标题的场景：列表不得重新拉取、滚动位置不得丢失、
 * 已读状态就地更新。
 * 运行：npm run test:ui
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { JSDOM } from 'jsdom';

process.env.EASYRSS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'easyrss-ui-test-'));
const { createApp } = await import('../server/api.js');

let passed = 0, failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

const ARTICLE_COUNT = 60;
const PAGE_SIZE = 50;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, desc, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = fn();
    if (value) return value;
    await wait(25);
  }
  throw new Error(`等待超时：${desc}`);
}

// ---- 本地模拟订阅源 ----
let mockBase = '';
const mockServer = http.createServer((req, res) => {
  if (req.url.startsWith('/feed.xml')) {
    const items = [];
    for (let i = 0; i < ARTICLE_COUNT; i++) {
      items.push(`<item>
        <title>分页文章 ${i + 1}</title>
        <link>${mockBase}/article/${i + 1}</link>
        <guid>paged-${i + 1}</guid>
        <pubDate>${new Date(Date.now() - i * 3600000).toUTCString()}</pubDate>
        <description>第 ${i + 1} 篇文章的摘要。</description>
      </item>`);
    }
    res.writeHead(200, { 'Content-Type': 'application/rss+xml; charset=utf-8' });
    res.end(`<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <title>分页测试源</title><link>${mockBase}</link>
        ${items.join('')}
      </channel></rss>`);
    return;
  }
  if (req.url.startsWith('/article/')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<html><head><title>分页文章</title></head><body><article>
      <h1>分页文章</h1><p>${'这是用于正文提取的正文段落。'.repeat(40)}</p>
    </article></body></html>`);
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
});

// ---- 真实 API 服务 ----
const apiApp = await createApp(process.env.EASYRSS_DATA);
const apiServer = apiApp.listen(0, '127.0.0.1');
await once(apiServer, 'listening');
const apiBase = `http://127.0.0.1:${apiServer.address().port}`;

mockServer.listen(0, '127.0.0.1');
await once(mockServer, 'listening');
mockBase = `http://127.0.0.1:${mockServer.address().port}`;

try {
  console.log('EasyRSS 界面集成测试');

  const addRes = await fetch(`${apiBase}/api/feeds`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: `${mockBase}/feed.xml` }),
  });
  const addBody = await addRes.json();
  if (!addRes.ok) throw new Error('添加订阅失败：' + JSON.stringify(addBody));

  const listRes = await fetch(`${apiBase}/api/articles?limit=200`);
  const listBody = await listRes.json();
  check(`订阅写入 ${ARTICLE_COUNT} 篇文章`, listBody.total === ARTICLE_COUNT, `实际 ${listBody.total}`);

  // ---- 载入真实构建产物 ----
  const distDir = path.resolve('web/dist');
  const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  const bundleName = /src="\/assets\/([^"]+\.js)"/.exec(indexHtml);
  if (!bundleName) throw new Error('未找到构建产物，请先执行 npm run build');
  const bundleCode = fs.readFileSync(path.join(distDir, 'assets', bundleName[1]), 'utf8');

  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: `${apiBase}/`,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const { document } = window;

  const requests = [];
  window.matchMedia = () => ({
    matches: false, media: '', onchange: null,
    addEventListener() {}, removeEventListener() {},
    addListener() {}, removeListener() {}, dispatchEvent() { return false; },
  });
  window.HTMLElement.prototype.scrollIntoView = function () {};
  window.fetch = (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, `${apiBase}/`);
    requests.push(url.pathname);
    return fetch(url, init);
  };

  const script = document.createElement('script');
  script.textContent = bundleCode;
  document.body.appendChild(script);

  const cards = () => Array.from(document.querySelectorAll('.article-card'));
  const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

  await waitFor(() => document.querySelector('.nav-item'), '应用启动');

  const subsNav = Array.from(document.querySelectorAll('.nav-item')).find((b) => b.textContent.includes('订阅列表'));
  click(subsNav);
  await waitFor(() => document.querySelector('.tree-feed-row'), '订阅树加载');
  click(document.querySelector('.tree-feed-row'));
  await waitFor(() => cards().length === PAGE_SIZE, `第一页 ${PAGE_SIZE} 条`);

  const loadMore = document.querySelector('.load-more');
  check('第一页底部出现「加载更多」', !!loadMore);
  click(loadMore);
  await waitFor(() => cards().length === ARTICLE_COUNT, '第二页加载完成');
  check(`列表已加载 ${ARTICLE_COUNT} 条（模拟滚动到第二页）`, cards().length === ARTICLE_COUNT);

  // 模拟浏览器：滚动容器内容塌陷到 0 高度时，滚动位置会被重置为 0
  let scrollTop = 0;
  const observers = [];
  function installScrollProbe(el, initial) {
    scrollTop = initial;
    Object.defineProperty(el, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (v) => { scrollTop = v; },
    });
    const obs = new window.MutationObserver(() => {
      if (el.querySelectorAll('.article-card').length === 0) scrollTop = 0;
    });
    obs.observe(el, { childList: true, subtree: true });
    observers.push(obs);
  }
  installScrollProbe(document.querySelector('.article-list-scroll'), 1200);

  const firstCardBefore = cards()[0];
  const listReqBefore = requests.filter((p) => p === '/api/articles').length;

  const targetCard = cards()[cards().length - 1];
  const targetTitle = targetCard.querySelector('.card-title').textContent;
  click(targetCard.querySelector('.card-title'));
  await waitFor(() => document.querySelector('.reader-article'), '右侧阅读器加载');
  await wait(400);

  const listReqAfter = requests.filter((p) => p === '/api/articles').length;
  check('点击标题后列表未重新拉取', listReqAfter === listReqBefore, `请求数 ${listReqBefore} → ${listReqAfter}`);
  check('点击标题后列表条目数不变', cards().length === ARTICLE_COUNT, `实际 ${cards().length}`);
  check('列表 DOM 未被重建', document.contains(firstCardBefore));
  check('滚动位置保持不变', scrollTop === 1200, `实际 ${scrollTop}`);

  const readCards = cards().filter((c) => c.classList.contains('read'));
  check('被点击的文章就地标记为已读', readCards.length === 1, `已读 ${readCards.length} 篇`);
  check('阅读器显示被点击的文章', document.querySelector('.reader-title').textContent.includes(targetTitle));

  // ---- 星标：列表就地刷新，条目与滚动位置保持 ----
  const starredCard = cards()[0];
  click(starredCard.querySelector('.star-btn'));
  await waitFor(() => starredCard.classList.contains('on') || starredCard.querySelector('.star-btn').classList.contains('on'), '星标状态更新');
  await wait(400);
  check('星标后列表条目数不变', cards().length === ARTICLE_COUNT, `实际 ${cards().length}`);
  check('星标后滚动位置保持不变', scrollTop === 1200, `实际 ${scrollTop}`);

  const starredNav = Array.from(document.querySelectorAll('.nav-item')).find((b) => b.textContent.includes('精选'));
  click(starredNav);
  await waitFor(() => document.querySelector('.article-card'), '精选页加载');
  await wait(200);
  check('精选页显示 1 篇星标文章', cards().length === 1, `实际 ${cards().length}`);

  // ---- 批量标记已读：列表就地刷新，条目与滚动位置保持 ----
  click(subsNav);
  await waitFor(() => cards().length === PAGE_SIZE, '返回订阅列表');
  click(document.querySelector('.load-more'));
  await waitFor(() => cards().length === ARTICLE_COUNT, '重新加载第二页');
  await wait(200);
  installScrollProbe(document.querySelector('.article-list-scroll'), 1200);
  const markAllBtn = Array.from(document.querySelectorAll('.list-header-actions .icon-btn'))
    .find((b) => b.getAttribute('title') === '全部标为已读');
  click(markAllBtn);
  await waitFor(() => cards().filter((c) => c.classList.contains('read')).length === ARTICLE_COUNT, '批量标记完成');
  await wait(200);
  check('批量标记后列表条目数不变', cards().length === ARTICLE_COUNT, `实际 ${cards().length}`);
  check('批量标记后滚动位置保持不变', scrollTop === 1200, `实际 ${scrollTop}`);

  observers.forEach((o) => o.disconnect());
  dom.window.close();
} finally {
  apiServer.close();
  mockServer.close();
}

console.log(`\n通过 ${passed} 项，失败 ${failed} 项`);
if (failed > 0) process.exit(1);
