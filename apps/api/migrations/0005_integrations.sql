-- Integrations (ADR-025).

-- Owners' API keys for an app's declared services, encrypted with SECRETS_KEY (AES-GCM). Never returned by the API;
-- only the server's service proxy decrypts them.
create table app_secrets (
  app_id      text not null references apps(id) on delete cascade,
  service     text not null,
  ciphertext  text not null,
  updated_at  text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (app_id, service)
);

-- "This other app may read my exported collections." Apps with the same owner don't need a grant.
create table app_grants (
  provider_app_id  text not null references apps(id) on delete cascade,
  consumer_app_id  text not null references apps(id) on delete cascade,
  created_by       text not null references accounts(id),
  created_at       text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (provider_app_id, consumer_app_id)
);
