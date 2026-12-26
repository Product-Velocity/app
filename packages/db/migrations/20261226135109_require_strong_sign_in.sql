-- Strong sign-in is required (issue #810, slice 5): a passkey, or a password / email / Google / GitHub sign-in plus the authenticator code.
--
--   * Product Velocity staff: from 2026-12-29 (two days after release, to save recovery codes first).
--   * Admins and approvers of any workspace: 14 days after they became one, or after this migration.
--   * Everybody in a workspace whose admin requires it: 14 days after it was switched on, or after they joined.
--   * A workspace can accept Google and GitHub as strong enough (off by default). Never for staff.
-- A person has one account for all their workspaces, so the strictest one decides. Somebody without a method is not locked out: until they add one they
-- can reach only the functions that add it. The shared demo account, service accounts and the two app-store review accounts are exempt.
-- An assistant's connection stays as it was: approved from a finished sign-in, ended by revoking it.
--
-- Recovery codes now also cover a passkey, because a lost passkey can lock a person out from here on.
-- Replaces (same signatures): identity.needs_second_step (20261226113526) and from 20261226121541: check_request_session, trust_sign_in_method,
-- set_recovery_codes, recovery_codes_left, use_recovery_code, members_two_factor, reset_member_two_factor, platform_members_two_factor,
-- platform_reset_two_factor. In the last seven only "has an authenticator app" became "has an app or a passkey".

alter table public.tenants
  add column require_strong_sign_in boolean not null default false,
  add column require_strong_since timestamptz,
  add column trust_provider_sign_in boolean not null default false;
grant update (require_strong_sign_in, trust_provider_sign_in) on public.tenants to authenticated; -- admins only, by the table's own policy; audited like the rest

create function identity.stamp_require_strong() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not new.require_strong_sign_in then new.require_strong_since := null;
  elsif tg_op = 'INSERT' or not old.require_strong_sign_in then new.require_strong_since := now(); end if;
  return new;
end $$;
create trigger tenants_stamp_require_strong before insert or update of require_strong_sign_in on public.tenants
  for each row execute function identity.stamp_require_strong();

create table identity.elevated_since ( -- when somebody first became an admin or approver anywhere: their 14 days start here, once
  user_id uuid primary key references auth.users (id) on delete cascade,
  since timestamptz not null default now()
);
create table identity.strong_sign_in_exempt (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text not null
);
alter table identity.elevated_since enable row level security; -- no policies: only the definer functions use them
alter table identity.strong_sign_in_exempt enable row level security;
revoke all on identity.elevated_since, identity.strong_sign_in_exempt from public, anon, authenticated;
grant all on identity.elevated_since, identity.strong_sign_in_exempt to service_role;

insert into identity.elevated_since (user_id)
  select distinct m.user_id from public.tenant_members m where m.status = 'active' and (m.role = 'admin' or m.is_approver) and not m.is_service_account;
-- published in docs/30 and docs/33: the reviewers sign in with a password we gave them
insert into identity.strong_sign_in_exempt (user_id, note)
  select u.id, 'app store review account' from auth.users u where lower(u.email) in ('google-review@productvelocity.app', 'anthropic-review@productvelocity.app');

create function identity.note_elevated() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into identity.elevated_since (user_id) values (new.user_id) on conflict do nothing;
  return null;
end $$;
create trigger tenant_members_note_elevated after insert or update of role, is_approver, status on public.tenant_members
  for each row when (new.status = 'active' and (new.role = 'admin' or new.is_approver) and not new.is_service_account)
  execute function identity.note_elevated();

-- From when does this person need a strong sign-in, given how they signed in now? Null: not at all.
create function identity.strong_sign_in_due(u uuid, claims jsonb) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from identity.strong_sign_in_exempt e where e.user_id = u)
                or exists (select 1 from public.tenant_members m where m.user_id = u and m.is_service_account) then null
         else least(
           case when platform.is_admin(u) then timestamptz '2026-12-29 00:00:00+00' end,
           (select min(least(
                     case when m.role = 'admin' or m.is_approver then coalesce(s.since, m.created_at) + interval '14 days' end,
                     case when t.require_strong_sign_in then greatest(t.require_strong_since, m.created_at) + interval '14 days' end))
              from public.tenant_members m join public.tenants t on t.id = m.tenant_id left join identity.elevated_since s on s.user_id = m.user_id
             where m.user_id = u and m.status = 'active' and t.suspended_at is null
               and not (t.trust_provider_sign_in
                        and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(claims -> 'amr') = 'array' then claims -> 'amr' else '[]'::jsonb end) a
                                     where jsonb_typeof(a) = 'object' and a ->> 'method' = 'oauth')))) end
