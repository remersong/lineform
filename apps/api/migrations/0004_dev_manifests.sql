-- Live preview (dev sessions): the lineform.json from someone's local working copy, so preview data follows unpushed
-- collections. One per app per person; preview env only, admins only.
create table dev_manifests (
  app_id      text not null references apps(id) on delete cascade,
  account_id  text not null references accounts(id) on delete cascade,
  manifest    text not null check (json_valid(manifest)),
  updated_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (app_id, account_id)
);
