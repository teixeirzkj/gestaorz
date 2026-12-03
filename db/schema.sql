-- gestaofinanceirarz — schema do banco (Cloudflare D1 / SQLite)
-- Aplicar: npx wrangler d1 execute gestaofinanceirarz --remote --file db/schema.sql

create table if not exists board_columns (
  id text primary key,
  title text not null,
  position real not null default 0,
  is_done integer not null default 0,
  created_at text not null
);

create table if not exists cards (
  id text primary key,
  column_id text not null references board_columns (id) on delete cascade,
  title text not null,
  description text not null default '',
  due_date text,
  value real,
  position real not null default 0,
  created_at text not null
);

create table if not exists sales (
  id text primary key,
  client text not null,
  description text not null default '',
  amount real not null default 0,
  cost real not null default 0,
  sale_date text not null,
  status text not null default 'pendente' check (status in ('pendente', 'paga', 'perdida')),
  paid_at text,
  created_at text not null
);

create table if not exists transactions (
  id text primary key,
  kind text not null check (kind in ('receita', 'despesa', 'reserva')),
  category text not null default 'Outros',
  description text not null default '',
  amount real not null default 0,
  date text not null,
  created_at text not null
);

create table if not exists recurring (
  id text primary key,
  kind text not null check (kind in ('receita', 'despesa', 'reserva')),
  category text not null default 'Outros',
  description text not null default '',
  client text not null default '',
  amount real not null default 0,
  day integer not null default 1,
  start_month text not null,
  end_month text,
  created_at text not null
);

create table if not exists recurring_payments (
  id text primary key,
  recurring_id text not null references recurring (id) on delete cascade,
  month text not null,
  paid_at text not null,
  created_at text not null,
  unique (recurring_id, month)
);

create table if not exists month_balances (
  id text primary key,
  month text not null unique,
  amount real not null default 0,
  created_at text not null
);

create index if not exists cards_column_idx on cards (column_id);
