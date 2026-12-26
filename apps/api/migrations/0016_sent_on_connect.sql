-- ADR-034: items sent to particular people, items that belong to another item, and connecting as a choice.

-- "on" collections: the item this one belongs to, and the first item of the chain, which decides who sees it.
alter table documents add column on_collection text;
alter table documents add column on_id text;
alter table documents add column root_collection text;
alter table documents add column root_id text;
create index documents_on on documents (app_id, env, space_id, on_collection, on_id) where on_id is not null;

-- "sent" collections: who an item was sent to (besides its author).
create table document_sent (
  app_id     text not null,
  env        text not null,
  space_id   text not null,
  collection text not null,
  id         text not null,
  account_id text not null references accounts(id) on delete cascade,
  primary key (app_id, env, space_id, collection, id, account_id),
  foreign key (app_id, env, space_id, collection, id) references documents (app_id, env, space_id, collection, id) on delete cascade
);
create index document_sent_account on document_sent (account_id);

-- "Connect us": whether joining with this invite connects the two people (apps with "sharing": "friends").
alter table invites add column connect_us integer not null default 1;
alter table join_requests add column connect_us integer not null default 1;

-- Connections count in one app, so requests do too: one per pair of people in each app (before: one per pair).
create table connection_requests_new (
  from_id    text not null references accounts(id) on delete cascade,
  to_id      text not null references accounts(id) on delete cascade,
  app_id     text references apps(id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  unique (from_id, to_id, app_id)
);
insert into connection_requests_new (from_id, to_id, app_id, created_at) select from_id, to_id, app_id, created_at from connection_requests;
drop table connection_requests;
alter table connection_requests_new rename to connection_requests;
create index connection_requests_to on connection_requests (to_id);
