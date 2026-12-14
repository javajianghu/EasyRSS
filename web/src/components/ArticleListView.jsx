import React from 'react';
import { ArticleCard } from './ArticleList.jsx';
import { EmptyState } from './ui.jsx';

export default function ArticleListView({ list, emptyTitle = '暂无文章', emptyDesc, emptyAction, header }) {
  const { items, total, hasMore, loading, loadMore, onContext, activeId, onOpen, onOpenExternal } = list;
  return (
    <div className="article-list-col">
      {header}
      <div className="article-list-scroll">
        {loading && items.length === 0 && (
          <div className="list-loading"><span className="spinner" /> 加载中…</div>
        )}
        {!loading && items.length === 0 && (
          <EmptyState icon="rss" title={emptyTitle} desc={emptyDesc} action={emptyAction} />
        )}
        {items.map((a) => (
          <ArticleCard
            key={a.id}
            a={a}
            active={activeId === a.id}
            onOpen={onOpen}
            onOpenExternal={onOpenExternal}
            onContext={onContext}
          />
        ))}
        {hasMore && (
          <button className="load-more" onClick={loadMore} disabled={loading}>
            {loading ? '加载中…' : `加载更多（共 ${total} 篇）`}
          </button>
        )}
        {!hasMore && items.length > 0 && <div className="list-end">已加载全部 {total} 篇</div>}
      </div>
    </div>
  );
}