import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Modal, ConfirmDialog } from './ui.jsx';
import { Icon } from '../icons.jsx';
import { useStore } from '../store.jsx';

function AddFeedModal({ seed, onClose }) {
  const store = useStore();
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState(seed && seed.categoryId ? String(seed.categoryId) : '1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await api.addFeed({ url: url.trim(), categoryId: Number(categoryId), title: title.trim() || undefined });
      store.toast(`已添加「${r.feed.title}」，获取到 ${r.added} 篇文章`, 'success');
      await store.refreshState();
      store.bumpList();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="添加订阅" onClose={onClose} width={500}>
      <form onSubmit={submit}>
        <label className="field">
          <span>订阅地址或网站地址</span>
          <input
            autoFocus
            className="input"
            placeholder="https://example.com/feed.xml 或直接粘贴网站主页"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        <p className="field-tip">粘贴网站主页时会自动发现其 RSS/Atom 订阅源。</p>
        <label className="field">
          <span>分类</span>
          <select className="select" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {(store.state ? store.state.categories : []).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>自定义名称（可选）</span>
          <input className="input" placeholder="留空则使用订阅源标题" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        {error && <div className="form-error"><Icon name="alert" size={14} /> {error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>取消</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !url.trim()}>
            {busy ? <><span className="spinner spinner-sm" /> 正在发现并抓取…</> : '添加订阅'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function EditFeedModal({ feed, onClose }) {
  const store = useStore();
  const [title, setTitle] = useState(feed.title);
  const [categoryId, setCategoryId] = useState(String(feed.categoryId));
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      await api.updateFeed(feed.id, { title: title.trim(), categoryId: Number(categoryId) });
      store.toast('订阅已更新', 'success');
      await store.refreshState();
      store.bumpList();
      onClose();
    } catch (err) {
      store.toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="编辑订阅" onClose={onClose} width={460}>
      <form onSubmit={submit}>
        <label className="field">
          <span>订阅名称</span>
          <input autoFocus className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field">
          <span>所属分类</span>
          <select className="select" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {(store.state ? store.state.categories : []).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <div className="field-tip">订阅地址：{feed.url}</div>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>取消</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !title.trim()}>保存</button>
        </div>
      </form>
    </Modal>
  );
}

function CategoryNameModal({ category, onClose }) {
  const store = useStore();
  const editing = !!category;
  const [name, setName] = useState(category ? category.name : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      if (editing) await api.renameCategory(category.id, name.trim());
      else await api.addCategory(name.trim());
      store.toast(editing ? '分类已重命名' : '分类已创建', 'success');
      await store.refreshState();
      store.bumpList();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={editing ? '重命名分类' : '新建分类'} onClose={onClose} width={400}>
      <form onSubmit={submit}>
        <label className="field">
          <span>分类名称</span>
          <input autoFocus className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：科技、设计、博客" />
        </label>
        {error && <div className="form-error"><Icon name="alert" size={14} /> {error}</div>}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>取消</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>{editing ? '保存' : '创建'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Modals() {
  const store = useStore();
  const { modal, setModal, addFeedSeed } = store;
  const [addOpen, setAddOpen] = useState(false);
  const [addSeed, setAddSeed] = useState(null);

  useEffect(() => {
    if (addFeedSeed) {
      setAddSeed(addFeedSeed);
      setAddOpen(true);
    }
  }, [addFeedSeed]);

  const close = () => setModal(null);

  return (
    <>
      {addOpen && <AddFeedModal seed={addSeed} onClose={() => setAddOpen(false)} />}
      {modal && modal.type === 'editFeed' && <EditFeedModal feed={modal.feed} onClose={close} />}
      {modal && modal.type === 'editCategory' && <CategoryNameModal category={modal.category} onClose={close} />}
      {modal && modal.type === 'newCategory' && <CategoryNameModal onClose={close} />}
      {modal && modal.type === 'confirm' && (
        <ConfirmDialog
          title={modal.title}
          message={modal.message}
          confirmLabel={modal.confirmLabel}
          danger={modal.danger}
          onConfirm={modal.onConfirm}
          onClose={close}
        />
      )}
    </>
  );
}