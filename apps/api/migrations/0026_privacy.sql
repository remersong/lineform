-- Privacy in shared apps (ADR-053).

-- Who could see an item when it was added: private, sent, connections, collect, shared or readonly, with "+server" when the app's server could
-- read it too and "+guests" when guests saw everything there. A later version can narrow that, never widen it. Null: only today's rules count
-- (test data).
alter table documents add column seen_by text;

-- 1 for versions from after this change, whose servers read only what lineform.json says. Older ones keep reading everything, and say so.
alter table deployments add column asks_server_reads integer not null default 0;

update documents set seen_by = coalesce((
  select case
      when json_extract(d.manifest, '$.collections.' || coalesce(documents.root_collection, documents.collection) || '.access') = 'shared'
       and (json_extract(d.manifest, '$.sharing') in ('connections', 'friends', 'circles') or json_extract(d.manifest, '$.sharing.see') = 'connections') then 'connections'
      else json_extract(d.manifest, '$.collections.' || coalesce(documents.root_collection, documents.collection) || '.access') end
    || case when exists (select 1 from json_each(d.files_json) f where json_extract(f.value, '$.path') = 'server/index.js') then '+server' else '' end
    || case when json_extract(d.manifest, '$.collections.' || coalesce(documents.root_collection, documents.collection) || '.guests.see') = 1 then '+guests' else '' end
  from apps a join deployments d on d.id = a.live_deployment_id where a.id = documents.app_id), 'private')
where env = 'prod';

-- The version whose rules this person agreed to: the live one when they joined, then each one they said yes to. Null: none was live yet.
alter table app_members add column agreed_deployment_id text;
update app_members set agreed_deployment_id = (select live_deployment_id from apps where id = app_id);
create trigger app_members_agree after insert on app_members begin
  update app_members set agreed_deployment_id = (select live_deployment_id from apps where id = new.app_id) where app_id = new.app_id and account_id = new.account_id;
end;

-- Someone's own copy of another person's app: where it came from, for offering updates. The maker isn't told who has one.
alter table apps add column copied_from text references apps(id) on delete set null;
alter table apps add column copied_deployment_id text;
-- A copy's versions read another version's stored files, which stay as long as any version uses them.
alter table deployments add column files_of text;
create index deployments_files_of on deployments (files_of) where files_of is not null;
create table copy_links (
  id text primary key,
  app_id text not null references apps(id) on delete cascade,
  token_hash text not null unique,
  created_by text not null references accounts(id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at text not null
);
create index copy_links_app on copy_links (app_id);

-- What the people who run an app did with it, for everyone in it to see.
create table app_activity (
  id integer primary key autoincrement,
  app_id text not null references apps(id) on delete cascade,
  account_id text references accounts(id) on delete set null,
  kind text not null,
  detail text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index app_activity_app on app_activity (app_id, id);
