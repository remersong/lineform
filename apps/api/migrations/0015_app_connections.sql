-- Connections per app (ADR-033, circles): being connected *in an app*. In "circles" apps you see the data of people
-- you're connected with in that app, so connecting on Lineform alone doesn't open up every app. Formed by joining an app
-- (per its mode), accepting a request made in it, or the app's server; removing a Lineform connection removes these too.
create table app_connections (
  app_id     text not null references apps(id) on delete cascade,
  a          text not null references accounts(id) on delete cascade,
  b          text not null references accounts(id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (app_id, a, b),
  check (a < b)
);
create index app_connections_b on app_connections (app_id, b);

-- Until now a connection counted in every app both people were in; keep that for apps they already share.
insert or ignore into app_connections (app_id, a, b)
  select ma.app_id, c.a, c.b from connections c
  join app_members ma on ma.account_id = c.a
  join app_members mb on mb.app_id = ma.app_id and mb.account_id = c.b;
