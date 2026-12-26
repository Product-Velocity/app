-- Who a listed company domain lets in (issue #810, slice 2; Ashu 2026-12-26: no DNS proof). A domain is only typed by an admin, so until now anybody
-- could list a company they have nothing to do with, and its people were added to that workspace as Viewers. From now on a listed domain works
-- only while an ACTIVE ADMIN of the workspace has a confirmed address at it: listing a company needs somebody who works there. The newcomer confirms
-- their own address with a message WE send (a link or a code): a Google or GitHub sign-in alone says the address was theirs at some point, not that
-- they can still read its mail. An account the platform paused takes nobody in.
-- Replaces request_access_by_domain() and link_email_verify() (from 20261126093034): same signatures, only the loops gain these checks.

create function identity.domain_vouched(p_tenant uuid, p_domain text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_members m, identity.verified_emails(m.user_id) e
     where m.tenant_id = p_tenant and m.role = 'admin' and m.status = 'active' and not m.is_service_account
       and split_part(lower(e), '@', 2) = p_domain)
$$;
revoke all on function identity.domain_vouched(uuid, text) from public, anon, authenticated;
grant execute on function identity.domain_vouched(uuid, text) to service_role;

-- The addresses this person may join a company with: verified linked addresses (a code we sent), and the sign-in address when it was confirmed by our
-- own message, at sign-up with a password (an "email" identity) or in this very session (signed in through an emailed link or code).
create function identity.addresses_to_join_with() returns setof text
language sql stable security definer set search_path = '' as $$
  select e.email from identity.emails e where e.user_id = auth.uid() and e.verified_at is not null
  union
  select lower(u.email)::text from auth.users u
   where u.id = auth.uid() and u.email is not null and u.email_confirmed_at is not null
     and (exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email')
          or exists (select 1 from (select nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'amr' as amr) c,
                       jsonb_array_elements(case when jsonb_typeof(c.amr) = 'array' then c.amr else '[]'::jsonb end) a
                      where a ->> 'method' in ('otp', 'magiclink')))
$$;
revoke all on function identity.addresses_to_join_with() from public, anon, authenticated;
grant execute on function identity.addresses_to_join_with() to service_role;

create or replace function public.request_access_by_domain()
returns table (tenant_id uuid, tenant_name text, created boolean, joined boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_email text;
  t record;
  v_new boolean;
  v_primary text;
  v_seen uuid[] := '{}';
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  select lower(u.email) into v_primary from auth.users u where u.id = auth.uid();
  perform set_config('app.via', 'system', true);
  for v_email in select x from identity.addresses_to_join_with() x where position('@' in x) > 0 order by (x = v_primary) desc, x loop
    for t in select x.id, x.name, x.auto_join_authorized_domains as auto from public.tenants x where x.allowed_email_domains @> array[split_part(v_email, '@', 2)] and x.suspended_at is null and identity.domain_vouched(x.id, split_part(v_email, '@', 2)) and not exists (select 1 from public.invitations i where i.tenant_id = x.id and i.accepted_at is null and i.revoked_at is null and i.expires_at > now() and i.email in (select identity.verified_emails(auth.uid()))) order by x.created_at loop
      insert into public.tenant_members (tenant_id, user_id, role, status, requested_via_email)
      values (t.id, auth.uid(), 'viewer', case when t.auto then 'active' else 'requested' end, case when v_email = v_primary then null else v_email end)
      on conflict (tenant_id, user_id) do nothing;
      get diagnostics v_new = row_count;
      if v_new or exists (select 1 from public.tenant_members m where m.tenant_id = t.id and m.user_id = auth.uid() and m.status = 'requested') then
        -- one row per workspace even when several of the person's addresses match it
        if not (t.id = any (v_seen)) then
          v_seen := v_seen || t.id;
          request_access_by_domain.tenant_id := t.id; request_access_by_domain.tenant_name := t.name;
          request_access_by_domain.created := v_new; request_access_by_domain.joined := v_new and t.auto;
          return next;
        end if;
      end if;
    end loop;
  end loop;
end $$;
revoke all on function public.request_access_by_domain() from public, anon;
grant execute on function public.request_access_by_domain() to authenticated;

create or replace function public.link_email_verify(p_email text, p_code text)
returns table (ok boolean, tenant_id uuid, tenant_name text, created boolean, joined boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_row identity.emails;
  v_new boolean;
  v_any boolean := false;
  t record;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v_row from identity.emails where user_id = auth.uid() and email = v_email for update;
  if not found or v_row.verified_at is not null or v_row.code_hash is null
     or v_row.code_expires_at < now() or v_row.code_attempts >= 5 then
    return query select false, null::uuid, null::text, false, false;
    return;
  end if;
  if v_row.code_hash <> encode(sha256(convert_to(coalesce(btrim(p_code), ''), 'utf8')), 'hex')
     or exists (select 1 from identity.emails e where e.email = v_email and e.verified_at is not null) then
    update identity.emails set code_attempts = code_attempts + 1 where id = v_row.id;
    return query select false, null::uuid, null::text, false, false;
    return;
  end if;
  update identity.emails set verified_at = now(), code_hash = null, code_expires_at = null, code_attempts = 0 where id = v_row.id;
  perform set_config('app.via', 'system', true);
  for t in select x.id, x.name, x.auto_join_authorized_domains as auto from public.tenants x where x.allowed_email_domains @> array[split_part(v_email, '@', 2)] and x.suspended_at is null and identity.domain_vouched(x.id, split_part(v_email, '@', 2)) and not exists (select 1 from public.invitations i where i.tenant_id = x.id and i.accepted_at is null and i.revoked_at is null and i.expires_at > now() and i.email in (select identity.verified_emails(auth.uid()))) order by x.created_at loop
    insert into public.tenant_members (tenant_id, user_id, role, status, requested_via_email)
    values (t.id, auth.uid(), 'viewer', case when t.auto then 'active' else 'requested' end, v_email)
    on conflict (tenant_id, user_id) do nothing;
    get diagnostics v_new = row_count;
    if v_new then
      v_any := true;
      return query select true, t.id, t.name, true, t.auto;
    end if;
  end loop;
  if not v_any then
    return query select true, null::uuid, null::text, false, false;
  end if;
end $$;
revoke all on function public.link_email_verify(text, text) from public, anon;
grant execute on function public.link_email_verify(text, text) to authenticated;

-- Workspaces at the caller's own company that they are not in yet. Shown only to a person with a confirmed address at the domain. Nothing is joined
-- here. needs_code: the address still has to be confirmed by our email. Somebody paused, revoked or waiting there is not offered it again.
create function public.company_workspaces() returns table (tenant_id uuid, tenant_name text, joins_at_once boolean, needs_code boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.name, t.auto_join_authorized_domains,
         not exists (select 1 from identity.addresses_to_join_with() e where split_part(e, '@', 2) = any (t.allowed_email_domains) and identity.domain_vouched(t.id, split_part(e, '@', 2)))
    from public.tenants t
   where auth.uid() is not null and not public.is_claude_token() and t.suspended_at is null
     and exists (select 1 from identity.verified_emails(auth.uid()) e
                  where t.allowed_email_domains @> array[split_part(e, '@', 2)] and identity.domain_vouched(t.id, split_part(e, '@', 2)))
     and not exists (select 1 from public.tenant_members m where m.tenant_id = t.id and m.user_id = auth.uid())
     and not exists (select 1 from public.invitations i where i.tenant_id = t.id and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
                        and i.email in (select identity.verified_emails(auth.uid())))
   order by t.created_at
$$;
revoke all on function public.company_workspaces() from public, anon;
grant execute on function public.company_workspaces() to authenticated;

-- For the settings page: which listed domains work. Admins of the workspace only.
create function public.workspace_domain_states(p_tenant uuid) returns table (domain text, works boolean)
language sql stable security definer set search_path = '' as $$
  select d, identity.domain_vouched(t.id, d) from public.tenants t, unnest(t.allowed_email_domains) d
   where t.id = p_tenant and t.id in (select public.my_admin_tenant_ids())
$$;
revoke all on function public.workspace_domain_states(uuid) from public, anon;
grant execute on function public.workspace_domain_states(uuid) to authenticated;
notify pgrst, 'reload schema';
