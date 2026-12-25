-- Designed icons (ADR-030): the icon maker's output, JSON per packages/contracts/src/icon.ts. On the app, not a
-- deployment, so changing it never needs a new version. Null: shells draw the manifest's icon and color.
alter table apps add column icon_design text check (icon_design is null or json_valid(icon_design));
