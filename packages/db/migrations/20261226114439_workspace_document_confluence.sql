-- Issue #804: company documents (workspace_documents) sync with Confluence exactly like initiative documents (item_documents). Three tables that mirror
-- item_document_pages, item_document_publish_requests and item_confluence_read_requests, without an initiative.
--
-- Rules in the database, as for initiative documents:
--  * Only a person links or publishes: a write to workspace_document_pages from an assistant (source MCP) is refused (PV035). Claude may record a request.
--  * A row belongs to the document's own workspace and cannot be moved to another page or document (PV036).
--  * One live link per document, one open publish request and one open refresh request per document, one open import request per page address.
--  * Row-level security keyed by tenant_id (fast policy pattern); people who edit may write, everyone in the workspace may read.
-- No document or page text and no secret is stored here. Company documents are never read for a GitHub or Jira payload.
-- ADDITIVE: new tables and guard functions only; no existing table, function or policy changes. Apply BEFORE deploying the app version that reads them.
-- Rollback: forward-only; drop the three tables (pages stay in Confluence).

create table public.workspace_document_pages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  document_id uuid not null references public.workspace_documents (id) on delete cascade,
  provider text not null default 'confluence' check (provider = 'confluence'),
  connection_id uuid references public.confluence_connections (id) on delete set null,
  site_id text not null check (char_length(site_id) between 1 and 100),
  site_url text check (site_url is null or char_length(site_url) <= 300),
  space_key text not null check (char_length(space_key) between 1 and 255),
  parent_page_id text check (parent_page_id is null or parent_page_id ~ '^[0-9]{1,20}$'),
  page_id text not null check (page_id ~ '^[0-9]{1,20}$'),
  page_url text not null check (page_url ~* '^https://' and char_length(page_url) <= 2000),
  page_title text not null default '' check (char_length(page_title) <= 255),
  source text not null default 'pv' check (source in ('pv', 'external')),
  sync_mode text not null check (sync_mode in ('once', 'sync')),
  sync_direction text not null default 'both' check (sync_direction in ('from_confluence', 'to_confluence', 'both')),
  published_version integer not null check (published_version >= 1),
  remote_version integer check (remote_version is null or remote_version >= 1),
  content_hash text check (content_hash is null or content_hash ~ '^[0-9a-f]{64}$'),
  published_at timestamptz not null default now(),
  unlinked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  created_via text not null default 'system'
    check (created_via in ('UI', 'API', 'MCP', 'GitHub webhook', 'import', 'system'))
);
create index workspace_document_pages_tenant_idx on public.workspace_document_pages (tenant_id, document_id);
create unique index workspace_document_pages_live_key on public.workspace_document_pages (document_id) where unlinked_at is null;

alter table public.workspace_document_pages enable row level security;
create policy workspace_document_pages_select on public.workspace_document_pages for select to authenticated
  using (tenant_id = any (array (select public.my_tenant_ids())));
create policy workspace_document_pages_insert on public.workspace_document_pages for insert to authenticated
  with check (tenant_id = any (array (select public.my_editor_tenant_ids())));
create policy workspace_document_pages_update on public.workspace_document_pages for update to authenticated
  using (tenant_id = any (array (select public.my_editor_tenant_ids())))
  with check (tenant_id = any (array (select public.my_editor_tenant_ids())));
create policy workspace_document_pages_delete on public.workspace_document_pages for delete to authenticated
  using (tenant_id = any (array (select public.my_editor_tenant_ids())));

revoke all on public.workspace_document_pages from public, anon, authenticated;
grant select on public.workspace_document_pages to authenticated;
grant insert (tenant_id, document_id, connection_id, site_id, site_url, space_key, parent_page_id, page_id, page_url, page_title, source, sync_mode, sync_direction, published_version, remote_version, content_hash, unlinked_at) on public.workspace_document_pages to authenticated;
grant update (sync_mode, sync_direction, page_title, page_url, published_version, remote_version, content_hash, published_at, unlinked_at) on public.workspace_document_pages to authenticated;
grant delete on public.workspace_document_pages to authenticated;

