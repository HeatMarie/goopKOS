create extension if not exists "pgcrypto";

create table if not exists kos_target (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  name_key      text not null unique,
  class         text,
  level         int,
  status        text not null default 'active',
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);

create table if not exists kos_incident (
  id          uuid primary key default gen_random_uuid(),
  target_id   uuid not null references kos_target(id) on delete cascade,
  kind        text not null,
  note        text,
  zone        text,
  occurred_at timestamptz not null,
  reported_by text not null,
  source      text not null default 'addon',
  client_id   text not null unique
);

create index if not exists kos_incident_target_time
  on kos_incident (target_id, occurred_at desc);

create index if not exists kos_incident_kind
  on kos_incident (kind);

-- A death with several killers: everyone logged from it shares a death_id.
-- Safe to re-run on an existing database (pnpm db:apply).
alter table kos_incident add column if not exists death_id text;

create index if not exists kos_incident_death
  on kos_incident (death_id) where death_id is not null;

-- Offense tags and the facts behind them (see packages/core/rules/rules-v1.json).
-- flags: bit 1 camped, bit 2 quest sabotage. hp: our health % when they first
-- engaged. dead: seconds spent dead. Later copies of an incident can fill these
-- in (the victim learns how long the camp lasted only after resurrecting).
alter table kos_incident add column if not exists flags int not null default 0;
alter table kos_incident add column if not exists hp smallint;
alter table kos_incident add column if not exists dead int;

-- The reporter's BattleTag, so characters can be grouped into players on the leaderboard.
-- Null for older rows and for entries made on the website. A later copy can fill it in.
alter table kos_incident add column if not exists reporter_account text;
