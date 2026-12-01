import { describe, expect, it } from "vitest";
import { addDomains, domainsToField, removeDomain } from "./domain-chips";

describe("addDomains", () => {
  it("adds one domain, lowercased, without a leading @, and ignores a repeat", () => {
    expect(addDomains([], " @Acme.COM ").domains).toEqual(["acme.com"]);
    expect(addDomains(["acme.com"], "acme.com").domains).toEqual(["acme.com"]);
  });
  it("takes several pasted at once", () => {
    expect(addDomains(["a.com"], "b.com, c.org\nd.io").domains).toEqual(["a.com", "b.com", "c.org", "d.io"]);
  });
  it("refuses an invalid domain and a free email provider, and keeps the list", () => {
    const bad = addDomains(["a.com"], "not a domain!");
    expect(bad.error).toMatch(/not a valid domain/);
    expect(bad.domains).toEqual(["a.com"]);
    expect(addDomains([], "gmail.com").error).toMatch(/free email provider/);
  });
  it("refuses more than twenty", () => {
    const many = Array.from({ length: 20 }, (_, i) => `d${i}.com`);
    expect(addDomains(many, "extra.com").error).toMatch(/at most 20/);
  });
  it("does nothing for an empty entry", () => { expect(addDomains(["a.com"], "   ")).toEqual({ domains: ["a.com"] }); });
});

describe("removeDomain and domainsToField", () => {
  it("removes one and writes the comma list the server reads", () => {
    expect(removeDomain(["a.com", "b.com"], "a.com")).toEqual(["b.com"]);
    expect(domainsToField(["a.com", "b.com"])).toBe("a.com, b.com");
    expect(domainsToField([])).toBe("");
  });
});
