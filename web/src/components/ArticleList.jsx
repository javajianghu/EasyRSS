import React, { useEffect, useRef } from 'react';
import { Icon } from '../icons.jsx';
import { timeAgo } from './ui.jsx';
import { useStore, articleCache } from '../store.jsx';

export function ArticleCard({ a, active, onOpen, onOpenExternal, onContext, compact = false }) {
  const { toggleStar } = useStore();
  return (
    <div
      className={[
        'article-card',
        active ? 'active' : '',
        a.readAt ? 'read' : 'unread',
        compact ? 'compact' : '',
      ].join(' ')}
      data-article-id={a.id}
      onClick={() => onOpen(a.id)}
      onDoubleClick={() => onOpenExternal(a)}
      onContextMenu={(e) => onContext(e, a)}
      title="单击阅读 · 双击打开原文"
    >
      <div className="card-top">
        {!a.readAt && <span className="unread-dot" />}
        <span className="card-feed">{a.feedTitle}</span>
        <span className="card-time">{timeAgo(a.publishedAt)}</span>
        <button
          className={'icon-btn star-btn' + (a.starred ? ' on' : '')}
          title={a.starred ? '取消星标' : '设为星标'}
          onClick={(e) => { e.stopPropagation(); toggleStar(a.id, !a.starred); }}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Icon name="star" size={15} filled={!!a.starred} />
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
  const keyRef = useRef(queryKey);

  const load = React.useCallback(async (reset) => {
    setLoading(true);
    try {
      const offset = reset ? 0 : offsetRef.current;
      const r = await fetcher(offset);
      offsetRef.current = offset + r.items.length;
      setItems((prev) => (reset ? r.items : [...prev, ...r.items]));
      setTotal(r.total);
      setHasMore(r.hasMore);
      for (const a of r.items) articleCache.set(a.id, a);
    } catch (e) {
      store.toast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [fetcher, store]);

  useEffect(() => {
    keyRef.current = queryKey;
    offsetRef.current = 0;
    setItems([]);
    load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, store.listVersion]);

  const onContext = (e, a) => {
    store.openMenu(e, articleMenuItems(store, a));
  };

  return { items, total, hasMore, loading, loadMore: () => load(false), onContext, activeId, onOpen, onOpenExternal };
}