import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Icon } from './icons.jsx';
import { ContextMenu } from './components/ui.jsx';
import Modals from './components/Modals.jsx';
import { ArticleCard, useArticleList } from './components/ArticleList.jsx';
import ReaderPane from './components/ReaderPane.jsx';
import HomePage from './pages/HomePage.jsx';
import SubscriptionsPage from './pages/SubscriptionsPage.jsx';
import StarredPage from './pages/StarredPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import { useStore, articleCache } from './store.jsx';

const NAV = [
  { key: 'home', label: '首页', icon: 'home' },
  { key: 'subs', label: '订阅列表', icon: 'list' },
  { key: 'starred', label: '精选', icon: 'star' },
  { key: 'settings', label: '设置', icon: 'gear' },
];

function SearchResults({ q, activeId, onOpen, onOpenExternal, onExit }) {
  const fetcher = useCallback((offset, limit = 50) => api.articles({ q, limit, offset }), [q]);
  const list = useArticleList({ queryKey: 'search:' + q, fetcher, activeId, onOpen, onOpenExternal });
  return (
    <>
      <div className="search-middle">
        <div className="list-header">
          <div className="list-header-text">
            <h2>搜索「{q}」</h2>
            <span className="list-header-sub">{list.total} 条结果</span>
          </div>
          <button className="btn btn-sm" onClick={onExit}><Icon name="x" size={13} /> 退出搜索</button>
        </div>
        <div className="article-list-scroll">
          {list.items.map((a) => (
            <ArticleCard key={a.id} a={a} active={activeId === a.id} onOpen={onOpen} onOpenExternal={onOpenExternal} onContext={list.onContext} />
          ))}
          {!list.loading && list.items.length === 0 && <div className="hl-empty">没有找到匹配的文章</div>}
          {list.hasMore && <button className="load-more" onClick={list.loadMore}>加载更多</button>}
        </div>
      </div>
      <ReaderPane articleId={activeId} />
    </>
  );
}

function Shell() {
  const store = useStore();
  const { state, page, setPage, menu, setMenu, toasts, resolvedTheme } = store;
  const [activeId, setActiveId] = useState(null);
  const [searchInput, setSearchInput] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const searchRef = useRef(null);
  const activeIdRef = useRef(null);
  activeIdRef.current = activeId;

  const openArticle = useCallback((id) => setActiveId(id), []);
  const openExternal = useCallback((a) => {
    if (a.link) window.open(a.link, '_blank', 'noopener');
  }, []);

  useEffect(() => {
    store._setOpenArticle(openArticle);
  }, [store, openArticle]);

  // 快捷键
  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) {
        if (e.key === 'Escape') e.target.blur();
        return;
      }
      if (store.modal) return;
      const move = (dir) => {
        const cards = Array.from(document.querySelectorAll('[data-article-id]'));
        if (!cards.length) return;
        const idx = cards.findIndex((c) => Number(c.dataset.articleId) === activeIdRef.current);
        const next = cards[Math.max(0, Math.min(cards.length - 1, idx + dir))] || cards[0];
        const id = Number(next.dataset.articleId);
        setActiveId(id);
        next.scrollIntoView({ block: 'nearest' });
      };
      switch (e.key) {
        case 'j': move(1); break;
        case 'k': move(-1); break;
        case 'o':
        case 'Enter': {
          const a = articleCache.get(activeIdRef.current);
          if (a && a.link) window.open(a.link, '_blank', 'noopener');
          break;
        }
        case 's': {
          const a = articleCache.get(activeIdRef.current);
          if (a) store.toggleStar(a.id, !a.starred);
          break;
        }
        case 'u': {
          const a = articleCache.get(activeIdRef.current);
          if (a) store.markRead(a.id, !a.readAt);
          break;
        }
        case 'r': store.refreshAll(); break;
        case '/': e.preventDefault(); searchRef.current && searchRef.current.focus(); break;
        case 'Escape': setSearchQ(''); break;
        default: break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store]);

  const submitSearch = (e) => {
    e.preventDefault();
    const q = searchInput.trim();
    setSearchQ(q);
    if (q && page === 'settings') setPage('home');
  };

  const cycleTheme = () => {
    const order = ['light', 'dark', 'system'];
    const next = order[(order.indexOf(store.theme) + 1) % order.length];
    store.setTheme(next);
    store.toast(next === 'light' ? '已切换到浅色模式' : next === 'dark' ? '已切换到深色模式' : '已设置为跟随系统', 'info');
  };

  const searching = !!searchQ;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand" onClick={() => { setPage('home'); setSearchQ(''); }}>
          <span className="brand-mark"><Icon name="rss" size={18} /></span>
          <span className="brand-name">EasyRSS</span>
        </div>
        <nav className="nav">
          {NAV.map((n) => (
            <button
              key={n.key}
              className={'nav-item' + (page === n.key && !searching ? ' on' : '')}
              onClick={() => { setPage(n.key); setSearchQ(''); }}
            >
              <Icon name={n.icon} size={16} />
              <span>{n.label}</span>
              {n.key === 'starred' && state && state.starredTotal > 0 && <span className="nav-count">{state.starredTotal}</span>}
            </button>
          ))}
        </nav>
        <form className="search-box" onSubmit={submitSearch}>
          <Icon name="search" size={15} />
          <input
            ref={searchRef}
            placeholder="搜索文章…（按 / 聚焦）"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          {searchInput && (
            <button type="button" className="icon-btn" onClick={() => { setSearchInput(''); setSearchQ(''); }}>
              <Icon name="x" size={13} />
            </button>
          )}
        </form>
        <div className="topbar-actions">
          <button className="icon-btn" title={resolvedTheme === 'dark' ? '切换浅色' : '切换深色'} onClick={cycleTheme}>
            <Icon name={resolvedTheme === 'dark' ? 'sun' : 'moon'} size={17} />
          </button>
          <button className="icon-btn" title="刷新全部订阅 (r)" disabled={store.refreshing} onClick={store.refreshAll}>
            <Icon name="refresh" size={17} className={store.refreshing ? 'spin' : ''} />
          </button>
          <button className="btn btn-primary btn-sm" onClick={() => store.openAddFeed(null)}>
            <Icon name="plus" size={14} /> 添加订阅
          </button>
        </div>
      </header>

      <main className={'layout' + (page === 'settings' && !searching ? ' layout-settings' : '')}>
        {searching ? (
          <SearchResults q={searchQ} activeId={activeId} onOpen={openArticle} onOpenExternal={openExternal} onExit={() => { setSearchQ(''); setSearchInput(''); }} />
        ) : page === 'home' ? (
          <HomePage activeId={activeId} onOpen={openArticle} onOpenExternal={openExternal} />
        ) : page === 'subs' ? (
          <SubscriptionsPage activeId={activeId} onOpen={openArticle} onOpenExternal={openExternal} />
        ) : page === 'starred' ? (
          <StarredPage activeId={activeId} onOpen={openArticle} onOpenExternal={openExternal} />
        ) : (
          <SettingsPage />
        )}
      </main>

      {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
      <Modals />
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={'toast toast-' + t.type}>{t.msg}</div>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  return <Shell />;
}
