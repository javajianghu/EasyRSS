import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

// 轻量文章元数据缓存（供未读计数乐观更新使用）
export const articleCache = new Map();

const Ctx = createContext(null);
export const useStore = () => useContext(Ctx);

export function StoreProvider({ children }) {
  const [state, setState] = useState(null);
  const [page, setPage] = useState('home');
  const [selection, setSelection] = useState(null); // {type:'category'|'feed', id}
  const [toasts, setToasts] = useState([]);
  const [menu, setMenu] = useState(null);
  const [modal, setModal] = useState(null);
  const [addFeedSeed, setAddFeedSeed] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [listVersion, setListVersion] = useState(0);
  const [articleVersion, setArticleVersion] = useState(0);
  const [theme, setThemeState] = useState('system');
  const [resolvedTheme, setResolvedTheme] = useState('light');
  const openArticleFnRef = useRef(null);
  const toastId = useRef(0);

  const bumpList = useCallback(() => setListVersion((v) => v + 1), []);
  const bumpArticle = useCallback(() => setArticleVersion((v) => v + 1), []);

  const refreshState = useCallback(async () => {
    try {
      const s = await api.state();
      setState(s);
      setThemeState(s.settings.theme);
    } catch (e) {
      console.error('加载状态失败', e);
    }
  }, []);

  useEffect(() => { refreshState(); }, [refreshState]);

  // 主题应用
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const t = theme === 'system' ? (mq.matches ? 'dark' : 'light') : theme;
      setResolvedTheme(t);
      document.documentElement.dataset.theme = t;
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  const toast = useCallback((msg, type = 'info') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, msg, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  const openMenu = useCallback((e, items) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, items });
  }, []);

  const openAddFeed = useCallback((categoryId) => {
    setAddFeedSeed({ categoryId: categoryId || null, ts: Date.now() });
  }, []);

  const setTheme = useCallback(async (t) => {
    setThemeState(t);
    try {
      await api.settings({ theme: t });
      refreshState();
    } catch (e) { toast(e.message, 'error'); }
  }, [refreshState, toast]);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    try {
      const r = await api.refreshAll();
      const errs = (r.results || []).filter((x) => x.error);
      toast(`刷新完成，新增 ${r.added} 篇文章` + (errs.length ? `，${errs.length} 个源失败` : ''), errs.length ? 'info' : 'success');
      await refreshState();
      bumpList();
      bumpArticle();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setRefreshing(false);
    }
  }, [refreshState, toast, bumpList, bumpArticle]);

  const markRead = useCallback(async (articleId, read) => {
    try {
      await api.setRead(articleId, read);
      const cached = articleCache.get(articleId);
      if (cached) cached.readAt = read ? Date.now() : null;
      setState((s) => {
        if (!s) return s;
        const art = articleCache.get(articleId);
        const feedId = art ? art.feedId : null;
        const delta = read ? -1 : 1;
        const feeds = s.feeds.map((f) => (f.id === feedId ? { ...f, unread: Math.max(0, f.unread + delta) } : f));
        const categories = s.categories.map((c) => {
          const feed = feeds.find((f) => f.id === feedId);
          return feed && feed.categoryId === c.id ? { ...c, unread: Math.max(0, c.unread + delta) } : c;
        });
        return { ...s, feeds, categories, unreadTotal: Math.max(0, s.unreadTotal + delta) };
      });
    } catch (e) { toast(e.message, 'error'); }
  }, [toast]);

  const toggleStar = useCallback(async (articleId, starred) => {
    try {
      await api.setStar(articleId, starred);
      const cached = articleCache.get(articleId);
      if (cached) cached.starred = starred;
      setState((s) => s ? { ...s, starredTotal: Math.max(0, s.starredTotal + (starred ? 1 : -1)) } : s);
      bumpList();
    } catch (e) { toast(e.message, 'error'); }
  }, [toast, bumpList]);

  const markAll = useCallback(async (scope, read) => {
    try {
      const r = await api.markAll({ ...scope, read });
      toast(read ? `已将 ${r.changed} 篇标为已读` : `已将 ${r.changed} 篇标为未读`, 'success');
      await refreshState();
      bumpList();
    } catch (e) { toast(e.message, 'error'); }
  }, [refreshState, toast, bumpList]);

  const deleteFeed = useCallback(async (feed) => {
    setModal({
      type: 'confirm',
      title: '删除订阅',
      message: `确定删除「${feed.title}」吗？该订阅下的所有文章也会被删除。`,
      confirmLabel: '删除',
      danger: true,
      onConfirm: async () => {
        try {
          await api.deleteFeed(feed.id);
          toast('已删除订阅', 'success');
          setSelection((sel) => (sel && sel.type === 'feed' && sel.id === feed.id ? null : sel));
          await refreshState();
          bumpList();
        } catch (e) { toast(e.message, 'error'); }
      },
    });
  }, [refreshState, toast, bumpList]);

  const deleteCategory = useCallback(async (cat) => {
    setModal({
      type: 'confirm',
      title: '删除分类',
      message: `确定删除分类「${cat.name}」吗？其中的订阅会移入默认分类，文章不会丢失。`,
      confirmLabel: '删除',
      danger: true,
      onConfirm: async () => {
        try {
          await api.deleteCategory(cat.id);
          toast('已删除分类', 'success');
          setSelection((sel) => (sel && sel.type === 'category' && sel.id === cat.id ? null : sel));
          await refreshState();
          bumpList();
        } catch (e) { toast(e.message, 'error'); }
      },
    });
  }, [refreshState, toast, bumpList]);

  const editFeed = useCallback((feed) => {
    setModal({ type: 'editFeed', feed });
  }, []);

  const editCategory = useCallback((cat) => {
    setModal({ type: 'editCategory', category: cat });
  }, []);

  const value = {
    state, page, setPage, selection, setSelection,
    toasts, toast, menu, setMenu, openMenu,
    modal, setModal, addFeedSeed, openAddFeed,
    refreshing, refreshAll, refreshState,
    listVersion, bumpList, articleVersion, bumpArticle,
    theme, setTheme, resolvedTheme,
    markRead, toggleStar, markAll, deleteFeed, deleteCategory, editFeed, editCategory,
    _openArticle: (id) => openArticleFnRef.current && openArticleFnRef.current(id),
    _setOpenArticle: (fn) => { openArticleFnRef.current = fn; },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
