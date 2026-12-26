-- Two-factor is enforced by the database (issue #810, slice 1). Until now only the app's pages asked for the second step: a session opened with
-- just a password could call the Data API directly, or an API route, and read everything the person can read.
--
-- How: PostgREST runs public.check_request_session() before EVERY Data API request (pgrst.db_pre_request), so every table, view and function is
-- covered at one place. Row-level security stays as it is. Storage and Realtime give signed-in people nothing (no storage policies, no published
-- tables), so the Data API is the only door.
--
-- What counts as a finished sign-in for a person with a verified authenticator app:
--   * the code was entered (aal2), or
--   * a TRUSTED passkey was used: a passkey is a device plus a face, fingerprint or PIN, so asking for a code on top adds nothing. Supabase
--     itself calls it aal1, and lets any session add a passkey; a stolen password must not be enough to add one and then skip the code. So a method
--     is trusted only when it was added from a finished sign-in (or is the person's very first one). An untrusted one still works, with the code.
--   * an AI assistant's token whose connection is live: the person approved it from a finished sign-in (mcp_connect* pass through this same check).
-- People without two-factor see no difference in this slice. New functions only; no existing function is replaced.

create table identity.trusted_methods (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('passkey', 'totp')),
  method_id uuid not null,
  trusted_at timestamptz not null default now(),
  primary key (user_id, kind, method_id)
);
alter table identity.trusted_methods enable row level security; -- no policies: only the definer functions below read or write it
revoke all on identity.trusted_methods from public, anon, authenticated;
grant all on identity.trusted_methods to service_role;

-- everything people already have was added by them before this rule existed
insert into identity.trusted_methods (user_id, kind, method_id) select c.user_id, 'passkey', c.id from auth.webauthn_credentials c;
insert into identity.trusted_methods (user_id, kind, method_id) select f.user_id, 'totp', f.id from auth.mfa_factors f where f.status = 'verified' and f.factor_type = 'totp';

-- The person's sign-in methods that count as strong, with whether they are trusted. Deleted methods drop out by themselves.
create function identity.strong_methods(u uuid) returns table (kind text, method_id uuid, created_at timestamptz, trusted boolean)
language sql stable security definer set search_path = '' as $$
  select x.kind, x.id, x.created_at,
         exists (select 1 from identity.trusted_methods t where t.user_id = u and t.kind = x.kind and t.method_id = x.id)
    from (select 'passkey'::text as kind, c.id, c.created_at from auth.webauthn_credentials c where c.user_id = u
          union all
          select 'totp', f.id, f.created_at from auth.mfa_factors f where f.user_id = u and f.status = 'verified') x
$$;

-- Did this session prove more than one factor? The token does not say WHICH passkey or code was used, so one untrusted method of a kind makes that
-- kind not count until it is trusted or removed. A person with no trusted method at all (none confirmed yet) is taken at the code's word.
create function identity.session_is_strong(u uuid, claims jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  with m as (select * from identity.strong_methods(u))
  select (coalesce(claims ->> 'aal', 'aal1') = 'aal2'
          and (not exists (select 1 from m where trusted) or not exists (select 1 from m where kind = 'totp' and not trusted)))
      or (exists (select 1 from jsonb_array_elements(case when jsonb_typeof(claims -> 'amr') = 'array' then claims -> 'amr' else '[]'::jsonb end) a
                   where jsonb_typeof(a) = 'object' and a ->> 'method' = 'passkey')
          and exists (select 1 from m where kind = 'passkey' and trusted)
          and not exists (select 1 from m where kind = 'passkey' and not trusted))
$$;

-- Must this session still do the second step?
create function identity.needs_second_step(u uuid, claims jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.mfa_factors f where f.user_id = u and f.status = 'verified')
     and case when nullif(claims ->> 'client_id', '') is not null
              then not exists (select 1 from public.mcp_connections c where c.user_id = u and c.client_id = claims ->> 'client_id' and c.revoked_at is null)
              else not identity.session_is_strong(u, claims) end
$$;
revoke all on function identity.strong_methods(uuid), identity.session_is_strong(uuid, jsonb), identity.needs_second_step(uuid, jsonb) from public, anon, authenticated;

-- For the app: the same answer the gate below uses, so the pages and the database can never disagree.
create function public.session_needs_second_step() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and identity.needs_second_step(auth.uid(), coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb))
$$;
revoke all on function public.session_needs_second_step() from public, anon;
grant execute on function public.session_needs_second_step() to authenticated;

-- Trust a passkey or authenticator app that was just added. True when it is trusted now.
create function public.trust_sign_in_method(p_kind text, p_id uuid) returns boolean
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
  if v_ok then
    insert into identity.trusted_methods (user_id, kind, method_id) values (auth.uid(), p_kind, p_id) on conflict do nothing;
  end if;
  return coalesce(v_ok, false);
end $$;
revoke all on function public.trust_sign_in_method(text, uuid) from public, anon;
grant execute on function public.trust_sign_in_method(text, uuid) to authenticated;

-- Which of my passkeys are trusted (the Security page marks the others "asks for a code").
create function public.my_trusted_methods() returns table (kind text, method_id uuid)
language sql stable security definer set search_path = '' as $$
  select m.kind, m.method_id from identity.strong_methods(auth.uid()) m where m.trusted
$$;
revoke all on function public.my_trusted_methods() from public, anon;
grant execute on function public.my_trusted_methods() to authenticated;

-- The gate. Runs before every Data API request; costs one indexed lookup for people without two-factor.
create function public.check_request_session() returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  if v_claims is null or v_claims ->> 'role' is distinct from 'authenticated' or nullif(v_claims ->> 'sub', '') is null then return; end if;
  if not identity.needs_second_step((v_claims ->> 'sub')::uuid, v_claims) then return; end if;
  -- what a half signed-in person may still ask: whether the step is due, what an invitation says (anyone holding its link may), and why an
  -- assistant's connection does not work
  if ltrim(coalesce(current_setting('request.path', true), ''), '/') in
     ('rpc/session_needs_second_step', 'rpc/invitation_preview', 'rpc/invitation_account_exists', 'rpc/mcp_authorize', 'rpc/mcp_authorize_all') then return; end if;
  raise sqlstate 'PGRST' using
    message = json_build_object('code', 'PV040', 'message', 'Finish two-factor sign-in first.', 'details', null, 'hint', null)::text,
    detail = json_build_object('status', 403, 'headers', json_build_object())::text;
end $$;
revoke all on function public.check_request_session() from public;
grant execute on function public.check_request_session() to anon, authenticated, service_role;

do $$ begin
  -- the role exists on Supabase, not on a plain test Postgres
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'alter role authenticator set pgrst.db_pre_request = ''public.check_request_session''';
  end if;
end $$;
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
