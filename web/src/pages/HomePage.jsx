import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { Icon } from '../icons.jsx';
import { ArticleCard } from '../components/ArticleList.jsx';
import { articleMenuItems } from '../components/ArticleList.jsx';
import ReaderPane from '../components/ReaderPane.jsx';
import { EmptyState, timeAgo } from '../components/ui.jsx';
import { useStore, articleCache } from '../store.jsx';

export default function HomePage({ activeId, onOpen, onOpenExternal }) {
  const store = useStore();
  const { toast, listVersion } = store;
  const [recent, setRecent] = useState([]);
  const [highlights, setHighlights] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const r = await api.home();
      setRecent(r.recent);
      setHighlights(r.highlights);
      for (const a of [...r.recent, ...r.highlights]) articleCache.set(a.id, a);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { load(); }, [load, listVersion]);

  const onContext = (e, a) => store.openMenu(e, articleMenuItems(store, a));

  const hasFeeds = store.state && store.state.feeds.length > 0;

  return (
    <>
      <aside className="home-left">
        <div className="home-left-title">首页</div>
        <button className="home-nav-item on">
          <Icon name="clock" size={16} /> 最近订阅
        </button>
        <button className="home-nav-item" onClick={() => document.getElementById('hl-section')?.scrollIntoView({ behavior: 'smooth' })}>
          <Icon name="sparkles" size={16} /> 精选订阅
        </button>
        <div className="home-left-tip">
          <p>单击标题在右侧阅读</p>
          <p>双击在新标签页打开原文</p>
          <p>右键文章可星标 / 标未读</p>
        </div>
      </aside>

      <div className="home-middle">
        <div className="article-list-scroll">
          <div className="section-head">
            <Icon name="clock" size={16} />
            <h2>最近订阅</h2>
            <span className="section-sub">最新 10 条</span>
          </div>
          {loading && <div className="list-loading"><span className="spinner" /> 加载中…</div>}
          {!loading && recent.length === 0 && (
            <EmptyState
              icon="rss"
              title={hasFeeds ? '还没有文章' : '欢迎使用 EasyRSS'}
              desc={hasFeeds ? '点击右上角刷新按钮获取最新内容' : '先添加几个订阅源，开始你的阅读之旅'}
              action={!hasFeeds && (
                <button className="btn btn-primary" onClick={() => store.openAddFeed(null)}>
                  <Icon name="plus" size={15} /> 添加订阅
                </button>
              )}
            />
          )}
          {recent.map((a) => (
            <ArticleCard key={a.id} a={a} active={activeId === a.id} onOpen={onOpen} onOpenExternal={onOpenExternal} onContext={onContext} />
          ))}

          <div className="section-head" id="hl-section">
            <Icon name="sparkles" size={16} />
            <h2>昨日值得关注</h2>
            <span className="section-sub">智能挑选</span>
          </div>
          {!loading && highlights.length === 0 && (
            <div className="hl-empty">昨天没有符合推荐条件的内容。多读、多星标，推荐会越来越懂你。</div>
          )}
          {highlights.map((h) => (
            <div
              key={h.id}
              className={'hl-card' + (activeId === h.id ? ' active' : '')}
              onClick={() => onOpen(h.id)}
              onDoubleClick={() => onOpenExternal(h)}
              onContextMenu={(e) => onContext(e, h)}
            >
              <div className="card-top">
                <span className="card-feed">{h.feedTitle}</span>
                <span className="card-time">{timeAgo(h.publishedAt)}</span>
              </div>
              <div className="card-title">{h.title}</div>
              {h.excerpt && <div className="card-excerpt">{h.excerpt}</div>}
              <div className="hl-reasons">
                {h.reasons.map((r) => <span key={r} className="reason-chip">{r}</span>)}
              </div>
            </div>
          ))}
        </div>
      </div>

      <ReaderPane articleId={activeId} />
    </>
  );
}
