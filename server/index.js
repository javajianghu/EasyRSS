#!/usr/bin/env node
import { Command } from 'commander';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { getDb, defaultDataDir, DEFAULT_PORT } from './db.js';
import { createApp } from './api.js';
import { startScheduler, refreshFeed, refreshAll } from './fetcher.js';
import { addFeed, importOpml } from './manage.js';
import { buildOpml } from './opml.js';

const program = new Command();
program.name('easyrss').description('EasyRSS — 本地优先的 RSS 阅读器').version('1.0.0');

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
  } catch {
    /* 打开失败不影响服务 */
  }
}

program
  .command('serve', { isDefault: true })
  .description('启动本地服务并在浏览器中打开')
  .option('-p, --port <port>', '监听端口', String(DEFAULT_PORT))
  .option('--data-dir <dir>', '数据目录（默认 ~/.easyrss）')
  .option('--no-open', '不自动打开浏览器')
  .action(async (opts) => {
    const port = parseInt(opts.port, 10) || DEFAULT_PORT;
    const dataDir = opts.dataDir || defaultDataDir();
    const app = await createApp(dataDir);
    const server = app.listen(port, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${port}`;
      console.log(`EasyRSS 已启动：${url}`);
      console.log(`数据目录：${dataDir}`);
      console.log('按 Ctrl+C 停止服务');
      if (opts.open) openBrowser(url);
    });
    server.on('error', (e) => {
      if (e.code === 'EADDRINUSE') {
        console.error(`端口 ${port} 已被占用，请用 --port 指定其他端口`);
        process.exit(1);
      }
      throw e;
    });
    startScheduler(await getDb(dataDir));
  });

program
  .command('add <url>')
  .description('添加订阅（可粘贴网站地址，自动发现订阅源）')
  .option('-c, --category <name>', '分类名称（不存在则创建）')
  .option('-t, --title <title>', '自定义订阅名称')
  .option('--data-dir <dir>', '数据目录')
  .action(async (url, opts) => {
    const db = await getDb(opts.dataDir || defaultDataDir());
    let categoryId;
    if (opts.category) {
      const existing = db.prepare('SELECT id FROM categories WHERE name = ?').get(opts.category);
      categoryId = existing ? existing.id : db.prepare('INSERT INTO categories (name, created_at) VALUES (?, ?)').run(opts.category, Date.now()).lastInsertRowid;
    }
    const { feed, added } = await addFeed(db, { url, categoryId, title: opts.title });
    console.log(`已添加订阅「${feed.title}」，获取到 ${added} 篇文章`);
  });

program
  .command('list')
  .description('列出所有分类与订阅')
  .option('--data-dir <dir>', '数据目录')
  .action(async (opts) => {
    const db = await getDb(opts.dataDir || defaultDataDir());
    const cats = db.prepare('SELECT * FROM categories ORDER BY id').all();
    const feeds = db.prepare('SELECT * FROM feeds ORDER BY id').all();
    const unread = new Map(db.prepare('SELECT feed_id, COUNT(*) c FROM articles WHERE read_at IS NULL GROUP BY feed_id').all().map((r) => [r.feed_id, r.c]));
    for (const c of cats) {
      const list = feeds.filter((f) => f.category_id === c.id);
      console.log(`\n[${c.name}]`);
      if (!list.length) console.log('  （空）');
      for (const f of list) console.log(`  #${f.id} ${f.title}  未读 ${unread.get(f.id) || 0}  ${f.url}`);
    }
  });

program
  .command('refresh')
  .description('立即刷新订阅')
  .option('--id <feedId>', '只刷新指定订阅')
  .option('--data-dir <dir>', '数据目录')
  .action(async (opts) => {
    const db = await getDb(opts.dataDir || defaultDataDir());
    if (opts.id) {
      const feed = db.prepare('SELECT * FROM feeds WHERE id = ?').get(Number(opts.id));
      if (!feed) { console.error('订阅不存在'); process.exit(1); }
      const r = await refreshFeed(db, feed);
      console.log(r.error ? `刷新失败：${r.error}` : `「${feed.title}」新增 ${r.added} 篇`);
    } else {
      const results = await refreshAll(db);
      const added = results.reduce((s, r) => s + r.added, 0);
      const errors = results.filter((r) => r.error);
      console.log(`刷新完成：新增 ${added} 篇，失败 ${errors.length} 个源`);
      for (const e of errors) console.log(`  失败 #${e.feedId}: ${e.error}`);
    }
  });

program
  .command('import <file>')
  .description('导入 OPML 订阅文件')
  .option('--data-dir <dir>', '数据目录')
  .action(async (file, opts) => {
    const db = await getDb(opts.dataDir || defaultDataDir());
    const xml = fs.readFileSync(path.resolve(file), 'utf8');
    const r = await importOpml(db, xml);
    console.log(`导入完成：成功 ${r.imported}，跳过重复 ${r.skipped}，失败 ${r.failed.length}`);
    for (const f of r.failed) console.log(`  失败：${f.title || f.url} — ${f.reason}`);
  });

program
  .command('export [file]')
  .description('导出订阅为 OPML（缺省输出到终端）')
  .option('--data-dir <dir>', '数据目录')
  .action(async (file, opts) => {
    const db = await getDb(opts.dataDir || defaultDataDir());
    const xml = buildOpml(
      db.prepare('SELECT * FROM categories ORDER BY id').all(),
      db.prepare('SELECT * FROM feeds ORDER BY id').all()
    );
    if (file) {
      fs.writeFileSync(path.resolve(file), xml, 'utf8');
      console.log(`已导出到 ${path.resolve(file)}`);
    } else {
      process.stdout.write(xml + '\n');
    }
  });

program.parseAsync(process.argv).catch((e) => {
  console.error('错误：' + (e.message || e));
  process.exit(1);
});