# Decision gates and the lifecycle

Status: decided 2026-11-05 (issue #323, `docs/decisions/2026-11-05-lifecycle-and-gates.md`). Built in the slices listed in section 11. This is the page to read to understand how an initiative moves, who decides, and when it syncs to GitHub or Jira.

## 1. The lifecycle in one picture

```
Discover ──A──▶ Define ──B──▶ Build ──▶ Test ──▶ Experiment ──C──▶ Roll-out ──▶ Completed
   │                                                                              ▲
   └─ never synced ─┘└ optional review push ┘└────────── synced both ways ────────┘└ frozen 14 days later
```

Phases: **Discover, Define, Build, Test, Experiment, Roll-out, Completed.** **Sunset** (retiring a shipped feature) comes after Completed, passes no gate and can be chosen from Roll-out or Completed (decision 2026-11-18, issue #500). (Test was called Beta-test. The field keys `start_beta` and `time_beta_days` keep their names.)

| Phase | What happens | Evidence | Ends with |
|---|---|---|---|
| Discover | Objective, problem, evidence, candidate solutions; people choose one | Discovery document | **Gate A** |
| Define | PRD, alignment on why/what/how/when, estimate, rank | PRD, alignment, effort | **Gate B** |
| Build | Engineers deliver in GitHub or Jira | Build Status, progress, PRs, CI (read-only) | A Creator moves it to Test |
| Test | Limited release to check that it works | Health, notes | A Creator moves it to Experiment |
| Experiment | Test with a population against a threshold written beforehand | Rollout plan in the PRD | **Gate C** |
| Roll-out | Widen to markets and customers | Customers live, adoption | Initiative Status set to Completed |
| Completed | Outcome reviews at +30, +60, +90 days | Outcome fields, learning | (end) |

**Completed follows Initiative Status.** Setting Initiative Status to Completed moves the phase to Completed, so nothing sits on Roll-out forever: a person closes the initiative and the phase follows. On hold and Cancelled never change the phase. Setting the status back to Active restores the phase the item had before (from the audit log). **How to complete (2026-11-25, issue #672, `docs/decisions/2026-11-25-completing-an-initiative.md`):** Change phase offers "Completed (sets Initiative Status)", or set the status in the grid or panel. It passes no gate, so completing before Roll-out skips Gate C and Roll-out: the person is told, nothing is blocked. **Health is cleared** when an initiative becomes Completed (the old value stays in the audit log and returns if it is reopened); Planning Status and Build Status stay.

## 2. The three gates

| Gate | Between | Question | Passing does |
|---|---|---|---|
| **A** | Discover and Define | Is this worth defining; is the discovery solid? | Approves the discovery document; phase becomes Define |
| **B** | Define and Build | Do we commit to build it? | Approves the PRD; phase becomes Build; **Ready for build** shows until the tracker starts; offers the tracker handover |
| **C** | Experiment and Roll-out | Did the experiment pass; may it roll out? | Phase becomes Roll-out |

- **Gate B approval is the PRD approval.** An initiative document is never approved anywhere else. **Company documents** (vision, strategy and others under Documents) belong to no initiative and pass no gate: an Approver approves them on the Documents page (Ashu, 2026-12-28, `docs/decisions/2026-12-28-approve-company-documents.md`). There is no Spec Status field any more: the PRD includes the spec.
- The outcome review at +30, +60 and +90 days is **not** a gate.
- Between gates, moves (Build to Test, Test to Experiment, Roll-out to Completed) need a Creator or above, and stage validation (required fields per stage) still applies. When the tracker says the build is done (closed as completed), Needs attention **suggests** moving to Test; one click accepts it. Nothing moves by itself.

## 3. Signal, decide, complete

1. **Signal (Request gate).** A Creator or above requests the gate on one item or a selection. Gate Status becomes **In review**. A checklist shows the required fields for the next stage, the document status and (gate B) capacity fit. It informs; it does not block. Claude can prepare the **gate pack** (a summary of the evidence and the checklist) through the MCP server; it cannot request-and-decide.
2. **Decide.** A person with approval rights for that gate chooses **Go, Go with conditions, Hold or Stop** and may write a comment (the rationale; optional since 2026-11-23, `docs/decisions/2026-11-23-decide-three-buttons-optional-comment.md`). The comment, if any, and the decision are append-only (`gate_reviews`). You may approve your own request. If several people can decide, the first decision wins; the rest see the request closed. A request may name preferred approvers, who are notified (section 6a); others with rights are not blocked.
3. **Complete.** One database transaction: the decision row, Initiative Phase and `phase_changed_at`, the phase start date, the document status (A: discovery, B: PRD), `ready_for_build` and who/when (B), Gate Status and Current Gate, and the audit entry. Then the tracker handover is *offered*, never sent without a confirmation.

| Outcome | Effect |
|---|---|
| Go | Phase moves. |
| Go with conditions | Phase moves; each condition becomes a tracked task (`gate_conditions`) shown on the item and in Needs attention until done. |
| Hold | Phase stays; Gate Status Held; an optional review date goes to Next Gate Due. |
| Stop | Phase stays; Initiative Status becomes Cancelled; the confirmed "close the tracker issue" offer appears (same words as the removed-initiative decisions). |

Gate Status describes the gate the item has to pass next (Current Gate): Not started, In review (requested, checklist incomplete), Waiting for Approver (requested, checklist complete), Held, Stopped. After a Go the item has a new Current Gate and its status is Not started; what was decided stays in `gate_reviews` (outcome, rationale, who, when) and open conditions stay on the item. "Passed" and "Passed with conditions" are allowed values that the app does not set today. The checklist the requester sees is stored on the request (`criteria`, `ready`); it never blocks a decision.

**No auto-pass.** Criteria are evaluated and shown, and Approvers are notified that a request is ready, but nothing passes without a person.

## 4. Fast lane (jumping phases)

There are no thresholds and no safety checks in the flow. The person who decides may pick a **later target phase** and tick **Fast lane**, with a comment. The skipped phases and gates are stored as decisions of kind "Skipped (fast lane)" with the approver, the comment and the time, and reports can count how often it was used. What is safe to skip is the approver's judgment. Moving backwards (for example Test back to Build) is allowed for a Creator; the gate state resets.

## 5. Who can approve

Per gate (A, B, C), in Settings, Workspace: a list of accounts. **Admins can approve by default** and any account can be given approval rights. An approver may approve their own request. Claude, service accounts and staff impersonation can never decide (CLAUDE.md rules 3 and 10). The database refuses it, not only the app.

## 6. The Decisions screen

A screen named **Decisions** in the main navigation next to My work and Needs attention. It is about gates, not about one person. Filters: **Waiting for approval** (default), **Decided**, **Requested by me**, **Can decide** (rows this person has rights to decide). Columns: item, gate, requested by and when, checklist result, who can decide. The peek panel shows the gate pack; J and K move through rows; the keyboard decides (G go, C go with conditions, H hold, S stop, each opening the dialog). A badge on the nav entry counts the requests this person can decide.

**As a list (issue #591, Ashu 2026-11-22).** The screen is an AG Grid list on the shared grid kit: search (`/`), filters (gate, outcome, waiting more than a week, incomplete checklist), sortable columns that can be hidden (Gate, Requested or decided, Requested by, Days waiting, Checklist as x of y with a word, Outcome, Decided by, Phase, Health, Hypothesis, Rationale, You can decide), saved views and a CSV in this browser. Each open row has Go, Hold and Decide… buttons; select rows (only those you can decide) for a bulk Go, Go with conditions, Hold or Stop in the existing dialog, which warns when checklists are incomplete but never blocks. **Batch decide (Ashu, 2026-11-23):** a hint above the list offers "select all you can decide". The Decide dialog is a compact column: the requests (each with its gate and checklist result), four outcome cards, a plain-words line on what the outcome will do, the comment (optional; one text stored on each request, said so when several are chosen), and Ctrl or ⌘ + Enter to save. Fast lane is offered only when all requests are at the same gate. "Who can decide" is in the gate pack, not a column. A request with no recorded requester shows "Not recorded".

Reports keeps the *history*: decisions per gate, time waiting at a gate, Hold counts and how often fast lane was used (team level only, rule 8).

## 6a. Notifications (issue #341)
An in-app inbox, a **Notifications** button with an unread count in the top bar. The database writes the rows (triggers on `gate_reviews`), so every route notifies the same way:

| Event | Who is told | Opens |
|---|---|---|
| A gate is requested | The people the requester named, if they can decide that gate; otherwise everyone who can (Admins, the Approver permission, the gate's list). Never the requester, never a service account. | Decisions |
| A decision is made | The requester (not when they decided it themselves). The request is marked read for the other approvers. | The initiative |
| A request is withdrawn (the phase moved back) | The requester. The approvers' notices are marked read. | The initiative |

A notification holds the initiative code and name and the gate; the rationale, documents and commercial fields are never copied into it (the decision is read in Decisions). The request dialogs have an optional "Ask these people" list. The bell polls every minute and when the tab comes back; a person marks their own notices read (one, or all). Claude and service accounts neither receive nor mark notifications. **Email and Slack are not sent:** sending to people needs an explicit confirmation (CLAUDE.md rule 3), so email is a later, opt-in step with its own design.

## 7. The multi-select bar

- **Request gate** (Creator and above). The items must be in the same phase. The bar says "5 of 7 ready" and requests the ready ones; the others are listed with what is missing.
- **Decide** (approval rights). Go, Go with conditions, Hold, Stop on the selected items that are waiting. One rationale, stored on each item's own immutable row. A confirmation lists every item. Fast lane and a target phase are available here too.
- **Change phase** (issue #679, Ashu 2026-11-25, `docs/decisions/2026-11-25-change-phase-any-phase.md`): every phase is listed, with what each needs. A move that passes no gate is made at once (backwards, or forward up to the next gate). A move that passes gates is labelled "skips Gate B" for a person who can decide every gate it passes (Admin, Approver or on the gate's list): it is made at once with a required comment and recorded as one "Skipped (fast lane)" row per gate (approver, comment, time), the same record as a fast-lane Go. For anyone else it is labelled "needs Gate B: request it" and the dialog offers Request gate. Claude and service accounts never move past a gate (`PV004`); the database enforces all of this in `move_phase(item, phase, comment)`. Past Roll-out: Sunset is offered from Roll-out and Completed only; Completed is set through Initiative Status. A fast-lane move does not approve the documents (a Gate A or B decision does).
- The **Initiative Phase cell is read-only** in the grid and in paste/import. The bar, the item panel and ⌘K are the only ways to move a phase.

## 7a. Needs attention (issue #337)
The **Needs attention** tab (`/attention`) lists the initiatives of the current scope that need a person to look, worst first, then by Stack Rank. The rules are `attentionList` in `packages/domain/src/attention.ts`; every entry says the reason in words and, where there is one, offers the next step in one click. A mismatch is a suggestion, never an automatic change; the buttons use the same functions as the grid (Move to Test through `move_phase`, Request gate through `request_gate`).

**As a list (issue #591, Ashu 2026-11-22).** One row per initiative on the shared grid: Urgency (Urgent, Soon, Look at it), Reasons, What is wrong, Phase, Health, Days in phase, Days waiting for a decision, and hidden by default Build status, Initiative group, Project, Product manager and Stack rank, then the Next step. Reason chips show only reasons that have initiatives; filters for urgency, phase, health and group; search; saved views; CSV. Select rows for bulk **Move to Test**, **Request gate** (per gate) and **Snooze or dismiss**; Enter opens the initiative beside the list; keys J K Enter X M Z /. **Snooze** (`attention_snoozes`) hides one reason of an initiative until a date or until brought back, for everyone, audited, Creators and above; it is a view filter only and never changes the initiative. Decision: `docs/decisions/2026-11-22-attention-decisions-grids.md`.

| Reason | When | Next step |
|---|---|---|
| Delivery risk | Health Blocked, At Risk or Delayed; G2M date passed; blocked issues (the leadership list) | Open the initiative |
| Build done | Build Status Done (closed as completed), or every linked issue or epic closed (even when Build Status has not caught up), while the phase is Build | Move to Test |
| Work before the gate | Build Status In progress or Done while the phase is Discover or Define | Request the gate |
| Cancelled but building | Initiative Status Cancelled while Build Status is In progress | Open; stop the work in the tracker |
| Hold due | `next_gate_due` of a Held gate is today or earlier | Request the gate again |
| Waiting for a decision | An open gate request older than 7 days | Open Decisions |
| Open conditions | `gate_conditions` not done | Open the initiative |
| Stalled in a phase | Active, days in phase beyond 30 (Discover, Define, Test), 45 (Experiment), 60 (Roll-out), 90 (Build) | Open the initiative |

Limits are defaults in `STALL_DAYS` and `GATE_WAIT_DAYS`; Roadmap Health shows the real distribution. All of it is about an initiative or a team, never a person (rule 8). J and K move through the list and Enter opens the initiative. The tab has no count badge, because counting needs the whole project, which the page loads; the count is on the screen.

Issue #472 adds four reasons, all suggestions with no automatic change: **Completed with open work** (Initiative Status or phase Completed, tracker still In progress or issues not closed), **Phase ahead of the build** (Test, Experiment or Roll-out while Build Status is Not started), **Stale issues** (Active, build in progress, `stale_issues` above 0) and **No health set** (Active, phase Build or later, empty Health). They read the same row fields for GitHub and Jira (tracker parity).

## 7b. Gate history report

Reports has a third report, **Gate history**, that follows the Reports filters. One row per gate: requested, waiting now, decided, Go, Go with conditions, Hold, Stop, fast lane, withdrawn, median and average days from request to decision, and the longest open request. Below it, the wait between the latest Gate B Go (or Go with conditions) and the Start Building date, with the initiatives that passed Gate B and have not started. Everything is for the team; nothing is grouped or shown per approver (rule 8). The calculation is `gateReport` in `packages/domain/src/gate-report.ts`.

Issue #562 turns the report into charts. From the top: a strip of tiles (waiting now and the oldest wait, how many need attention, median days to decide, share of Go or Go with conditions, passed Gate B and not started); **Waiting for a decision** (every open request, longest first, with a bar and a pace label, naming no one); outcomes per gate as 100% stacked bars; initiatives that asked and passed at each gate; **time to decide** per gate (the middle half of decisions, the median, outliers, and the open requests as rings); the Gate B to Start Building wait as a histogram, started against still waiting. Each chart has a "Show as table" with its numbers.

There is **no target**. What is usual comes from the workspace's own decided requests at that gate (`spreadOf`, `paceOf`), and needs at least 5 of them (otherwise "Not enough history"): below the first quartile is *Faster than usual*, up to the third quartile is *Within usual time*, above it is *Longer than usual*, and beyond the third quartile plus 1.5 times the middle half (at least one day) is *Needs attention*, an outlier that may be blocked or stuck. A request that is still open is never called faster. "Lately" compares the median of decisions in the last 30 days with the earlier ones (a change of at least 20% and one day, three or more recent decisions) and says Faster, Slower or In line. There is no trend over time.

## 7c. Changes report (issue #472)

Reports has a fourth report, **Changes** (`?report=changes`), that follows the Reports filters: which initiatives changed Today, This week or This month (the viewer's time zone), and what changed. The data is the database function `change_feed(tenant, from, to)` (members only, no new table; commercial fields and gate decisions are never returned); the rows, filters and grouping are pure functions in `packages/domain/src/change-report.ts`.

**What a change is.** Initiative Phase, Initiative Status, Health, Build Status, and the status of the linked GitHub or Jira issue, each with the time Product Velocity registered it (`audit_log.at`, not the tracker's own time, which is stored only for the latest change), the old and the new value, and who is on it. Where a change ends on a known value it is coloured by that value (green good, amber at risk, red bad, blue active, grey neutral) and by its type (left edge and label); a Jira status is always grey because Jira teams name statuses freely ("Project Accepted" counts as To Do). Every colour comes with its word.

**Source and Source type** (Ashu, 2026-11-17). *Source* says where the new value came from: Product Velocity for what people set, **Jira** or **GitHub** for what the tracker sets (Build Status and linked-issue status; "Tracker" only while an initiative's link is not known). *Source type* says how it reached Product Velocity: UI, API, Claude MCP, GitHub webhook, import or system. **A person on a tracker value only ran the Sync** (found in review: 176 Build Status changes in a month were logged as source UI with a person): the By column reads "Sync run by Ana", never "Ana", because the tracker changed the value (rule 6). Tracker issue column: for Build Status and linked-issue changes, the Jira epic or GitHub issue behind it, its ID as a link that opens it in the tracker (new tab, https only), the Jira issue's name where known, and which tracker.

**The action bar is the Roadmap grid's** (Ashu, 2026-11-17), adapted: Filter (quick filters To follow up, Initiative moved, Tracker changes; custom rules on Change type, Source, Source type, By and Flag, any-of values, AND between rules; chips with a cross under the bar; live count "N of M changes match"), Columns (show, hide and reorder the nine columns, staged with Apply, Reset to default; a header can also be dragged), Group by (Initiative, Change type, Source, Source type or Day, with a second level, staged with Apply, Clear), and Search (initiative, values, people, source, tracker issue; every word must match). Columns and grouping are remembered in the browser. The grid is an AG Grid built on the Roadmap grid's parts, shared in `apps/web/src/features/portfolio/grid-kit.tsx` (modules, compact theme, column defaults and the group header row), so a change to the look or to a group header is made once. Row grouping is Enterprise only (spike S1): groups are header rows we build, the same `GroupRow` as the Roadmap, with the count of changes and badges with their words (whether the initiative itself moved, the number of linked-issue changes, and the flags). **Never a grouping, count or chart by person** (rule 8): names appear on a row only.

**A tracker move is one row** (R-72 had eight rows for four Jira moves): the status of the linked issue and the Build Status that went with it in the same step (same initiative, same registered time; for GitHub the issue state and Build Status of one webhook) are shown together: the linked-issue status on the first line and "Build Status: In progress → Done" under it. The merged row answers to the Build status filter and to a search for its Build Status values; a Build Status change made in another step stays a row of its own.

**Jira user** (Ashu, 2026-11-17): the Jira column "Jira user" names who moved the Jira issue to that status. It is read from **Jira's own history** of the linked issue (the changelog: Jira's time, the statuses before and after, the author's display name) and stored in `jira_status_changes` (service role writes, members read; no email, no account id, name cut to 120 characters), never from a webhook body, which is only a hint (decision 2026-11-03-jira-webhooks.md). It is recorded when a webhook changed a linked issue and by the daily check for every linked issue, and reading an issue's whole history also fills in changes made before the table existed. The report matches a row to the latest move to that status that Jira made up to five seconds before Product Velocity registered it. Where Jira names nobody (an automation, a hidden profile) or the history has not been read yet, the cell is empty. The name is on a row only: no Group by person, no count or chart by person (rule 8); it is found by Search. Personal data of Jira users: see `docs/14-GO-LIVE-CHECKLIST.md`.

**An action on a flag** (Ashu, 2026-11-17: "connect an action like Move phase to Test"): on the newest row of an initiative the **Flags** column shows its flags as pills (the tooltip has every reason; all are on the group header) and the **Actions** column, next to it, shows the button for each next step (the same two columns as the main grid, 2026-11-17, replacing the single Follow up column). *Build done* (phase Build, tracker done) and *Tracker done, initiative open* suggest **Move to Test**; *No phase set* suggests **Move to Build**. The button does what the database allows, as the signed-in person (source UI, audited; Claude is not involved): a move that does not pass a decision gate (Build to Test) is made at once with `move_phase`, the same function as the Roadmap and Needs attention. **A move that passes a gate is refused by the database** (`PV006`: an initiative with no phase counts as Discover, so Test passes Gates A and B), so for those the button reads **Request gate B (to Test)** and opens the Request gate dialog on the gate that opens that phase (`gateForTarget`, `resolveFlagAction` in `change-report.ts`); the approver decides and may choose Test as a fast-lane target. A refused move says why and changes nothing. Viewers (who cannot edit) see the flags and no buttons. After an action the roadmap and the changes are read again.

**The action bar also has Refresh and Collapse all / Expand all.** Refresh reads the changes, the tracker issues, the Jira users and the roadmap again, keeps showing what is there until the new read arrives, and says when it was last read. Collapse all folds every group row (both levels); it is off when nothing is grouped. The columns are drawn all at once (no column virtualisation), the default order puts Follow up next to Change, and a column list saved in the browser by an older version is reset once (key v3).

**Flags to follow up** are the Needs attention reasons (section 7a) worked out from the grid's own rows, shown as ⚑ badges on an initiative's header and the first one on each row. The gate-based reasons (waiting for a decision, open conditions) stay on the Needs attention page. **Two flags exist only in this report** (`changeFlags`), because almost every initiative pulled in from Jira has no Initiative Phase and no Initiative Status, so the reasons that start from a phase cannot fire: *Tracker done, initiative open* (Build Status Done, or every linked issue closed, with no phase and not Completed or Cancelled) and *No phase set* (Build Status In progress, no phase). Suggestions only; nothing changes by itself. *Stale issues* only works for GitHub-linked initiatives (the count is not filled for Jira).

**The details panel** opens beside the report (like the Gantt), for every report; it used to be added under the page, out of sight.

## 8. When items sync to GitHub or Jira

The same for both trackers (`docs/decisions/2026-11-03-tracker-parity.md`).

| Phase | Sync |
|---|---|
| Discover | Never. Discovery is analysis; the ranked options are not initiatives. |
| Define | Optional, per item, confirmed: **Request engineering review** pushes the allowlisted fields only (name, summary, description, hypothesis) and a `pv:define` label while the PRD is In review. Comments stay in the tracker; PV does not read them. |
| From Gate B | Full handover: create or adopt the issue, children, Build Status and progress back. Build Status counts from here (rule 6 stays: a closed ticket is a finished build, not a finished initiative). **Ready for build is shown in the tracker (section 8a).** |
| Test, Experiment, Roll-out | Continues. |
| Completed or Cancelled | Frozen after a 14-day grace period (section 9). |

### 8a. Ready for build in the tracker (issue #358)
When the initiative is Ready for build (Gate B, Go or Go with conditions) the confirmed Sync also shows engineers what is ready: the preview says **Set Status to Ready** (GitHub Project board) or **Move to To do** (Jira) per initiative. Only for a link Product Velocity owns (mode push), only while the tracker item is still at its start (board Status empty or Backlog; Jira status category To Do and not already To do), never moved back, never cleared, once per link. A board without a Ready option, or a Jira workflow with no allowed transition, gets a note in the preview and nothing is written. Hold or Stop at Gate B write nothing (Stop keeps the close offer, 9a). From there the tracker moves the item on; Build Status Done makes Needs attention suggest Test. Decision: `docs/decisions/2026-11-06-ready-at-gate-b.md`.

Commercial fields never sync (rule 2). A gate decision, its rationale and its conditions are commercial; they are never in any payload (a test checks it).

## 9. When sync stops

**14 days after Initiative Status becomes Completed or Cancelled**, one final sync runs and the link becomes **Frozen** (`frozen_at`). A frozen link is skipped by the daily check, "Check now", the Sync dialog selection and the Jira refresh; webhooks for it are acknowledged and not stored. An approver or admin can **Resume sync**; moving the status back to Active (or the phase back) unfreezes it automatically. Freeze and resume are audited. Build Status Done alone never freezes anything. The default views hide Completed initiatives (an "Include completed" filter brings them back) so the grid loads less.

## 9a. Stop offers to close the tracker issue

An initiative whose latest decided gate decision is **Stop** and whose Initiative Status is Cancelled is offered, in Sync with GitHub and Sync with Jira (same screen, same steps), in the section **Removed or stopped in Product Velocity**, marked "Stopped at gate X". It follows the removed-initiative rules: nothing is written until the person confirms, one initiative at a time; only an issue Product Velocity owns (never a followed or adopted-by-default one); the label is `pv:removed` (reused, not a new label) and the issue is closed as not planned (GitHub) or moved to a Done status (Jira). A later Go decision, or setting the status back to Active, withdraws the offer. The database refuses to record it for anything that is neither in the Trash nor stopped (`item_is_stopped`, error 22023). Decision: `docs/decisions/2026-11-06-stop-closes-tracker-issue.md`.

## 10. Data

- `gate_reviews(item_id, gate A|B|C, kind decision|skipped, outcome go|go_with_conditions|hold|stop, rationale, fast_lane, target_phase, decided_by, decided_at, requested_by, requested_at)`: append-only; rationale immutable.
- `gate_conditions(review_id, item_id, text, due, done_by, done_at)`.
- `tenant_gate_approvers(gate, user_id)` and the workspace default "admins can approve".
- `items.current_gate`, `items.gate_status`, `items.next_gate_due`, `items.ready_for_build_by/_at`; `spec_status` is removed.
- `item_github_links.frozen_at` and the Jira twin.
- Every table: `tenant_id`, RLS with the fast policy pattern, an index starting with `tenant_id`, and a two-tenant test.
- The audit log records requests, decisions, fast-lane skips, freeze and resume with actor and source.

## 11. What is built (issue #323) and what is not

Built:
1. Names and docs: phases, gates, Help (this page).
2. Gate tables, approver configuration, request, decide and complete functions, phase guard, Completed follows status, RLS and tests (`20261105160035_phase_values_test_completed`, `20261105160804_decision_gates`).
3. The Decisions screen (`/decisions`), the Decisions tab with its count, Request gate / Decide / Change phase in the bulk bar and the item panel, the read-only Phase cell, the Build-to-Test and Hold-due suggestions in the item panel, who-can-decide settings, ⌘K "Go to Decisions", cards dropped on a phase column move through the gate source.
4. Tracker handover: Discover is never given a new issue (GitHub and Jira); an initiative in Define carries the label `pv:define`; the Gate B result tells the person to use Sync, which still asks for confirmation.
5. Freeze and resume (`20261105164327_tracker_freeze`): the daily job freezes finished initiatives, every check, webhook and Sync path skips frozen links, the item panel offers Resume syncing; Completed initiatives are hidden in the grid unless "Include completed" is on.
6. Claude: the read-only `get_gate_pack`; no tool can request, decide or move.

Not built yet (each is a follow-up request, not a hidden gap; the browser specs that main had left behind were fixed in the first follow-up):
- ~~**Notifications** to preferred approvers~~ built in-app (issue #341, section 6a). Email and Slack are not built; they need an opt-in with an explicit confirmation.
- ~~**Stop closes the tracker issue**~~ built (issue #343, section 9a).
- ~~**Needs attention** as a screen~~ built (issue #337, section 7a). The "My work" half of #105 is not built.
- ~~**Reports** for gate history and time at a gate~~ built (issue #348, section 7b).
- **A separate "Request engineering review" button**: the review push is the normal confirmed Sync of an initiative in Define (it carries `pv:define`); a dedicated button and a PRD-in-review condition were not added.
- The grid hides Completed initiatives but still loads them; a server-side limit on what is loaded is a later change.
- ~~⌘K commands for the bulk gate actions~~ built (2026-11-05, follow-up): with rows selected, ⌘K offers Request gate, Decide and Move to another phase, which open the same dialogs as the bulk bar.
