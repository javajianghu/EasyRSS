import React, { useCallback } from 'react';
import { api } from '../api.js';
import { Icon } from '../icons.jsx';
import ArticleListView from '../components/ArticleListView.jsx';
import ReaderPane from '../components/ReaderPane.jsx';
import { useArticleList } from '../components/ArticleList.jsx';
import { useStore } from '../store.jsx';

export default function StarredPage({ activeId, onOpen, onOpenExternal }) {
  const store = useStore();
  const fetcher = useCallback((offset, limit = 50) => api.articles({ starred: 1, limit, offset }), []);
  const list = useArticleList({ queryKey: 'starred', fetcher, activeId, onOpen, onOpenExternal });

  const header = (
    <div className="list-header">
      <div className="list-header-text">
        <h2><Icon name="star" size={18} filled /> 精选</h2>
        <span className="list-header-sub">所有星标文章 · {list.total} 篇</span>
      </div>
    </div>
  );

  return (
    <>
      <aside className="starred-left">
        <div className="home-left-title">精选</div>
        <div className="starred-stat">
          <Icon name="star" size={28} filled />
          <div className="starred-count">{store.state ? store.state.starredTotal : 0}</div>
          <div className="starred-label">篇星标文章</div>
        </div>
        <div className="home-left-tip">
          <p>在任意文章上右键或点击 ☆ 即可加入精选</p>
          <p>精选内容会提升该来源在「昨日值得关注」中的推荐权重</p>
        </div>
      </aside>
      <ArticleListView
        list={list}
        header={header}
        emptyTitle="还没有精选内容"
        emptyDesc="阅读时点击星标，把值得回味的文章收藏到这里"
      />
      <ReaderPane articleId={activeId} />
    </>
  );
}
