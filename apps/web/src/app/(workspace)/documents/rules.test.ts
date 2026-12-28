import { describe, expect, it } from "vitest";
import { afterChange, mayChange } from "./rules";

const draft = { status: "draft", aiDraft: true } as const;
const approved = { status: "approved", aiDraft: false } as const;
const creator = { canEdit: true, isApprover: false };
const approver = { canEdit: true, isApprover: true };

describe("what a person may do with a company document", () => {
  it("lets only an Approver approve, or take an approval back", () => {
    expect(mayChange(draft, "approved", creator)).toBe(false);
    expect(mayChange(draft, "approved", approver)).toBe(true);
    expect(mayChange(approved, "in_review", creator)).toBe(false);
    expect(mayChange(approved, "in_review", approver)).toBe(true);
  });
  it("offers nothing to someone who cannot edit", () => {
    for (const c of ["accept", "in_review", "approved"] as const) expect(mayChange(draft, c, { canEdit: false, isApprover: true })).toBe(false);
  });
  it("offers Accept only on an AI draft, and never the status it already has", () => {
    expect(mayChange(draft, "accept", creator)).toBe(true);
    expect(mayChange(approved, "accept", creator)).toBe(false);
    expect(mayChange(draft, "draft", creator)).toBe(false);
  });
  it("approving an AI draft accepts it; sending it to review does not", () => {
    expect(afterChange(draft, "approved")).toEqual({ status: "approved", aiDraft: false });
    expect(afterChange(draft, "in_review")).toEqual({ status: "in_review", aiDraft: true });
  });
});
