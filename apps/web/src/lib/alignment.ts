/** Pure rules of alignment session setup (issue #123), kept apart from the forms so they can be tested. */

export const METHODS = [
  { value: "top5_duels", label: "Top 5, then duels", help: "Each person picks their five most important initiatives, then settles close calls in head-to-head duels." },
  { value: "coins", label: "100 coins", help: "Each person spends coins across the initiatives, with a maximum per initiative." },
  { value: "ice", label: "ICE sliders", help: "Each person scores impact, confidence and ease for every initiative with sliders." },
  { value: "moscow", label: "MoSCoW", help: "Each person chooses Must, Should, Could or Won't for every initiative. The vote suggests a MoSCoW for each one (a tie goes to the more cautious choice); an admin sets the final value." },
] as const;
export type Method = (typeof METHODS)[number]["value"];
export const STATES = ["draft", "open", "closed", "archived"] as const;
export type SessionState = (typeof STATES)[number];
export const STATE_LABEL: Record<SessionState, string> = { draft: "Draft", open: "Open", closed: "Closed", archived: "Archived" };

export type Group = { id: string; name: string };

/** One group name per line becomes the groups of the session; ids are stable slugs; duplicates and blanks are dropped. */
export function parseGroups(text: string): Group[] | { error: string } {
  const seen = new Set<string>();
  const out: Group[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const name = raw.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!name) continue;
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "group";
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name });
  }
  if (out.length === 0) return { error: "Add at least one group, for example Everyone." };
  if (out.length > 12) return { error: "Use at most 12 groups." };
  return out;
}
export const groupsToText = (groups: Group[]) => groups.map((g) => g.name).join("\n");

export type Settings = {
  name: string; method: Method; groups: Group[]; weighting: "equal" | "headcount"; excluded: string[];
  coinsTotal: number; coinsMax: number; showResults: boolean; retentionMonths: number; closesAt: string | null;
};
export type SettingsResult = { ok: true; settings: Settings } | { ok: false; error: string };

export function validateSettings(i: { name: unknown; method: unknown; groups: unknown; weighting: unknown; excluded: unknown; coinsTotal: unknown; coinsMax: unknown; showResults: unknown; retention: unknown; closesAt: unknown }, now = Date.now()): SettingsResult {
  const name = String(i.name ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 1 || name.length > 120) return { ok: false, error: "Give the session a name of up to 120 characters." };
  const method = String(i.method ?? "") as Method;
  if (!METHODS.some((m) => m.value === method)) return { ok: false, error: "Choose a method." };
  const groups = parseGroups(String(i.groups ?? ""));
  if ("error" in groups) return { ok: false, error: groups.error };
  const weighting = i.weighting === "headcount" ? "headcount" : "equal";
  const excluded = (Array.isArray(i.excluded) ? i.excluded : []).map(String).filter((x) => groups.some((g) => g.id === x));
  if (excluded.length >= groups.length) return { ok: false, error: "At least one group must count in the joint score." };
  const coinsTotal = Number(i.coinsTotal), coinsMax = Number(i.coinsMax);
  if (!Number.isInteger(coinsTotal) || coinsTotal < 10 || coinsTotal > 1000) return { ok: false, error: "Coins per person must be a whole number from 10 to 1000." };
  if (!Number.isInteger(coinsMax) || coinsMax < 1 || coinsMax > coinsTotal) return { ok: false, error: "The maximum per initiative must be at least 1 and no more than the coins per person." };
  const retentionMonths = Number(i.retention);
  if (!Number.isInteger(retentionMonths) || retentionMonths < 1 || retentionMonths > 120) return { ok: false, error: "Keep personal data for 1 to 120 months." };
  let closesAt: string | null = null;
  const raw = String(i.closesAt ?? "").trim();
  if (raw) {
    const t = Date.parse(raw);
    if (Number.isNaN(t)) return { ok: false, error: "The closing time is not a date and time." };
    if (t <= now) return { ok: false, error: "The closing time must be in the future." };
    closesAt = new Date(t).toISOString();
  }
  return { ok: true, settings: { name, method, groups, weighting, excluded, coinsTotal, coinsMax, showResults: i.showResults === true || i.showResults === "on", retentionMonths, closesAt } };
}

