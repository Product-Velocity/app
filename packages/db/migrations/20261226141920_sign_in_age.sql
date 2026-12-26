-- Old sign-ins end, and sensitive changes need a recent one (issue #810, slice 6).
--
--   * A browser that has not been used for 30 days is signed out; 7 days for Product Velocity staff. A nightly job deletes its session, so it cannot be
--     renewed. An assistant's connection is not a browser sign-in: it ends by revoking it (Settings, Claude).
--   * Changing who can do what, connecting or disconnecting a tool, and the workspace's sign-in rules need a sign-in of the last 12 hours (PV044).
--     Any way of signing in counts, and so does entering the authenticator code again. Checked here, so it also holds outside the app.
--   Staff actions on an account keep their stricter 15 minutes (PV020). Gate decisions need nothing extra (Ashu, 2026-11-09).
-- Functions replaced by this migration: none.

create function identity.signed_in_lately(claims jsonb) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(claims ->> 'role', '') <> 'authenticated' -- the server itself, or a job
      or nullif(claims ->> 'client_id', '') is not null     -- an assistant: what it may do is decided elsewhere
      or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(claims -> 'amr') = 'array' then claims -> 'amr' else '[]'::jsonb end) a
                  where jsonb_typeof(a) = 'object' and to_timestamp((a ->> 'timestamp')::bigint) > now() - interval '12 hours')
$$;

-- For the app: ask before sending somebody to another service to connect it.
create function public.signed_in_lately() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and identity.signed_in_lately(nullif(current_setting('request.jwt.claims', true), '')::jsonb)
$$;

create function identity.require_recent_sign_in() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not identity.signed_in_lately(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)) then
    raise exception 'Sign in again to change this.' using errcode = 'PV044';
  end if;
  return new;
end $$;

-- Roles. Accepting an invitation is not a change by an admin: it turns the person's own waiting, paused or removed membership active.
create trigger tenant_members_recent_sign_in before update of role, is_approver on public.tenant_members
  for each row when ((new.role is distinct from old.role or new.is_approver is distinct from old.is_approver) and old.status = 'active')
  execute function identity.require_recent_sign_in();
create trigger invitations_recent_sign_in before insert or update of role, is_approver on public.invitations
  for each row when (new.role = 'admin' or new.is_approver)
  execute function identity.require_recent_sign_in();
create trigger admins_recent_sign_in before insert or update on platform.admins
  for each row execute function identity.require_recent_sign_in();

-- Tools
create trigger github_connections_recent_new before insert on public.github_connections
  for each row execute function identity.require_recent_sign_in();
create trigger github_connections_recent_end before update of state on public.github_connections
  for each row when (new.state = 'disconnected' and old.state <> 'disconnected') execute function identity.require_recent_sign_in();
create trigger jira_connections_recent_new before insert on public.jira_connections
  for each row execute function identity.require_recent_sign_in();
create trigger jira_connections_recent_end before update of state on public.jira_connections
  for each row when (new.state = 'disconnected' and old.state <> 'disconnected') execute function identity.require_recent_sign_in();
create trigger confluence_connections_recent_new before insert on public.confluence_connections
  for each row execute function identity.require_recent_sign_in();
create trigger confluence_connections_recent_end before update of state on public.confluence_connections
  for each row when (new.state = 'disconnected' and old.state <> 'disconnected') execute function identity.require_recent_sign_in();

-- The workspace's sign-in rules
create trigger tenants_recent_sign_in before update of require_strong_sign_in, trust_provider_sign_in on public.tenants
  for each row when (new.require_strong_sign_in is distinct from old.require_strong_sign_in or new.trust_provider_sign_in is distinct from old.trust_provider_sign_in)
  execute function identity.require_recent_sign_in();

-- Idle browsers. Supabase renews a session (refreshed_at, in UTC) at most an hour after it was last used.
create function identity.end_idle_sessions() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from auth.sessions s
   where s.oauth_client_id is null
     and greatest(s.created_at, s.refreshed_at at time zone 'utc')
         < now() - case when platform.is_admin(s.user_id) then interval '7 days' else interval '30 days' end;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function identity.signed_in_lately(jsonb), identity.require_recent_sign_in(), identity.end_idle_sessions() from public, anon, authenticated;
revoke all on function public.signed_in_lately() from public, anon;
grant execute on function public.signed_in_lately() to authenticated;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('pv-idle-sessions', '20 2 * * *', 'select identity.end_idle_sessions()');
  end if;
end $cron$;
notify pgrst, 'reload schema';
