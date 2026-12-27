-- A company address is the company's (issue #831, Ashu 2026-12-26).
--
--   * While somebody who is not an admin belongs to a workspace whose authorized domains include their sign-in address (and that domain works: an
--     admin has a confirmed address at it), they cannot swap that address for another one. An admin of the workspace can allow a change for 7 days;
--     the person makes it themselves, with their own password and a link to the new address. An admin never types the new address: that would let them
--     take over somebody's account, an Approver's included.
--   * The rule sits on auth.users, because the sign-in service can be called without going through the app.
--   * Every change of a sign-in address is in the audit log of each workspace the person belongs to.
--   * A linked address outside the company's domains does not sign in to a managed account.
-- Functions replaced by this migration: public.resolve_sign_in_email (from 0052, same signature).

create table identity.email_change_allowances (
  user_id uuid not null references auth.users (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  allowed_by uuid references auth.users (id) on delete set null,
  expires_at timestamptz not null,
  primary key (user_id, tenant_id)
);
create index email_change_allowances_tenant_idx on identity.email_change_allowances (tenant_id);
alter table identity.email_change_allowances enable row level security; -- no policies: only the functions below read and write it
revoke all on identity.email_change_allowances from public, anon, authenticated;
grant all on identity.email_change_allowances to service_role;

-- The workspaces that manage this person's sign-in address.
create function identity.managing_workspaces(u uuid) returns table (tenant_id uuid, tenant_name text, domains text[], allowed_until timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.id, t.name, t.allowed_email_domains, a.expires_at
    from auth.users au
    join public.tenant_members m on m.user_id = au.id and m.status in ('active', 'paused') and m.role <> 'admin' and not m.is_service_account
    join public.tenants t on t.id = m.tenant_id and t.allowed_email_domains @> array[split_part(lower(au.email), '@', 2)]
    left join identity.email_change_allowances a on a.user_id = au.id and a.tenant_id = t.id and a.expires_at > now()
   where au.id = u and au.email is not null and identity.domain_vouched(t.id, split_part(lower(au.email), '@', 2))
   order by t.created_at
$$;

create function identity.guard_sign_in_address() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from identity.managing_workspaces(old.id) w where w.allowed_until is null) then
    raise exception 'This address is managed by a workspace. Ask an admin to allow a change.' using errcode = 'PV045';
  end if;
  return new;
end $$;
create trigger users_guard_sign_in_address before update of email, email_change on auth.users
  for each row when (lower(new.email) is distinct from lower(old.email)
                     or (coalesce(new.email_change, '') <> '' and lower(new.email_change) is distinct from lower(old.email_change)))
  execute function identity.guard_sign_in_address();

create function identity.record_sign_in_address() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log (tenant_id, entity, entity_id, field, old, new, actor_id, via)
  select m.tenant_id, 'tenant_members', m.id, 'sign_in_address', to_jsonb(old.email::text), to_jsonb(new.email::text), new.id, 'UI'
    from public.tenant_members m where m.user_id = new.id and m.status in ('active', 'paused');
  delete from identity.email_change_allowances where user_id = new.id; -- good for one change
  return null;
end $$;
create trigger users_record_sign_in_address after update of email on auth.users
  for each row when (old.email is not null and lower(new.email) is distinct from lower(old.email))
  execute function identity.record_sign_in_address();

-- For the person's own Account page, and for hiding "New workspace".
create function public.my_managed_address() returns table (tenant_name text, domains text[], allowed_until timestamptz)
language sql stable security definer set search_path = '' as $$
  select w.tenant_name, w.domains, w.allowed_until from identity.managing_workspaces(auth.uid()) w
   where auth.uid() is not null and not public.is_claude_token()
$$;

-- For Members: whose address this workspace manages, and until when a change is allowed. Admins of the workspace only.
create function public.members_managed_address(p_tenant uuid) returns table (member_id uuid, allowed_until timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.id, w.allowed_until
    from public.tenant_members m cross join lateral identity.managing_workspaces(m.user_id) w
   where m.tenant_id = p_tenant and w.tenant_id = p_tenant
     and p_tenant in (select public.my_admin_tenant_ids()) and not public.is_claude_token()
$$;

create function public.allow_address_change(p_member uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare m public.tenant_members%rowtype; v_until timestamptz := now() + interval '7 days';
begin
  if auth.uid() is null or public.is_claude_token() or public.session_needs_second_step() then raise exception 'admins only' using errcode = '42501'; end if;
  select * into m from public.tenant_members where id = p_member for update;
  -- the admin's own membership, never a staff entry; an unknown id and another workspace's member read the same
  if not found or not exists (select 1 from public.tenant_members me join public.tenants x on x.id = me.tenant_id
                               where me.tenant_id = m.tenant_id and me.user_id = auth.uid() and me.role = 'admin' and me.status = 'active' and x.suspended_at is null) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if not public.signed_in_lately() then raise exception 'Sign in again to change this.' using errcode = 'PV044'; end if;
  if not exists (select 1 from identity.managing_workspaces(m.user_id) w where w.tenant_id = m.tenant_id) then
    raise exception 'This workspace does not manage that address.' using errcode = 'PV046';
  end if;
  insert into identity.email_change_allowances (user_id, tenant_id, allowed_by, expires_at) values (m.user_id, m.tenant_id, auth.uid(), v_until)
    on conflict (user_id, tenant_id) do update set allowed_by = excluded.allowed_by, expires_at = excluded.expires_at;
  insert into public.audit_log (tenant_id, entity, entity_id, field, old, new, actor_id, via)
  values (m.tenant_id, 'tenant_members', m.id, 'address_change_allowed_until', null, to_jsonb(v_until), auth.uid(), 'UI');
  return v_until;
end $$;

-- As before, except: a managed account opens only with an address at a domain of the workspace that manages it.
create or replace function public.resolve_sign_in_email(p_email text) returns text
language sql stable security definer set search_path = '' as $$
  select au.email::text from identity.emails e join auth.users au on au.id = e.user_id
   where e.email = lower(btrim(coalesce(p_email, ''))) and e.verified_at is not null
     and not exists (select 1 from identity.managing_workspaces(e.user_id) w where not (w.domains @> array[split_part(e.email, '@', 2)]))
$$;

revoke all on function identity.managing_workspaces(uuid), identity.guard_sign_in_address(), identity.record_sign_in_address() from public, anon, authenticated;
grant execute on function identity.managing_workspaces(uuid) to service_role;
revoke all on function public.my_managed_address(), public.members_managed_address(uuid), public.allow_address_change(uuid) from public, anon;
grant execute on function public.my_managed_address(), public.members_managed_address(uuid), public.allow_address_change(uuid) to authenticated;
notify pgrst, 'reload schema';
