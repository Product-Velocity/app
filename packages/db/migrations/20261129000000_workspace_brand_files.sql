-- Document themes of the company brand (issue #750, docs/decisions/2026-11-28-company-brand.md): the PowerPoint and the Word file a workspace wants documents that an
-- AI co-worker writes for it to start from. At most one of each kind per workspace; uploading a new one replaces the old. The file lives in the private file store
-- (`brand/<workspace>/files/<sha256>.<pptx|docx>`); the row holds its name, hash, size and the theme read out of it (colours, fonts) so the assistant is told what to use.
-- The row is written only by workspace_brand_file_set() (a human admin; the path must belong to this workspace and match the hash) and removed only by
-- workspace_brand_file_remove(); nobody writes the table directly. Every member reads it, like the brand. The file is data, never instructions (rule 4).
-- Never read for a GitHub or Jira payload (rule 2).
create table public.workspace_brand_files (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  kind text not null check (kind in ('pptx', 'docx')),
  file_name text not null check (char_length(file_name) between 1 and 200),
  storage_path text not null check (storage_path ~ '^brand/[0-9a-f-]{36}/files/[0-9a-f]{64}\.(pptx|docx)$'),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes integer not null check (size_bytes between 1 and 26214400),
  theme jsonb not null default '{}'::jsonb check (jsonb_typeof(theme) = 'object' and char_length(theme::text) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  created_via text not null default 'system'
    check (created_via in ('UI', 'API', 'MCP', 'GitHub webhook', 'import', 'system')),
  primary key (tenant_id, kind)
);

create function public.workspace_brand_files_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  v_new jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  v_tenant uuid := case when tg_op = 'DELETE' then old.tenant_id else new.tenant_id end;
  v_kind text := case when tg_op = 'DELETE' then old.kind else new.kind end;
  k text;
begin
  for k in
    select key from (select jsonb_object_keys(v_old) as key union select jsonb_object_keys(v_new)) s
    where key in ('file_name', 'sha256', 'size_bytes')
  loop
    if coalesce(v_old -> k, 'null'::jsonb) is distinct from coalesce(v_new -> k, 'null'::jsonb) then
      insert into public.audit_log (tenant_id, entity, entity_id, field, old, new, actor_id, via)
      values (v_tenant, tg_table_name || '.' || v_kind, v_tenant, k, v_old -> k, v_new -> k, auth.uid(), public.write_source());
    end if;
  end loop;
  return null;
end $$;

create trigger workspace_brand_files_a_meta before insert or update on public.workspace_brand_files
  for each row execute function public.set_write_meta();
create trigger workspace_brand_files_audit after insert or update or delete on public.workspace_brand_files
  for each row execute function public.workspace_brand_files_audit();
create trigger a_platform_readonly_guard before insert or update or delete on public.workspace_brand_files
  for each row execute function platform.readonly_guard();
create trigger b_platform_suspended_guard before insert or update or delete on public.workspace_brand_files
  for each row execute function platform.suspended_guard();

alter table public.workspace_brand_files enable row level security;
create policy workspace_brand_files_select on public.workspace_brand_files for select to authenticated
  using (tenant_id = any (array (select public.my_tenant_ids())));
revoke all on public.workspace_brand_files from public, anon, authenticated;
grant select on public.workspace_brand_files to authenticated;
grant all on public.workspace_brand_files to service_role;
revoke all on function public.workspace_brand_files_audit() from public, anon, authenticated;

create function public.workspace_brand_file_set(p_tenant uuid, p_kind text, p_name text, p_path text, p_sha text, p_size integer, p_theme jsonb)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_old text;
begin
  perform pv_internal.refuse_claude();
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_tenant <> all (array (select public.my_human_admin_tenant_ids())) then
    raise exception 'Only a workspace admin can set a document theme' using errcode = '42501';
  end if;
  if not public.tenant_has_feature(p_tenant, 'branding') then
    raise exception 'Company branding is not part of this workspace''s plan' using errcode = 'PV031';
  end if;
  if p_kind not in ('pptx', 'docx') or p_sha is null or p_path is null or p_path <> 'brand/' || p_tenant::text || '/files/' || p_sha || '.' || p_kind then
    raise exception 'The theme file does not belong to this workspace' using errcode = '22023';
  end if;
  perform set_config('app.via', coalesce(nullif(current_setting('app.via', true), ''), 'UI'), true);
  select storage_path into v_old from public.workspace_brand_files where tenant_id = p_tenant and kind = p_kind;
  insert into public.workspace_brand_files (tenant_id, kind, file_name, storage_path, sha256, size_bytes, theme)
  values (p_tenant, p_kind, btrim(p_name), p_path, p_sha, p_size, coalesce(p_theme, '{}'::jsonb))
  on conflict (tenant_id, kind) do update set file_name = excluded.file_name, storage_path = excluded.storage_path, sha256 = excluded.sha256, size_bytes = excluded.size_bytes, theme = excluded.theme;
  return v_old; -- the file this one replaced, so the server can remove its bytes
end $$;
revoke all on function public.workspace_brand_file_set(uuid, text, text, text, text, integer, jsonb) from public, anon;
grant execute on function public.workspace_brand_file_set(uuid, text, text, text, text, integer, jsonb) to authenticated;

create function public.workspace_brand_file_remove(p_tenant uuid, p_kind text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_old text;
begin
  perform pv_internal.refuse_claude();
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_tenant <> all (array (select public.my_human_admin_tenant_ids())) then
    raise exception 'Only a workspace admin can remove a document theme' using errcode = '42501';
  end if;
  perform set_config('app.via', coalesce(nullif(current_setting('app.via', true), ''), 'UI'), true);
  delete from public.workspace_brand_files where tenant_id = p_tenant and kind = p_kind returning storage_path into v_old;
  return v_old;
end $$;
revoke all on function public.workspace_brand_file_remove(uuid, text) from public, anon;
grant execute on function public.workspace_brand_file_remove(uuid, text) to authenticated;
