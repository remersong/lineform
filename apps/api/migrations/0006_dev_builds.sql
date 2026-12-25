-- Live preview on the phone (ADR-024 extension): the latest local build of an app from one person's desktop app or
-- web editor, uploaded on each save while "Show on iPhone" is on. Not a deployment: no version number, never live,
-- preview data only, replaced on every save. One per app per person.
create table dev_builds (
  app_id      text not null references apps(id) on delete cascade,
  account_id  text not null references accounts(id) on delete cascade,
  build       integer not null,          -- counts up on every upload, so phones can tell when to reload
  files       text not null check (json_valid(files)), -- [{ path, contentType, sha256, base64 }]
  updated_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (app_id, account_id)
);
