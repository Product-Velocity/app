import { GITHUB_TERMS, JIRA_TERMS, type BatchOutcome, type IncomingSource, type IncomingTerms, type Ownership } from "./types";

export type Tracked = { tracker: "github" | "jira"; source: IncomingSource; terms: IncomingTerms };

/**
 * One list over the new items of every connected tracker (the Sync screen, #808 slice 4). Each call goes back to the source the issue came from.
 * A tracker that cannot be read (not connected) is left out; only when none can be read is that an error.
 */
export function combinedSource(parts: Tracked[]): IncomingSource {
  const owner = new Map<string, IncomingSource>();
  const byItem = new Map<string, IncomingSource>();
  const split = <T,>(ids: T[], of: (id: T) => IncomingSource | undefined) => {
    const out = new Map<IncomingSource, T[]>();
    for (const id of ids) { const s = of(id) ?? parts[0]!.source; out.set(s, [...(out.get(s) ?? []), id]); }
    return [...out];
  };
  const rulesOf = () => parts.find((p) => p.terms.rules)?.source ?? parts[0]!.source;
  return {
    async load() {
      const read = await Promise.allSettled(parts.map((p) => p.source.load()));
      const ok = read.flatMap((r, n) => (r.status === "fulfilled" ? [{ part: parts[n]!, data: r.value }] : []));
      if (ok.length === 0) throw (read[0] as PromiseRejectedResult).reason;
      const issues = ok.flatMap(({ part, data }) => data.issues.map((i) => {
        owner.set(i.id, part.source);
        if (i.itemId) byItem.set(i.itemId, part.source);
        return { ...i, tracker: part.tracker };
      })).sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
      const withRules = ok.find((x) => x.part.terms.rules) ?? ok[0]!;
      return { connectionId: withRules.data.connectionId, issues, rules: withRules.data.rules };
    },
    async setState(ids, state, reason) {
      return (await Promise.all(split(ids, (id) => owner.get(id)).map(([s, group]) => s.setState(group, state, reason)))).flat();
    },
    async pullIn(ids: string[], projectId: string, ownership: Ownership) {
      const out: BatchOutcome[] = [];
      for (const [s, group] of split(ids, (id) => owner.get(id))) {
        const r = await s.pullIn(group, projectId, ownership);
        for (const o of r) if (o.itemId) byItem.set(o.itemId, s);
        out.push(...r);
      }
      return out;
    },
    async refreshPulled(itemIds) {
      const total = { ok: true as const, checked: 0, descriptions: 0, labelled: 0, failed: 0, noText: 0 };
      for (const [s, group] of split(itemIds, (id) => byItem.get(id))) {
        const r = await s.refreshPulled?.(group);
        if (!r) continue;
        if (!r.ok) return r;
        for (const k of ["checked", "descriptions", "labelled", "failed", "noText"] as const) total[k] += r[k];
      }
      return total;
    },
    // removing the initiatives of a pull-in is the same database call for every tracker
    discardItems: (ids) => parts[0]!.source.discardItems(ids),
    addRule: (c, k, v) => rulesOf().addRule(c, k, v),
    removeRule: (id) => rulesOf().removeRule(id),
  };
}

/** The words for a list that may hold both trackers. */
export function combinedTerms(parts: Tracked[]): IncomingTerms {
  if (parts.length === 1) return parts[0]!.terms;
  return {
    tracker: parts.map((p) => p.terms.tracker).join(" and "), groupLabel: "Repository or Jira project",
    ref: (i) => (i.tracker === "jira" ? JIRA_TERMS : GITHUB_TERMS).ref(i),
    rules: parts.some((p) => p.terms.rules), projectFixed: parts.every((p) => p.terms.projectFixed), emptyHint: "No new items have been read yet.",
  };
}
