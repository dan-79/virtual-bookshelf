-- Virtual Bookshelf schema. Run once in the Supabase SQL editor.

create extension if not exists pgcrypto;

create table if not exists books (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  author text not null default '',
  pages int,
  year_published int,
  topic text not null default 'Other',
  formats text[] not null default '{print}',          -- print | kindle | audiobook
  status text not null default 'read' check (status in ('read','to_read','owned')),
  year_read int,
  loved boolean not null default false,
  notes text not null default '',
  summary text not null default '',
  cover_path text,                                     -- public URL of the stored cover
  cover_aspect real,                                   -- width / height
  spine_color text not null default '#7a5a3a',         -- hex, taken from the cover's edge
  rating real,
  ratings_count int,
  info_url text,
  isbn text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists review_queue (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  source text not null default 'album',                -- album | upload
  asset_id text,
  photo_path text,
  detected_title text not null default '',
  detected_author text not null default '',
  confidence real,
  proposal jsonb not null default '{}'::jsonb,         -- the book row that approving would create
  duplicate_of uuid references books(id) on delete set null,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists review_queue_status on review_queue(status, created_at);

create table if not exists album_assets (
  asset_id text primary key,
  kind text not null,                                  -- photo | video
  status text not null,                                -- processed | skipped_video | error
  books_found int not null default 0,
  error text,
  seen_at timestamptz not null default now()
);

create table if not exists import_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  new_photos int not null default 0,
  queued int not null default 0,
  error text
);

-- The public site reads books with the anon role; every write goes through the
-- server with the service-role key, which bypasses row level security.
alter table books enable row level security;
alter table review_queue enable row level security;
alter table album_assets enable row level security;
alter table import_runs enable row level security;

drop policy if exists "books are public" on books;
create policy "books are public" on books for select using (true);

-- Storage: public covers, private shelf photos.
insert into storage.buckets (id, name, public) values ('covers','covers',true) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('photos','photos',false) on conflict (id) do nothing;
