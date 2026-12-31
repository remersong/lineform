-- ADR-047: guests, who use an app from a link without an account.

-- A link the owner made. deployment_id: opens that draft with test data; null: the live version. The token and code are kept
-- encrypted so the owner can look them up again, and hashed to check them.
create table guest_links (
  id            text primary key,
  app_id        text not null references apps(id) on delete cascade,
  space_id      text references spaces(id) on delete cascade,
  deployment_id text references deployments(id) on delete cascade,
  name          text not null,
  token_hash    text not null unique,
  token_cipher  text not null,
  code_hash     text,
  code_cipher   text,
  created_by    text not null references accounts(id) on delete cascade,
  created_at    text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at    text
);
create index guest_links_app on guest_links (app_id, created_at);

-- key: who the app's own server says this is, so they're the same guest on any device. Null for everyone else.
create table app_guests (
  id           text primary key,
  app_id       text not null references apps(id) on delete cascade,
  env          text not null check (env in ('prod', 'preview')),
  key          text,
  name         text,
  info         text,
  link_name    text not null,
  created_at   text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  removed_at   text,
  unique (app_id, env, key)
);
create index app_guests_app on app_guests (app_id, env, last_seen_at);

create table guest_sessions (
  id         text primary key,
  guest_id   text not null references app_guests(id) on delete cascade,
  link_id    text not null references guest_links(id) on delete cascade,
  token_hash text not null unique,
  expires_at text not null
);
create index guest_sessions_guest on guest_sessions (guest_id);
create index guest_sessions_link on guest_sessions (link_id);

-- Wrong codes and answers, to slow down guessing. who: a hash of the address they came from.
create table guest_tries (
  id      text primary key,
  link_id text not null references guest_links(id) on delete cascade,
  who     text not null,
  at      text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index guest_tries_link on guest_tries (link_id, at);

-- Items a guest added keep the app's owner in owner_id, and the guest here. changed_by_guest: the guest who changed it last, null once
-- someone with an account does.
alter table documents add column guest_id text;
alter table documents add column changed_by_guest text;
create index documents_guest_idx on documents (guest_id) where guest_id is not null;
