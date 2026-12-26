import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { newRecoveryCodes, recoveryCodeHash } from "./recovery-codes";

describe("recovery codes", () => {
  it("makes ten different codes that read well", () => {
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^([2-9A-HJ-NP-Z]{4}-){3}[2-9A-HJ-NP-Z]{4}$/);
    expect(newRecoveryCodes()).not.toEqual(codes);
  });
  it("hashes the same however it is typed, and refuses what cannot be a code", () => {
    const h = createHash("sha256").update("ABCDEFGH23456789").digest("hex");
    for (const t of ["ABCD-EFGH-2345-6789", "abcd efgh 2345 6789", " abcdefgh23456789 "]) expect(recoveryCodeHash(t)).toBe(h);
    for (const t of ["", "123456", "ABCD-EFGH-2345-678", "ABCD-EFGH-2345-6780", "ABCD-EFGH-2345-67899"]) expect(recoveryCodeHash(t)).toBeNull();
  });
});
