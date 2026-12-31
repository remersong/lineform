-- ADR-054: what the people who run an app ticked is in it, on its page: a JSON list like contains in lineform.json. Both count.
-- Null: they haven't answered there.
alter table apps add column maker_contains text;
