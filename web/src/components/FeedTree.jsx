import React, { useState } from 'react';
import { Icon } from '../icons.jsx';
import { Badge } from './ui.jsx';
import { useStore } from '../store.jsx';
import { api } from '../api.js';

export default function FeedTree() {
  const store = useStore();
  const { state, selection, setSelection, openMenu, openAddFeed } = store;
  const [collapsed, setCollapsed] = useState({});
  const [dragOver, setDragOver] = useState(null);

  if (!state) return <div className="tree-loading"><span className="spinner" /></div>;

  const select = (sel) => setSelection(sel);
  const isActive = (type, id) => selection && selection.type === type && selection.id === id;

  const categoryMenu = (e, cat) => {
    openMenu(e, [
      { label: '添加订阅到此分类', icon: 'plus', action: () => openAddFeed(cat.id) },
      { label: '重命名分类', icon: 'pencil', action: () => store.editCategory(cat) },
      { label: '全部标为已读', icon: 'checks', action: () => store.markAll({ categoryId: cat.id }, true) },
      { label: '全部标为未读', icon: 'mail', action: () => store.markAll({ categoryId: cat.id }, false) },
      ...(cat.id !== 1 ? ['-', { label: '删除分类', icon: 'trash', danger: true, action: () => store.deleteCategory(cat) }] : []),
    ]);
  };

  const feedMenu = (e, feed) => {
    openMenu(e, [
      { label: '编辑订阅', icon: 'pencil', action: () => store.editFeed(feed) },
      { label: '立即刷新', icon: 'refresh', action: async () => {
          try {
            const r = await api.refreshFeed(feed.id);
            store.toast(r.error ? `刷新失败：${r.error}` : `「${feed.title}」新增 ${r.added} 篇`, r.error ? 'error' : 'success');
            store.refreshState();
            store.bumpList();
          } catch (err) { store.toast(err.message, 'error'); }
        } },
      { label: '全部标为已读', icon: 'checks', action: () => store.markAll({ feedId: feed.id }, true) },
      { label: '全部标为未读', icon: 'mail', action: () => store.markAll({ feedId: feed.id }, false) },
      '-',
      { label: '删除订阅', icon: 'trash', danger: true, action: () => store.deleteFeed(feed) },
    ]);
  };

  const onDropFeed = async (e, cat) => {
    e.preventDefault();
    setDragOver(null);
    const feedId = Number(e.dataTransfer.getData('text/easyrss-feed'));
    if (!feedId) return;
    try {
      await api.updateFeed(feedId, { categoryId: cat.id });
      store.toast('已移动订阅', 'success');
      store.refreshState();
      store.bumpList();
    } catch (err) { store.toast(err.message, 'error'); }
  };

  return (
    <div className="feed-tree">
      <div className="tree-head">
        <span>分类与订阅</span>
        <button className="icon-btn" title="新建分类" onClick={() => store.setModal({ type: 'newCategory' })}>
          <Icon name="plus" size={15} />
        </button>
      </div>
      {state.categories.map((cat) => {
        const feeds = state.feeds.filter((f) => f.categoryId === cat.id);
        const isCollapsed = collapsed[cat.id];
        return (
          <div key={cat.id} className="tree-cat">
            <div
              className={[
                'tree-cat-row',
                isActive('category', cat.id) ? 'active' : '',
                dragOver === cat.id ? 'drop-over' : '',
              ].join(' ')}
              onClick={() => select({ type: 'category', id: cat.id })}
              onContextMenu={(e) => categoryMenu(e, cat)}
              onDragOver={(e) => { e.preventDefault(); setDragOver(cat.id); }}
              onDragLeave={() => setDragOver((v) => (v === cat.id ? null : v))}
              onDrop={(e) => onDropFeed(e, cat)}
              title="点击查看该分类全部文章 · 右键更多操作 · 可拖入订阅"
            >
              <button
                className="icon-btn fold-btn"
                onClick={(e) => { e.stopPropagation(); setCollapsed((c) => ({ ...c, [cat.id]: !c[cat.id] })); }}
                title={isCollapsed ? '展开' : '折叠'}
              >
                <Icon name="chevron" size={13} className={isCollapsed ? '' : 'rotated'} />
              </button>
              <Icon name={isCollapsed ? 'folder' : 'folderOpen'} size={16} />
              <span className="tree-cat-name">{cat.name}</span>
              <Badge n={cat.unread} />
            </div>
            {!isCollapsed && (
              <div className="tree-feeds">
                {feeds.length === 0 && <div className="tree-empty">暂无订阅，右键分类添加</div>}
                {feeds.map((f) => (
                  <div
                    key={f.id}
                    className={'tree-feed-row' + (isActive('feed', f.id) ? ' active' : '')}
                    onClick={() => select({ type: 'feed', id: f.id })}
                    onContextMenu={(e) => feedMenu(e, f)}
                    draggable
                    onDragStart={(e) => { e.dataTransfer.setData('text/easyrss-feed', String(f.id)); e.dataTransfer.effectAllowed = 'move'; }}
                    title={f.error ? `最近抓取失败：${f.error}` : f.url}
                  >
                    {f.error
                      ? <Icon name="alert" size={14} className="feed-error-icon" />
                      : <Icon name="rss" size={14} className="feed-icon" />}
                    <span className="tree-feed-name">{f.title}</span>
                    <Badge n={f.unread} />
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}