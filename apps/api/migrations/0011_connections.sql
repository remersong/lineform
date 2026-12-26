-- Connections (ADR-033): people who know each other on Lineform, remembered across apps. One row per pair (a < b),
-- with the app where it formed. Removing a connection records a removal so sharing another app doesn't quietly
-- reconnect the pair.
create table connections (
  a          text not null references accounts(id) on delete cascade,
  b          text not null references accounts(id) on delete cascade,
  app_id     text references apps(id) on delete set null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (a, b),
  check (a < b)
);
create index connections_by_b on connections (b);

create table connection_removals (
  account_id text not null references accounts(id) on delete cascade,
  other_id   text not null references accounts(id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (account_id, other_id)
);

-- Everyone already sharing an app is connected: that's the default mode ("together").
insert or ignore into connections (a, b, app_id)
  select m1.account_id, m2.account_id, m1.app_id
  from app_members m1 join app_members m2 on m2.app_id = m1.app_id and m1.account_id < m2.account_id;
