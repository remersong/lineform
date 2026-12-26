-- ADR-036: friends on Lineform, and profiles.

-- show_apps: whether apps appear on your profile unless you say otherwise for one. Null until you've chosen: nothing shows.
alter table accounts add column about text;
alter table accounts add column picture text;
alter table accounts add column show_apps integer;
alter table accounts add column friend_requests integer not null default 1;

-- Small square pictures, shrunk on the person's device. The key is random and changes with every new picture.
create table pictures (
  key        text primary key,
  account_id text not null references accounts(id) on delete cascade,
  type       text not null,
  data       blob not null
);
create index pictures_account on pictures (account_id);

-- Whether an app may appear on anyone's profile (its owner and admins decide), and one person's choice for theirs.
alter table apps add column on_profiles integer not null default 1;
alter table app_members add column on_profile integer;

-- known: you've met through an app, so you're suggested to each other. friends: you both agreed. hidden: not suggested.
-- Everyone already on someone's People page stays there as a friend.
alter table connections add column state text not null default 'known';
update connections set state = 'friends';
-- Who hasn't yet seen that you became friends (whoever asked, or shared the link).
alter table connections add column new_for text;

create table friend_requests (
  from_id    text not null references accounts(id) on delete cascade,
  to_id      text not null references accounts(id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (from_id, to_id)
);
create index friend_requests_to on friend_requests (to_id);

create table friend_links (
  token_hash text primary key,
  account_id text not null references accounts(id) on delete cascade,
  expires_at text not null
);
create index friend_links_account on friend_links (account_id);

-- Asking a friend for an app on their profile.
create table app_asks (
  id         text primary key,
  app_id     text not null references apps(id) on delete cascade,
  from_id    text not null references accounts(id) on delete cascade,
  to_id      text not null references accounts(id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  unique (app_id, from_id, to_id)
);
create index app_asks_to on app_asks (to_id);

-- A profile can be reported without an app: app_id becomes optional.
create table reports_new (
  id            text primary key,
  app_id        text references apps(id) on delete cascade,
  space_id      text not null default '',
  reporter_id   text references accounts(id) on delete set null,
  person_id     text not null references accounts(id) on delete cascade,
  reason        text not null,
  details       text,
  collection    text,
  doc_id        text,
  item          text,
  about_makers  integer not null default 0,
  status        text not null default 'open',
  platform_open integer not null default 1,
  created_at    text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
insert into reports_new select id, app_id, space_id, reporter_id, person_id, reason, details, collection, doc_id, item, about_makers, status, platform_open, created_at from reports;
drop table reports;
alter table reports_new rename to reports;
create index reports_app on reports (app_id, status);
