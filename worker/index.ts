/**
 * API do gestaofinanceirarz (Cloudflare Worker + D1). Substitui o Supabase.
 * - POST /api/login {email, password} -> cookie de sessão assinado (HMAC)
 * - GET /api/me, POST /api/logout
 * - GET/POST /api/t/:tabela, PATCH/DELETE /api/t/:tabela/:id
 * Qualquer outro caminho é servido pelos arquivos estáticos (dist).
 */
// Tipos mínimos (evita depender de @cloudflare/workers-types)
interface D1Stmt {
  bind(...v: unknown[]): D1Stmt
  run(): Promise<unknown>
  all<T>(): Promise<{ results: T[] }>
}
interface D1Database {
  prepare(sql: string): D1Stmt
  batch(s: D1Stmt[]): Promise<unknown>
}
interface Fetcher {
  fetch(req: Request): Promise<Response>
}
interface Env {
  DB: D1Database
  ASSETS: Fetcher
  APP_PASSWORD: string
  SESSION_SECRET: string
  ADMIN_EMAIL?: string
}

const COLS: Record<string, string[]> = {
  board_columns: ['id', 'title', 'position', 'is_done', 'created_at'],
  cards: ['id', 'column_id', 'title', 'description', 'due_date', 'value', 'position', 'created_at'],
  sales: ['id', 'client', 'description', 'amount', 'cost', 'sale_date', 'status', 'paid_at', 'created_at'],
  transactions: ['id', 'kind', 'category', 'description', 'amount', 'date', 'created_at'],
  recurring: ['id', 'kind', 'category', 'description', 'client', 'amount', 'day', 'start_month', 'end_month', 'created_at'],
  recurring_payments: ['id', 'recurring_id', 'month', 'paid_at', 'created_at'],
  month_balances: ['id', 'month', 'amount', 'created_at'],
}
const BOOL: Record<string, string[]> = { board_columns: ['is_done'] }
const COOKIE = 'gfrz_session'
const MAX_AGE = 60 * 60 * 24 * 30

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } })

const enc = new TextEncoder()
async function hmac(secret: string, msg: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg))
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}
async function makeSession(env: Env, email: string) {
  const payload = btoa(JSON.stringify({ e: email, x: Date.now() + MAX_AGE * 1000 }))
  return `${payload}.${await hmac(env.SESSION_SECRET, payload)}`
}
async function readSession(req: Request, env: Env): Promise<string | null> {
  const m = (req.headers.get('cookie') ?? '').match(new RegExp(`${COOKIE}=([^;]+)`))
  if (!m) return null
  const [payload, sig] = m[1].split('.')
  if (!payload || !sig || !safeEqual(sig, await hmac(env.SESSION_SECRET, payload))) return null
  try {
    const { e, x } = JSON.parse(atob(payload)) as { e: string; x: number }
    return x > Date.now() ? e : null
  } catch {
    return null
  }
}
const cookie = (v: string, age: number) => `${COOKIE}=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`

function clean(table: string, body: Record<string, unknown>, allowId: boolean) {
  const out: Record<string, unknown> = {}
  for (const c of COLS[table]) {
    if (!(c in body) || (c === 'id' && !allowId)) continue
    let v = body[c]
    if (BOOL[table]?.includes(c)) v = v ? 1 : 0
    out[c] = v === undefined ? null : v
  }
  return out
}
function fromDb(table: string, row: Record<string, unknown>) {
  for (const c of BOOL[table] ?? []) row[c] = !!row[c]
  return row
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req)
    const p = url.pathname

    try {
      if (p === '/api/login' && req.method === 'POST') {
        const { email = '', password = '' } = (await req.json().catch(() => ({}))) as { email?: string; password?: string }
        const okEmail = !env.ADMIN_EMAIL || email.trim().toLowerCase() === env.ADMIN_EMAIL.toLowerCase()
        if (!env.APP_PASSWORD || !okEmail || !safeEqual(password, env.APP_PASSWORD)) {
          await new Promise((r) => setTimeout(r, 600))
          return json({ error: 'E-mail ou senha incorretos.' }, 401)
        }
        const who = email.trim() || 'admin'
        return json({ email: who }, 200, { 'set-cookie': cookie(await makeSession(env, who), MAX_AGE) })
      }
      if (p === '/api/logout') return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) })

      const user = await readSession(req, env)
      if (p === '/api/me') return json({ email: user })
      if (!user) return json({ error: 'Não autenticado.' }, 401)

      const m = p.match(/^\/api\/t\/([a-z_]+)(?:\/([^/]+))?$/)
      if (!m || !COLS[m[1]]) return json({ error: 'Não encontrado.' }, 404)
      const [, table, id] = m

      if (req.method === 'GET' && !id) {
        const { results } = await env.DB.prepare(`select * from ${table} order by created_at`).all<Record<string, unknown>>()
        return json(results.map((r) => fromDb(table, r)))
      }
      if (req.method === 'POST' && !id) {
        const body = (await req.json()) as Record<string, unknown> | Record<string, unknown>[]
        const rows = Array.isArray(body) ? body : [body]
        const stmts = rows.map((r: Record<string, unknown>) => {
          const row = clean(table, r, true)
          const keys = Object.keys(row)
          return env.DB.prepare(`insert into ${table} (${keys.join(',')}) values (${keys.map(() => '?').join(',')})`).bind(
            ...keys.map((k) => row[k]),
          )
        })
        if (stmts.length) await env.DB.batch(stmts)
        return json({ ok: true }, 201)
      }
      if (req.method === 'PATCH' && id) {
        const row = clean(table, (await req.json()) as Record<string, unknown>, false)
        const keys = Object.keys(row)
        if (keys.length)
          await env.DB.prepare(`update ${table} set ${keys.map((k) => `${k} = ?`).join(', ')} where id = ?`)
            .bind(...keys.map((k) => row[k]), id)
            .run()
        return json({ ok: true })
      }
      if (req.method === 'DELETE' && id) {
        await env.DB.prepare(`delete from ${table} where id = ?`).bind(id).run()
        return json({ ok: true })
      }
      return json({ error: 'Método não permitido.' }, 405)
    } catch (e) {
      console.error(e)
      return json({ error: 'Erro no servidor.' }, 500)
    }
  },
}
