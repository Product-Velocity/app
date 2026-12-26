import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
// @ts-expect-error plain ESM module without types
import { migrate } from "../src/migrate.mjs";

const ADMIN_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";

const shim = readFileSync(
  fileURLToPath(new URL("./supabase-shim.sql", import.meta.url)),
  "utf8",
);

export type TestDb = {
  /** Superuser connection (bypasses RLS). For fixtures and assertions. */
  admin: pg.Client;
  /** Run `fn` as a signed-in user (role `authenticated`), in a transaction. */
  asUser: <T>(
    userId: string,
    fn: (q: Query) => Promise<T>,
    opts?: { via?: string; commit?: boolean; headers?: Record<string, string>; claims?: Record<string, unknown> },
  ) => Promise<T>;
  /** Run `fn` as the anonymous role. */
  asAnon: <T>(fn: (q: Query) => Promise<T>) => Promise<T>;
  /** Run `fn` as the service role (bypasses RLS). */
  asService: <T>(fn: (q: Query) => Promise<T>, opts?: { via?: string; commit?: boolean }) => Promise<T>;
  close: () => Promise<void>;
};

export type Query = (sql: string, params?: unknown[]) => Promise<pg.QueryResult>;

/** Creates a throwaway database with the Supabase shim and (optionally) all migrations. */
export async function createTestDb(opts: { migrations?: boolean } = {}): Promise<TestDb> {
  const name = `pv_test_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const root = new pg.Client({ connectionString: ADMIN_URL });
  await root.connect();
  await root.query(`create database ${name}`);
  await root.end();

  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  await admin.query(shim);
  if (opts.migrations !== false) await migrate(admin);

  async function inRole<T>(
    role: string,
    claims: Record<string, unknown> | null,
    fn: (q: Query) => Promise<T>,
    o: { via?: string; commit?: boolean; headers?: Record<string, string>; claims?: Record<string, unknown> } = {},
  ): Promise<T> {
    await admin.query("begin");
    try {
      await admin.query(`set local role ${role}`);
      if (claims) {
        await admin.query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify(claims),
        ]);
      }
      if (o.via) await admin.query("select set_config('app.via', $1, true)", [o.via]);
      if (o.headers) {
        await admin.query("select set_config('request.headers', $1, true)", [JSON.stringify(o.headers)]);
      }
      const out = await fn((sql, params) => admin.query(sql, params));
      await admin.query(o.commit ? "commit" : "rollback");
      return out;
    } catch (e) {
      await admin.query("rollback");
      throw e;
    }
  }

  return {
    admin,
    asUser: (userId, fn, o) =>
      // a real token always says how and when the person signed in; here just now, unless the test says otherwise
      inRole("authenticated", { sub: userId, role: "authenticated", amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }], ...o?.claims }, fn, o),
    asAnon: (fn) => inRole("anon", null, fn),
    asService: (fn, o) => inRole("service_role", { role: "service_role" }, fn, o),
    close: async () => {
      await admin.end();
      const r = new pg.Client({ connectionString: ADMIN_URL });
      await r.connect();
      await r.query(`drop database if exists ${name} with (force)`);
      await r.end();
    },
  };
}

export async function createUser(
  db: TestDb,
  email: string,
  opts: { confirmed?: boolean; provider?: "email" | "google" | "github" } = {},
): Promise<string> {
  const { rows } = await db.admin.query(
    "insert into auth.users (email, email_confirmed_at) values ($1, $2) returning id",
    [email, opts.confirmed === false ? null : new Date()],
  );
  await db.admin.query("insert into auth.identities (user_id, provider) values ($1, $2)", [rows[0].id, opts.provider ?? "email"]);
  return rows[0].id as string;
}

/** Gives a person a second, verified address: a listed company domain works only while an admin has one there (issue #810). */
export const verifiedAddress = (db: TestDb, user: string, email: string) =>
  db.admin.query("insert into identity.emails (user_id, email, verified_at) values ($1, $2, now())", [user, email]);

/** Fixture: tenant A (alice admin, carol viewer) and tenant B (bob admin); dave has no tenant. */
export async function twoTenantFixture(db: TestDb) {
  const alice = await createUser(db, "alice@example.test");
  const bob = await createUser(db, "bob@example.test");
  const carol = await createUser(db, "carol@example.test");
  const dave = await createUser(db, "dave@example.test");

  const tenantA = await db.asUser(
    alice,
    async (q) => (await q("select public.create_tenant('Tenant A') as id")).rows[0].id as string,
    { commit: true },
  );
  const tenantB = await db.asUser(
    bob,
    async (q) => (await q("select public.create_tenant('Tenant B') as id")).rows[0].id as string,
    { commit: true },
  );
  await db.asUser(
    alice,
    (q) =>
      q("insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'viewer')", [
        tenantA,
        carol,
      ]),
    { commit: true },
  );
  // sample workspace data per tenant (positive controls for the Phase 1 tables)
  const seedA = await seedWorkspace(db, tenantA);
  const seedB = await seedWorkspace(db, tenantB);

  // one pending invitation per tenant (positive controls for the invitations table)
  for (const [admin, tenant, email] of [
    [alice, tenantA, "pending-a@example.test"],
    [bob, tenantB, "pending-b@example.test"],
  ] as const) {
    await db.asUser(
      admin,
      (q) => inviteRow(q, tenant, email, "creator", `fixture-${email}`),
      { commit: true },
    );
  }

  // one Claude connection with one metered call per tenant (positive controls for mcp_connections and ai_usage)
  for (const [admin, tenant, client] of [
    [alice, tenantA, "client-a"],
    [bob, tenantB, "client-b"],
  ] as const) {
    await db.admin.query("update public.tenants set claude_enabled = true where id = $1", [tenant]);
    const conn = await db.asUser(
      admin,
      async (q) => (await q("select public.mcp_connect($1, $2, 'Claude') as id", [tenant, client])).rows[0].id as string,
      { commit: true },
    );
    await db.asUser(admin, (q) => q("select public.mcp_record_call($1, 0, 0)", [conn]), {
      commit: true,
      claims: { client_id: client },
    });
    // a change set and a pending diff per tenant (positive controls for migration 0045)
    await db.asUser(
      admin,
      async (q) => {
        await q("select public.mcp_open_change_set('seed')");
        await q("select public.mcp_pending_save('[]'::jsonb, '[]'::jsonb)");
      },
      { commit: true, claims: { client_id: client } },
    );
  }
  return { alice, bob, carol, dave, tenantA, tenantB, seedA, seedB };
}

/** Postgres error code of a rejected promise, or null if it resolved. */
export async function errorCode(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return (e as { code?: string }).code ?? "unknown";
  }
}

import { createHash } from "node:crypto";

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** Insert an invitation as the current user; `token` is hashed like the app does. */
export function inviteRow(
  q: Query,
  tenantId: string,
  email: string,
  role: string,
  token: string,
  isApprover = false,
) {
  return q(
    "insert into public.invitations (tenant_id, email, role, is_approver, token_hash) values ($1, $2, $3, $4, $5)",
    [tenantId, email, role, isApprover, hashToken(token)],
  );
}

/** Project, team, 3 items (ranks 1..3), one saved scope with its links, for one tenant. Written as the superuser. */
export async function seedWorkspace(db: TestDb, tenantId: string) {
  const one = async (sql: string, params: unknown[]) => (await db.admin.query(sql, params)).rows[0].id as string;
  const project = await one("insert into public.projects (tenant_id, name) values ($1, 'Platform') returning id", [tenantId]);
  const team = await one("insert into public.teams (tenant_id, name) values ($1, 'Core') returning id", [tenantId]);
  const items: string[] = [];
  for (const title of ["First", "Second", "Third"]) {
    items.push(
      await one("insert into public.items (tenant_id, initiative_name, home_project_id) values ($1, $2, $3) returning id", [tenantId, title, project]),
    );
  }
  const scope = await one("insert into public.saved_scopes (tenant_id, name) values ($1, 'Everything') returning id", [tenantId]);
  await db.admin.query("insert into public.saved_scope_projects (tenant_id, scope_id, project_id) values ($1, $2, $3)", [tenantId, scope, project]);
  await db.admin.query("insert into public.item_teams (tenant_id, item_id, team_id) values ($1, $2, $3)", [tenantId, items[0], team]);
  // multi-value fields (positive controls for the related tables of migration 0009)
  await db.admin.query("insert into public.item_tags (tenant_id, item_id, kind, value) values ($1, $2, 'tag', 'priority')", [tenantId, items[0]]);
  // some tests build the schema only up to an earlier migration, before files and links were one table
  if ((await db.admin.query("select to_regclass('public.item_attachments') as t")).rows[0].t) {
    await db.admin.query("insert into public.item_attachments (tenant_id, item_id, kind, name, url) values ($1, $2, 'link', 'PRD', 'https://example.test/prd')", [tenantId, items[0]]);
    await db.admin.query("insert into public.item_attachments (tenant_id, item_id, kind, name, file_kind, storage_path, shared) values ($1, $2, 'file', 'shot.png', 'screenshot', $3, false)", [tenantId, items[0], `${tenantId}/shot.png`]);
  } else {
    await db.admin.query("insert into public.item_links (tenant_id, item_id, label, url) values ($1, $2, 'PRD', 'https://example.test/prd')", [tenantId, items[0]]);
    await db.admin.query("insert into public.item_files (tenant_id, item_id, name, storage_path) values ($1, $2, 'shot.png', $3)", [tenantId, items[0], `${tenantId}/shot.png`]);
  }
  const seedDoc = (await db.admin.query("insert into public.item_documents (tenant_id, item_id, kind, title, body) values ($1, $2, 'prd', 'PRD', '# PRD') returning id", [tenantId, items[0]])).rows[0].id as string;
  if ((await db.admin.query("select to_regclass('public.item_document_publish_requests') as t")).rows[0].t) {
    await db.admin.query("insert into public.item_document_publish_requests (tenant_id, item_id, document_id, sync_mode, note) values ($1, $2, $3, 'sync', 'seed')", [tenantId, items[0], seedDoc]);
  }
  if ((await db.admin.query("select to_regclass('public.item_confluence_read_requests') as t")).rows[0].t) {
    await db.admin.query("insert into public.item_confluence_read_requests (tenant_id, item_id, kind, document_id, note) values ($1, $2, 'refresh', $3, 'seed')", [tenantId, items[0], seedDoc]);
  }
  // some tests migrate only part of the history; the table exists from 20261126102823 on
  if ((await db.admin.query("select to_regclass('public.item_document_pages') as t")).rows[0].t) {
    await db.admin.query("insert into public.item_document_pages (tenant_id, item_id, document_id, site_id, space_key, page_id, page_url, sync_mode, published_version) values ($1, $2, $3, 'seed-site', 'SEED', '4711', 'https://seed.example.test/wiki/pages/4711', 'once', 1)", [tenantId, items[0], seedDoc]);
  }
  if ((await db.admin.query("select to_regclass('public.workspace_documents') as t")).rows[0].t) {
    const wsDoc = (await db.admin.query("insert into public.workspace_documents (tenant_id, kind, title, body) values ($1, 'strategy', 'Strategy', '# Strategy') returning id", [tenantId])).rows[0].id as string;
    if ((await db.admin.query("select to_regclass('public.workspace_document_pages') as t")).rows[0].t) {
      await db.admin.query("insert into public.workspace_document_pages (tenant_id, document_id, site_id, space_key, page_id, page_url, sync_mode, published_version) values ($1, $2, 'seed-site', 'SEED', '4712', 'https://seed.example.test/wiki/pages/4712', 'once', 1)", [tenantId, wsDoc]);
      await db.admin.query("insert into public.workspace_document_publish_requests (tenant_id, document_id, note) values ($1, $2, 'seed')", [tenantId, wsDoc]);
      await db.admin.query("insert into public.workspace_confluence_read_requests (tenant_id, kind, document_id, note) values ($1, 'refresh', $2, 'seed')", [tenantId, wsDoc]);
    }
  }
  // some tests build the schema only up to an earlier migration, before the company profile existed
  if ((await db.admin.query("select to_regclass('public.company_profiles') as t")).rows[0].t) {
    await db.admin.query("insert into public.company_profiles (tenant_id, sections) values ($1, '{\"industry\": \"Seed\"}')", [tenantId]);
  }
  await db.admin.query("insert into public.item_relations (tenant_id, item_id, related_item_id, kind) values ($1, $2, $3, 'depends_on')", [tenantId, items[1], items[0]]);
  const view = await one("insert into public.saved_views (tenant_id, name, columns) values ($1, 'Seed view', array['stack_rank', 'item_code', 'initiative_name']) returning id", [tenantId]);
  await db.admin.query("insert into public.view_layouts (tenant_id, builtin, position) values ($1, 'Prioritisation', 0)", [tenantId]);
  await db.admin.query("insert into public.item_groups (tenant_id, name) values ($1, 'Seed group') on conflict do nothing", [tenantId]);
  await db.admin.query("insert into public.weekly_updates (tenant_id, week_start, scope_key, body) values ($1, '2026-10-12', 'all', 'Seed update') on conflict do nothing", [tenantId]);
  // a connected GitHub connection with one repository (positive controls for migration 0018)
  const conn = await one("insert into public.github_connections (tenant_id, expected_account, installation_id, account_login, account_type, repository_selection, state) values ($1, 'seed-org', $2, 'seed-org', 'Organization', 'selected', 'connected') returning id", [tenantId, Math.floor(Math.random() * 1e9) + 1]);
  await db.admin.query("insert into public.github_repositories (tenant_id, connection_id, github_repo_id, full_name) values ($1, $2, 1, 'seed-org/roadmap')", [tenantId, conn]);
  await db.admin.query("insert into public.item_github_links (tenant_id, item_id, connection_id, repo_full_name, issue_number, issue_id, html_url, sync_state) values ($1, $2, $3, 'seed-org/roadmap', 1, 1001, 'https://github.com/seed-org/roadmap/issues/1', 'synced')", [tenantId, items[0], conn]);
  await db.admin.query("insert into public.sync_events (tenant_id, connection_id, delivery_id, event, action, repo_full_name, issue_number, state) values ($1, $2, $3, 'issues', 'closed', 'seed-org/roadmap', 1, 'processed')", [tenantId, conn, `seed-${tenantId}`]);
  await db.admin.query("insert into public.item_issue_tree (tenant_id, item_id, repo_full_name, issue_number, issue_id, level, title, state) values ($1, $2, 'seed-org/roadmap', 2, 1002, 1, 'Seed epic', 'open')", [tenantId, items[0]]);
  await db.admin.query("insert into public.tracker_issues (tenant_id, connection_id, repo_full_name, issue_number, title) values ($1, $2, 'seed-org/roadmap', 77, 'Seed incoming issue')", [tenantId, conn]);
  await db.admin.query("insert into public.tracker_rules (tenant_id, connection_id, kind, value) values ($1, $2, 'type', 'Bug')", [tenantId, conn]);
  // a connected Confluence sign-in (separate from Jira's) with its (fake, encrypted-looking) credentials; older-schema tests seed before that migration exists
  if ((await db.admin.query("select to_regclass('public.confluence_connections') as t")).rows[0].t) {
    const cf = await one("insert into public.confluence_connections (tenant_id, sites, scopes, state) values ($1, '[{\"id\":\"site-1\",\"name\":\"Seed site\",\"url\":\"https://seed.atlassian.net\"}]'::jsonb, 'read:page:confluence', 'connected') returning id", [tenantId]);
    await db.admin.query("insert into public.confluence_credentials (connection_id, tenant_id, access_token_enc, refresh_token_enc, key_id, access_expires_at) values ($1, $2, 'v1.k1.seed.seed.seed', 'v1.k1.seed.seed.seed', 'k1', now() + interval '1 hour')", [cf, tenantId]);
  }
  // a connected Jira sign-in with its (fake, encrypted-looking) credentials (positive controls for the Jira connection migration);
  // older-schema tests (status-alignment) seed before that migration exists
  if ((await db.admin.query("select to_regclass('public.jira_connections') as t")).rows[0].t) {
    const jira = await one("insert into public.jira_connections (tenant_id, sites, scopes, state) values ($1, '[{\"id\":\"site-1\",\"name\":\"Seed site\"}]'::jsonb, 'read:jira-work', 'connected') returning id", [tenantId]);
    await db.admin.query("insert into public.jira_credentials (connection_id, tenant_id, access_token_enc, refresh_token_enc, key_id, access_expires_at) values ($1, $2, 'v1.k1.seed.seed.seed', 'v1.k1.seed.seed.seed', 'k1', now() + interval '1 hour')", [jira, tenantId]);
    if ((await db.admin.query("select to_regclass('public.jira_project_links') as t")).rows[0].t) {
      await db.admin.query("insert into public.jira_project_links (tenant_id, project_id, connection_id, site_id, jira_project_id, jira_project_key, jira_project_name, initiative_type_id, initiative_type_name) values ($1, $2, $3, 'site-1', '10000', 'SEED', 'Seed project', '10001', 'Epic')", [tenantId, project, jira]);
      if ((await db.admin.query("select to_regclass('public.item_jira_links') as t")).rows[0].t) {
        await db.admin.query("insert into public.item_jira_links (tenant_id, item_id, connection_id, site_id, issue_key, issue_id, html_url, jira_status_category) values ($1, $2, $3, 'site-1', 'SEED-7', '10007', 'https://x.atlassian.net/browse/SEED-7', 'new')", [tenantId, items[1], jira]);
        // a child of that issue (positive control for item_jira_tree); older-schema tests seed before that migration exists
        if ((await db.admin.query("select to_regclass('public.item_jira_tree') as t")).rows[0].t) {
          await db.admin.query("insert into public.item_jira_tree (tenant_id, item_id, issue_key, parent_key, level, title, issue_type, status, status_category) values ($1, $2, 'SEED-8', 'SEED-7', 1, 'Seed child', 'Task', 'To Do', 'new')", [tenantId, items[1]]);
        }
      }
      // a ticked project and an epic read from it (positive controls for jira_epic_projects and jira_epics_seen)
      if ((await db.admin.query("select to_regclass('public.jira_epics_seen') as t")).rows[0].t) {
        await db.admin.query("insert into public.jira_epic_projects (tenant_id, connection_id, site_id, project_key) values ($1, $2, 'site-1', 'SEED')", [tenantId, jira]);
        await db.admin.query("insert into public.jira_epics_seen (tenant_id, connection_id, site_id, project_key, issue_key, title) values ($1, $2, 'site-1', 'SEED', 'SEED-20', 'Seed epic')", [tenantId, jira]);
      }
      // a ticked repository and an open parent issue read from it (positive controls for github_epic_repos and github_epics_seen)
      if ((await db.admin.query("select to_regclass('public.github_epics_seen') as t")).rows[0].t) {
        await db.admin.query("insert into public.github_epic_repos (tenant_id, connection_id, repo_full_name) values ($1, $2, 'seed-org/roadmap')", [tenantId, conn]);
        await db.admin.query("insert into public.github_epics_seen (tenant_id, connection_id, repo_full_name, issue_number, title, sub_issues_total) values ($1, $2, 'seed-org/roadmap', 20, 'Seed parent issue', 2)", [tenantId, conn]);
      }
      // an epic asked for under an initiative (positive control for item_jira_epic_requests); older-schema tests seed before that migration exists
      if ((await db.admin.query("select to_regclass('public.item_jira_epic_requests') as t")).rows[0].t) {
        await db.admin.query("insert into public.item_jira_epic_requests (tenant_id, item_id, epic_key) values ($1, $2, 'SEED-9')", [tenantId, items[0]]);
      }
      // a switched-off slot (positive control for the tracker field configuration); older-schema tests seed before that migration exists
      if ((await db.admin.query("select to_regclass('public.jira_select_map') as t")).rows[0].t) {
        await db.admin.query("insert into public.jira_select_map (tenant_id, project_id, slot, field_id, direction, options) values ($1, $2, 'jira.select.health', 'customfield_10100', 'to_jira', '{\"On Track\":\"201\"}')", [tenantId, project]);
      }
      if ((await db.admin.query("select to_regclass('public.jira_status_sync') as t")).rows[0].t) {
        await db.admin.query("insert into public.jira_status_sync (tenant_id, project_id, statuses) values ($1, $2, '{\"Active\":\"10001\"}')", [tenantId, project]);
      }
      if ((await db.admin.query("select to_regclass('public.tracker_field_config') as t")).rows[0].t) {
        await db.admin.query("insert into public.tracker_field_config (tenant_id, project_id, provider, slot, enabled) values ($1, $2, 'jira', 'jira.label.moscow', false)", [tenantId, project]);
      }
      if ((await db.admin.query("select to_regclass('public.jira_webhooks') as t")).rows[0].t) {
        await db.admin.query("insert into public.jira_webhooks (link_id, tenant_id, connection_id, site_id, jira_webhook_id, secret_hash) select id, tenant_id, connection_id, site_id, '1', repeat('a', 64) from public.jira_project_links where project_id = $1", [project]);
      }
      if ((await db.admin.query("select to_regclass('public.jira_check_runs') as t")).rows[0].t) {
        await db.admin.query("insert into public.jira_check_runs (tenant_id, connection_id, kind, checks) select tenant_id, connection_id, 'read', '[{\"key\":\"seed\",\"label\":\"Seed\",\"status\":\"pass\",\"reason\":\"Seed\"}]'::jsonb from public.jira_project_links where project_id = $1", [project]);
      }
      if ((await db.admin.query("select to_regclass('public.jira_sync_events') as t")).rows[0].t) {
        await db.admin.query("insert into public.jira_sync_events (tenant_id, link_id, source, summary) select tenant_id, id, 'check', 'Seed check' from public.jira_project_links where project_id = $1", [project]);
      }
      if ((await db.admin.query("select to_regclass('public.jira_status_changes') as t")).rows[0].t) {
        await db.admin.query("insert into public.jira_status_changes (tenant_id, issue_key, changed_at, from_status, to_status, actor_name) select tenant_id, 'SEED-1', now(), 'To Do', 'Done', 'Seed Person' from public.jira_project_links where project_id = $1", [project]);
      }
      if ((await db.admin.query("select to_regclass('public.jira_issues') as t")).rows[0].t) {
        await db.admin.query("insert into public.jira_issues (tenant_id, connection_id, project_id, site_id, jira_project_key, issue_key, title, status_category) values ($1, $2, $3, 'site-1', 'SEED', 'SEED-1', 'Seed Jira issue', 'new')", [tenantId, jira, project]);
        await db.admin.query("insert into public.jira_reads (link_id, tenant_id, total, added) select id, tenant_id, 1, 1 from public.jira_project_links where project_id = $1", [project]);
      }
    }
  }
  // a gate request, a condition and an approver list entry (positive controls for the decision gates); older-schema tests seed before they exist
  if ((await db.admin.query("select to_regclass('public.gate_reviews') as t")).rows[0].t) {
    const review = await one("insert into public.gate_reviews (tenant_id, item_id, gate, kind, outcome, rationale, decided_at) values ($1, $2, 'A', 'decision', 'go_with_conditions', 'Seed decision', now()) returning id", [tenantId, items[2]]);
    await db.admin.query("insert into public.gate_conditions (tenant_id, review_id, item_id, text) values ($1, $2, $3, 'Seed condition')", [tenantId, review, items[2]]);
    await db.admin.query("insert into public.gate_reviews (tenant_id, item_id, gate) values ($1, $2, 'B')", [tenantId, items[2]]);
    await db.admin.query("insert into public.tenant_gate_approvers (tenant_id, gate, user_id) select tenant_id, 'C', user_id from public.tenant_members where tenant_id = $1 limit 1", [tenantId]);
  }
  // a snoozed reason of Needs attention (positive control for attention_snoozes)
  if ((await db.admin.query("select to_regclass('public.attention_snoozes') as t")).rows[0].t) {
    await db.admin.query("insert into public.attention_snoozes (tenant_id, item_id, kind, snoozed_until, note) values ($1, $2, 'stalled', current_date + 7, 'Seed snooze')", [tenantId, items[2]]);
  }
  // a change-bell mark for the first member (positive control for change_watch_clears)
  if ((await db.admin.query("select to_regclass('public.change_watch_clears') as t")).rows[0].t) {
    await db.admin.query("insert into public.change_watch_clears (user_id, tenant_id, project_id) select user_id, tenant_id, $2 from public.tenant_members where tenant_id = $1 order by created_at limit 1", [tenantId, project]);
  }
  // a 30 day outcome review (positive control for outcome_reviews); older-schema tests seed before the table exists
  if ((await db.admin.query("select to_regclass('public.outcome_reviews') as t")).rows[0].t) {
    await db.admin.query("insert into public.outcome_reviews (tenant_id, item_id, at_days, due_on) values ($1, $2, 30, current_date)", [tenantId, items[2]]);
  }
  // an inbox row for the first member (positive control for the gate notifications); older-schema tests seed before it exists
  if ((await db.admin.query("select to_regclass('public.notifications') as t")).rows[0].t) {
    await db.admin.query("insert into public.notifications (tenant_id, user_id, kind, item_id, payload) select tenant_id, user_id, 'gate_requested', $2, '{\"gate\":\"B\"}'::jsonb from public.tenant_members where tenant_id = $1 order by created_at limit 1", [tenantId, items[2]]);
  }
  const sess = await one("insert into public.alignment_sessions (tenant_id, name, method) values ($1, 'Seed session', 'coins') returning id", [tenantId]);
  await db.admin.query("insert into public.alignment_items (tenant_id, session_id, item_id, position) values ($1, $2, $3, 1)", [tenantId, sess, items[0]]);
  await db.admin.query("update public.alignment_sessions set groups = '[{\"id\":\"everyone\",\"name\":\"Everyone\"}]' where id = $1", [sess]);
  const part = await one("insert into public.alignment_participants (tenant_id, session_id, email, email_hash, group_id) values ($1, $2, $3, encode(sha256(convert_to($3, 'UTF8')), 'hex'), 'everyone') returning id", [tenantId, sess, `seed-${tenantId}@example.test`]);
  const ballot = await one("insert into public.alignment_ballots (tenant_id, session_id, participant_id, group_id) values ($1, $2, $3, 'everyone') returning id", [tenantId, sess, part]);
  await db.admin.query("insert into public.alignment_votes (tenant_id, session_id, ballot_id, alignment_item_id, coins) select $1, $2, $3, id, 10 from public.alignment_items where session_id = $2", [tenantId, sess, ballot]);
  await db.admin.query("insert into public.alignment_mailings (tenant_id, session_id, kind, subject, body, recipient_ids) values ($1, $2, 'invitation', 'Seed', 'Seed body', array[$3::uuid])", [tenantId, sess, part]);
  if ((await db.admin.query("select to_regclass('public.alignment_rank_applications') as t")).rows[0].t) { // older-schema tests seed before this table exists
    const app = await one("insert into public.alignment_rank_applications (tenant_id, session_id, scope, moves, moved) values ($1, $2, 'all', '[]', 1) returning id", [tenantId, sess]);
    if ((await db.admin.query("select to_regclass('public.alignment_rank_reasons') as t")).rows[0].t) { // issue #397
      await db.admin.query("insert into public.alignment_rank_reasons (tenant_id, application_id, item_id, from_rank, to_rank, crowd_rank, reason) values ($1, $2, $3, 2, 1, 3, 'Seed reason')", [tenantId, app, items[0]]);
    }
  }
  if ((await db.admin.query("select to_regclass('public.alignment_moscow_applications') as t")).rows[0].t) { // issue #746; older-schema tests seed before this table exists
    await db.admin.query("insert into public.alignment_moscow_applications (tenant_id, session_id, scope, changes, changed) values ($1, $2, 'all', '[]', 1)", [tenantId, sess]);
  }
  if ((await db.admin.query("select to_regclass('public.workspace_brand') as t")).rows[0].t) { // issue #750; older-schema tests seed before this table exists
    await db.admin.query("insert into public.workspace_brand (tenant_id, display_name, primary_color) values ($1, 'Seed brand', '#2270ed')", [tenantId]);
  }
  if ((await db.admin.query("select to_regclass('public.workspace_brand_files') as t")).rows[0].t) { // issue #750: a document theme (positive control)
    await db.admin.query("insert into public.workspace_brand_files (tenant_id, kind, file_name, storage_path, sha256, size_bytes) values ($1, 'pptx', 'Seed.pptx', $2, $3, 1000)", [tenantId, `brand/${tenantId}/files/${"d".repeat(64)}.pptx`, "d".repeat(64)]);
  }
  // a send-log row (positive control; the log holds no address, name, token or body)
  if ((await db.admin.query("select to_regclass('public.email_send_log') as t")).rows[0].t) {
    await db.admin.query("insert into public.email_send_log (template_key, tenant_id, status, provider_id) values ('app.invitation', $1, 'sent', $2)", [tenantId, `re_seed_${tenantId}`]);
  }
  return { project, team, items, scope, view, connection: conn };
}

/** Add a member to a tenant as its admin. */
export async function addMember(db: TestDb, admin: string, tenantId: string, userId: string, role: string, extra: { serviceAccount?: boolean; demoAccount?: boolean } = {}) {
  // is_demo_account is not in the authenticated insert grant (packages/db/migrations/0001, extended by
  // 20261121084429): only the service role can set it, the same way the real fixed demo account was provisioned.
  if (extra.demoAccount) {
    await db.asService(
      (q) =>
        q(
          "insert into public.tenant_members (tenant_id, user_id, role, is_service_account, is_demo_account) values ($1, $2, $3, true, true)",
          [tenantId, userId, role],
        ),
      { commit: true },
    );
    return;
  }
  await db.asUser(
    admin,
    (q) =>
      q(
        "insert into public.tenant_members (tenant_id, user_id, role, is_service_account) values ($1, $2, $3, $4)",
        [tenantId, userId, role, extra.serviceAccount ?? false],
      ),
    { commit: true },
  );
}