/** What may be done to a session in each state (all are admin-only; the database enforces the order). */
export const NEXT_STATE: Record<SessionState, { to: SessionState; label: string; confirm: string } | null> = {
  draft: { to: "open", label: "Open the session", confirm: "Opening locks the settings and fixes what participants will see. To change them you would need a new session." },
  open: { to: "closed", label: "Close the session", confirm: "Closing ends voting. Nobody can change a vote afterwards." },
  closed: { to: "archived", label: "Archive", confirm: "Archived sessions are kept for the record and cannot be reopened." },
  archived: null,
};

/** The text participants see about who can see their answers (docs/19 section 4 and 7). */
/** Bump when the wording changes: the version a person agreed to is stored with their consent. */
export const CONSENT_VERSION = "2026-11-v2";
/** The wording for a session that shows each group its own result, even a small one (issue #746, slice 4). Earlier consents do not cover it. */
export const CONSENT_VERSION_GROUP_RESULT = "2026-11-v3";
export const CONSENT_GROUP_RESULT_LINE = "After the session closes, everyone in your group can see your group's own result, even if the group is small, so people in a small group may be able to work out how the group voted. Other groups never see it.";
export const consentVersionFor = (showGroupResult: boolean) => (showGroupResult ? CONSENT_VERSION_GROUP_RESULT : CONSENT_VERSION);
export const CONSENT_LINES = [
  "We collect your email address, your group and your answers.",
  "Your answers are combined into anonymous results. Other participants never see your answers.",
  "Workspace admins and product managers (people with the Creator role) can see who gave which answers.",
  "Your personal data is deleted after the retention period; the anonymous results stay.",
];

export type VoterStartCopy = {
  eyebrow: string;
  pills: string[];
  intro: string;
  howTitle: string;
  howIntro: string;
  bullets: { term: string; text: string }[];
  reassurance: string;
};

/** Warm, second-person start-screen copy for all four voting methods (#756). */
export function voterStartCopy(method: Method, opts: { itemCount: number; coinsTotal: number; coinsMax: number }): VoterStartCopy {
  const n = Math.max(1, opts.itemCount);
  const mins = method === "ice" || method === "top5_duels" ? Math.max(2, Math.ceil(n * 0.6)) : Math.max(2, Math.ceil(n * 0.45));
  const pills = [`${n} ${n === 1 ? "initiative" : "initiatives"}`, `About ${mins} minutes`];
  const base = {
    eyebrow: "Shape what comes next",
    pills,
    intro:
      "We're deciding where to focus next, and your perspective makes the plan stronger. Read through the initiatives and tell us what matters most from where you sit — there are no wrong answers.",
    howTitle: "How your vote works",
    reassurance: "Saves automatically as you go · Anonymous to other participants",
  };

  if (method === "moscow") {
    return {
      ...base,
      howIntro: "Give every initiative one honest call:",
      bullets: [
        { term: "Must", text: "Essential right now — we cannot succeed without it" },
        { term: "Should", text: "High value — bring it in if we possibly can" },
        { term: "Could", text: "Worth doing if there is room left" },
        { term: "Won't", text: "Leave out for this round" },
      ],
    };
  }
  if (method === "coins") {
    return {
      ...base,
      howIntro: `You have ${opts.coinsTotal} coins to back the work you believe in most:`,
      bullets: [
        { term: "Back conviction", text: `Put up to ${opts.coinsMax} coins on a single initiative that really matters` },
        { term: "Or spread them", text: "Split coins across several strong contenders" },
        { term: `Spend all ${opts.coinsTotal}`, text: "Once every coin is placed, your vote is ready to send" },
      ],
    };
  }
  if (method === "ice") {
    return {
      ...base,
      howIntro: "Rate each initiative from 1 to 10 on three quick sliders — go with your gut:",
      bullets: [
        { term: "Impact", text: "How big a difference will this make if we ship it?" },
        { term: "Confidence", text: "How sure are you it will deliver that result?" },
        { term: "Ease", text: "How straightforward does it look to get done?" },
      ],
    };
  }
  const k = Math.min(5, n);
  return {
    ...base,
    howIntro: "Two quick steps — no need to agonise over a long ranked list:",
    bullets: [
      { term: "1. Pick your favourites", text: `Choose the ${k} ${k === 1 ? "initiative" : "initiatives"} that matter most to you` },
      { term: "2. Quick head-to-heads", text: "We show them two at a time; tap the winner in each pair and we build your order" },
    ],
  };
}
