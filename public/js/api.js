async function request(path, options = {}) {
  const opts = { ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } };
  const res = await fetch(path, opts);
  const type = res.headers.get('content-type') || '';
  const body = type.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const msg = (body && body.error) || (typeof body === 'string' ? body : '') || `请求失败（${res.status}）`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return body;
}

export const api = {
  me: () => request('/api/me'),
  demo: () => request('/api/demo'),
  data: () => request('/api/data'),
  login: (email, password) => request('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  register: (email, password, displayName) => request('/api/auth/register', { method: 'POST', body: JSON.stringify({ email, password, displayName }) }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  addAttempt: (payload) => request('/api/attempts', { method: 'POST', body: JSON.stringify(payload) }),
  patchSettings: (payload) => request('/api/settings', { method: 'PATCH', body: JSON.stringify(payload) }),
  seed: () => request('/api/seed', { method: 'POST' }),
};
