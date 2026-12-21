import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Icon } from '../icons.jsx';
import { EmptyState, fullTime } from './ui.jsx';
import { useStore, articleCache } from '../store.jsx';

export default function ReaderPane({ articleId }) {
  const store = useStore();
  const articleVersion = store.articleVersion;
  const [article, setArticle] = useState(null);
  const [mode, setMode] = useState('article'); // article | web
  const [content, setContent] = useState(null); // {ok, html, reason, fallback}
  const [loading, setLoading] = useState(false);
  const [webBlocked, setWebBlocked] = useState(false);
  const bodyRef = useRef(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    if (!articleId) { setArticle(null); setContent(null); return; }
    const reqId = ++reqIdRef.current;
    setMode('article');
    setWebBlocked(false);
    setContent(null);
    setLoading(true);
    (async () => {
      try {
        const a = await api.article(articleId);
        if (reqId !== reqIdRef.current) return;
        setArticle(a);
        articleCache.set(a.id, a);
        if (!a.readAt) store.markRead(a.id, true);
        if (a.link) {
          const c = await api.articleContent(a.id);
          if (reqId !== reqIdRef.current) return;
          setContent(c);
        } else {
          setContent({ ok: !!a.contentHtml, html: a.contentHtml });
        }
      } catch (e) {
        if (reqId === reqIdRef.current) store.toast(e.message, 'error');
      } finally {
        if (reqId === reqIdRef.current) setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [articleId, articleVersion]);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [articleId, mode]);

  // 拦截正文内链接：一律新标签页打开
  const onContentClick = (e) => {
    const link = e.target.closest('a');
    if (link && link.href) {
      e.preventDefault();
      window.open(link.href, '_blank', 'noopener');
    }
  };

  if (!articleId) {
    return (
      <div className="reader-pane">
        <EmptyState icon="doc" title="选择一篇文章开始阅读" desc="单击左侧标题在此阅读，双击在新标签页打开原文" />
      </div>
    );
  }

  const live = article ? articleCache.get(article.id) : null;
  const starred = live ? !!live.starred : !!article?.starred;
  const isRead = live ? !!live.readAt : !!article?.readAt;

  return (
    <div className="reader-pane">
      <div className="reader-toolbar">
        <div className="seg">
          <button className={mode === 'article' ? 'on' : ''} onClick={() => setMode('article')} title="提取的正文">
            <Icon name="doc" size={14} /> 正文
          </button>
          <button className={mode === 'web' ? 'on' : ''} onClick={() => { setMode('web'); setWebBlocked(false); }} title="内嵌原始网页">
            <Icon name="globe" size={14} /> 原始网页
          </button>
        </div>
        <div className="reader-actions">
          <button
            className={'icon-btn' + (starred ? ' on-star' : '')}
            title={starred ? '取消星标 (s)' : '设为星标 (s)'}
            onClick={() => article && store.toggleStar(article.id, !starred)}
          >
            <Icon name="star" size={17} filled={starred} />
          </button>
          <button
            className="icon-btn"
            title={isRead ? '标为未读 (u)' : '标为已读 (u)'}
            onClick={() => article && store.markRead(article.id, !isRead)}
          >
            <Icon name={isRead ? 'mail' : 'mailOpen'} size={17} />
          </button>
          {article && article.link && (
            <button className="icon-btn" title="在新标签页打开原文 (o)" onClick={() => window.open(article.link, '_blank', 'noopener')}>
              <Icon name="external" size={17} />
            </button>
          )}
        </div>
      </div>

      {loading && !article && <div className="reader-loading"><span className="spinner" /> 加载中…</div>}

      {article && mode === 'article' && (
        <div className="reader-scroll" ref={bodyRef}>
          <article className="reader-article">
            <h1 className="reader-title">
              {article.link
                ? <a href={article.link} onClick={(e) => { e.preventDefault(); window.open(article.link, '_blank', 'noopener'); }}>{article.title}</a>
                : article.title}
            </h1>
            <div className="reader-meta">
              <span className="meta-feed"><Icon name="rss" size={13} /> {article.feedTitle}</span>
              {article.author && <span>{article.author}</span>}
              <span title={fullTime(article.publishedAt)}>{fullTime(article.publishedAt)}</span>
            </div>
            {content === null && <div className="reader-loading"><span className="spinner" /> 正在提取正文…</div>}
            {content && content.ok && (
              <div className="article-content" onClick={onContentClick} dangerouslySetInnerHTML={{ __html: content.html }} />
            )}
            {content && !content.ok && (
              <>
                <div className="content-note">
                  <Icon name="alert" size={15} />
                  <span>{content.reason || '未能获取完整正文'}，以下为订阅源提供的内容。</span>
                  <button className="btn btn-sm" onClick={async () => {
                    setLoading(true);
                    try {
                      const c = await api.articleContent(article.id, true);
                      setContent(c);
                    } finally { setLoading(false); }
                  }}>重试提取</button>
                </div>
                {content.fallback
                  ? <div className="article-content" onClick={onContentClick} dangerouslySetInnerHTML={{ __html: content.fallback }} />
                  : <p className="muted">订阅源未提供正文内容，请打开原文阅读。</p>}
              </>
            )}
            {article.link && (
              <div className="reader-footer">
                <button className="btn" onClick={() => window.open(article.link, '_blank', 'noopener')}>
                  <Icon name="external" size={15} /> 在新标签页打开原文
                </button>
              </div>
            )}
          </article>
        </div>
      )}

      {article && mode === 'web' && (
        <div className="reader-web">
          {webBlocked ? (
            <EmptyState
              icon="globe"
              title="该网站不允许被内嵌展示"
              desc="很多网站出于安全策略禁止在框架中打开，请在新标签页访问原文。"
              action={article.link && (
                <button className="btn btn-primary" onClick={() => window.open(article.link, '_blank', 'noopener')}>
                  <Icon name="external" size={15} /> 打开原文
                </button>
              )}
            />
          ) : (
            <iframe
              key={article.id}
              src={article.link}
              title={article.title}
              sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms"
              referrerPolicy="no-referrer"
              onLoad={(e) => {
                // 跨域无法读取内容；若加载异常由用户手动切换
              }}
              onError={() => setWebBlocked(true)}
            />
          )}
          <div className="web-hint">
            <span>若页面空白，说明该网站禁止内嵌。</span>
            <button className="btn btn-sm" onClick={() => setWebBlocked(true)}>显示打开原文按钮</button>
            {article.link && (
              <button className="btn btn-sm" onClick={() => window.open(article.link, '_blank', 'noopener')}>
                <Icon name="external" size={13} /> 新标签页打开
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
