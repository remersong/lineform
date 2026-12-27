-- ADR-046: what each person lets each app have. No row: they haven't been asked.
-- profile: their name and picture. location and reminders: on their devices.
create table app_permissions (
  app_id     text not null references apps(id) on delete cascade,
  account_id text not null references accounts(id) on delete cascade,
  permission text not null check (permission in ('profile', 'location', 'reminders')),
  allowed    integer not null,
  -- 0: carried over from before people were asked, so they're still asked the next time they open the app.
  asked      integer not null default 1,
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (app_id, account_id, permission)
);
create index app_permissions_account on app_permissions (account_id);

-- People already in an app keep their name there until they answer.
insert into app_permissions (app_id, account_id, permission, allowed, asked)
  select app_id, account_id, 'profile', 1, 0 from app_members where role != 'owner';

-- Taken down by Lineform's moderators. For an app: 'app' for itself, 'account' because its owner's account was closed.
alter table apps add column taken_down text;
alter table apps add column taken_down_at text;
alter table accounts add column closed_at text;

-- A report about the app itself. person_id is then its owner.
alter table reports add column about_app integer not null default 0;
