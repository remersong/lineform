-- Initial schema: docs/data-model.md mapped to SQLite (ADR-016).
-- uuid → text, jsonb → text holding JSON, timestamptz → text (ISO 8601, UTC).

create table accounts (
  id            text primary key,
  email         text not null unique,
  display_name  text,
  google_sub    text unique,
  created_at    text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

create table sessions (
  id            text primary key,
  account_id    text not null references accounts(id) on delete cascade,
  token_hash    text not null unique,
  surface       text not null check (surface in ('web', 'ios', 'cli')),
  created_at    text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at    text not null,
  last_used_at  text
);

create table orgs (
  id          text primary key,
  name        text not null,
  created_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

create table org_members (
  org_id      text not null references orgs(id) on delete cascade,
  account_id  text not null references accounts(id) on delete cascade,
  role        text not null check (role in ('owner', 'admin', 'member')),
  primary key (org_id, account_id)
);

create table apps (
  id                  text primary key,
  slug                text not null,
  name                text not null,
  icon                text,
  color               text,
  owner_type          text not null check (owner_type in ('account', 'org')),
  owner_id            text not null,
  created_by          text not null references accounts(id),
  live_deployment_id  text references deployments(id),
  created_at          text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  unique (owner_type, owner_id, slug)
);

create table app_members (
  app_id      text not null references apps(id) on delete cascade,
  account_id  text not null references accounts(id) on delete cascade,
  role        text not null check (role in ('owner', 'admin', 'member')),
  added_at    text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (app_id, account_id)
);
create index app_members_account_idx on app_members (account_id);

create table deployments (
  id            text primary key,
  app_id        text not null references apps(id) on delete cascade,
  number        integer not null,
  parent_id     text references deployments(id),
  status        text not null check (status in ('source_only', 'ready', 'failed')),
  message       text,
  manifest      text check (manifest is null or json_valid(manifest)),
  build_log     text,
  created_by    text not null references accounts(id),
  created_via   text not null check (created_via in ('cli', 'mcp', 'web')),
  created_at    text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ready_at      text,
  unique (app_id, number)
);

create table documents (
  app_id      text not null references apps(id) on delete cascade,
  env         text not null check (env in ('prod', 'preview')),
  collection  text not null,
  id          text not null,
  owner_id    text not null references accounts(id) on delete cascade,
  data        text not null check (json_valid(data)),
  created_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (app_id, env, collection, id)
);
create index documents_owner_idx   on documents (app_id, env, collection, owner_id, created_at desc);
create index documents_created_idx on documents (app_id, env, collection, created_at desc);

create table runtime_errors (
  id             integer primary key autoincrement,
  app_id         text not null references apps(id) on delete cascade,
  deployment_id  text not null references deployments(id) on delete cascade,
  account_id     text references accounts(id) on delete set null,
  message        text not null,
  stack          text,
  context        text check (context is null or json_valid(context)),
  created_at     text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

create table access_tokens (
  id            text primary key,
  account_id    text not null references accounts(id) on delete cascade,
  kind          text not null check (kind in ('cli', 'mcp')),
  token_hash    text not null unique,
  label         text,
  last_used_at  text,
  created_at    text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revoked_at    text
);

create table invites (
  id          text primary key,
  app_id      text not null references apps(id) on delete cascade,
  role        text not null check (role in ('admin', 'member')),
  token_hash  text not null unique,
  created_by  text not null references accounts(id),
  expires_at  text not null,
  max_uses    integer,
  uses        integer not null default 0
);
