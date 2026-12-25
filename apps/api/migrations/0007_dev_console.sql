-- Console output from a live preview running on the phone, so the desktop app and web editor can show it.
-- The last 200 lines per preview, appended in batches by the hub; seq lets readers ask for "anything after N".
alter table dev_builds add column console text not null default '[]' check (json_valid(console));
alter table dev_builds add column console_seq integer not null default 0;
