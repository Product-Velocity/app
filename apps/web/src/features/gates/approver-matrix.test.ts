import { describe, expect, it } from "vitest";
import { alwaysNote, changedGates, splitDeciders } from "./approver-matrix";
import type { Decider } from "./gate-source";

const d = (id: string, role: string, extra: Partial<Decider> = {}): Decider => ({ user_id: id, email: `${id}@x.test`, role, is_approver: false, is_service_account: false, ...extra });

describe("splitDeciders", () => {
  it("puts admins and approvers in the always group, everyone else in the matrix, and drops service accounts", () => {
    const s = splitDeciders([d("a", "admin"), d("b", "creator", { is_approver: true }), d("c", "creator"), d("e", "leadership"), d("bot", "creator", { is_service_account: true, is_approver: false })]);
    expect(s.always.admins.map((x) => x.user_id)).toEqual(["a"]);
    expect(s.always.approvers.map((x) => x.user_id)).toEqual(["b"]);
    expect(s.matrix.map((x) => x.user_id)).toEqual(["c", "e"]);
  });
});

describe("alwaysNote", () => {
  it("counts in words", () => {
    expect(alwaysNote({ admins: [d("a", "admin"), d("b", "admin")], approvers: [d("c", "creator")] })).toBe("Always allowed on every gate: 2 admins, 1 approver.");
    expect(alwaysNote({ admins: [d("a", "admin")], approvers: [] })).toBe("Always allowed on every gate: 1 admin.");
    expect(alwaysNote({ admins: [], approvers: [] })).toBeNull();
  });
});

describe("changedGates", () => {
  it("lists only the gates that differ, whatever the order", () => {
    expect(changedGates({ A: ["x", "y"], B: [], C: ["z"] }, { A: ["y", "x"], B: ["q"], C: [] })).toEqual(["B", "C"]);
    expect(changedGates({ A: [], B: [], C: [] }, { A: [], B: [], C: [] })).toEqual([]);
  });
});
