-- ADR-048: the person's ID from Sign in with Apple, like google_sub.
alter table accounts add column apple_sub text;
create unique index accounts_apple_sub on accounts (apple_sub);
