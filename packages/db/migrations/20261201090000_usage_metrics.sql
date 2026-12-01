-- Usage metrics (issue #773, docs/decisions/2026-12-01-usage-metrics.md): one small row per workspace per day, rolled up each night from tables that already exist, kept 13 months.
--   Nothing is written per row or per statement on the hot tables: the audit log, ai_usage, email_send_log and the two sync event tables are only READ, once a day.
--   "writes" counts recorded changes (rows of the audit log: one per changed field), a close, free measure of write pressure; it is not a count of database triggers.
--   Team-level only (rule 8): counts of people, never who. Raw per-day write pressure (platform_ops_stats) is for platform staff; a workspace admin gets product-level
--   numbers (workspace_admin_stats), read live. Scheduled with pg_cron where it exists (Supabase); the rollup is a plain function, so it can also be run by hand.

create table platform.tenant_daily_stats (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  day date not null,
  writes integer not null default 0,
  writers integer not null default 0,
  writes_by_via jsonb not null default '{}'::jsonb,
  ai_calls integer not null default 0,
  ai_items integer not null default 0,
  emails integer not null default 0,
  sync_events integer not null default 0,
  sync_errors integer not null default 0,
  primary key (tenant_id, day)
);
create index tenant_daily_stats_day_idx on platform.tenant_daily_stats (day);
alter table platform.tenant_daily_stats enable row level security;
revoke all on platform.tenant_daily_stats from public, anon, authenticated;
grant all on platform.tenant_daily_stats to service_role;

-- Rolls up every day from p_from to p_to (UTC, inclusive), one workspace at a time so the audit log is read through its (tenant_id, at) index, never scanned.
-- Safe to run again for the same days (it replaces them). Days with no activity get no row.
create function platform.rollup_daily_stats(p_from date, p_to date) returns integer
language plpgsql security definer set search_path = '' as $$
declare t record; v_rows integer := 0; v_n integer;
begin
  if p_from is null or p_to is null or p_to < p_from then return 0; end if;
  for t in select id from public.tenants loop
    with a as (
      select (a.at at time zone 'utc')::date as day, a.via, count(*)::integer as n, count(distinct a.actor_id)::integer as who
        from public.audit_log a
       where a.tenant_id = t.id and a.entity <> 'platform_access'
         and a.at >= p_from::timestamp at time zone 'utc' and a.at < (p_to + 1)::timestamp at time zone 'utc'
       group by 1, 2
    ), a_day as (
      select day, sum(n)::integer as writes, jsonb_object_agg(via, n) as by_via from a group by day
    ), a_who as (
      select (a.at at time zone 'utc')::date as day, count(distinct a.actor_id)::integer as writers
        from public.audit_log a
       where a.tenant_id = t.id and a.entity <> 'platform_access' and a.actor_id is not null
         and a.at >= p_from::timestamp at time zone 'utc' and a.at < (p_to + 1)::timestamp at time zone 'utc'
       group by 1
    ), ai as (
      select u.day, sum(u.calls)::integer as calls, sum(u.items_written)::integer as items
        from public.ai_usage u where u.tenant_id = t.id and u.day between p_from and p_to group by u.day
    ), em as (
      select (e.created_at at time zone 'utc')::date as day, count(*)::integer as n
        from public.email_send_log e
       where e.tenant_id = t.id and e.created_at >= p_from::timestamp at time zone 'utc' and e.created_at < (p_to + 1)::timestamp at time zone 'utc'
       group by 1
    ), gh as (
      select (s.received_at at time zone 'utc')::date as day, count(*)::integer as n, count(*) filter (where s.state = 'error')::integer as errs
        from public.sync_events s
       where s.tenant_id = t.id and s.received_at >= p_from::timestamp at time zone 'utc' and s.received_at < (p_to + 1)::timestamp at time zone 'utc'
       group by 1
    ), jr as (
      select (s.received_at at time zone 'utc')::date as day, count(*)::integer as n, count(*) filter (where s.state = 'error')::integer as errs
        from public.jira_sync_events s
       where s.tenant_id = t.id and s.received_at >= p_from::timestamp at time zone 'utc' and s.received_at < (p_to + 1)::timestamp at time zone 'utc'
       group by 1
    ), days as (
      select day from a_day union select day from ai union select day from em union select day from gh union select day from jr
    )
    insert into platform.tenant_daily_stats (tenant_id, day, writes, writers, writes_by_via, ai_calls, ai_items, emails, sync_events, sync_errors)
    select t.id, d.day,
           coalesce(ad.writes, 0), coalesce(aw.writers, 0), coalesce(ad.by_via, '{}'::jsonb),
           coalesce(ai.calls, 0), coalesce(ai.items, 0), coalesce(em.n, 0),
           coalesce(gh.n, 0) + coalesce(jr.n, 0), coalesce(gh.errs, 0) + coalesce(jr.errs, 0)
      from days d
      left join a_day ad on ad.day = d.day left join a_who aw on aw.day = d.day left join ai on ai.day = d.day
      left join em on em.day = d.day left join gh on gh.day = d.day left join jr on jr.day = d.day
    on conflict (tenant_id, day) do update set
      writes = excluded.writes, writers = excluded.writers, writes_by_via = excluded.writes_by_via, ai_calls = excluded.ai_calls,
      ai_items = excluded.ai_items, emails = excluded.emails, sync_events = excluded.sync_events, sync_errors = excluded.sync_errors;
    get diagnostics v_n = row_count;
    v_rows := v_rows + v_n;
  end loop;
  return v_rows;
end $$;

-- The nightly job: yesterday and the six days before it (so a missed night heals itself), then forget everything older than 13 months.
create function platform.run_daily_rollup() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_rows integer;
begin
  v_rows := platform.rollup_daily_stats((now() at time zone 'utc')::date - 7, (now() at time zone 'utc')::date - 1);
  delete from platform.tenant_daily_stats where day < ((now() at time zone 'utc')::date - interval '13 months')::date;
  return v_rows;
end $$;

-- History so far: from the first audit row to yesterday.
select platform.rollup_daily_stats(
  coalesce((select (min(at) at time zone 'utc')::date from public.audit_log), (now() at time zone 'utc')::date),
  (now() at time zone 'utc')::date - 1);

-- pg_cron (Ashu, 2026-12-01): 02:10 UTC every night. Where the extension is not available (a plain Postgres, the test database) nothing is scheduled; the function still works.
do $cron$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('pv-daily-stats', '10 2 * * *', 'select platform.run_daily_rollup()');
  end if;
end $cron$;

-- ---------------------------------------------------------------------------
-- What a workspace admin sees (live, product-level, team totals only). Admins of the workspace and platform staff who entered it.
-- ---------------------------------------------------------------------------
create function public.workspace_admin_stats(p_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if auth.uid() is null or not (p_tenant = any (array (select public.my_admin_tenant_ids()))) then
    raise exception 'workspace admins only' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'people', jsonb_build_object(
      'by_role', coalesce((select jsonb_object_agg(r.role, r.n) from (select m.role, count(*) as n from public.tenant_members m
                            where m.tenant_id = p_tenant and m.status = 'active' and not m.is_service_account group by m.role) r), '{}'::jsonb),
      'paused', (select count(*) from public.tenant_members m where m.tenant_id = p_tenant and m.status = 'paused'),
      'access_requests', (select count(*) from public.tenant_members m where m.tenant_id = p_tenant and m.status = 'requested'),
      'pending_invites', (select count(*) from public.invitations i where i.tenant_id = p_tenant and i.accepted_at is null and i.expires_at > now()),
      'signed_in_30d', (select count(*) from public.tenant_members m where m.tenant_id = p_tenant and m.status = 'active' and not m.is_service_account
                         and m.last_login_at >= now() - interval '30 days'),
      'changed_something_30d', (select count(distinct a.actor_id) from public.audit_log a
                                 where a.tenant_id = p_tenant and a.entity <> 'platform_access' and a.actor_id is not null and a.at >= now() - interval '30 days')),
    'projects', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'tracker', p.tracker,
        'live', (select count(*) from public.items i where i.tenant_id = p_tenant and i.home_project_id = p.id and i.deleted_at is null),
        'trashed', (select count(*) from public.items i where i.tenant_id = p_tenant and i.home_project_id = p.id and i.deleted_at is not null),
        'linked_github', (select count(*) from public.items i where i.tenant_id = p_tenant and i.home_project_id = p.id and i.deleted_at is null and i.github_issue_url is not null),
        'linked_jira', (select count(distinct l.item_id) from public.item_jira_links l join public.items i on i.tenant_id = l.tenant_id and i.id = l.item_id
                         where l.tenant_id = p_tenant and i.home_project_id = p.id and i.deleted_at is null)) order by p.name)
      from public.projects p where p.tenant_id = p_tenant), '[]'::jsonb),
    'documents', (select count(*) from public.item_documents d where d.tenant_id = p_tenant),
    'alignment', coalesce((select jsonb_object_agg(s.status, s.n) from (select a.status, count(*) as n from public.alignment_sessions a where a.tenant_id = p_tenant group by a.status) s), '{}'::jsonb),
    'ai', jsonb_build_object(
      'connections', (select count(*) from public.mcp_connections c where c.tenant_id = p_tenant and c.revoked_at is null),
      'calls_today', coalesce((select sum(u.calls) from public.ai_usage u where u.tenant_id = p_tenant and u.day = (now() at time zone 'utc')::date), 0),
      'items_today', coalesce((select sum(u.items_written) from public.ai_usage u where u.tenant_id = p_tenant and u.day = (now() at time zone 'utc')::date), 0),
      'items_limit', platform.tenant_limits(p_tenant) -> 'workspace_items_per_day',
      'calls_30d', coalesce((select sum(u.calls) from public.ai_usage u where u.tenant_id = p_tenant and u.day >= (now() at time zone 'utc')::date - 30), 0),
      'items_30d', coalesce((select sum(u.items_written) from public.ai_usage u where u.tenant_id = p_tenant and u.day >= (now() at time zone 'utc')::date - 30), 0)),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', s.day, 'changes', s.writes, 'people', s.writers, 'ai_calls', s.ai_calls, 'sync_events', s.sync_events, 'sync_errors', s.sync_errors) order by s.day)
                        from platform.tenant_daily_stats s where s.tenant_id = p_tenant and s.day >= (now() at time zone 'utc')::date - 30), '[]'::jsonb)
  ) into v;
  return v;
end $$;

-- What platform staff see: the per-day rows, with the source of every change. Counts only; one workspace or all of them.
create function public.platform_ops_stats(p_tenant uuid default null, p_days integer default 30)
returns table (tenant_id uuid, tenant_name text, day date, writes integer, writers integer, writes_by_via jsonb, ai_calls integer, ai_items integer, emails integer, sync_events integer, sync_errors integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform.require_admin();
  return query
    select s.tenant_id, t.name, s.day, s.writes, s.writers, s.writes_by_via, s.ai_calls, s.ai_items, s.emails, s.sync_events, s.sync_errors
      from platform.tenant_daily_stats s join public.tenants t on t.id = s.tenant_id
     where (p_tenant is null or s.tenant_id = p_tenant)
       and s.day >= (now() at time zone 'utc')::date - greatest(1, least(coalesce(p_days, 30), 400))
     order by s.day desc, t.name;
end $$;

revoke all on all functions in schema platform from public, anon, authenticated;
grant execute on all functions in schema platform to service_role;
revoke all on function public.workspace_admin_stats(uuid), public.platform_ops_stats(uuid, integer) from public, anon;
grant execute on function public.workspace_admin_stats(uuid), public.platform_ops_stats(uuid, integer) to authenticated;
