-- App servers (ADR-044): what each call printed and how it ended, when scheduled jobs run next, and the live preview's server code.

-- Written for webhooks, jobs, errors, and requests that printed something. The newest 500 per app are kept.
create table server_calls (
  id             integer primary key autoincrement,
  app_id         text not null references apps(id) on delete cascade,
  env            text not null check (env in ('prod', 'preview')),
  deployment_id  text references deployments(id) on delete cascade, -- null: a live preview
  kind           text not null check (kind in ('request', 'hook', 'schedule')),
  name           text not null,                                      -- "GET /tally", or the job's name
  status         integer not null,                                   -- 0: it never answered
  ms             integer not null,
  error          text,
  lines          text not null default '[]' check (json_valid(lines)), -- [{ level, text, at }]
  created_at     text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index server_calls_app_idx on server_calls (app_id, id desc);

-- The live version's jobs. Replaced when a version goes live.
create table app_schedules (
  app_id    text not null references apps(id) on delete cascade,
  name      text not null,
  cron      text not null,
  timezone  text not null,
  next_at   text not null,
  primary key (app_id, name)
);
create index app_schedules_next_idx on app_schedules (next_at);

alter table dev_manifests add column server text;
