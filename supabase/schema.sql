-- =========================================================
-- LOKĀS — schéma Supabase / Postgres
-- À exécuter dans Supabase → SQL Editor (une fois).
-- Le serveur se connecte en rôle postgres (DATABASE_URL),
-- donc RLS est activé sans policy : l'API publique Supabase
-- ne peut rien lire, seul le serveur accède aux tables.
-- =========================================================

create table if not exists public.users (
  id serial primary key,
  pseudo text not null,
  email text not null unique,
  password_hash text not null,
  password_salt text not null,
  created_at bigint not null
);

create table if not exists public.sessions (
  token text primary key,
  user_id integer not null references public.users(id) on delete cascade,
  created_at bigint not null,
  expires_at bigint not null
);

create table if not exists public.listings (
  id serial primary key,
  user_id integer not null references public.users(id) on delete cascade,
  title text not null,
  shape text not null,
  size text not null,
  volume text,
  condition text not null,
  spot text not null,
  offer_type text not null check (offer_type in ('location', 'vente', 'both')),
  rent_price integer,
  sale_price integer,
  description text not null,
  photo_path text,
  created_at bigint not null
);

create table if not exists public.orders (
  id serial primary key,
  listing_id integer not null references public.listings(id) on delete cascade,
  user_id integer not null references public.users(id) on delete cascade,
  mode text not null check (mode in ('rent', 'buy')),
  start_date text,
  end_date text,
  total integer not null,
  payment_method text not null check (payment_method in ('cash', 'stripe')),
  status text not null,
  reference text not null unique,
  commission_cents integer not null default 0,
  created_at bigint not null
);

-- Migration douce si la table orders existait déjà sans la commission.
alter table public.orders add column if not exists commission_cents integer not null default 0;

create index if not exists sessions_user_idx on public.sessions(user_id);
create index if not exists sessions_expires_idx on public.sessions(expires_at);
create index if not exists listings_user_idx on public.listings(user_id);
create index if not exists listings_created_idx on public.listings(created_at desc);
create index if not exists orders_user_idx on public.orders(user_id);
create index if not exists orders_created_idx on public.orders(created_at desc);

-- RLS : aucun accès direct via anon/authenticated.
alter table public.users enable row level security;
alter table public.sessions enable row level security;
alter table public.listings enable row level security;
alter table public.orders enable row level security;

-- =========================================================
-- Stockage des photos : bucket public en lecture.
-- =========================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'boards',
  'boards',
  true,
  4194304,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "boards_public_read" on storage.objects;
create policy "boards_public_read"
  on storage.objects for select
  to public
  using (bucket_id = 'boards');
