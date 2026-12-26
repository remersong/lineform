-- Spaces (ADR-033): separate groups inside one app ("groups": "spaces" in lineform.json), each with its own people and
-- its own data. Apps with one group keep space_id = '' everywhere, so nothing changes for them.
create table spaces (
  id         text primary key,
  app_id     text not null references apps(id) on delete cascade,
  name       text not null,
  created_by text references accounts(id) on delete set null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index spaces_app on spaces (app_id);

create table space_members (
  space_id   text not null references spaces(id) on delete cascade,
  account_id text not null references accounts(id) on delete cascade,
  role       text not null check (role in ('owner', 'admin', 'member')),
  added_at   text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  opened_at  text,
  primary key (space_id, account_id)
);
create index space_members_account on space_members (account_id);

-- Invite links can bring people into one space.
alter table invites add column space_id text references spaces(id) on delete cascade;

-- Documents gain space_id, part of the key (a rebuild: SQLite can't change a primary key in place).
create table documents_new (
  app_id      text not null references apps(id) on delete cascade,
  env         text not null check (env in ('prod', 'preview')),
  space_id    text not null default '',
  collection  text not null,
  id          text not null,
  owner_id    text not null references accounts(id) on delete cascade,
  data        text not null check (json_valid(data)),
  created_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (app_id, env, space_id, collection, id)
);
insert into documents_new (app_id, env, space_id, collection, id, owner_id, data, created_at, updated_at)
  select app_id, env, '', collection, id, owner_id, data, created_at, updated_at from documents;
drop table documents;
alter table documents_new rename to documents;
create index documents_owner_idx   on documents (app_id, env, space_id, collection, owner_id, created_at desc);
create index documents_created_idx on documents (app_id, env, space_id, collection, created_at desc);
