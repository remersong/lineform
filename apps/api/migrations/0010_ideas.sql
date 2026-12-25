-- Ideas: a person's own scratch list of apps and changes they might make ("a tracker for what we lent to friends").
-- Private to the person who wrote them; not tied to an app.
create table ideas (
  id text primary key,
  account_id text not null references accounts(id) on delete cascade,
  text text not null check (length(text) between 1 and 1000),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index ideas_by_account on ideas (account_id, created_at);
