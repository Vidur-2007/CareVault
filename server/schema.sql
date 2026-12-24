-- CareVault share store. Run once in the Supabase SQL editor.
-- The server only ever stores ciphertext: the key stays in the link's fragment on the phone.
create table if not exists shares (
  id uuid primary key default gen_random_uuid(),
  ciphertext text not null,
  iv text not null,
  expires_at timestamptz not null,
  revoke_token_hash text not null,
  revoked boolean not null default false,
  created_at timestamptz not null default now(),
  -- Opens for the first person only.
  once boolean not null default false,
  -- When the link was first opened: only the time, never who or from where.
  opened_at timestamptz
);

-- A table made before open-once links: run these two lines once. Until then ordinary links work,
-- and the app does not offer "open once" or show when a link was opened.
alter table shares add column if not exists once boolean not null default false;
alter table shares add column if not exists opened_at timestamptz;

-- The server deletes rows once they expire (a link lasts a day at most), every ten minutes or so,
-- by itself: nothing to schedule here. Optional, for a large table: an index makes that delete quick.
create index if not exists shares_expires_at_idx on shares (expires_at);

-- No policies: only the service role, used by the server, can read or write. The anon and
-- authenticated keys (the ones a browser may hold) get nothing, even if a policy is added by
-- mistake or row level security is turned off: the table rights are taken away too.
alter table shares enable row level security;
revoke all on table shares from anon, authenticated;

-- Usage counts for the server's limits (AI calls, warming a model, share links), so they survive
-- Render restarting or sleeping. Each row: a keyed hash of who is counted (never an address), the
-- start of a window (an hour or a UTC day) and a count. The server deletes rows older than two
-- days. Run this block once; until then the limits are counted in memory and start again after a
-- restart.
create table if not exists usage_counts (
  key text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (key, window_start)
);
create index if not exists usage_counts_window_idx on usage_counts (window_start);

-- One atomic add: two requests at the same moment cannot both read the old count.
create or replace function usage_hit(p_key text, p_window timestamptz) returns integer
language sql
security invoker
set search_path = public
as $$
  insert into usage_counts (key, window_start, count) values (p_key, p_window, 1)
  on conflict (key, window_start) do update set count = usage_counts.count + 1
  returning count;
$$;

alter table usage_counts enable row level security;
revoke all on table usage_counts from anon, authenticated;
revoke all on function usage_hit(text, timestamptz) from public, anon, authenticated;
grant execute on function usage_hit(text, timestamptz) to service_role;
