import React, { useCallback, useMemo } from 'react';
import { api } from '../api.js';
import { Icon } from '../icons.jsx';
import FeedTree from '../components/FeedTree.jsx';
import ArticleListView from '../components/ArticleListView.jsx';
import ReaderPane from '../components/ReaderPane.jsx';
import { useArticleList } from '../components/ArticleList.jsx';
import { EmptyState } from '../components/ui.jsx';
import { useStore } from '../store.jsx';

export default function SubscriptionsPage({ activeId, onOpen, onOpenExternal }) {
  const store = useStore();
  const { state, selection, setSelection } = store;

  const selInfo = useMemo(() => {
    if (!selection || !state) return null;
    if (selection.type === 'category') {
      const cat = state.categories.find((c) => c.id === selection.id);
      return cat ? { title: cat.name, sub: '分类下全部订阅', kind: 'category', obj: cat } : null;
    }
    const feed = state.feeds.find((f) => f.id === selection.id);
    return feed ? { title: feed.title, sub: feed.url, kind: 'feed', obj: feed } : null;
  }, [selection, state]);

  const fetcher = useCallback(
    (offset, limit = 50) => {
      if (!selection) return Promise.resolve({ items: [], total: 0, hasMore: false });
      const params = { limit, offset };
      if (selection.type === 'category') params.categoryId = selection.id;
      else params.feedId = selection.id;
      return api.articles(params);
    },
    [selection]
  );

  const list = useArticleList({
    queryKey: selection ? `${selection.type}:${selection.id}` : 'none',
    fetcher,
    activeId,
    onOpen,
    onOpenExternal,
  });

  const header = selInfo && (
    <div className="list-header">
      <div className="list-header-text">
        <h2>{selInfo.title}</h2>
        <span className="list-header-sub" title={selInfo.sub}>{selInfo.sub}</span>
      </div>
      <div className="list-header-actions">
        {selInfo.kind === 'feed' && (
          <button className="icon-btn" title="立即刷新该订阅" onClick={async () => {
            try {
              const r = await api.refreshFeed(selInfo.obj.id);
              store.toast(r.error ? `刷新失败：${r.error}` : `新增 ${r.added} 篇`, r.error ? 'error' : 'success');
              store.refreshState();
              store.bumpList();
            } catch (e) { store.toast(e.message, 'error'); }
          }}>
            <Icon name="refresh" size={16} />
          </button>
        )}
        <button className="icon-btn" title="全部标为已读" onClick={() => store.markAll(selInfo.kind === 'feed' ? { feedId: selInfo.obj.id } : { categoryId: selInfo.obj.id }, true)}>
          <Icon name="checks" size={16} />
        </button>
        <button className="icon-btn" title="全部标为未读" onClick={() => store.markAll(selInfo.kind === 'feed' ? { feedId: selInfo.obj.id } : { categoryId: selInfo.obj.id }, false)}>
          <Icon name="mail" size={16} />
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="subs-left"><FeedTree /></aside>
      {!selection ? (
        <div className="article-list-col">
          <EmptyState
            icon="folder"
            title="选择一个分类或订阅"
            desc="左侧点击分类查看其下所有文章，点击订阅查看该源的消息列表"
            action={store.state && store.state.feeds.length === 0 && (
              <button className="btn btn-primary" onClick={() => store.openAddFeed(null)}>
                <Icon name="plus" size={15} /> 添加订阅
              </button>
            )}
          />
        </div>
      ) : (
        <ArticleListView
          list={list}
          header={header}
          emptyTitle="暂无文章"
          emptyDesc="点击右上角刷新按钮，或等待自动更新"
        />
      )}
      <ReaderPane articleId={activeId} />
    </>
  );
}