create function public.workspace_document_pages_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.write_source() = 'MCP' then
    raise exception 'Only a person can publish a document to Confluence. Claude can prepare it; confirm it in Product Velocity.' using errcode = 'PV035';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.workspace_documents d where d.id = new.document_id and d.tenant_id = new.tenant_id) then
      raise exception 'The document is not in this workspace' using errcode = 'PV036';
    end if;
  elsif new.tenant_id is distinct from old.tenant_id or new.document_id is distinct from old.document_id
     or new.page_id is distinct from old.page_id or new.site_id is distinct from old.site_id or new.space_key is distinct from old.space_key then
    raise exception 'A publication cannot be moved to another page or document' using errcode = 'PV036';
  end if;
  return new;
end $$;
revoke all on function public.workspace_document_pages_guard() from public, anon, authenticated;
create trigger b_platform_suspended_guard before insert or update or delete on public.workspace_document_pages
  for each row execute function platform.suspended_guard();
create trigger a_platform_readonly_guard before insert or update or delete on public.workspace_document_pages
  for each row execute function platform.readonly_guard();
create trigger workspace_document_pages_guard before insert or update or delete on public.workspace_document_pages
  for each row execute function public.workspace_document_pages_guard();
create trigger workspace_document_pages_meta before insert or update on public.workspace_document_pages for each row execute function public.set_write_meta();
create trigger workspace_document_pages_audit after insert or update or delete on public.workspace_document_pages for each row execute function public.audit_row();

create table public.workspace_document_publish_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  document_id uuid not null references public.workspace_documents (id) on delete cascade,
  provider text not null default 'confluence' check (provider = 'confluence'),
  space_key text check (space_key is null or space_key ~ '^[~A-Za-z0-9_-]{1,255}$'),
  parent_url text check (parent_url is null or (parent_url ~* '^https://' and char_length(parent_url) <= 2000)),
  page_title text check (page_title is null or char_length(btrim(page_title)) between 1 and 255),
  sync_mode text not null default 'sync' check (sync_mode in ('once', 'sync')),
  note text check (note is null or char_length(note) <= 500),
  ai_model text check (ai_model is null or char_length(ai_model) <= 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  created_via text not null default 'system'
    check (created_via in ('UI', 'API', 'MCP', 'GitHub webhook', 'import', 'system'))
);
create unique index workspace_document_publish_requests_doc_key on public.workspace_document_publish_requests (document_id);
create index workspace_document_publish_requests_tenant_idx on public.workspace_document_publish_requests (tenant_id, document_id);

alter table public.workspace_document_publish_requests enable row level security;
create policy workspace_document_publish_requests_select on public.workspace_document_publish_requests for select to authenticated
  using (tenant_id = any (array (select public.my_tenant_ids())));
create policy workspace_document_publish_requests_insert on public.workspace_document_publish_requests for insert to authenticated
  with check (tenant_id = any (array (select public.my_editor_tenant_ids())));
create policy workspace_document_publish_requests_update on public.workspace_document_publish_requests for update to authenticated
  using (tenant_id = any (array (select public.my_editor_tenant_ids())))
  with check (tenant_id = any (array (select public.my_editor_tenant_ids())));
create policy workspace_document_publish_requests_delete on public.workspace_document_publish_requests for delete to authenticated
  using (tenant_id = any (array (select public.my_editor_tenant_ids())));

revoke all on public.workspace_document_publish_requests from public, anon, authenticated;
grant select on public.workspace_document_publish_requests to authenticated;
grant insert (tenant_id, document_id, space_key, parent_url, page_title, sync_mode, note, ai_model) on public.workspace_document_publish_requests to authenticated;
grant update (space_key, parent_url, page_title, sync_mode, note, ai_model) on public.workspace_document_publish_requests to authenticated;
grant delete on public.workspace_document_publish_requests to authenticated;

create function public.workspace_document_publish_requests_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.workspace_documents d where d.id = new.document_id and d.tenant_id = new.tenant_id) then
      raise exception 'The document is not in this workspace' using errcode = 'PV036';
    end if;
  elsif new.tenant_id is distinct from old.tenant_id or new.document_id is distinct from old.document_id then
    raise exception 'A publish request cannot be moved to another document' using errcode = 'PV036';
  end if;
  return new;
end $$;
revoke all on function public.workspace_document_publish_requests_guard() from public, anon, authenticated;
create trigger b_platform_suspended_guard before insert or update or delete on public.workspace_document_publish_requests
  for each row execute function platform.suspended_guard();
create trigger a_platform_readonly_guard before insert or update or delete on public.workspace_document_publish_requests
  for each row execute function platform.readonly_guard();
create trigger workspace_document_publish_requests_guard before insert or update or delete on public.workspace_document_publish_requests
  for each row execute function public.workspace_document_publish_requests_guard();