$$;

-- Where this session stands: 'ok', 'code' (enter the app's code), 'passkey' (sign in with the passkey) or 'setup' (add one of the two).
create function identity.sign_in_state(u uuid, claims jsonb) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_app boolean := exists (select 1 from auth.mfa_factors f where f.user_id = u and f.status = 'verified');
begin
  if nullif(claims ->> 'client_id', '') is not null then
    if v_app and not exists (select 1 from public.mcp_connections c where c.user_id = u and c.client_id = claims ->> 'client_id' and c.revoked_at is null) then return 'code'; end if;
    return 'ok';
  end if;
  if identity.session_is_strong(u, claims) then return 'ok'; end if;
  if v_app then return 'code'; end if;
  if coalesce(identity.strong_sign_in_due(u, claims) > now(), true) then return 'ok'; end if;
  -- after a reset (or a recovery code) the passkey they have may be the one they lost
  if exists (select 1 from identity.strong_methods(u) m where m.trusted)
     and not exists (select 1 from identity.two_factor_resets r where r.user_id = u and r.expires_at > now()) then return 'passkey'; end if;
  return 'setup';
end $$;
revoke all on function identity.stamp_require_strong(), identity.note_elevated(), identity.strong_sign_in_due(uuid, jsonb), identity.sign_in_state(uuid, jsonb) from public, anon, authenticated;

create or replace function identity.needs_second_step(u uuid, claims jsonb) returns boolean
language sql stable security definer set search_path = '' as $$ select identity.sign_in_state(u, claims) <> 'ok' $$;

-- For the app. due_at: the day a method will be required of somebody who has none yet, for the reminder.
create function public.sign_in_status() returns table (state text, due_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  state := identity.sign_in_state(auth.uid(), v_claims);
  if state = 'ok' and nullif(v_claims ->> 'client_id', '') is null and not exists (select 1 from identity.strong_methods(auth.uid())) then
    due_at := identity.strong_sign_in_due(auth.uid(), v_claims);
  end if;
  return next;
end $$;
revoke all on function public.sign_in_status() from public, anon;
grant execute on function public.sign_in_status() to authenticated;

-- The code set belongs to the app, or to the newest trusted passkey when there is no app. Only a strong session makes codes.
create or replace function public.set_recovery_codes(p_hashes text[]) returns void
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
  select m.method_id into v_factor from identity.strong_methods(auth.uid()) m where m.trusted order by m.kind = 'totp' desc, m.created_at desc limit 1;
  if v_factor is null then raise exception 'Two-factor is off.' using errcode = 'PV041'; end if;
  if not identity.session_is_strong(auth.uid(), coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)) then
    raise exception 'Sign in with your passkey first' using errcode = '42501';
  end if;
  delete from identity.recovery_codes where user_id = auth.uid();
  delete from identity.recovery_attempts where user_id = auth.uid();
  insert into identity.recovery_codes (user_id, code_hash, factor_id) select auth.uid(), h, v_factor from unnest(p_hashes) h;
  insert into identity.sign_in_changes (user_id, what, actor_id) values (auth.uid(), 'codes_made', auth.uid());
end $$;

create or replace function public.recovery_codes_left() returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from identity.recovery_codes c
    join identity.strong_methods(auth.uid()) f on f.method_id = c.factor_id
   where c.user_id = auth.uid()
$$;

create or replace function public.use_recovery_code(p_hash text) returns text
language plpgsql security definer set search_path = '' as $$
declare a identity.recovery_attempts%rowtype;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if public.is_claude_token() then raise exception 'An assistant cannot change sign-in methods' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('two_factor:' || auth.uid()::text, 0));
  select * into a from identity.recovery_attempts where user_id = auth.uid();
  if a.locked_until > now() then return 'locked'; end if;
  if exists (select 1 from identity.recovery_codes c join identity.strong_methods(auth.uid()) f on f.method_id = c.factor_id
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

create or replace function public.members_two_factor(p_tenant uuid) returns table (member_id uuid, can_reset boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.tenant_members m where m.tenant_id = p_tenant and m.user_id = auth.uid() and m.role = 'admin' and m.status = 'active') then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
    select m.id, m.user_id <> auth.uid() and identity.belongs_only_to(m.user_id, p_tenant) from public.tenant_members m
     where m.tenant_id = p_tenant and m.status in ('active', 'paused') and not m.is_service_account
       and exists (select 1 from identity.strong_methods(m.user_id));
end $$;

create or replace function public.reset_member_two_factor(p_member uuid) returns table (email text, first_name text, workspace text)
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
  if not exists (select 1 from identity.strong_methods(m.user_id)) then raise exception 'Two-factor is off.' using errcode = 'PV041'; end if;
  perform identity.clear_two_factor(m.user_id, interval '7 days');
  delete from auth.sessions where user_id = m.user_id;
  insert into identity.sign_in_changes (user_id, what, actor_id) values (m.user_id, 'reset_by_admin', auth.uid());
  insert into public.audit_log (tenant_id, entity, entity_id, field, old, new, actor_id, via)
  values (m.tenant_id, 'tenant_members', m.id, 'two_factor', '"on"'::jsonb, '"reset"'::jsonb, auth.uid(), 'UI');
  return query select au.email::text, split_part(coalesce(btrim(au.raw_user_meta_data ->> 'full_name'), ''), ' ', 1), t.name
                 from auth.users au, public.tenants t where au.id = m.user_id and t.id = m.tenant_id;
end $$;

create or replace function public.platform_members_two_factor(p_tenant uuid) returns table (member_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform.require_admin();
  return query select m.id from public.tenant_members m
    where m.tenant_id = p_tenant and m.status in ('active', 'paused') and not m.is_service_account and m.user_id <> auth.uid()
      and exists (select 1 from identity.strong_methods(m.user_id));
end $$;

create or replace function public.platform_reset_two_factor(p_member uuid) returns table (email text, first_name text)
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
  if not exists (select 1 from identity.strong_methods(m.user_id)) then raise exception 'Two-factor is off.' using errcode = 'PV041'; end if;
  perform identity.clear_two_factor(m.user_id, interval '7 days');
  delete from auth.sessions where user_id = m.user_id;
  insert into identity.sign_in_changes (user_id, what, actor_id) values (m.user_id, 'reset_by_staff', auth.uid());
  perform platform.log_member_action(m.tenant_id, 'member_two_factor_reset', jsonb_build_object('member', p_member));
  return query select au.email::text, split_part(coalesce(btrim(au.raw_user_meta_data ->> 'full_name'), ''), ' ', 1) from auth.users au where au.id = m.user_id;
end $$;

-- As before, but after a reset a new passkey counts too, not only a new app.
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
  -- or two-factor was just reset (a recovery code, an admin, staff): the person adds a new app or passkey from whatever sign-in they have left
  if not coalesce(v_ok, false)
     and exists (select 1 from identity.two_factor_resets r where r.user_id = auth.uid() and r.expires_at > now() and r.reset_at <= v_new) then
    v_ok := true;
  end if;
  if v_ok then
    insert into identity.trusted_methods (user_id, kind, method_id) values (auth.uid(), p_kind, p_id) on conflict do nothing;
    delete from identity.two_factor_resets where user_id = auth.uid();
  end if;
  return coalesce(v_ok, false);
end $$;

-- As before, plus: rpc/sign_in_status, and in 'setup' the functions that add a method.
create or replace function public.check_request_session() returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  v_path text := ltrim(coalesce(current_setting('request.path', true), ''), '/');
  v_state text;
begin
  if v_claims is null or v_claims ->> 'role' is distinct from 'authenticated' or nullif(v_claims ->> 'sub', '') is null then return; end if;
  v_state := identity.sign_in_state((v_claims ->> 'sub')::uuid, v_claims);
  if v_state = 'ok' then return; end if;
  -- what a half signed-in person may still ask: whether the step is due, what an invitation says (anyone holding its link may), and why an
  -- assistant's connection does not work, and the way back in with a recovery code
  if v_path in ('rpc/session_needs_second_step', 'rpc/sign_in_status', 'rpc/invitation_preview', 'rpc/invitation_account_exists', 'rpc/mcp_authorize', 'rpc/mcp_authorize_all', 'rpc/use_recovery_code') then return; end if;
  if v_state = 'setup' and v_path in ('rpc/trust_sign_in_method', 'rpc/my_trusted_methods', 'rpc/set_recovery_codes', 'rpc/recovery_codes_left') then return; end if;
  raise sqlstate 'PGRST' using
    message = json_build_object('code', 'PV040', 'message', 'Finish two-factor sign-in first.', 'details', null, 'hint', null)::text,
    detail = json_build_object('status', 403, 'headers', json_build_object())::text;
end $$;
notify pgrst, 'reload schema';
