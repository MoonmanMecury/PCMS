create schema if not exists pcms_private;
revoke all on schema pcms_private from public, anon, authenticated;

create table if not exists pcms_private.state (
  id smallint primary key check (id = 1),
  payload jsonb not null check (jsonb_typeof(payload) = 'object')
);

alter table pcms_private.state enable row level security;
revoke all on table pcms_private.state from public, anon, authenticated;