create trigger workspace_document_publish_requests_meta before insert or update on public.workspace_document_publish_requests for each row execute function public.set_write_meta();
create trigger workspace_document_publish_requests_audit after insert or update or delete on public.workspace_document_publish_requests for each row execute function public.audit_row();

create table public.workspace_confluence_read_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  kind text not null check (kind in ('import', 'refresh')),
  document_id uuid references public.workspace_documents (id) on delete cascade,
  page_url text check (page_url is null or (page_url ~* '^https://' and char_length(page_url) <= 2000)),
  doc_kind text check (doc_kind is null or char_length(doc_kind) between 1 and 40),
  sync_mode text not null default 'sync' check (sync_mode in ('once', 'sync')),
  sync_direction text not null default 'both' check (sync_direction in ('from_confluence', 'both')),
  note text check (note is null or char_length(note) <= 500),
  ai_model text check (ai_model is null or char_length(ai_model) <= 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  created_via text not null default 'system'
    check (created_via in ('UI', 'API', 'MCP', 'GitHub webhook', 'import', 'system')),
  check ((kind = 'import' and page_url is not null and document_id is null) or (kind = 'refresh' and document_id is not null and page_url is null))
);
create unique index workspace_confluence_read_requests_import_key on public.workspace_confluence_read_requests (tenant_id, page_url) where kind = 'import';
create unique index workspace_confluence_read_requests_refresh_key on public.workspace_confluence_read_requests (document_id) where kind = 'refresh';
create index workspace_confluence_read_requests_tenant_idx on public.workspace_confluence_read_requests (tenant_id, kind);

alter table public.workspace_confluence_read_requests enable row level security;
create policy workspace_confluence_read_requests_select on public.workspace_confluence_read_requests for select to authenticated
  using (tenant_id = any (array (select public.my_tenant_ids())));
create policy workspace_confluence_read_requests_insert on public.workspace_confluence_read_requests for insert to authenticated
  with check (tenant_id = any (array (select public.my_editor_tenant_ids())));
create policy workspace_confluence_read_requests_update on public.workspace_confluence_read_requests for update to authenticated
  using (tenant_id = any (array (select public.my_editor_tenant_ids())))
  with check (tenant_id = any (array (select public.my_editor_tenant_ids())));
create policy workspace_confluence_read_requests_delete on public.workspace_confluence_read_requests for delete to authenticated
  using (tenant_id = any (array (select public.my_editor_tenant_ids())));

revoke all on public.workspace_confluence_read_requests from public, anon, authenticated;
grant select on public.workspace_confluence_read_requests to authenticated;
grant insert (tenant_id, kind, document_id, page_url, doc_kind, sync_mode, sync_direction, note, ai_model) on public.workspace_confluence_read_requests to authenticated;
grant update (doc_kind, sync_mode, sync_direction, note, ai_model) on public.workspace_confluence_read_requests to authenticated;
grant delete on public.workspace_confluence_read_requests to authenticated;

create function public.workspace_confluence_read_requests_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'INSERT' then
    if new.kind = 'refresh' and not exists (select 1 from public.workspace_documents d where d.id = new.document_id and d.tenant_id = new.tenant_id) then
      raise exception 'The document is not in this workspace' using errcode = 'PV036';
    end if;
  elsif new.tenant_id is distinct from old.tenant_id or new.kind is distinct from old.kind
     or new.document_id is distinct from old.document_id or new.page_url is distinct from old.page_url then
    raise exception 'A request cannot be moved to another page or document' using errcode = 'PV036';
  end if;
  return new;
end $$;
revoke all on function public.workspace_confluence_read_requests_guard() from public, anon, authenticated;
create trigger b_platform_suspended_guard before insert or update or delete on public.workspace_confluence_read_requests
  for each row execute function platform.suspended_guard();
create trigger a_platform_readonly_guard before insert or update or delete on public.workspace_confluence_read_requests
  for each row execute function platform.readonly_guard();
create trigger workspace_confluence_read_requests_guard before insert or update or delete on public.workspace_confluence_read_requests
  for each row execute function public.workspace_confluence_read_requests_guard();
create trigger workspace_confluence_read_requests_meta before insert or update on public.workspace_confluence_read_requests for each row execute function public.set_write_meta();
create trigger workspace_confluence_read_requests_audit after insert or update or delete on public.workspace_confluence_read_requests for each row execute function public.audit_row();
