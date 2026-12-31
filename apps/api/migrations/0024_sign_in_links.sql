-- ADR-049: signing in a helper that runs on another computer than the person's, like an AI's own. The helper keeps the secret, the person
-- opens the link with the code, and account_id is set once they allow it. A row lasts 15 minutes and is used once.
create table sign_in_links (
  code        text primary key,
  secret_hash text not null unique,
  label       text not null,
  account_id  text references accounts(id) on delete cascade,
  refused     integer not null default 0,
  expires_at  text not null
);
