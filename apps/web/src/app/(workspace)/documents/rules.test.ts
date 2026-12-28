import { describe, expect, it } from "vitest";
import { afterChange, mayChange } from "./rules";

const draft = { status: "draft", aiDraft: true } as const;
const approved = { status: "approved", aiDraft: false } as const;

describe("what a person may do with a document", () => {
  it("leaves the status of an approved document alone", () => {
    expect(mayChange(approved, "draft")).toBe(false);
    expect(mayChange(approved, "in_review")).toBe(false);
  });
  it("offers Accept only on an AI draft", () => {
    expect(mayChange(draft, "accept")).toBe(true);
    expect(mayChange(approved, "accept")).toBe(false);
  });
  it("does not offer the status a document already has", () => {
    expect(mayChange(draft, "draft")).toBe(false);
    expect(mayChange(draft, "in_review")).toBe(true);
  });
  it("sending an AI draft to review does not accept it", () => {
    expect(afterChange(draft, "in_review")).toEqual({ status: "in_review", aiDraft: true });
    expect(afterChange(draft, "accept")).toEqual({ status: "draft", aiDraft: false });
  });
});
