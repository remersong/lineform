-- ADR-052: age ratings, and how old people are.
-- 'YYYY-MM' while someone is under 18, then 'adult', so a grown-up's birth month isn't kept. Null: not asked yet.
alter table accounts add column born text;
-- Why an account was closed: 'age' when they said they're under 13 (it's deleted 14 days later). Null: a moderator closed it.
alter table accounts add column closed_for text;
-- 16 or 18 when Lineform's moderators raised an app's age rating. What the live version says is in it still counts too.
alter table apps add column min_age integer;
