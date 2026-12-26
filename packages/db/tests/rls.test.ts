import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, errorCode, twoTenantFixture, type TestDb } from "./helpers";

const DENIED = "42501"; // insufficient_privilege, also raised for RLS WITH CHECK violations

let db: TestDb;
let f: Awaited<ReturnType<typeof twoTenantFixture>>;

beforeAll(async () => {
  db = await createTestDb();
  f = await twoTenantFixture(db);
});
afterAll(async () => {
  await db.close();
});

/**
 * Every table in `public` must be listed here with probes that try to cross the
 * tenant boundary. A new table without an entry fails the "covers every table"
 * test below (CLAUDE.md rule 1: no table without RLS and an isolation test).
 *
 * `attack(otherTenant, ownTenant)` runs as a user of ownTenant against rows of
 * otherTenant and must leave them untouched.
 */
type Probe = {
  table: string;
  /** Rows visible to a user of the *other* tenant must be zero. */
  tenantColumn: string;
  /** Personal data: nobody reads the table through the API at all (functions only), so reads must be denied even for the tenant's own admin. */
  private?: boolean;
  /** Statements run as the attacker; each must either be denied or affect 0 rows. */
  attacks: (victim: { tenantId: string; memberId: string }, attacker: { userId: string; tenantId: string }) => { sql: string; params: unknown[] }[];
};

