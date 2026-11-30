-- Issue #746, slice 4 (docs/decisions/2026-11-28-alignment-moscow-and-small-groups.md, point 7; Ashu, 2026-11-28): "Show each group its own result".
-- A session setting, off by default, locked when the session opens like the others. When on, a participant can see the result of their OWN group after the
-- session closes even when it has fewer than 5 voters, never another group's. The joint result, the under-5 rule for every other display (admin per-group
-- results, exports, the phone summary) and the admin names path do not change. The consent wording gets a new version (2026-11-v3, in the app); people who
-- agreed to an earlier version never see a small group's result, because the setting can only be switched on while the session is a draft.
-- Replaced: alignment_sessions_lock (adds the column to the locked settings). No other open branch replaces it (checked against the open pull requests).
alter table public.alignment_sessions
  add column show_group_result boolean not null default false;

create or replace function public.alignment_sessions_lock() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- settings are locked once the session is open; the state itself, the times it was opened and closed and the results can still change
  if old.status <> 'draft' and (
       new.name, new.method, new.groups, new.weighting, new.excluded_groups, new.coins_total, new.coins_max_per_item, new.show_results, new.retention_months, new.cycle_id, new.opens_at, new.voter_fields,
       new.use_brand, new.consent_required, new.names_ack_at, new.names_ack_by, new.names_ack_version, new.show_group_result
     ) is distinct from (
       old.name, old.method, old.groups, old.weighting, old.excluded_groups, old.coins_total, old.coins_max_per_item, old.show_results, old.retention_months, old.cycle_id, old.opens_at, old.voter_fields,
       old.use_brand, old.consent_required, old.names_ack_at, old.names_ack_by, old.names_ack_version, old.show_group_result
     ) then
    raise exception 'The settings of an open session are locked. Make a new session instead.' using errcode = 'PV009';
  end if;
  if old.status = 'archived' and new.status <> 'archived' then
    raise exception 'An archived session stays archived.' using errcode = 'PV009';
  end if;
  return new;
end $$;

-- A person only (Claude and service accounts cannot change what a group is shown). A draft only: the lock trigger refuses anything else.
create function public.alignment_session_set_group_result(p_id uuid, p_show boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.alignment_sessions%rowtype;
begin
  perform pv_internal.refuse_claude();
  select * into s from public.alignment_sessions where id = p_id for update;
  if not found or s.tenant_id <> all (array (select public.my_human_admin_tenant_ids())) then
    raise exception 'You cannot change this session.' using errcode = '42501';
  end if;
  perform set_config('app.via', coalesce(nullif(current_setting('app.via', true), ''), 'UI'), true);
  update public.alignment_sessions set show_group_result = coalesce(p_show, false) where id = p_id;
end $$;
revoke all on function public.alignment_session_set_group_result(uuid, boolean) from public, anon;
grant execute on function public.alignment_session_set_group_result(uuid, boolean) to authenticated;
