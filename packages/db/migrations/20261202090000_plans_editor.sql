-- Plans editor (issue #790): what the platform console needs to read and edit plans and per-account exceptions, on top of the entitlements engine (20261130230000).
--   Reads: an account's own exceptions. Catalog: create, rename and retire a plan. Every change is written to platform.config_log, like the other platform functions.
--   A plan is never deleted (workspaces and history point to it); a retired plan cannot be chosen for a workspace again, and the ones already on it stay.
--   Nothing here changes what any workspace can do.

create function public.platform_account_entitlements(p_tenant uuid)
returns table (feature text, enabled boolean, limit_value integer, mode text, expires_at timestamptz, note text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform.require_admin();
  if not exists (select 1 from public.tenants t where t.id = p_tenant) then raise exception 'unknown account' using errcode = 'P0002'; end if;
  return query select ae.feature, ae.enabled, ae.limit_value, ae.mode, ae.expires_at, ae.note
    from platform.account_entitlements ae where ae.tenant_id = p_tenant and (ae.expires_at is null or ae.expires_at > now()) order by ae.feature;
end $$;

create function public.platform_create_plan(p_key text, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_key text := lower(btrim(p_key)); v_name text := btrim(p_name);
begin
  perform platform.require_admin();
  if v_key is null or v_key !~ '^[a-z][a-z0-9_]{1,39}$' then raise exception 'a plan key is lowercase letters, digits and underscores, starting with a letter' using errcode = '22023'; end if;
  if v_name is null or char_length(v_name) not between 1 and 40 then raise exception 'a plan name is 1 to 40 characters' using errcode = '22023'; end if;
  insert into platform.plans (key, name, sort) values (v_key, v_name, coalesce((select max(sort) from platform.plans), 0) + 10) returning id into v_id;
  perform platform.log_config('plan_catalog', null, null, null, jsonb_build_object('created', v_name, 'key', v_key));
  return v_id;
end $$;

create function public.platform_rename_plan(p_plan uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text; v_name text := btrim(p_name);
begin
  perform platform.require_admin();
  if v_name is null or char_length(v_name) not between 1 and 40 then raise exception 'a plan name is 1 to 40 characters' using errcode = '22023'; end if;
  select name into v_old from platform.plans where id = p_plan for update;
  if not found then raise exception 'unknown plan' using errcode = 'P0002'; end if;
  update platform.plans set name = v_name where id = p_plan;
  -- the label on each workspace is the plan's name (an ordinary update, as platform_set_plan does)
  update public.tenants set plan = v_name where plan_id = p_plan;
  perform platform.log_config('plan_catalog', null, null, to_jsonb(v_old), jsonb_build_object('renamed_to', v_name));
end $$;

create function public.platform_retire_plan(p_plan uuid, p_retired boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  perform platform.require_admin();
  select name into v_name from platform.plans where id = p_plan for update;
  if not found then raise exception 'unknown plan' using errcode = 'P0002'; end if;
  if p_retired and (select key from platform.plans where id = p_plan) = 'trial' then
    raise exception 'the Trial plan is where new workspaces start and cannot be retired' using errcode = '22023';
  end if;
  update platform.plans set retired_at = case when p_retired then now() else null end where id = p_plan;
  perform platform.log_config('plan_catalog', null, null, null, jsonb_build_object(case when p_retired then 'retired' else 'restored' end, v_name));
end $$;

revoke all on all functions in schema platform from public, anon, authenticated;
grant execute on all functions in schema platform to service_role;
revoke all on function public.platform_account_entitlements(uuid), public.platform_create_plan(text, text), public.platform_rename_plan(uuid, text), public.platform_retire_plan(uuid, boolean) from public, anon;
grant execute on function public.platform_account_entitlements(uuid), public.platform_create_plan(text, text), public.platform_rename_plan(uuid, text), public.platform_retire_plan(uuid, boolean) to authenticated;
