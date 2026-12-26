-- Connection requests (ADR-033): in apps that don't connect everyone automatically, people ask to connect with someone
-- they share an app with, and the other person accepts or declines. One pending request per direction.
create table connection_requests (
  from_id    text not null references accounts(id) on delete cascade,
  to_id      text not null references accounts(id) on delete cascade,
  app_id     text references apps(id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (from_id, to_id)
);
create index connection_requests_to on connection_requests (to_id);
