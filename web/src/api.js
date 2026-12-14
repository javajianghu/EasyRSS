async function req(path, opts = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* 非 JSON 响应 */ }
  if (!res.ok) throw new Error((data && data.error) || `请求失败（${res.status}）`);
  return data;
}

export const api = {
  state: () => req('/state'),
  home: () => req('/home'),
  articles: (params = {}) => req('/articles?' + new URLSearchParams(params).toString()),
  article: (id) => req('/articles/' + id),
  articleContent: (id, force = false) => req(`/articles/${id}/content${force ? '?force=1' : ''}`),
  setRead: (id, read) => req(`/articles/${id}/read`, { method: 'POST', body: { read } }),
  setStar: (id, starred) => req(`/articles/${id}/star`, { method: 'POST', body: { starred } }),
  addFeed: (body) => req('/feeds', { method: 'POST', body }),
  updateFeed: (id, body) => req('/feeds/' + id, { method: 'PATCH', body }),
  deleteFeed: (id) => req('/feeds/' + id, { method: 'DELETE' }),
  refreshFeed: (id) => req(`/feeds/${id}/refresh`, { method: 'POST' }),
  markAll: (body) => req('/feeds/mark-all', { method: 'POST', body }),
  refreshAll: () => req('/refresh', { method: 'POST' }),
  addCategory: (name) => req('/categories', { method: 'POST', body: { name } }),
  renameCategory: (id, name) => req('/categories/' + id, { method: 'PATCH', body: { name } }),
  deleteCategory: (id) => req('/categories/' + id, { method: 'DELETE' }),
  importOpml: (xml) => req('/opml/import', { method: 'POST', body: { xml } }),
  settings: (body) => req('/settings', { method: 'PATCH', body }),
};