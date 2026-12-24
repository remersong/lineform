-- When a deployment first went live. Versions that were ever live (including ones rolled back from) are never
-- "new" again; only versions newer than all of them are offered as "ready to try".
alter table deployments add column first_live_at text;
update deployments set first_live_at = ready_at where id in (select live_deployment_id from apps where live_deployment_id is not null);
