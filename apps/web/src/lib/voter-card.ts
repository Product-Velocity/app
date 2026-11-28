/** The initiative pills shown below each initiative name on voting screens (issues #746, #756): Business Line, Business Value Type, Business Value (12m run-rate) and Effort. Pure rules, no I/O. */
export const VOTER_FIELDS = [
  { key: "business_line", label: "Business Line", commercial: false },
  { key: "business_value_type", label: "Business Value Type", commercial: false },
  { key: "business_value", label: "Business Value (12m run-rate)", commercial: true },
  { key: "effort", label: "Effort", commercial: false },
] as const;
export type VoterField = (typeof VOTER_FIELDS)[number]["key"];
export const DEFAULT_VOTER_FIELDS: VoterField[] = VOTER_FIELDS.map((f) => f.key);

/** Only known keys, each once, in the pill row's own order. Anything else is dropped. */
export function cleanVoterFields(raw: unknown): VoterField[] {
  const given = new Set(Array.isArray(raw) ? raw.map(String) : []);
  return VOTER_FIELDS.filter((f) => given.has(f.key)).map((f) => f.key);
}

export type ShownCard = {
  businessLine: string | null;
  valueType?: string | null;
  businessValue: number | string | null;
  effort: string | null;
};
export type CardRow = { label: string; value: string; pill?: string };

/** "€150,000" in the workspace's currency, or the plain number when the currency is unknown. */
export function formatValue(value: number | string, currency: string | null): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  try {
    if (currency && /^[A-Z]{3}$/.test(currency)) return new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
  } catch { /* an unknown currency code falls back to the plain number */ }
  return new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 }).format(n);
}

/** The pills for one initiative, in fixed order: Business Line, Business Value Type, Business Value (12m) and Effort. Unticked or empty fields are omitted. */
export function cardRows(shown: ShownCard, currency: string | null): CardRow[] {
  const rows: CardRow[] = [];
  if (shown.businessLine && shown.businessLine.trim()) {
    const v = shown.businessLine.trim();
    rows.push({ label: "Business Line", value: v, pill: v });
  }
  if (shown.valueType && shown.valueType.trim()) {
    const v = shown.valueType.trim();
    rows.push({ label: "Business Value Type", value: v, pill: v });
  }
  if (shown.businessValue !== null && shown.businessValue !== undefined && shown.businessValue !== "") {
    const v = formatValue(shown.businessValue, currency);
    rows.push({ label: "Business Value (12m run-rate)", value: v, pill: `${v} (12m)` });
  }
  if (shown.effort && shown.effort.trim()) {
    const v = shown.effort.trim();
    rows.push({ label: "Effort", value: v, pill: `Effort: ${v}` });
  }
  return rows;
}

/** Removes a repeated "<Business Line> · " prefix right after "Why:" in summary text when Business Line is already shown as a pill above. */
export function stripBusinessLineFromSummary(summary: string | null, businessLine: string | null | undefined): string | null {
  if (!summary || !businessLine || !businessLine.trim()) return summary;
  const escaped = businessLine.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`((?:\\*\\*Why:?\\*\\*:?|Why:)\\s*)${escaped}\\s*[·•\\-–—]\\s*`, "gi");
  return summary.replace(re, "$1");
}
