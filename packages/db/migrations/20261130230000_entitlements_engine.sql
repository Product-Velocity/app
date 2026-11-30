-- Entitlements engine (issue #768, docs/decisions/2026-11-30-entitlements-engine.md): plans are data, limits are tracked first and enforced later.
--   platform.plans / platform.plan_entitlements / platform.account_entitlements: edited only through the platform_* functions below (each logged to platform.config_log).
--   platform.resolved_entitlements: one row per workspace, read by tenant_has_feature(), tenant_limit() and tenant_feature_state() (rule 1: one primary-key lookup, never a
--     multi-table lookup per row). Recomputed on every change; a reader past valid_until (an expired account exception) computes live.
--   Modes: track (never blocks), soft (the UI says so, never blocks), hard (the database refuses, PV031). Every seeded row is 'track', so no workspace changes behaviour.
-- tenants.plan stays the label the console and the grid show; tenants.plan_id is the link. No customer-facing table is added (the new tables live in schema platform, which no API role can read).

create table platform.plans (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name text not null unique check (char_length(btrim(name)) between 1 and 40),
  sort integer not null default 100,
  retired_at timestamptz
);

create table platform.plan_entitlements (
  plan_id uuid not null references platform.plans (id) on delete cascade,
  feature text not null check (feature ~ '^[a-z][a-z0-9_]{1,63}$'),
  enabled boolean not null default true,
  limit_value integer check (limit_value is null or limit_value >= 0),
  mode text not null default 'track' check (mode in ('track', 'soft', 'hard')),
  primary key (plan_id, feature)
);

create table platform.account_entitlements (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  feature text not null check (feature ~ '^[a-z][a-z0-9_]{1,63}$'),
  enabled boolean not null default true,
  limit_value integer check (limit_value is null or limit_value >= 0),
  mode text not null default 'track' check (mode in ('track', 'soft', 'hard')),
  expires_at timestamptz,
  note text check (note is null or char_length(note) <= 300),
  primary key (tenant_id, feature)
);

create table platform.resolved_entitlements (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  features jsonb not null default '{}'::jsonb,
  valid_until timestamptz
);

alter table platform.plans enable row level security;
alter table platform.plan_entitlements enable row level security;
alter table platform.account_entitlements enable row level security;
alter table platform.resolved_entitlements enable row level security;
revoke all on platform.plans, platform.plan_entitlements, platform.account_entitlements, platform.resolved_entitlements from public, anon, authenticated;
grant all on platform.plans, platform.plan_entitlements, platform.account_entitlements, platform.resolved_entitlements to service_role;

insert into platform.plans (key, name, sort) values ('trial', 'Trial', 10), ('team', 'Team', 20), ('business', 'Business', 30), ('enterprise', 'Enterprise', 40);
-- the one feature that exists today, on for every plan and only tracked
insert into platform.plan_entitlements (plan_id, feature, enabled, mode) select id, 'branding', true, 'track' from platform.plans;

alter table public.tenants add column plan_id uuid references platform.plans (id) on delete set null;
-- a label-to-link backfill, not a change anyone made: the audit and guard triggers are paused for it, as earlier data migrations do
alter table public.tenants disable trigger user;
update public.tenants t set plan_id = x.id, plan = x.name
  from (select t2.id as tenant, p.id, p.name from public.tenants t2
          join platform.plans p on p.id = coalesce((select p2.id from platform.plans p2 where lower(p2.name) = lower(btrim(t2.plan))), (select p3.id from platform.plans p3 where p3.key = 'trial'))) x
 where x.tenant = t.id;
alter table public.tenants enable trigger user;
create index tenants_plan_id_idx on public.tenants (plan_id);

-- The resolved view of one workspace: {feature: {enabled, limit, mode}}. The account's own exception (not expired) wins over its plan.
create function platform.compute_entitlements(p_tenant uuid) returns table (features jsonb, valid_until timestamptz)
language sql stable security definer set search_path = '' as $$
  with plan_rows as (
    select pe.feature, pe.enabled, pe.limit_value, pe.mode
      from platform.plan_entitlements pe
      join public.tenants t on t.plan_id = pe.plan_id
     where t.id = p_tenant
  ), own as (
    select ae.feature, ae.enabled, ae.limit_value, ae.mode, ae.expires_at
      from platform.account_entitlements ae
     where ae.tenant_id = p_tenant and (ae.expires_at is null or ae.expires_at > now())
  ), merged as (
    select o.feature, o.enabled, o.limit_value, o.mode from own o
    union all
    select p.feature, p.enabled, p.limit_value, p.mode from plan_rows p where p.feature not in (select feature from own)
  )
  select coalesce((select jsonb_object_agg(m.feature, jsonb_build_object('enabled', m.enabled, 'limit', m.limit_value, 'mode', m.mode)) from merged m), '{}'::jsonb),
         (select min(o.expires_at) from own o)
$$;

create function platform.recompute_entitlements(p_tenant uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into platform.resolved_entitlements (tenant_id, features, valid_until)
  select p_tenant, c.features, c.valid_until from platform.compute_entitlements(p_tenant) c
  on conflict (tenant_id) do update set features = excluded.features, valid_until = excluded.valid_until;
end $$;

-- a new workspace starts on Trial; a plan change recomputes
create function platform.tenant_plan_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.plan_id is null then
    select p.id, p.name into new.plan_id, new.plan from platform.plans p
     where p.id = coalesce((select p2.id from platform.plans p2 where lower(p2.name) = lower(btrim(new.plan))), (select p3.id from platform.plans p3 where p3.key = 'trial'));
  end if;
  return new;
end $$;
create trigger m_tenants_plan_defaults before insert on public.tenants for each row execute function platform.tenant_plan_defaults();

create function platform.tenant_plan_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform platform.recompute_entitlements(new.id);
  return new;
end $$;
create trigger z_tenants_plan_recompute after insert or update of plan_id on public.tenants for each row execute function platform.tenant_plan_changed();

insert into platform.resolved_entitlements (tenant_id, features, valid_until)
select t.id, c.features, c.valid_until from public.tenants t cross join lateral platform.compute_entitlements(t.id) c;

-- Readers. A missing or expired cache row is computed live (never written from a STABLE function).
create function platform.entitlement_state(p_tenant uuid, p_feature text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when r.tenant_id is not null and (r.valid_until is null or r.valid_until > now()) then r.features -> p_feature
              else (select c.features -> p_feature from platform.compute_entitlements(p_tenant) c) end
    from (select 1) o left join platform.resolved_entitlements r on r.tenant_id = p_tenant
$$;

-- Same name and signature as before (workspace_brand's guard calls it). Only a 'hard' mode that is off says no.
create or replace function public.tenant_has_feature(p_tenant uuid, p_feature text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select not coalesce((s ->> 'mode') = 'hard' and not coalesce((s ->> 'enabled')::boolean, true), false)
    from (select platform.entitlement_state(p_tenant, p_feature) as s) x
$$;

-- The limit for a feature: null means no limit.
create function public.tenant_limit(p_tenant uuid, p_feature text) returns integer
language sql stable security definer set search_path = '' as $$
  select (platform.entitlement_state(p_tenant, p_feature) ->> 'limit')::integer
   where auth.uid() is null or p_tenant = any(array(select public.my_tenant_ids()))
$$;

-- What the screens need to show a lock or an upgrade note: {enabled, limit, mode, blocked}; a feature nobody configured is on.
create function public.tenant_feature_state(p_tenant uuid, p_feature text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enabled', coalesce((s ->> 'enabled')::boolean, true),
    'limit', s -> 'limit',
    'mode', coalesce(s ->> 'mode', 'track'),
    'blocked', coalesce((s ->> 'mode') = 'hard' and not coalesce((s ->> 'enabled')::boolean, true), false))
    from (select platform.entitlement_state(p_tenant, p_feature) as s) x
   where auth.uid() is null or p_tenant = any(array(select public.my_tenant_ids()))
$$;

-- ---------------------------------------------------------------------------
-- Platform functions (active platform admins only; every change is logged)
-- ---------------------------------------------------------------------------
create function public.platform_plans() returns table (id uuid, key text, name text, sort integer, retired boolean, workspaces integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform.require_admin();
  return query select p.id, p.key, p.name, p.sort, p.retired_at is not null, (select count(*)::integer from public.tenants t where t.plan_id = p.id)
    from platform.plans p order by p.sort, p.name;
end $$;

create function public.platform_plan_entitlements(p_plan uuid) returns table (feature text, enabled boolean, limit_value integer, mode text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform.require_admin();
  return query select pe.feature, pe.enabled, pe.limit_value, pe.mode from platform.plan_entitlements pe where pe.plan_id = p_plan order by pe.feature;
end $$;

-- Replaces the free-text label setter: the plan must be one of the plans above (by name, any case), so the label and the entitlements cannot drift.
create or replace function public.platform_set_plan(p_tenant uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text; v_plan record;
begin
  perform platform.require_admin();
  select plan into v_old from public.tenants where id = p_tenant;
  if not found then raise exception 'unknown account' using errcode = 'P0002'; end if;
  select p.id, p.name into v_plan from platform.plans p where lower(p.name) = lower(btrim(p_plan)) and p.retired_at is null;
  if not found then raise exception 'unknown plan: choose one of the listed plans' using errcode = 'P0002'; end if;
  update public.tenants set plan = v_plan.name, plan_id = v_plan.id where id = p_tenant;
  perform platform.log_config('plan', null, p_tenant, to_jsonb(v_old), to_jsonb(v_plan.name));
end $$;

create function public.platform_set_plan_entitlement(p_plan uuid, p_feature text, p_enabled boolean, p_limit integer, p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; t uuid;
begin
  perform platform.require_admin();
  if not exists (select 1 from platform.plans where id = p_plan) then raise exception 'unknown plan' using errcode = 'P0002'; end if;
  select to_jsonb(pe) - 'plan_id' into v_old from platform.plan_entitlements pe where pe.plan_id = p_plan and pe.feature = p_feature;
  insert into platform.plan_entitlements (plan_id, feature, enabled, limit_value, mode)
  values (p_plan, p_feature, coalesce(p_enabled, true), p_limit, coalesce(p_mode, 'track'))
  on conflict (plan_id, feature) do update set enabled = excluded.enabled, limit_value = excluded.limit_value, mode = excluded.mode;
  for t in select id from public.tenants where plan_id = p_plan loop perform platform.recompute_entitlements(t); end loop;
  perform platform.log_config('plan_entitlement:' || p_feature, null, null, v_old,
    jsonb_build_object('plan', p_plan, 'enabled', coalesce(p_enabled, true), 'limit', p_limit, 'mode', coalesce(p_mode, 'track')));
end $$;

create function public.platform_set_account_entitlement(p_tenant uuid, p_feature text, p_enabled boolean, p_limit integer, p_mode text, p_expires_at timestamptz, p_note text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb;
begin
  perform platform.require_admin();
  if not exists (select 1 from public.tenants where id = p_tenant) then raise exception 'unknown account' using errcode = 'P0002'; end if;
  if p_expires_at is not null and p_expires_at <= now() then raise exception 'the end date must be in the future' using errcode = '22023'; end if;
  select to_jsonb(ae) - 'tenant_id' into v_old from platform.account_entitlements ae where ae.tenant_id = p_tenant and ae.feature = p_feature;
  insert into platform.account_entitlements (tenant_id, feature, enabled, limit_value, mode, expires_at, note)
  values (p_tenant, p_feature, coalesce(p_enabled, true), p_limit, coalesce(p_mode, 'track'), p_expires_at, nullif(btrim(p_note), ''))
  on conflict (tenant_id, feature) do update set enabled = excluded.enabled, limit_value = excluded.limit_value, mode = excluded.mode, expires_at = excluded.expires_at, note = excluded.note;
  perform platform.recompute_entitlements(p_tenant);
  perform platform.log_config('account_entitlement:' || p_feature, null, p_tenant, v_old,
    jsonb_build_object('enabled', coalesce(p_enabled, true), 'limit', p_limit, 'mode', coalesce(p_mode, 'track'), 'expires_at', p_expires_at));
end $$;

create function public.platform_clear_account_entitlement(p_tenant uuid, p_feature text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb;
begin
  perform platform.require_admin();
  select to_jsonb(ae) - 'tenant_id' into v_old from platform.account_entitlements ae where ae.tenant_id = p_tenant and ae.feature = p_feature;
  delete from platform.account_entitlements where tenant_id = p_tenant and feature = p_feature;
  perform platform.recompute_entitlements(p_tenant);
  perform platform.log_config('account_entitlement:' || p_feature, null, p_tenant, v_old, null);
end $$;

revoke all on all functions in schema platform from public, anon, authenticated;
grant execute on all functions in schema platform to service_role;
revoke all on function
  public.tenant_limit(uuid, text), public.tenant_feature_state(uuid, text), public.platform_plans(), public.platform_plan_entitlements(uuid),
  public.platform_set_plan_entitlement(uuid, text, boolean, integer, text),
  public.platform_set_account_entitlement(uuid, text, boolean, integer, text, timestamptz, text), public.platform_clear_account_entitlement(uuid, text)
  from public, anon;
grant execute on function
  public.tenant_limit(uuid, text), public.tenant_feature_state(uuid, text), public.platform_plans(), public.platform_plan_entitlements(uuid),
  public.platform_set_plan_entitlement(uuid, text, boolean, integer, text),
  public.platform_set_account_entitlement(uuid, text, boolean, integer, text, timestamptz, text), public.platform_clear_account_entitlement(uuid, text)
  to authenticated;
-- tenant_has_feature keeps its existing grants (create or replace); the customer-facing readers answer for any workspace they belong to only through the callers that already check membership.
