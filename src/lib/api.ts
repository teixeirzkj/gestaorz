/** Cliente da API do próprio Worker (worker/index.ts). Os dados ficam no Cloudflare D1. */
async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  })
  const data = (await r.json().catch(() => ({}))) as T & { error?: string }
  if (!r.ok) throw Object.assign(new Error(data.error || `Erro ${r.status}`), { status: r.status })
  return data
}

export const api = {
  me: () => req<{ email: string | null }>('/api/me').then((d) => d.email),
  login: (email: string, password: string) =>
    req<{ email: string }>('/api/login', { method: 'POST', body: JSON.stringify({ email, password }) }).then((d) => d.email),
  logout: () => req('/api/logout', { method: 'POST' }),
  list: <T,>(t: string) => req<T[]>(`/api/t/${t}`),
  insert: (t: string, rows: unknown[]) => req(`/api/t/${t}`, { method: 'POST', body: JSON.stringify(rows) }),
  update: (t: string, id: string, patch: unknown) =>
    req(`/api/t/${t}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  remove: (t: string, id: string) => req(`/api/t/${t}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
}
