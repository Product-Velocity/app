-- 20261128190100_alignment_voter_value_type: add Business Value Type (shown_value_type) to the initiative pills shown to voters (#756).
-- Forward-only. Never edit this file after it is applied; add a new migration instead.
-- New tables: none (alters alignment_items and alignment_sessions).
-- Replaced functions: alignment_session_set_state (adds shown_value_type to the open-session snapshot) and alignment_session_set_voter_fields
--   (allows 'business_value_type' in voter_fields). Checked open pull requests first: none replace either function (docs/23-PARALLEL-WORK.md).

alter table public.alignment_items
  add column shown_value_type text check (shown_value_type in ('New revenue', 'Grow existing revenue', 'Reduce costs', 'Defend revenue', 'Enabler', 'Other'));

alter table public.alignment_sessions drop constraint if exists alignment_sessions_voter_fields_check;
alter table public.alignment_sessions
  add constraint alignment_sessions_voter_fields_check
    check (voter_fields <@ array['business_line', 'business_value_type', 'business_value', 'effort']::text[]);
alter table public.alignment_sessions
  alter column voter_fields set default array['business_line', 'business_value_type', 'business_value', 'effort']::text[];

-- draft -> open (snapshots what participants will see), open -> closed, closed -> archived. Admin only.
create or replace function public.alignment_session_set_state(p_id uuid, p_state text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.alignment_sessions%rowtype;
begin
  select * into s from public.alignment_sessions where id = p_id for update;
  if not found or s.tenant_id <> all (array (select public.my_admin_tenant_ids())) then
    raise exception 'You cannot change this session.' using errcode = '42501';
  end if;
  perform set_config('app.via', coalesce(nullif(current_setting('app.via', true), ''), 'UI'), true);
  if p_state = 'open' and s.status = 'draft' then
    if (select count(*) from public.alignment_items a where a.session_id = p_id) < 2 then raise exception 'A session needs at least 2 initiatives.' using errcode = '22023'; end if;
    if s.closes_at is not null and s.closes_at <= now() then raise exception 'The closing time is in the past.' using errcode = '22023'; end if;
    -- what participants will see: name, summary and value proposition (customer-safe fields), plus only the pill fields the admin left ticked
    update public.alignment_items a set shown_name = left(i.initiative_name, 200), shown_summary = left(i.summary, 2000),
           shown_value_proposition = left(i.value_proposition, 2000),
           shown_business_line = case when 'business_line' = any (s.voter_fields) then left(i.business_line, 200) end,
           shown_value_type = case when 'business_value_type' = any (s.voter_fields) then i.value_type end,
           shown_business_value = case when 'business_value' = any (s.voter_fields) then i.value_12m end,
           shown_effort = case when 'effort' = any (s.voter_fields) then i.effort end,
           snapshot_at = now()
      from public.items i where a.session_id = p_id and i.id = a.item_id;
    update public.alignment_sessions set status = 'open', opened_at = now() where id = p_id;
  elsif p_state = 'closed' and s.status = 'open' then
    update public.alignment_sessions set status = 'closed', closed_at = now() where id = p_id;
  elsif p_state = 'archived' and s.status = 'closed' then
    update public.alignment_sessions set status = 'archived' where id = p_id;
  else
    raise exception 'A % session cannot become %.', s.status, p_state using errcode = '22023';
  end if;
end $$;
revoke all on function public.alignment_session_set_state(uuid, text) from public, anon;
grant execute on function public.alignment_session_set_state(uuid, text) to authenticated;

-- Which pill fields voters see on each initiative (draft only: the lock trigger refuses anything else).
create or replace function public.alignment_session_set_voter_fields(p_id uuid, p_fields text[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.alignment_sessions%rowtype;
  v_fields text[];
begin
  select * into s from public.alignment_sessions where id = p_id for update;
  if not found or s.tenant_id <> all (array (select public.my_admin_tenant_ids())) then
    raise exception 'You cannot change this session.' using errcode = '42501';
  end if;
  v_fields := coalesce((select array_agg(distinct f order by f) from unnest(coalesce(p_fields, '{}'::text[])) f), '{}'::text[]);
  if not (v_fields <@ array['business_line', 'business_value_type', 'business_value', 'effort']::text[]) then raise exception 'Unknown card field.' using errcode = '22023'; end if;
  perform set_config('app.via', coalesce(nullif(current_setting('app.via', true), ''), 'UI'), true);
  update public.alignment_sessions set voter_fields = v_fields where id = p_id;
end $$;
revoke all on function public.alignment_session_set_voter_fields(uuid, text[]) from public, anon;
grant execute on function public.alignment_session_set_voter_fields(uuid, text[]) to authenticated;
