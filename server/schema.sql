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
