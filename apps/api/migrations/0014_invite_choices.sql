-- ADR-033 P4/P5: invites remember what the sharer chose for connections, can carry a short code to type in, and can
-- need approval ("ask to join"); requests wait in join_requests until someone in the app approves or declines.
alter table invites add column connect text check (connect in ('everyone', 'sharer'));
alter table invites add column code_hash text;
alter table invites add column needs_approval integer not null default 0;
create unique index invites_code on invites (code_hash) where code_hash is not null;

create table join_requests (
  id          text primary key,
  invite_id   text not null references invites(id) on delete cascade,
  app_id      text not null references apps(id) on delete cascade,
  space_id    text references spaces(id) on delete cascade,
  account_id  text not null references accounts(id) on delete cascade,
  connect_with text,           -- JSON array the joiner chose, if the app lets joiners choose
  created_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  unique (invite_id, account_id)
);
create index join_requests_app on join_requests (app_id);
