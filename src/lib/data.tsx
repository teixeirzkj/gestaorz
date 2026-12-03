import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from './api'
import { toast } from '../components/ui'
import type { Card, Column, MonthBalance, RecPayment, Recurring, Sale, Tx } from './types'

type Table = 'board_columns' | 'cards' | 'sales' | 'transactions' | 'recurring' | 'recurring_payments' | 'month_balances'
type Row = { id: string; created_at: string }

const backend = {
  list: <T extends Row>(t: Table) => api.list<T>(t),
  insert: async <T extends Row>(t: Table, rows: T[]) => {
    await api.insert(t, rows)
  },
  update: async <T extends Row>(t: Table, id: string, patch: Partial<T>) => {
    await api.update(t, id, patch)
  },
  remove: async (t: Table, id: string) => {
    await api.remove(t, id)
  },
}

export interface TableApi<T extends Row> {
  rows: T[]
  add: (row: Omit<T, 'id' | 'created_at'>) => Promise<T>
  update: (id: string, patch: Partial<T>) => Promise<void>
  remove: (id: string) => Promise<void>
}

const newRow = <T extends Row>(row: Omit<T, 'id' | 'created_at'>) =>
  ({ ...row, id: crypto.randomUUID(), created_at: new Date().toISOString() }) as T

function useTable<T extends Row>(table: Table, reload: () => void) {
  const [rows, setRows] = useState<T[]>([])

  const fail = useCallback(() => {
    toast('Não foi possível salvar. Verifique sua conexão.')
    reload()
  }, [reload])

  const add = useCallback(
    async (row: Omit<T, 'id' | 'created_at'>) => {
      const full = newRow<T>(row)
      setRows((r) => [...r, full])
      try {
        await backend.insert(table, [full])
      } catch {
        fail()
      }
      return full
    },
    [table, fail],
  )

  const update = useCallback(
    async (id: string, patch: Partial<T>) => {
      setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)))
      try {
        await backend.update<T>(table, id, patch)
      } catch {
        fail()
      }
    },
    [table, fail],
  )

  const remove = useCallback(
    async (id: string) => {
      setRows((r) => r.filter((x) => x.id !== id))
      try {
        await backend.remove(table, id)
      } catch {
        fail()
      }
    },
    [table, fail],
  )

  const api = useMemo<TableApi<T>>(() => ({ rows, add, update, remove }), [rows, add, update, remove])
  return [api, setRows] as const
}

const DEFAULT_COLUMNS = ['A fazer', 'Em andamento', 'Aguardando cliente', 'Follow up', 'Concluído']

let seeding: Promise<Column[]> | null = null
const seedColumns = () =>
  (seeding ??= (async () => {
    const cols = DEFAULT_COLUMNS.map((title, i) => ({
      ...newRow<Column>({ title, position: i + 1, is_done: i === DEFAULT_COLUMNS.length - 1 }),
      created_at: new Date(Date.now() + i).toISOString(),
    }))
    await backend.insert('board_columns', cols)
    return cols
  })().finally(() => {
    seeding = null
  }))

interface Ctx {
  loading: boolean
  columns: TableApi<Column>
  cards: TableApi<Card>
  sales: TableApi<Sale>
  txs: TableApi<Tx>
  recurring: TableApi<Recurring>
  payments: TableApi<RecPayment>
  balances: TableApi<MonthBalance>
}

const DataCtx = createContext<Ctx | null>(null)

export function DataProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])

  const [columns, setColumns] = useTable<Column>('board_columns', reload)
  const [cards, setCards] = useTable<Card>('cards', reload)
  const [sales, setSales] = useTable<Sale>('sales', reload)
  const [txs, setTxs] = useTable<Tx>('transactions', reload)
  const [recurring, setRecurring] = useTable<Recurring>('recurring', reload)
  const [payments, setPayments] = useTable<RecPayment>('recurring_payments', reload)
  const [balances, setBalances] = useTable<MonthBalance>('month_balances', reload)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const [c, k, s, t, r, p, b] = await Promise.all([
          backend.list<Column>('board_columns'),
          backend.list<Card>('cards'),
          backend.list<Sale>('sales'),
          backend.list<Tx>('transactions'),
          backend.list<Recurring>('recurring'),
          backend.list<RecPayment>('recurring_payments'),
          backend.list<MonthBalance>('month_balances'),
        ])
        if (alive) {
          setRecurring(r)
          setPayments(p)
          setBalances(b)
        }
        const cols = c.length ? c : await seedColumns()
        if (!alive) return
        setColumns(cols)
        setCards(k)
        setSales(s)
        setTxs(t)
      } catch {
        if (alive) toast('Erro ao carregar os dados. Tente recarregar a página.')
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [tick, setColumns, setCards, setSales, setTxs, setRecurring, setPayments, setBalances])

  const value = useMemo(
    () => ({ loading, columns, cards, sales, txs, recurring, payments, balances }),
    [loading, columns, cards, sales, txs, recurring, payments, balances],
  )
  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>
}

export function useData() {
  const ctx = useContext(DataCtx)
  if (!ctx) throw new Error('useData fora do DataProvider')
  return ctx
}
