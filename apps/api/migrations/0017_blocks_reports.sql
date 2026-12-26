-- ADR-035: blocking, reporting, and telling people when an app connects them.

-- One block covers all of Lineform. Neither person sees, finds or reaches the other; the blocked person isn't told.
create table blocks (
  blocker_id text not null references accounts(id) on delete cascade,
  blocked_id text not null references accounts(id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (blocker_id, blocked_id)
);
create index blocks_blocked on blocks (blocked_id);

-- About someone in an app, and optionally one item of theirs, copied so changing or deleting it doesn't hide it.
create table reports (
  id            text primary key,
  app_id        text not null references apps(id) on delete cascade,
  space_id      text not null default '',
  reporter_id   text references accounts(id) on delete set null,
  person_id     text not null references accounts(id) on delete cascade,
  reason        text not null,
  details       text,
  collection    text,
  doc_id        text,
  item          text,
  -- 1 when it's about the people who run the app: only Lineform sees it.
  about_makers  integer not null default 0,
  -- What the app's owner or admins did: open, item_removed, person_removed or dismissed.
  status        text not null default 'open',
  -- Lineform keeps its own list, so an app dismissing a report doesn't take it off.
  platform_open integer not null default 1,
  created_at    text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index reports_app on reports (app_id, status);

-- People removed because of a report: invite links don't let them back in. An admin adding them does.
create table app_bans (
  app_id     text not null references apps(id) on delete cascade,
  account_id text not null references accounts(id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (app_id, account_id)
);

-- An app's server connected these two. One row per person, until they've seen it.
create table introductions (
  app_id     text not null references apps(id) on delete cascade,
  account_id text not null references accounts(id) on delete cascade,
  other_id   text not null references accounts(id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (app_id, account_id, other_id)
);
create index introductions_account on introductions (account_id);
