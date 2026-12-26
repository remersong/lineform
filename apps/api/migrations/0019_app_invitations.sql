-- ADR-037: adding someone by email or as a friend invites them; they're in once they accept.
-- space_id is '' outside "groups" apps. One per inviter, so inviting again replaces it.
create table app_invitations (
  id         text primary key,
  app_id     text not null references apps(id) on delete cascade,
  space_id   text not null default '',
  from_id    text not null references accounts(id) on delete cascade,
  to_id      text not null references accounts(id) on delete cascade,
  role       text not null,
  connect_us integer not null default 1,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  unique (app_id, space_id, from_id, to_id)
);
create index app_invitations_to on app_invitations (to_id);
create index app_invitations_from on app_invitations (from_id);

-- Leaving an app used to leave people in its groups, which made inviting them back fail. Groups with only them in stay.
delete from space_members where exists (
  select 1 from spaces s where s.id = space_members.space_id
    and not exists (select 1 from app_members m where m.app_id = s.app_id and m.account_id = space_members.account_id)
    and exists (select 1 from space_members o join app_members om on om.account_id = o.account_id and om.app_id = s.app_id where o.space_id = s.id)
);
