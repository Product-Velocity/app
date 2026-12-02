-- Platform staff access, as decided by Ashu on 2026-12-02 (issue #786, docs/decisions/2026-12-02-platform-staff-access.md): staff have full access to an account and what they do is
-- recorded in the platform's own log, not in the account's audit log, so workspace admins and members no longer see it.
--   * platform.staff_audit_log: the same columns as public.audit_log, readable only through platform functions (no API role has a grant), append-only like the audit log.
--   * public.audit_log_snapshot() (the BEFORE INSERT trigger every audit row passes through): a row made by a platform admin who is not a member of the account, and every
--     'platform_access' row (entering, leaving, console member actions, limits), is written to platform.staff_audit_log and NOT to public.audit_log. Same attribution as before.
--   * The rows already in public.audit_log that are staff's are MOVED to the new table with their ids (nothing is deleted from the record; it is moved out of the customer's sight).
--   * public.platform_audit_search() reads both tables, so the platform console shows the whole record.
--   * public.platform_set_member_role(): staff may change a member's role, Admin included, with the guards the console's other member actions have (write level, a sign-in within
--     15 minutes). It never touches Approver; the last active admin of an account is still protected (PV003); service accounts are not changed here.
-- Staff still never approve a gate or hold Approver, never send as the customer and never read integration secrets (rules 3 and 10, unchanged). Nothing here loosens tenant RLS.

create table platform.staff_audit_log (like public.audit_log including defaults including identity including constraints);
create index staff_audit_log_tenant_idx on platform.staff_audit_log (tenant_id, id desc);
create index staff_audit_log_at_idx on platform.staff_audit_log (at);
create trigger staff_audit_log_no_update_delete before update or delete on platform.staff_audit_log
  for each row execute function public.audit_log_append_only();
create trigger staff_audit_log_no_truncate before truncate on platform.staff_audit_log
  for each statement execute function public.audit_log_append_only();
alter table platform.staff_audit_log enable row level security;
revoke all on platform.staff_audit_log from public, anon, authenticated;
grant all on platform.staff_audit_log to service_role;

-- Move what is already there. The audit log is append-only, so its guard is paused for this one statement and switched back on straight after.
alter table public.audit_log disable trigger audit_log_no_update_delete;
with moved as (
  delete from public.audit_log where actor_platform_admin or entity = 'platform_access' returning *
)
insert into platform.staff_audit_log overriding system value select * from moved;
alter table public.audit_log enable trigger audit_log_no_update_delete;
select setval(pg_get_serial_sequence('platform.staff_audit_log', 'id'), greatest((select coalesce(max(id), 1) from platform.staff_audit_log), 1));

-- The trigger every audit row passes through (the body of 20261122153043, plus the redirect at the end).
create or replace function public.audit_log_snapshot() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  u record;
  v_screen text := coalesce(nullif(current_setting('app.screen', true), ''),
                            nullif(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-pv-screen', ''));
  v_member text;
begin
  if new.actor_id is not null then
    select au.email::text as email, nullif(btrim(au.raw_user_meta_data ->> 'full_name'), '') as name
      into u from auth.users au where au.id = new.actor_id;
    new.actor_email := u.email;
    new.actor_name := coalesce(u.name, split_part(u.email, '@', 1));
    v_member := (select m.role from public.tenant_members m
                  where m.tenant_id = new.tenant_id and m.user_id = new.actor_id and m.status = 'active');
    if v_member is null and (platform.has_entry(new.actor_id, new.tenant_id) or platform.is_admin(new.actor_id)) then
      new.actor_role := 'platform_admin';
      new.actor_platform_admin := true;
    else
      new.actor_role := v_member;
    end if;
  end if;
  new.screen := case when v_screen ~ '^[a-z0-9_-]{1,30}$' then v_screen else null end;
  new.batch_id := nullif(current_setting('pv.batch_id', true), '')::uuid;
  new.project_id := case new.entity
    when 'projects' then new.entity_id
    when 'items' then (select i.home_project_id from public.items i where i.id = new.entity_id)
    else null end;
  -- Staff's own record (Ashu, 2026-12-02): kept by the platform, not shown to the account. The row is complete here, so it is stored as it is and the insert into the audit log is skipped.
  if new.actor_platform_admin or new.entity = 'platform_access' then
    insert into platform.staff_audit_log overriding system value select new.*;
    return null;
  end if;
  return new;
end $$;

-- The platform console's audit search sees both records.
create or replace function public.platform_audit_search(
  p_tenant uuid default null, p_actor text default null, p_action text default null, p_project uuid default null,
  p_from timestamptz default null, p_to timestamptz default null, p_limit integer default 200, p_before bigint default null)
returns setof public.audit_log
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform.require_admin();
  return query
    select a.* from (select * from public.audit_log union all select * from platform.staff_audit_log) a
     where (p_tenant is null or a.tenant_id = p_tenant)
       and (p_actor is null or a.actor_name ilike '%' || p_actor || '%' or a.actor_email ilike '%' || p_actor || '%')
       and (p_action is null or a.field ilike '%' || p_action || '%' or a.entity ilike '%' || p_action || '%')
       and (p_project is null or a.project_id = p_project)
       and (p_from is null or a.at >= p_from) and (p_to is null or a.at < p_to)
       and (p_before is null or a.id < p_before)
     order by a.id desc
     limit greatest(1, least(coalesce(p_limit, 200), 5000));
end $$;

-- Staff may change a member's role in any account, to give support and recover access.
create function public.platform_set_member_role(p_member uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.tenant_members%rowtype;
begin
  if p_role is null or p_role not in ('viewer', 'commenter', 'creator', 'admin', 'leadership') then raise exception 'invalid role' using errcode = '22023'; end if;
  select * into m from public.tenant_members where id = p_member for update;
  if not found then raise exception 'unknown member' using errcode = 'P0002'; end if;
  perform platform.member_action_guard(m.tenant_id);
  if m.is_service_account then raise exception 'service accounts are managed elsewhere' using errcode = 'PV027'; end if;
  if m.role = p_role then return; end if;
  perform set_config('app.via', 'UI', true);
  update public.tenant_members set role = p_role where id = p_member;
  perform platform.log_member_action(m.tenant_id, 'member_role', jsonb_build_object('member', p_member, 'from', m.role, 'to', p_role));
end $$;

revoke all on all functions in schema platform from public, anon, authenticated;
grant execute on all functions in schema platform to service_role;
revoke all on function public.platform_set_member_role(uuid, text) from public, anon;
grant execute on function public.platform_set_member_role(uuid, text) to authenticated;
