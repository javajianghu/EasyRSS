# EasyRSS

本地优先的 RSS 阅读器，两种运行形态共用一套代码：

- **命令行服务**：`npm start`，浏览器访问 http://127.0.0.1:3900
- **macOS 桌面应用**：DMG 安装后双击即用，内嵌服务与窗口

订阅、文章、已读与星标状态全部保存在本机 SQLite 文件，不经过任何远程服务。

![EasyRSS 首页：左栏分类、中栏文章列表、右栏正文阅读](docs/images/home.jpg)

## 功能

- **首页**：最近 10 条订阅 + 「昨日值得关注」（按星标来源、阅读习惯、稀有更新、内容完整度加权评分，阈值 4 分）
- **订阅列表**：左栏分类与订阅树，每项显示未读数；点分类列出该分类全部文章，点订阅列出该源消息，最新在上
- **精选**：所有星标文章
- **三栏阅读**：左分类、中列表、右正文。单击在右侧阅读，双击在新标签页打开原文
- **正文提取**：Readability 提取正文并缓存，失败时回退到订阅源内容并提供重试；可切换内嵌原始网页
- **右键菜单**：分类（添加订阅/重命名/全部已读/全部未读/删除）、订阅（编辑/刷新/全部已读/删除）、文章（阅读/打开原文/星标/已读）
- **设置**：OPML 导入导出、浅色/深色/跟随系统、自动刷新间隔（关闭 / 5 / 15 / 30 / 60 / 120 分钟）、快捷键说明

## 界面预览

### 订阅列表：分类树与未读计数

![EasyRSS 订阅列表](docs/images/subscriptions.jpg)

### 设置：OPML 迁移、外观、自动刷新与快捷键

![EasyRSS 设置](docs/images/settings.jpg)

## 快速开始

```bash
npm install          # 依赖安装；Electron 首次会下载运行时
npm run build        # 构建前端到 web/dist
npm start            # 启动服务，默认 http://127.0.0.1:3900
```

开发模式（前后端热重载，两个终端）：

```bash
npm run dev          # 后端 node --watch，端口 3900
npm run dev:web      # Vite 5173，/api 代理到 3900
```

## 命令行

```bash
node server/index.js serve [--port 3900] [--data-dir DIR] [--no-open]
node server/index.js add https://example.com/feed --category 科技 [--title 自定义名称]
node server/index.js list
node server/index.js refresh [--id 3]
node server/index.js import subs.opml
node server/index.js export [subs.opml]
```

`add` 既接受订阅源地址，也接受网站地址：识别不到订阅源时读取页面里的 `<link rel="alternate">`，再退回常见路径（`/feed`、`/rss.xml`、`/atom.xml` 等）探测。

## 快捷键

| 键 | 作用 |
| --- | --- |
| `j` / `k` | 下一篇 / 上一篇 |
| `o` 或 `Enter` | 新标签页打开原文 |
| `s` | 星标 / 取消星标 |
| `u` | 已读 / 未读切换 |
| `r` | 刷新全部订阅 |
| `/` | 聚焦搜索框 |
| `Esc` | 关闭弹窗 / 退出搜索 |

## 数据位置

| 形态 | 路径 |
| --- | --- |
| 命令行 | `~/.easyrss/easyrss.db` |
| 桌面应用 | `~/Library/Application Support/EasyRSS/data/easyrss.db` |

`EASYRSS_DATA` 可覆盖命令行数据目录（`--data-dir` 等价）。两种形态默认各自独立，互不干扰；需要迁移订阅时用设置页（或 CLI 的 `export`/`import`）走 OPML；文章与已读/星标记录不在 OPML 覆盖范围内。

数据库用 sql.js（WASM）读写，内存中操作、800ms 防抖落盘（写临时文件后原子替换），进程退出前强制保存。选择它是因为 better-sqlite3 在 Node 26 上没有预编译包、node-gyp 编译需要本机 C++ 工具链，而 sql.js 零编译即可在任何 Node / Electron 版本运行。

## 测试

```bash
npm test        # 后端集成测试
npm run test:ui # 界面集成测试（先执行 npm run build）
```

`scripts/smoke-test.mjs` 是完全离线的集成测试：本地起模拟站点（RSS 2.0、Atom、网站自动发现、原文页），再起真实 API，覆盖订阅增删改、去重、已读/星标、正文提取与净化、分类操作、搜索、OPML 导入导出、刷新与级联删除、设置读写，共 41 条断言。

`scripts/ui-test.mjs` 在 jsdom 中加载真实构建产物 `web/dist`，配合本地模拟订阅源与真实 API 服务，驱动界面完成「订阅列表 → 加载第二页 → 点击标题 → 星标 → 批量标记」流程，断言列表不重新拉取、DOM 不重建、滚动位置不变、已读与星标状态就地更新，共 14 条断言。

## 打包 macOS 应用

```bash
npm run icon                 # 生成 build/icon.icns（需要 python3、sips、iconutil）
npm run dist                 # 构建前端 + 图标 + 双架构 DMG
```

产物在 `release/`：`EasyRSS-1.0.1-arm64.dmg`（Apple Silicon）与 `EasyRSS-1.0.1-x64.dmg`（Intel）。构建时通过 `ELECTRON_MIRROR` 使用国内镜像下载 Electron 发行包。

只构建本机架构的 .app 目录（调试用）：`npm run dist:dir`。

签名：没有 Apple 开发者证书，`package.json` 里 `mac.identity = null`，打包后由 `scripts/adhoc-sign.js` 做 ad-hoc 签名。本机运行的 arm64 版本可直接打开；把 x64 版本拷到 Intel 机器或经网络传输（`com.apple.quarantine`）后，首次打开需要右键 →「打开」，或执行 `xattr -dr com.apple.quarantine /Applications/EasyRSS.app`。

## 项目结构

```
server/
  db.js         sql.js 封装（prepare/run/get/all、transaction、防抖落盘）
  rss.js        订阅抓取、feed:// 规范化、网站自动发现
  content.js    Readability 正文提取 + HTML 净化
  fetcher.js    入库、去重、单源 500 条上限、定时调度
  highlights.js 「昨日值得关注」评分
  opml.js       OPML 2.0 解析与生成
  manage.js     addFeed / importOpml（API 与 CLI 共用）
  api.js        Express 路由与前端托管
  index.js      CLI 入口
electron/main.js  桌面壳：内嵌服务、单实例、外链走系统浏览器
web/src/          React 前端（App / store / 三栏页面 / 组件）
scripts/          集成测试、图标生成、ad-hoc 签名
```

技术栈：Node.js 26 · Express 4 · React 18 · Vite 5 · sql.js · jsdom + @mozilla/readability · rss-parser · Electron 33 · electron-builder。

## 已知限制

- 内嵌原始网页依赖网站是否允许被 iframe 加载；`X-Frame-Options` / `CSP frame-ancestors` 拒绝时页面空白，界面提供「打开原文」兜底（跨域无法自动探测拒绝）。
- 定时刷新只在进程运行期间生效：关闭桌面应用或命令行服务后不再抓取。
- OPML 导入是串行逐源抓取，文件很大时耗时较长。
- 桌面应用与命令行服务同时在跑时会争用 3900 端口，桌面版会向后自动寻找空闲端口，CLI 需要 `--port` 指定其它端口。
