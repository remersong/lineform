-- Requests: anyone in an app can ask for a change ("add a weekly summary"). The people who make the app (and Claude,
-- through the connector) see them in the Studio and mark them done or dismissed.
create table app_requests (
  id text primary key,
  app_id text not null references apps(id) on delete cascade,
  author_id text not null references accounts(id) on delete cascade,
  text text not null check (length(text) between 1 and 500),
  status text not null default 'open' check (status in ('open', 'done', 'dismissed')),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index app_requests_by_app on app_requests (app_id, status, created_at);
