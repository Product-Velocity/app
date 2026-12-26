-- Getting back in after losing the authenticator app (issue #810, slice 3): recovery codes, and a reset by an admin or by Product Velocity staff.
--
--   * Recovery codes: ten one-time codes made when two-factor is switched on. Only sha256 hashes are kept (each code carries 80 random bits). A code
--     belongs to the authenticator app it was made for: using one removes that app and every other code, in one transaction, so the person is in and
--     sets up a new app. Ten wrong tries lock the codes for 15 minutes.
--   * Reset (Ashu, 2026-12-26, docs/decisions/2026-12-26-two-factor-reset.md): an account covers every workspace of the person, so a workspace admin
--     may reset only somebody who belongs to that workspace alone; staff do the rest. Nobody resets their own, and an assistant can do none of this.
--     A reset removes the app and the codes and signs the person out everywhere. Passkeys stay.
-- Replaces public.trust_sign_in_method and public.check_request_session (both from 20261226113526); one addition each, marked below.

create table identity.recovery_codes (
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  factor_id uuid not null, -- the authenticator app the code stands in for
  created_at timestamptz not null default now(),
  primary key (user_id, code_hash)
);
create table identity.recovery_attempts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  failed integer not null default 0,
  locked_until timestamptz
);
create table identity.two_factor_resets ( -- lets the person add a new app although the sign-in they have left proves only one thing
  user_id uuid primary key references auth.users (id) on delete cascade,
  reset_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create table identity.sign_in_changes ( -- the person's own record; what an admin or staff member did is also in their audit log
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  what text not null check (what in ('codes_made', 'code_used', 'reset_by_admin', 'reset_by_staff')),
  actor_id uuid,
  at timestamptz not null default now()
);
create index sign_in_changes_user_idx on identity.sign_in_changes (user_id, at desc);
alter table identity.recovery_codes enable row level security; -- no policies on any of the four: only the definer functions below use them
alter table identity.recovery_attempts enable row level security;
alter table identity.two_factor_resets enable row level security;
alter table identity.sign_in_changes enable row level security;
revoke all on identity.recovery_codes, identity.recovery_attempts, identity.two_factor_resets, identity.sign_in_changes from public, anon, authenticated;
grant all on identity.recovery_codes, identity.recovery_attempts, identity.two_factor_resets, identity.sign_in_changes to service_role;

-- The one place that takes two-factor off somebody who cannot do it themselves.
create function identity.clear_two_factor(u uuid, p_grace interval) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.mfa_factors where user_id = u;
  delete from identity.trusted_methods where user_id = u and kind = 'totp';
  delete from identity.recovery_codes where user_id = u;
  delete from identity.recovery_attempts where user_id = u;
  insert into identity.two_factor_resets (user_id, reset_at, expires_at) values (u, now(), now() + p_grace)
    on conflict (user_id) do update set reset_at = excluded.reset_at, expires_at = excluded.expires_at;
end $$;

-- May a workspace admin reset this person? Only when the account opens nothing outside this workspace.
create function identity.belongs_only_to(u uuid, t uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenant_members m where m.user_id = u and m.tenant_id = t and m.status in ('active', 'paused') and not m.is_service_account)
     and not exists (select 1 from public.tenant_members m where m.user_id = u and m.tenant_id <> t and m.status in ('active', 'paused'))
     and not platform.is_admin(u)
$$;
revoke all on function identity.clear_two_factor(uuid, interval), identity.belongs_only_to(uuid, uuid) from public, anon, authenticated;

-- A new set (hashes only); the old set stops working.
create function public.set_recovery_codes(p_hashes text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_factor uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if public.is_claude_token() then raise exception 'An assistant cannot change sign-in methods' using errcode = '42501'; end if;
  if public.session_needs_second_step() then raise exception 'Finish two-factor sign-in first' using errcode = '42501'; end if;
  if coalesce(cardinality(p_hashes), 0) <> 10 or (select count(distinct h) from unnest(p_hashes) h where h ~ '^[0-9a-f]{64}$') <> 10 then
    raise exception 'Bad codes.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('two_factor:' || auth.uid()::text, 0));
  select m.method_id into v_factor from identity.strong_methods(auth.uid()) m where m.kind = 'totp' and m.trusted order by m.created_at desc limit 1;
  if v_factor is null then raise exception 'Two-factor is off.' using errcode = 'PV041'; end if;
  delete from identity.recovery_codes where user_id = auth.uid();
  delete from identity.recovery_attempts where user_id = auth.uid();
  insert into identity.recovery_codes (user_id, code_hash, factor_id) select auth.uid(), h, v_factor from unnest(p_hashes) h;
  insert into identity.sign_in_changes (user_id, what, actor_id) values (auth.uid(), 'codes_made', auth.uid());
end $$;

-- How many codes would work now.
create function public.recovery_codes_left() returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from identity.recovery_codes c
    join auth.mfa_factors f on f.id = c.factor_id and f.user_id = c.user_id and f.status = 'verified'
   where c.user_id = auth.uid()
$$;

-- From the code step of sign-in. 'ok' (two-factor is off now, set it up again), 'wrong' or 'locked'. Never raises for a wrong code: the count must be kept.
create function public.use_recovery_code(p_hash text) returns text
language plpgsql security definer set search_path = '' as $$
declare a identity.recovery_attempts%rowtype;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if public.is_claude_token() then raise exception 'An assistant cannot change sign-in methods' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('two_factor:' || auth.uid()::text, 0));
  select * into a from identity.recovery_attempts where user_id = auth.uid();
  if a.locked_until > now() then return 'locked'; end if;
  if exists (select 1 from identity.recovery_codes c join auth.mfa_factors f on f.id = c.factor_id and f.user_id = c.user_id and f.status = 'verified'
              where c.user_id = auth.uid() and c.code_hash = p_hash) then
    perform identity.clear_two_factor(auth.uid(), interval '1 day');
    insert into identity.sign_in_changes (user_id, what, actor_id) values (auth.uid(), 'code_used', auth.uid());
    return 'ok';
  end if;
  insert into identity.recovery_attempts as r (user_id, failed) values (auth.uid(), 1)
    on conflict (user_id) do update set failed = case when r.failed >= 9 then 0 else r.failed + 1 end,
                                        locked_until = case when r.failed >= 9 then now() + interval '15 minutes' end;
  return 'wrong';
end $$;

-- For the Members page: who has two-factor on, and whether this admin may reset it.
create function public.members_two_factor(p_tenant uuid) returns table (member_id uuid, can_reset boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.tenant_members m where m.tenant_id = p_tenant and m.user_id = auth.uid() and m.role = 'admin' and m.status = 'active') then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
    select m.id, m.user_id <> auth.uid() and identity.belongs_only_to(m.user_id, p_tenant) from public.tenant_members m
     where m.tenant_id = p_tenant and m.status in ('active', 'paused') and not m.is_service_account
       and exists (select 1 from auth.mfa_factors f where f.user_id = m.user_id and f.status = 'verified');
end $$;

-- Returns who to tell: the person always gets an email about it.
create function public.reset_member_two_factor(p_member uuid) returns table (email text, first_name text, workspace text)
language plpgsql security definer set search_path = '' as $$
declare m public.tenant_members%rowtype;
begin
  if auth.uid() is null or public.is_claude_token() or public.session_needs_second_step() then raise exception 'admins only' using errcode = '42501'; end if;
  select * into m from public.tenant_members where id = p_member for update;
  -- the admin's own membership, never a staff entry; an unknown id and another workspace's member read the same
  if not found or not exists (select 1 from public.tenant_members me join public.tenants x on x.id = me.tenant_id
                               where me.tenant_id = m.tenant_id and me.user_id = auth.uid() and me.role = 'admin' and me.status = 'active' and x.suspended_at is null) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if m.user_id = auth.uid() then raise exception 'not your own' using errcode = 'PV042'; end if;
  perform pg_advisory_xact_lock(hashtextextended('two_factor:' || m.user_id::text, 0));
  if not identity.belongs_only_to(m.user_id, m.tenant_id) then raise exception 'Product Velocity has to do this one' using errcode = 'PV043'; end if;
  if not exists (select 1 from auth.mfa_factors f where f.user_id = m.user_id and f.status = 'verified') then raise exception 'Two-factor is off.' using errcode = 'PV041'; end if;
  perform identity.clear_two_factor(m.user_id, interval '7 days');
  delete from auth.sessions where user_id = m.user_id;
  insert into identity.sign_in_changes (user_id, what, actor_id) values (m.user_id, 'reset_by_admin', auth.uid());
  insert into public.audit_log (tenant_id, entity, entity_id, field, old, new, actor_id, via)
  values (m.tenant_id, 'tenant_members', m.id, 'two_factor', '"on"'::jsonb, '"reset"'::jsonb, auth.uid(), 'UI');
  return query select au.email::text, split_part(coalesce(btrim(au.raw_user_meta_data ->> 'full_name'), ''), ' ', 1), t.name
                 from auth.users au, public.tenants t where au.id = m.user_id and t.id = m.tenant_id;
end $$;

create function public.platform_members_two_factor(p_tenant uuid) returns table (member_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform.require_admin();
  return query select m.id from public.tenant_members m
    where m.tenant_id = p_tenant and m.status in ('active', 'paused') and not m.is_service_account and m.user_id <> auth.uid()
      and exists (select 1 from auth.mfa_factors f where f.user_id = m.user_id and f.status = 'verified');
end $$;

-- Staff: anybody but themselves. Same guard as their other member actions (recent sign-in, not read-only); recorded in the platform's own log.
create function public.platform_reset_two_factor(p_member uuid) returns table (email text, first_name text)
language plpgsql security definer set search_path = '' as $$
declare m public.tenant_members%rowtype;
begin
  if public.is_claude_token() or public.session_needs_second_step() then raise exception 'platform admins only' using errcode = '42501'; end if;
  perform platform.require_admin();
  select * into m from public.tenant_members where id = p_member for update;
  if not found then raise exception 'unknown member' using errcode = 'P0002'; end if;
  perform platform.member_action_guard(m.tenant_id);
  if m.is_service_account or m.status not in ('active', 'paused') then raise exception 'not allowed for this person' using errcode = 'PV027'; end if;
  if m.user_id = auth.uid() then raise exception 'not your own' using errcode = 'PV042'; end if;
  perform pg_advisory_xact_lock(hashtextextended('two_factor:' || m.user_id::text, 0));
  if not exists (select 1 from auth.mfa_factors f where f.user_id = m.user_id and f.status = 'verified') then raise exception 'Two-factor is off.' using errcode = 'PV041'; end if;
  perform identity.clear_two_factor(m.user_id, interval '7 days');
  delete from auth.sessions where user_id = m.user_id;
  insert into identity.sign_in_changes (user_id, what, actor_id) values (m.user_id, 'reset_by_staff', auth.uid());
  perform platform.log_member_action(m.tenant_id, 'member_two_factor_reset', jsonb_build_object('member', p_member));
  return query select au.email::text, split_part(coalesce(btrim(au.raw_user_meta_data ->> 'full_name'), ''), ' ', 1) from auth.users au where au.id = m.user_id;
end $$;

revoke all on function public.set_recovery_codes(text[]), public.recovery_codes_left(), public.use_recovery_code(text), public.members_two_factor(uuid),
  public.reset_member_two_factor(uuid), public.platform_members_two_factor(uuid), public.platform_reset_two_factor(uuid) from public, anon;
grant execute on function public.set_recovery_codes(text[]), public.recovery_codes_left(), public.use_recovery_code(text), public.members_two_factor(uuid),
  public.reset_member_two_factor(uuid), public.platform_members_two_factor(uuid), public.platform_reset_two_factor(uuid) to authenticated;

-- As before, plus: after a reset the person may add a new app.
create or replace function public.trust_sign_in_method(p_kind text, p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
  v_new timestamptz;
  v_passkey_at timestamptz;
  v_ok boolean;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if public.is_claude_token() then raise exception 'An assistant cannot change sign-in methods' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('trust_sign_in_method:' || auth.uid()::text, 0));
  select m.created_at, m.trusted into v_new, v_ok from identity.strong_methods(auth.uid()) m where m.kind = p_kind and m.method_id = p_id;
  if v_new is null then return false; end if; -- not this person's, or gone
  if v_ok then return true; end if;

  if not exists (select 1 from identity.strong_methods(auth.uid()) m where not (m.kind = p_kind and m.method_id = p_id)) then
    v_ok := true; -- the very first one
  else
    -- a sign-in that used a passkey older than the new method, with every other passkey trusted
    select max(to_timestamp((a ->> 'timestamp')::bigint)) into v_passkey_at
      from jsonb_array_elements(case when jsonb_typeof(v_claims -> 'amr') = 'array' then v_claims -> 'amr' else '[]'::jsonb end) a
     where jsonb_typeof(a) = 'object' and a ->> 'method' = 'passkey';
    v_ok := (v_passkey_at is not null and v_passkey_at <= v_new
             and exists (select 1 from identity.strong_methods(auth.uid()) m where m.kind = 'passkey' and m.trusted)
             and not exists (select 1 from identity.strong_methods(auth.uid()) m where m.kind = 'passkey' and not m.trusted and not (p_kind = 'passkey' and m.method_id = p_id)))
         -- or the code of an authenticator app that is itself trusted
         or (p_kind = 'passkey' and v_claims ->> 'aal' = 'aal2'
             and exists (select 1 from identity.strong_methods(auth.uid()) m where m.kind = 'totp' and m.trusted)
             and not exists (select 1 from identity.strong_methods(auth.uid()) m where m.kind = 'totp' and not m.trusted));
  end if;
  -- or two-factor was just reset (a recovery code, an admin, staff): the person sets up a new app from whatever sign-in they have left
  if not coalesce(v_ok, false) and p_kind = 'totp'
     and exists (select 1 from identity.two_factor_resets r where r.user_id = auth.uid() and r.expires_at > now() and r.reset_at <= v_new) then
    v_ok := true;
  end if;
  if v_ok then
    insert into identity.trusted_methods (user_id, kind, method_id) values (auth.uid(), p_kind, p_id) on conflict do nothing;
    if p_kind = 'totp' then delete from identity.two_factor_resets where user_id = auth.uid(); end if;
  end if;
  return coalesce(v_ok, false);
end $$;

-- As before, plus: rpc/use_recovery_code.
create or replace function public.check_request_session() returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  if v_claims is null or v_claims ->> 'role' is distinct from 'authenticated' or nullif(v_claims ->> 'sub', '') is null then return; end if;
  if not identity.needs_second_step((v_claims ->> 'sub')::uuid, v_claims) then return; end if;
  -- what a half signed-in person may still ask: whether the step is due, what an invitation says (anyone holding its link may), and why an
  -- assistant's connection does not work, and the way back in with a recovery code
  if ltrim(coalesce(current_setting('request.path', true), ''), '/') in
     ('rpc/session_needs_second_step', 'rpc/invitation_preview', 'rpc/invitation_account_exists', 'rpc/mcp_authorize', 'rpc/mcp_authorize_all', 'rpc/use_recovery_code') then return; end if;
  raise sqlstate 'PGRST' using
    message = json_build_object('code', 'PV040', 'message', 'Finish two-factor sign-in first.', 'details', null, 'hint', null)::text,
    detail = json_build_object('status', 403, 'headers', json_build_object())::text;
end $$;
notify pgrst, 'reload schema';
