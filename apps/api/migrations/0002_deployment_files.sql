-- The verified files.json of a ready deployment (path, sha256, size, contentType per file). Kept in D1 so launching
-- an app needs no KV read; the file bytes live in KV under bundle:<deploymentId>:<path>.
alter table deployments add column files_json text check (files_json is null or json_valid(files_json));
