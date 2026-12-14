import React, { useRef, useState } from 'react';
import { api } from '../api.js';
import { Icon } from '../icons.jsx';
import { fullTime } from '../components/ui.jsx';
import { useStore } from '../store.jsx';

const REFRESH_OPTIONS = [
  { v: 0, label: '关闭自动刷新' },
  { v: 5, label: '每 5 分钟' },
  { v: 15, label: '每 15 分钟' },
  { v: 30, label: '每 30 分钟' },
  { v: 60, label: '每 1 小时' },
  { v: 120, label: '每 2 小时' },
];

export default function SettingsPage() {
  const store = useStore();
  const { state } = store;
  const fileRef = useRef(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);

  const onImportFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    setImportResult(null);
    try {
      const xml = await file.text();
      const r = await api.importOpml(xml);
      setImportResult(r);
      store.toast(`导入完成：成功 ${r.imported}，跳过 ${r.skipped}，失败 ${r.failed.length}`, r.failed.length ? 'info' : 'success');
      store.refreshState();
      store.bumpList();
    } catch (err) {
      store.toast(err.message, 'error');
    } finally {
      setImporting(false);
    }
  };

  const setRefresh = async (v) => {
    try {
      await api.settings({ refreshMinutes: v });
      store.toast('刷新间隔已更新', 'success');
      store.refreshState();
    } catch (e) { store.toast(e.message, 'error'); }
  };

  const theme = state ? state.settings.theme : 'system';

  return (
    <div className="settings-page">
      <h1>设置</h1>

      <section className="settings-card">
        <h2><Icon name="rss" size={17} /> 订阅迁移（OPML）</h2>
        <p className="settings-desc">与其他 RSS 阅读器互通：导入 OPML 订阅文件，或将当前全部分类与订阅导出。</p>
        <div className="settings-row">
          <button className="btn btn-primary" disabled={importing} onClick={() => fileRef.current && fileRef.current.click()}>
            <Icon name="upload" size={15} /> {importing ? '正在导入…' : '导入 OPML'}
          </button>
          <a className="btn" href="/api/opml/export" download>
            <Icon name="download" size={15} /> 导出 OPML
          </a>
          <input ref={fileRef} type="file" accept=".opml,.xml,text/xml,application/xml" style={{ display: 'none' }} onChange={onImportFile} />
        </div>
        {importResult && (
          <div className="import-result">
            <div>共 {importResult.total} 个订阅：成功 {importResult.imported}，跳过重复 {importResult.skipped}，失败 {importResult.failed.length}</div>
            {importResult.failed.length > 0 && (
              <ul className="import-failed">
                {importResult.failed.map((f, i) => (
                  <li key={i}><strong>{f.title || f.url}</strong> — {f.reason}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <section className="settings-card">
        <h2><Icon name="sun" size={17} /> 外观</h2>
        <div className="seg theme-seg">
          {[
            { v: 'light', label: '浅色', icon: 'sun' },
            { v: 'dark', label: '深色', icon: 'moon' },
            { v: 'system', label: '跟随系统', icon: 'gear' },
          ].map((t) => (
            <button key={t.v} className={theme === t.v ? 'on' : ''} onClick={() => store.setTheme(t.v)}>
              <Icon name={t.icon} size={14} /> {t.label}
            </button>
          ))}
        </div>
      </section>

      <section className="settings-card">
        <h2><Icon name="refresh" size={17} /> 自动刷新</h2>
        <p className="settings-desc">后台定时抓取所有订阅源的最新内容。</p>
        <select className="select" value={state ? state.settings.refreshMinutes : 30} onChange={(e) => setRefresh(Number(e.target.value))}>
          {REFRESH_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <div className="settings-meta">
          上次刷新：{state && state.lastRefreshAt ? fullTime(state.lastRefreshAt) : '尚未刷新'}
          <button className="btn btn-sm" disabled={store.refreshing} onClick={store.refreshAll}>
            <Icon name="refresh" size={13} /> {store.refreshing ? '刷新中…' : '立即刷新'}
          </button>
        </div>
      </section>

      <section className="settings-card">
        <h2><Icon name="doc" size={17} /> 键盘快捷键</h2>
        <table className="kbd-table">
          <tbody>
            <tr><td><kbd>j</kbd> / <kbd>k</kbd></td><td>下一篇 / 上一篇</td></tr>
            <tr><td><kbd>o</kbd> 或 <kbd>Enter</kbd></td><td>新标签页打开原文</td></tr>
            <tr><td><kbd>s</kbd></td><td>星标 / 取消星标</td></tr>
            <tr><td><kbd>u</kbd></td><td>已读 / 未读切换</td></tr>
            <tr><td><kbd>r</kbd></td><td>刷新全部订阅</td></tr>
            <tr><td><kbd>/</kbd></td><td>聚焦搜索框</td></tr>
            <tr><td><kbd>Esc</kbd></td><td>关闭弹窗 / 退出搜索</td></tr>
          </tbody>
        </table>
      </section>

      <section className="settings-card">
        <h2><Icon name="gear" size={17} /> 关于</h2>
        <p className="settings-desc">
          EasyRSS v1.0.0 — 本地优先的 RSS 阅读器。所有数据保存在本机，不上传任何阅读行为。
          支持命令行服务与 macOS 桌面应用（Apple Silicon / Intel）两种使用方式。
        </p>
      </section>
    </div>
  );
}