const probes: Probe[] = [
  {
    table: "tenants",
    tenantColumn: "id",
    attacks: (v) => [
      { sql: "update public.tenants set name = 'pwned' where id = $1", params: [v.tenantId] },
      { sql: "delete from public.tenants where id = $1", params: [v.tenantId] },
      { sql: "insert into public.tenants (id, name) values (gen_random_uuid(), 'x')", params: [] },
    ],
  },
  {
    table: "tenant_members",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.tenant_members set role = 'viewer' where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.tenant_members set is_approver = true where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.tenant_members where tenant_id = $1", params: [v.tenantId] },
      {
        sql: "insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'admin')",
        params: [v.tenantId, a.userId],
      },
      // try to move the attacker's own membership into the victim tenant
      { sql: "update public.tenant_members set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "projects",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.projects set name = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.projects where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.projects (tenant_id, name) values ($1, 'Injected')", params: [v.tenantId] },
      { sql: "update public.projects set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "teams",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.teams set name = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.teams where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.teams (tenant_id, name) values ($1, 'Injected')", params: [v.tenantId] },
      { sql: "update public.teams set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "items",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.items set initiative_name = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.items where tenant_id = $1", params: [v.tenantId] },
      {
        sql: "insert into public.items (tenant_id, initiative_name, home_project_id) select $1, 'Injected', id from public.projects where tenant_id = $1",
        params: [v.tenantId],
      },
      { sql: "update public.items set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
      // the re-rank function must refuse items of another tenant
      { sql: "select public.move_item(id, 1) from public.items where tenant_id = $1 and stack_rank = 3", params: [v.tenantId] },
    ],
  },
  {
    table: "saved_scopes",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.saved_scopes set name = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.saved_scopes where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.saved_scopes (tenant_id, name) values ($1, 'Injected')", params: [v.tenantId] },
      { sql: "update public.saved_scopes set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "saved_scope_projects",
    tenantColumn: "tenant_id",
    attacks: (v) => [
      { sql: "delete from public.saved_scope_projects where tenant_id = $1", params: [v.tenantId] },
      {
        sql: "insert into public.saved_scope_projects (tenant_id, scope_id, project_id) select $1, scope_id, project_id from public.saved_scope_projects where tenant_id = $1",
        params: [v.tenantId],
      },
    ],
  },
  {
    table: "item_teams",
    tenantColumn: "tenant_id",
    attacks: (v) => [
      { sql: "delete from public.item_teams where tenant_id = $1", params: [v.tenantId] },
      {
        sql: "insert into public.item_teams (tenant_id, item_id, team_id) select $1, i.id, t.id from public.items i, public.teams t where i.tenant_id = $1 and t.tenant_id = $1",
        params: [v.tenantId],
      },
    ],
  },
  {
    table: "weekly_updates",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.weekly_updates set body = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.weekly_updates where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.weekly_updates (tenant_id, week_start, scope_key, body) values ($1, '2026-10-19', 'injected', 'x')", params: [v.tenantId] },
      { sql: "update public.weekly_updates set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "github_connections",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.github_connections set state = 'disconnected' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.github_connections where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.github_connections (tenant_id, expected_account) values ($1, 'attacker')", params: [v.tenantId] },
      { sql: "update public.github_connections set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "confluence_connections",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.confluence_connections set state = 'disconnected' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.confluence_connections where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.confluence_connections (tenant_id) values ($1)", params: [v.tenantId] },
      { sql: "update public.confluence_connections set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "confluence_credentials",
    tenantColumn: "tenant_id",
    private: true,
    attacks: (v, a) => [
      { sql: "update public.confluence_credentials set access_token_enc = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.confluence_credentials where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.confluence_credentials set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "jira_connections",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.jira_connections set state = 'disconnected' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.jira_connections where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.jira_connections (tenant_id) values ($1)", params: [v.tenantId] },
      { sql: "update public.jira_connections set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "jira_project_links",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.jira_project_links set jira_project_key = 'EVIL' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.jira_project_links where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.jira_project_links (tenant_id, project_id, connection_id, site_id, jira_project_id, jira_project_key, jira_project_name, initiative_type_id, initiative_type_name) select tenant_id, project_id, connection_id, 'x', '1', 'EVIL', 'x', '1', 'Epic' from public.jira_project_links where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.jira_project_links set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "tracker_field_config",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.tracker_field_config set enabled = true where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.tracker_field_config where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.tracker_field_config (tenant_id, project_id, provider, slot, enabled) select tenant_id, project_id, provider, 'jira.label.rank', false from public.tracker_field_config where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.tracker_field_config set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "jira_select_map",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.jira_select_map set field_id = 'customfield_1' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.jira_select_map where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.jira_select_map (tenant_id, project_id, slot, field_id, direction, options) select tenant_id, project_id, 'jira.select.health', 'customfield_1', 'to_jira', '{}' from public.jira_select_map where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.jira_select_map set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "jira_status_sync",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.jira_status_sync set statuses = '{\"Active\":\"1\"}' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.jira_status_sync where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.jira_status_sync (tenant_id, project_id, statuses) select tenant_id, project_id, '{\"Active\":\"1\"}' from public.jira_select_map where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.jira_status_sync set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "jira_webhooks",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.jira_webhooks set state = 'failed' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.jira_webhooks where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.jira_webhooks (link_id, tenant_id, connection_id, site_id, secret_hash) select link_id, tenant_id, connection_id, 'x', repeat('a', 64) from public.jira_webhooks where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.jira_webhooks set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "jira_check_runs",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.jira_check_runs set kind = 'write' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.jira_check_runs where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.jira_check_runs (tenant_id, connection_id, kind, checks) select tenant_id, id, 'read', '[{}]'::jsonb from public.jira_connections where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.jira_check_runs set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "jira_sync_events",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.jira_sync_events set summary = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.jira_sync_events where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.jira_sync_events (tenant_id, source, summary) values ($1, 'check', 'evil')", params: [v.tenantId] },
      { sql: "update public.jira_sync_events set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "jira_status_changes",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.jira_status_changes set actor_name = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.jira_status_changes where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.jira_status_changes (tenant_id, issue_key, changed_at, to_status, actor_name) values ($1, 'EVIL-1', now(), 'Done', 'evil')", params: [v.tenantId] },
      { sql: "update public.jira_status_changes set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "item_jira_links",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.item_jira_links set mode = 'push' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.item_jira_links where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_jira_links (tenant_id, item_id, connection_id, site_id, issue_key) select tenant_id, item_id, connection_id, 'x', 'EVIL-1' from public.item_jira_links where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.item_jira_links set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "jira_issues",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.jira_issues set title = 'pwned', pull_state = 'ignored' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.jira_issues where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.jira_issues (tenant_id, connection_id, project_id, site_id, jira_project_key, issue_key, title) select tenant_id, connection_id, project_id, site_id, jira_project_key, 'SEED-99', 'evil' from public.jira_issues where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.jira_issues set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "item_jira_tree",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.item_jira_tree set title = 'x' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.item_jira_tree where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_jira_tree (tenant_id, item_id, issue_key, parent_key, level, title) select tenant_id, item_id, 'EVIL-1', parent_key, 1, 'x' from public.item_jira_tree where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.item_jira_tree set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "item_jira_epic_requests",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.item_jira_epic_requests set state = 'linked' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.item_jira_epic_requests where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_jira_epic_requests (tenant_id, item_id, epic_key) select tenant_id, item_id, 'EVIL-1' from public.item_jira_epic_requests where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.item_jira_epic_requests set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "jira_epic_projects",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.jira_epic_projects set project_key = 'EVIL' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.jira_epic_projects where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.jira_epic_projects (tenant_id, connection_id, site_id, project_key) select tenant_id, connection_id, site_id, 'EVIL' from public.jira_epic_projects where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.jira_epic_projects set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "jira_epics_seen",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.jira_epics_seen set title = 'x' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.jira_epics_seen where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.jira_epics_seen (tenant_id, connection_id, site_id, project_key, issue_key, title) select tenant_id, connection_id, site_id, project_key, 'EVIL-1', 'x' from public.jira_epics_seen where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.jira_epics_seen set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "github_epic_repos",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.github_epic_repos set repo_full_name = 'evil/evil' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.github_epic_repos where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.github_epic_repos (tenant_id, connection_id, repo_full_name) select tenant_id, connection_id, 'evil/evil' from public.github_epic_repos where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.github_epic_repos set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "github_epics_seen",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.github_epics_seen set title = 'x' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.github_epics_seen where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.github_epics_seen (tenant_id, connection_id, repo_full_name, issue_number, title) select tenant_id, connection_id, repo_full_name, 99999, 'x' from public.github_epics_seen where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.github_epics_seen set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "jira_reads",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.jira_reads set total = 0 where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.jira_reads where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.jira_reads (link_id, tenant_id) select link_id, tenant_id from public.jira_reads where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.jira_reads set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "jira_credentials",
    tenantColumn: "tenant_id",
    private: true,
    attacks: (v, a) => [
      { sql: "update public.jira_credentials set access_token_enc = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.jira_credentials where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.jira_credentials (connection_id, tenant_id, access_token_enc, key_id, access_expires_at) select connection_id, tenant_id, 'x', 'k', now() from public.jira_credentials where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.jira_credentials set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "item_github_links",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.item_github_links set sync_state = 'error' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.item_github_links where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_github_links (tenant_id, item_id, connection_id, repo_full_name) select tenant_id, item_id, connection_id, 'evil/repo' from public.item_github_links where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.item_github_links set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "item_issue_tree",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.item_issue_tree set title = 'x' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.item_issue_tree where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_issue_tree (tenant_id, item_id, repo_full_name, issue_number, level, title, state) select tenant_id, item_id, 'evil/repo', 99, 1, 'x', 'open' from public.item_issue_tree where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.item_issue_tree set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "tracker_issues",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.tracker_issues set pull_state = 'ignored' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.tracker_issues where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.tracker_issues (tenant_id, connection_id, repo_full_name, issue_number, title) select tenant_id, connection_id, 'evil/repo', 99, 'x' from public.tracker_issues where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.tracker_issues set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "tracker_rules",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.tracker_rules set removed_at = now() where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.tracker_rules where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.tracker_rules (tenant_id, connection_id, kind, value) select tenant_id, connection_id, 'type', 'Evil' from public.tracker_rules where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.tracker_rules set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "alignment_sessions",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.alignment_sessions set status = 'closed' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.alignment_sessions where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.alignment_sessions (tenant_id, name, method) values ($1, 'Injected', 'coins')", params: [v.tenantId] },
      { sql: "update public.alignment_sessions set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "alignment_rank_applications",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.alignment_rank_applications set moved = 99 where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.alignment_rank_applications where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.alignment_rank_applications (tenant_id, session_id, scope, moves, moved) select tenant_id, session_id, 'all', '[]', 1 from public.alignment_rank_applications where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.alignment_rank_applications set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "alignment_moscow_applications",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.alignment_moscow_applications set changed = 99 where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.alignment_moscow_applications where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.alignment_moscow_applications (tenant_id, session_id, scope, changes, changed) select tenant_id, session_id, 'all', '[]', 1 from public.alignment_moscow_applications where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.alignment_moscow_applications set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "workspace_brand",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.workspace_brand set display_name = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.workspace_brand where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.workspace_brand (tenant_id, display_name) values ($1, 'Injected')", params: [v.tenantId] },
      { sql: "update public.workspace_brand set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "workspace_brand_files",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.workspace_brand_files set file_name = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.workspace_brand_files where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.workspace_brand_files (tenant_id, kind, file_name, storage_path, sha256, size_bytes) values ($1, 'docx', 'x', 'brand/x/files/y.docx', repeat('a', 64), 10)", params: [v.tenantId] },
      { sql: "update public.workspace_brand_files set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "alignment_rank_reasons",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.alignment_rank_reasons set reason = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.alignment_rank_reasons where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.alignment_rank_reasons (tenant_id, application_id, item_id, from_rank, to_rank, crowd_rank, reason) select tenant_id, application_id, item_id, 5, 6, 7, 'x' from public.alignment_rank_reasons where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.alignment_rank_reasons set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "email_send_log",
    tenantColumn: "tenant_id",
    private: true,
    attacks: (v, a) => [
      { sql: "update public.email_send_log set status = 'delivered' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.email_send_log where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.email_send_log (template_key, tenant_id) values ('app.invitation', $1)", params: [v.tenantId] },
      { sql: "update public.email_send_log set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "alignment_participants",
    tenantColumn: "tenant_id",
    private: true,
    attacks: (v, a) => [
      { sql: "update public.alignment_participants set name = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.alignment_participants where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.alignment_participants (tenant_id, session_id, email, group_id) select tenant_id, session_id, 'x@example.test', 'everyone' from public.alignment_participants where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.alignment_participants set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "alignment_ballots",
    tenantColumn: "tenant_id",
    private: true,
    attacks: (v, a) => [
      { sql: "update public.alignment_ballots set state = 'submitted' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.alignment_ballots where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.alignment_ballots (tenant_id, session_id, group_id) select tenant_id, session_id, 'everyone' from public.alignment_ballots where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.alignment_ballots set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "alignment_votes",
    tenantColumn: "tenant_id",
    private: true,
    attacks: (v, a) => [
      { sql: "update public.alignment_votes set coins = 99 where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.alignment_votes where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.alignment_votes (tenant_id, session_id, ballot_id, alignment_item_id, coins) select tenant_id, session_id, ballot_id, alignment_item_id, 5 from public.alignment_votes where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.alignment_votes set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "alignment_mailings",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.alignment_mailings set status = 'confirmed' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.alignment_mailings where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.alignment_mailings (tenant_id, session_id, kind, subject, body) select tenant_id, session_id, 'invitation', 'x', 'y' from public.alignment_mailings where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.alignment_mailings set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "alignment_items",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.alignment_items set shown_name = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.alignment_items where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.alignment_items (tenant_id, session_id, position) select tenant_id, session_id, 99 from public.alignment_items where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.alignment_items set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "sync_events",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.sync_events set state = 'processed' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.sync_events where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.sync_events (tenant_id, connection_id, delivery_id, event) select tenant_id, connection_id, 'evil', 'issues' from public.sync_events where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.sync_events set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "github_repositories",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.github_repositories set removed_at = now() where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.github_repositories where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.github_repositories (tenant_id, connection_id, github_repo_id, full_name) select tenant_id, id, 99, 'evil/repo' from public.github_connections where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.github_repositories set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "item_groups",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.item_groups set name = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.item_groups where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_groups (tenant_id, name) values ($1, 'Injected')", params: [v.tenantId] },
      { sql: "update public.item_groups set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "people",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.people set name = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.people where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.people (tenant_id, name) values ($1, 'Injected')", params: [v.tenantId] },
      { sql: "update public.people set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "saved_views",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.saved_views set name = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.saved_views where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.saved_views (tenant_id, name, columns) values ($1, 'Injected', array['item_code'])", params: [v.tenantId] },
      { sql: "update public.saved_views set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "view_layouts",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.view_layouts set position = 9 where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.view_layouts where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.view_layouts (tenant_id, builtin, position) values ($1, 'Planning', 0)", params: [v.tenantId] },
      { sql: "update public.view_layouts set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "item_tags",
    tenantColumn: "tenant_id",
    attacks: (v) => [
      { sql: "delete from public.item_tags where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_tags (tenant_id, item_id, kind, value) select $1, item_id, 'tag', 'injected' from public.item_tags where tenant_id = $1", params: [v.tenantId] },
    ],
  },
  {
    table: "item_attachments",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.item_attachments set name = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.item_attachments set doc_kind = 'prd' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.item_attachments where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_attachments (tenant_id, item_id, kind, name, url) select $1, item_id, 'link', 'x', 'https://evil.test' from public.item_attachments where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_attachments (tenant_id, item_id, kind, name, file_kind, storage_path) select $1, item_id, 'file', 'x', 'image', 'x' from public.item_attachments where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.item_attachments set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "item_document_publish_requests",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.item_document_publish_requests set note = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.item_document_publish_requests where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_document_publish_requests (tenant_id, item_id, document_id, sync_mode) select $1, item_id, id, 'sync' from public.item_documents where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.item_document_publish_requests set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "item_confluence_read_requests",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.item_confluence_read_requests set note = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.item_confluence_read_requests where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_confluence_read_requests (tenant_id, item_id, kind, document_id) select $1, item_id, 'refresh', id from public.item_documents where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.item_confluence_read_requests set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "item_document_pages",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.item_document_pages set sync_mode = 'sync' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.item_document_pages where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_document_pages (tenant_id, item_id, document_id, site_id, space_key, page_id, page_url, sync_mode, published_version) select $1, item_id, id, 's', 'K', '1', 'https://x.test', 'once', 1 from public.item_documents where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.item_document_pages set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "item_documents",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.item_documents set body = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.item_documents where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_documents (tenant_id, item_id, title) select $1, item_id, 'x' from public.item_documents where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.item_documents set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "workspace_document_pages",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.workspace_document_pages set sync_mode = 'sync' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.workspace_document_pages where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.workspace_document_pages (tenant_id, document_id, site_id, space_key, page_id, page_url, sync_mode, published_version) select $1, id, 's', 'K', '1', 'https://x.test', 'once', 1 from public.workspace_documents where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.workspace_document_pages set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "workspace_document_publish_requests",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.workspace_document_publish_requests set note = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.workspace_document_publish_requests where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.workspace_document_publish_requests (tenant_id, document_id, sync_mode) select $1, id, 'sync' from public.workspace_documents where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.workspace_document_publish_requests set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "workspace_confluence_read_requests",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.workspace_confluence_read_requests set note = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.workspace_confluence_read_requests where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.workspace_confluence_read_requests (tenant_id, kind, document_id) select $1, 'refresh', id from public.workspace_documents where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.workspace_confluence_read_requests set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "workspace_documents",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.workspace_documents set body = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.workspace_documents where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.workspace_documents (tenant_id, title) select $1, 'x' from public.workspace_documents where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.workspace_documents set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "workspace_document_versions",
    tenantColumn: "tenant_id",
    attacks: (v) => [
      { sql: "update public.workspace_document_versions set body = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.workspace_document_versions where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.workspace_document_versions (tenant_id, document_id, version, title, body) select $1, document_id, 99, 'x', 'x' from public.workspace_document_versions where tenant_id = $1", params: [v.tenantId] },
    ],
  },
  {
    table: "gate_reviews",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.gate_reviews set rationale = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.gate_reviews where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.gate_reviews (tenant_id, item_id, gate) select tenant_id, item_id, 'C' from public.gate_reviews where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.gate_reviews set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
      { sql: "select public.decide_gate(id, 'go', 'not mine to decide') from public.gate_reviews where tenant_id = $1 and decided_at is null", params: [v.tenantId] },
    ],
  },
  {
    table: "gate_conditions",
    tenantColumn: "tenant_id",
    attacks: (v) => [
      { sql: "update public.gate_conditions set done_at = now() where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.gate_conditions where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.gate_conditions (tenant_id, review_id, item_id, text) select tenant_id, review_id, item_id, 'x' from public.gate_conditions where tenant_id = $1", params: [v.tenantId] },
      { sql: "select public.gate_condition_done(id) from public.gate_conditions where tenant_id = $1", params: [v.tenantId] },
    ],
  },
  {
    table: "attention_snoozes",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.attention_snoozes set snoozed_until = null where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.attention_snoozes where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.attention_snoozes (tenant_id, item_id, kind) select tenant_id, item_id, 'no-health' from public.attention_snoozes where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.attention_snoozes set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "notifications",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.notifications set read_at = now() where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.notifications where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.notifications (tenant_id, user_id, kind) select tenant_id, user_id, 'gate_decided' from public.notifications where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.notifications set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "outcome_reviews",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.outcome_reviews set notes = 'x' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.outcome_reviews where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.outcome_reviews (tenant_id, item_id, at_days, due_on) select tenant_id, item_id, 90, due_on from public.outcome_reviews where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.outcome_reviews set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "change_watch_clears",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.change_watch_clears set cleared_at = now() where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.change_watch_clears where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.change_watch_clears (user_id, tenant_id, project_id) select user_id, tenant_id, project_id from public.change_watch_clears where tenant_id = $1", params: [v.tenantId] },
      { sql: "update public.change_watch_clears set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "tenant_gate_approvers",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "insert into public.tenant_gate_approvers (tenant_id, gate, user_id) values ($1, 'A', $2)", params: [v.tenantId, a.userId] },
      { sql: "delete from public.tenant_gate_approvers where tenant_id = $1", params: [v.tenantId] },
      { sql: "select public.set_gate_approvers($1, 'A', array[$2::uuid])", params: [v.tenantId, a.userId] },
    ],
  },
  {
    table: "company_profiles",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.company_profiles set sections = '{}' where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.company_profiles (tenant_id, sections) values ($1, '{}')", params: [v.tenantId] },
      { sql: "update public.company_profiles set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "company_profile_versions",
    tenantColumn: "tenant_id",
    attacks: (v) => [
      { sql: "update public.company_profile_versions set sections = '{}' where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.company_profile_versions (tenant_id, version, sections) values ($1, 99, '{}')", params: [v.tenantId] },
    ],
  },
  {
    table: "item_document_versions",
    tenantColumn: "tenant_id",
    attacks: (v) => [
      { sql: "update public.item_document_versions set body = 'pwned' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.item_document_versions where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_document_versions (tenant_id, document_id, version, title, body) select $1, document_id, 99, 'x', 'x' from public.item_document_versions where tenant_id = $1", params: [v.tenantId] },
    ],
  },
  {
    table: "item_relations",
    tenantColumn: "tenant_id",
    attacks: (v) => [
      { sql: "delete from public.item_relations where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.item_relations (tenant_id, item_id, related_item_id, kind) select $1, related_item_id, item_id, 'related_to' from public.item_relations where tenant_id = $1", params: [v.tenantId] },
    ],
  },
  {
    table: "invitations",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.invitations set revoked_at = now() where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.invitations where tenant_id = $1", params: [v.tenantId] },
      {
        sql: "insert into public.invitations (tenant_id, email, role, token_hash) values ($1, 'x@example.test', 'admin', 'h-' || $2)",
        params: [v.tenantId, a.userId],
      },
      { sql: "update public.invitations set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
    ],
  },
  {
    table: "mcp_connections",
    tenantColumn: "tenant_id",
    attacks: (v, a) => [
      { sql: "update public.mcp_connections set revoked_at = now() where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.mcp_connections where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.mcp_connections (tenant_id, user_id, client_id, client_name) values ($1, $2, 'evil', 'Evil')", params: [v.tenantId, a.userId] },
      { sql: "update public.mcp_connections set tenant_id = $1 where tenant_id = $2", params: [v.tenantId, a.tenantId] },
      { sql: "select public.mcp_connect($1, 'evil', 'Evil')", params: [v.tenantId] },
    ],
  },
  {
    table: "ai_usage",
    tenantColumn: "tenant_id",
    attacks: (v) => [
      { sql: "update public.ai_usage set calls = 0 where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.ai_usage where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.ai_usage (connection_id, day, tenant_id) select connection_id, current_date + 1, tenant_id from public.ai_usage where tenant_id = $1", params: [v.tenantId] },
    ],
  },
  {
    table: "mcp_change_sets",
    tenantColumn: "tenant_id",
    attacks: (v) => [
      { sql: "update public.mcp_change_sets set undone_at = now() where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.mcp_change_sets where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.mcp_change_sets (tenant_id, connection_id, user_id, tool) select tenant_id, id, user_id, 'evil' from public.mcp_connections where tenant_id = $1", params: [v.tenantId] },
      { sql: "select public.mcp_open_change_set('evil')", params: [] },
    ],
  },
  {
    table: "mcp_pending_changes",
    tenantColumn: "tenant_id",
    attacks: (v) => [
      { sql: "update public.mcp_pending_changes set applied_at = now() where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.mcp_pending_changes where tenant_id = $1", params: [v.tenantId] },
      { sql: "insert into public.mcp_pending_changes (tenant_id, connection_id, user_id, diff, units, expires_at) select tenant_id, connection_id, user_id, '[]', '[]', now() + interval '1 hour' from public.mcp_pending_changes where tenant_id = $1", params: [v.tenantId] },
    ],
  },
  {
    table: "audit_log",
    tenantColumn: "tenant_id",
    attacks: (v) => [
      { sql: "update public.audit_log set field = 'x' where tenant_id = $1", params: [v.tenantId] },
      { sql: "delete from public.audit_log where tenant_id = $1", params: [v.tenantId] },
      {
        sql: "insert into public.audit_log (tenant_id, entity, field, via) values ($1, 'tenants', 'name', 'UI')",
        params: [v.tenantId],
      },
    ],
  },
];

describe("RLS covers every table", () => {
  it("every public table has RLS enabled", async () => {
    const { rows } = await db.admin.query(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity`,
    );
    expect(rows.map((r) => r.relname)).toEqual([]);
  });

  it("every public table has an isolation probe in this file", async () => {
    const { rows } = await db.admin.query(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind in ('r', 'p') order by 1`,
    );
    const tables = rows.map((r) => r.relname as string);
    expect(probes.map((p) => p.table).sort()).toEqual(tables);
  });

  it("internal trigger functions are not callable by API roles, and no function has a mutable search_path", async () => {
    for (const fn of ["audit_row()", "set_write_meta()", "guard_approver()", "audit_log_append_only()", "guard_last_admin()", "items_before_insert()", "items_guard()", "items_compact()", "items_system_fields()", "items_phase_guard()", "gate_reviews_guard()", "gate_conditions_guard()", "gate_assert_editor(uuid)", "gate_reviews_notify()", "phase_index(text)", "guard_claude_switch()", "audit_log_set_connection()", "mcp_current_connection()", "is_claude_token()"]) {
      for (const role of ["anon", "authenticated"]) {
        const { rows } = await db.admin.query("select has_function_privilege($1, $2, 'execute') as ok", [role, `public.${fn}`]);
        expect(rows[0].ok, `${role} can execute ${fn}`).toBe(false);
      }
    }
    const { rows } = await db.admin.query(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
         and (p.proconfig is null or not exists (
         select 1 from unnest(p.proconfig) c where c like 'search_path=%'))`,
    );
    expect(rows.map((r) => r.proname)).toEqual([]);
  });

  it("anonymous users cannot touch any table", async () => {
    for (const p of probes) {
      expect(await errorCode(db.asAnon((q) => q(`select * from public.${p.table}`)))).toBe(DENIED);
    }
  });
});

describe.each([
  { name: "A cannot reach B", get: () => ({ attackerKey: "alice" as const, own: "tenantA" as const, victim: "tenantB" as const }) },
  { name: "B cannot reach A", get: () => ({ attackerKey: "bob" as const, own: "tenantB" as const, victim: "tenantA" as const }) },
])("two-tenant isolation: $name", ({ get }) => {
  for (const p of probes) {
    describe(p.table, () => {
      it("reads: no rows of the other tenant are visible", async () => {
        const { attackerKey, victim } = get();
        const userId = f[attackerKey];
        // audit_log is admin-only, and both attackers are admins of their own tenant
        if (p.private) {
          expect(await errorCode(db.asUser(userId, (q) => q(`select * from public.${p.table} where ${p.tenantColumn} = $1`, [f[victim]])))).toBe(DENIED);
          return;
        }
        const rows = await db.asUser(userId, async (q) =>
          (await q(`select * from public.${p.table} where ${p.tenantColumn} = $1`, [f[victim]])).rows,
        );
        expect(rows).toHaveLength(0);
      });

      it("positive control: the user does see their own tenant's rows", async () => {
        const { attackerKey, own } = get();
        if (p.private) {
          // the rows exist, but only the server reads them; the admin's own read is refused as well
          expect(Number((await db.admin.query(`select count(*) from public.${p.table} where ${p.tenantColumn} = $1`, [f[own]])).rows[0].count)).toBeGreaterThan(0);
          expect(await errorCode(db.asUser(f[attackerKey], (q) => q(`select * from public.${p.table} where ${p.tenantColumn} = $1`, [f[own]])))).toBe(DENIED);
          return;
        }
        const rows = await db.asUser(f[attackerKey], async (q) =>
          (await q(`select * from public.${p.table} where ${p.tenantColumn} = $1`, [f[own]])).rows,
        );
        expect(rows.length).toBeGreaterThan(0);
      });

      it("writes: every cross-tenant write is denied or affects no rows", async () => {
        const { attackerKey, own, victim } = get();
        const before = await snapshot(p.table, f[victim], p.tenantColumn);
        const { rows: m } = await db.admin.query(
          "select id from public.tenant_members where tenant_id = $1 limit 1",
          [f[victim]],
        );
        const attacks = p.attacks(
          { tenantId: f[victim], memberId: m[0].id },
          { userId: f[attackerKey], tenantId: f[own] },
        );
        for (const a of attacks) {
          let affected = 0;
          const code = await errorCode(
            db.asUser(f[attackerKey], async (q) => {
              affected = (await q(a.sql, a.params)).rowCount ?? 0;
            }, { commit: true }),
          );
          expect(code === DENIED || (code === null && affected === 0), `${a.sql} -> code=${code} affected=${affected}`).toBe(true);
        }
        expect(await snapshot(p.table, f[victim], p.tenantColumn)).toEqual(before);
      });
    });
  }
});

async function snapshot(table: string, tenantId: string, col: string) {
  const { rows } = await db.admin.query(
    `select * from public.${table} where ${col} = $1 order by 1`,
    [tenantId],
  );
  // audit rows from the snapshot reads themselves do not exist; writes by attackers must not change these
  return rows.map((r) => JSON.stringify(r));
}

describe("roles inside a tenant", () => {
  it("a viewer sees the tenant and its members but not the audit log", async () => {
    await db.asUser(f.carol, async (q) => {
      expect((await q("select * from public.tenants")).rows).toHaveLength(1);
      expect((await q("select * from public.tenant_members")).rows).toHaveLength(2);
      expect((await q("select * from public.audit_log")).rows).toHaveLength(0);
    });
  });

  it("a viewer cannot change members, tenant name or grant Approver", async () => {
    for (const sql of [
      "update public.tenant_members set is_approver = true",
      "update public.tenant_members set role = 'admin'",
      "update public.tenants set name = 'x'",
      "delete from public.tenant_members where user_id <> auth.uid()", // leaving is allowed for one's own row (0030, tests/leave-workspace.test.ts), never for others
    ]) {
      const affected = await db.asUser(f.carol, async (q) => (await q(sql)).rowCount, { commit: true });
      expect(affected, sql).toBe(0);
    }
    const { rows } = await db.admin.query("select count(*)::int n from public.tenant_members where is_approver");
    expect(rows[0].n).toBe(0);
  });

  it("a user with no tenant sees nothing", async () => {
    await db.asUser(f.dave, async (q) => {
      for (const t of ["tenants", "tenant_members", "audit_log"]) {
        expect((await q(`select * from public.${t}`)).rows).toHaveLength(0);
      }
    });
  });

  it("an admin can manage members of their own tenant", async () => {
    const affected = await db.asUser(
      f.alice,
      async (q) => (await q("update public.tenant_members set role = 'creator' where user_id = $1", [f.carol])).rowCount,
    );
    expect(affected).toBe(1);
  });

  it("tenants can only be created through create_tenant()", async () => {
    expect(
      await errorCode(db.asUser(f.dave, (q) => q("insert into public.tenants (name) values ('x')"))),
    ).toBe(DENIED);
    expect(await errorCode(db.asAnon((q) => q("select public.create_tenant('x')")))).toBe(DENIED);
  });
});
