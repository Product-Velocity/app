import { describe, expect, it } from "vitest";
import { cardRows, cleanVoterFields, formatValue, stripBusinessLineFromSummary } from "./voter-card";

describe("voter card pills", () => {
  it("keeps only known fields, once, in the 4-pill order", () => {
    expect(cleanVoterFields(["effort", "business_value_type", "business_line", "effort", "revenue", 3])).toEqual([
      "business_line",
      "business_value_type",
      "effort",
    ]);
    expect(cleanVoterFields(undefined)).toEqual([]);
  });

  it("formats the value in the workspace currency, and falls back to a plain number", () => {
    expect(formatValue(150000, "EUR")).toBe("€150,000");
    expect(formatValue("150000.00", "usd")).toBe("150,000");
    expect(formatValue(1234.5, null)).toBe("1,235");
  });

  it("shows only what the snapshot holds, in order: business line, value type, 12m value, effort", () => {
    expect(cardRows({ businessLine: "Programmatic", valueType: "New revenue", businessValue: 250000, effort: "M" }, "EUR")).toEqual([
      { label: "Business Line", value: "Programmatic", pill: "Programmatic" },
      { label: "Business Value Type", value: "New revenue", pill: "New revenue" },
      { label: "Business Value (12m run-rate)", value: "€250,000", pill: "€250,000 (12m)" },
      { label: "Effort", value: "M", pill: "Effort: M" },
    ]);
    expect(cardRows({ businessLine: null, valueType: null, businessValue: null, effort: "XL" }, "EUR")).toEqual([
      { label: "Effort", value: "XL", pill: "Effort: XL" },
    ]);
    expect(cardRows({ businessLine: "  ", valueType: " ", businessValue: "", effort: null }, "EUR")).toEqual([]);
    expect(cardRows({ businessLine: null, businessValue: 0, effort: null }, "EUR")).toEqual([
      { label: "Business Value (12m run-rate)", value: "€0", pill: "€0 (12m)" },
    ]);
  });

  it("strips a duplicate Business Line prefix from 'Why:' when Business Line is shown as a pill", () => {
    expect(
      stripBusinessLineFromSummary(
        "**Why:** Programmatic · O2 More publishers monetise through us.",
        "Programmatic",
      ),
    ).toBe("**Why:** O2 More publishers monetise through us.");
    expect(
      stripBusinessLineFromSummary("Why: Programmatic · O2 More publishers.", "Programmatic"),
    ).toBe("Why: O2 More publishers.");
    expect(
      stripBusinessLineFromSummary("Why: Different line · O2 More publishers.", "Programmatic"),
    ).toBe("Why: Different line · O2 More publishers.");
  });
});
