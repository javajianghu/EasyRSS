import React, { useEffect, useRef } from 'react';
import { Icon } from '../icons.jsx';
import { timeAgo } from './ui.jsx';
import { useStore, articleCache } from '../store.jsx';

export function ArticleCard({ a, active, onOpen, onOpenExternal, onContext, compact = false }) {
  const { toggleStar } = useStore();
  const live = articleCache.get(a.id);
  const readAt = live ? live.readAt : a.readAt;
  const starred = live ? live.starred : a.starred;
  return (
    <div
      className={[
        'article-card',
        active ? 'active' : '',
        readAt ? 'read' : 'unread',
        compact ? 'compact' : '',
      ].join(' ')}
      data-article-id={a.id}
      onClick={() => onOpen(a.id)}
      onDoubleClick={() => onOpenExternal(a)}
      onContextMenu={(e) => onContext(e, a)}
      title="单击阅读 · 双击打开原文"
    >
      <div className="card-top">
        {!readAt && <span className="unread-dot" />}
        <span className="card-feed">{a.feedTitle}</span>
        <span className="card-time">{timeAgo(a.publishedAt)}</span>
        <button
          className={'icon-btn star-btn' + (starred ? ' on' : '')}
          title={starred ? '取消星标' : '设为星标'}
          onClick={(e) => { e.stopPropagation(); toggleStar(a.id, !starred); }}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Icon name="star" size={15} filled={!!starred} />
        </button>
      </div>
      <div className="card-title">{a.title}</div>
      {a.excerpt && <div className="card-excerpt">{a.excerpt}</div>}
      {a.image && !compact && <img className="card-thumb" src={a.image} loading="lazy" alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
    </div>
  );
}

export function articleMenuItems(store, a, extra = []) {
  return [
    { label: '在右侧阅读', icon: 'doc', action: () => store._openArticle(a.id) },
    { label: '打开原文（新标签页）', icon: 'external', action: () => window.open(a.link, '_blank', 'noopener') },
    '-',
    { label: a.starred ? '取消星标' : '设为星标', icon: 'star', action: () => store.toggleStar(a.id, !a.starred) },
    { label: a.readAt ? '标为未读' : '标为已读', icon: a.readAt ? 'mail' : 'mailOpen', action: () => store.markRead(a.id, !a.readAt) },
    ...extra,
  ];
}

export function useArticleList({ queryKey, fetcher, activeId, onOpen, onOpenExternal }) {
  const store = useStore();
  const [items, setItems] = React.useState([]);
  const [total, setTotal] = React.useState(0);
  const [hasMore, setHasMore] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const offsetRef = useRef(0);
  const queryKeyRef = useRef(null);
  const versionRef = useRef(store.listVersion);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const storeRef = useRef(store);
  storeRef.current = store;

  const fetchWindow = React.useCallback(async (count) => {
    const pageSize = 200;
    const collected = [];
    const seen = new Set();
    let total = 0;
    let hasMore = false;
    for (let offset = 0; offset < count; offset += pageSize) {
      const limit = Math.min(pageSize, count - offset);
      const r = await fetcherRef.current(offset, limit);
      total = r.total;
      hasMore = r.hasMore;
      for (const a of r.items) {
        if (seen.has(a.id)) continue;
        seen.add(a.id);
        collected.push(a);
      }
      if (!r.hasMore || r.items.length === 0) break;
    }
    return { items: collected, total, hasMore };
  }, []);

  const load = React.useCallback(async (mode) => {
    setLoading(true);
    try {
      if (mode === 'more') {
        const r = await fetcherRef.current(offsetRef.current, 50);
        offsetRef.current += r.items.length;
        setItems((prev) => [...prev, ...r.items]);
        setTotal(r.total);
        setHasMore(r.hasMore);
        for (const a of r.items) articleCache.set(a.id, a);
        return;
      }
      const count = mode === 'refresh' ? Math.max(offsetRef.current, 50) : 50;
      const r = await fetchWindow(count);
      offsetRef.current = r.items.length;
      setItems(r.items);
      setTotal(r.total);
      setHasMore(r.hasMore);
      for (const a of r.items) articleCache.set(a.id, a);
    } catch (e) {
      storeRef.current.toast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [fetchWindow]);

  useEffect(() => {
    const queryChanged = queryKeyRef.current !== queryKey;
    const versionChanged = versionRef.current !== store.listVersion;
    queryKeyRef.current = queryKey;
    versionRef.current = store.listVersion;
    if (queryChanged) {
      offsetRef.current = 0;
      setItems([]);
      load('reset');
    } else if (versionChanged) {
      load('refresh');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, store.listVersion]);

  const onContext = (e, a) => {
    store.openMenu(e, articleMenuItems(store, a));
  };

  return { items, total, hasMore, loading, loadMore: () => load('more'), onContext, activeId, onOpen, onOpenExternal };
}
