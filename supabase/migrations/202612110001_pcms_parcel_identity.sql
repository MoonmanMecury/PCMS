-- Validate the existing parcel registry in the private application snapshot.
create or replace function pcms_private.check_parcel_identity()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
declare
  previous jsonb := '{}'::jsonb;
begin
  if tg_op = 'UPDATE' then previous := old.payload; end if;

  if exists (
    with scopes as (
      select new.payload as workspace
      union all
      select value from jsonb_each(coalesce(new.payload->'tenant_operations', '{}'::jsonb))
    )
    select lower(parcel->>'parcel_id')
    from scopes cross join lateral jsonb_array_elements(coalesce(workspace->'parcels', '[]'::jsonb)) as p(parcel)
    group by lower(parcel->>'parcel_id')
    having count(*) > 1 or nullif(lower(parcel->>'parcel_id'), '') is null
  ) then
    raise exception 'Parcel IDs must be present and unique' using errcode = '23505';
  end if;

  if exists (
    with scopes as (
      select new.payload as workspace, previous as old_workspace
      union all
      select s.value, previous->'tenant_operations'->s.key
      from jsonb_each(coalesce(new.payload->'tenant_operations', '{}'::jsonb)) as s
    )
    select 1 from scopes
    cross join lateral jsonb_array_elements(coalesce(workspace->'parcels', '[]'::jsonb)) as p(parcel)
    where parcel->>'origin_branch_id' = parcel->>'destination_branch_id'
      and not exists (
        select 1 from jsonb_array_elements(coalesce(old_workspace->'parcels', '[]'::jsonb)) as old_parcels(prior)
        where prior->>'parcel_id' = parcel->>'parcel_id'
          and prior->>'origin_branch_id' = parcel->>'origin_branch_id'
          and prior->>'destination_branch_id' = parcel->>'destination_branch_id'
      )
  ) then
    raise exception 'Parcel origin and destination must differ' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists pcms_parcel_identity on pcms_private.state;
create trigger pcms_parcel_identity before insert or update of payload on pcms_private.state
for each row execute function pcms_private.check_parcel_identity();
