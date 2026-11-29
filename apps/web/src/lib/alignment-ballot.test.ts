import { describe, expect, it } from "vitest";
import { answersFor, cleanProgress, coinsLeft, duelKey, duelPairs, duelsDone, pickButtonLabel, pickCount, rankingFromDuels, setCoins, submitButtonLabel, type BallotItem } from "./alignment-ballot";

const items: BallotItem[] = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, name: id.toUpperCase(), summary: null, value: null }));

describe("top 5 and duels", () => {
  it("picks five, or all when there are fewer", () => {
    expect(pickCount(12)).toBe(5);
    expect(pickCount(3)).toBe(3);
  });
  it("five picks give ten duels, three give three", () => {
    expect(duelPairs(["a", "b", "c", "d", "e"])).toHaveLength(10);
    expect(duelPairs(["a", "b", "c"])).toEqual([["a", "b"], ["a", "c"], ["b", "c"]]);
  });
  it("orders by duels won, and by pick order on equal wins", () => {
    const picks = ["a", "b", "c"];
    expect(rankingFromDuels(picks, { [duelKey("a", "b")]: "b", [duelKey("a", "c")]: "c", [duelKey("b", "c")]: "b" })).toEqual(["b", "c", "a"]);
    // a circle: everyone wins one, so the pick order stands
    expect(rankingFromDuels(picks, { [duelKey("a", "b")]: "a", [duelKey("a", "c")]: "c", [duelKey("b", "c")]: "b" })).toEqual(["a", "b", "c"]);
    expect(duelsDone(picks, {})).toBe(false);
  });
  it("is complete only with five picks and every duel decided", () => {
    const base = { picks: ["a", "b", "c", "d", "e"] };
    expect(answersFor("top5_duels", items, { picks: ["a", "b"] }, { coinsTotal: 100 })).toEqual({ ok: false, reason: "Pick 5 initiatives." });
    expect(answersFor("top5_duels", items, base, { coinsTotal: 100 })).toEqual({ ok: false, reason: "Finish the duels." });
    const duels = Object.fromEntries(duelPairs(base.picks).map(([a, b]) => [duelKey(a, b), a]));
    expect(answersFor("top5_duels", items, { ...base, duels }, { coinsTotal: 100 })).toEqual({ ok: true, answers: { ranking: ["a", "b", "c", "d", "e"] } });
  });
});

describe("coins", () => {
  it("never goes above the maximum per initiative, the total or below zero", () => {
    let c = setCoins(undefined, "a", 50, 100, 30);
    expect(c.a).toBe(30);
    c = setCoins(c, "b", 30, 100, 30);
    c = setCoins(c, "c", 30, 100, 30);
    c = setCoins(c, "d", 30, 100, 30);
    expect(c.d).toBe(10);
    expect(coinsLeft(c, 100)).toBe(0);
    expect(setCoins(c, "a", -5, 100, 30).a).toBe(0);
    expect(setCoins(c, "a", Number.NaN, 100, 30).a).toBe(0);
    // moving coins from a to e frees them first
    expect(setCoins(c, "a", 10, 100, 30).a).toBe(10);
  });
  it("is complete when every coin is spent", () => {
    const part = answersFor("coins", items.slice(0, 4), { coins: { a: 30, b: 30, c: 30 } }, { coinsTotal: 100 });
    expect(part).toEqual({ ok: false, reason: "Spend your last 10 coins." });
    const full = answersFor("coins", items.slice(0, 4), { coins: { a: 30, b: 30, c: 30, d: 10 } }, { coinsTotal: 100 });
    expect(full).toMatchObject({ ok: true });
  });
});

describe("ICE", () => {
  it("needs every initiative scored", () => {
    const two = items.slice(0, 2);
    expect(answersFor("ice", two, { ice: { a: { impact: 5, confidence: 5, ease: 5 } } }, { coinsTotal: 100 })).toEqual({ ok: false, reason: "Score 1 more initiative." });
    expect(answersFor("ice", two, { ice: { a: { impact: 5, confidence: 5, ease: 5 }, b: { impact: 1, confidence: 9, ease: 10 } } }, { coinsTotal: 100 })).toMatchObject({ ok: true });
  });
});

describe("cleanProgress", () => {
  it("drops what does not belong and survives garbage", () => {
    expect(cleanProgress(null, items)).toEqual({});
    expect(cleanProgress("x", items)).toEqual({});
    const c = cleanProgress({ picks: ["a", "a", "zzz", "b"], duels: { "a|b": "a", "a|zzz": "a", "a|b2": "q" }, coins: { a: 5, zzz: 9, b: -1 }, ice: { a: { impact: 11, confidence: 1, ease: 1 }, b: { impact: 3, confidence: 3, ease: 3 } }, step: "duels" }, items);
    expect(c.picks).toEqual(["a", "b"]);
    expect(c.duels).toEqual({ "a|b": "a" });
    expect(c.coins).toEqual({ a: 5 });
    expect(Object.keys(c.ice!)).toEqual(["b"]);
    expect(c.step).toBe("duels");
  });
});

describe("MoSCoW", () => {
  const two = items.slice(0, 2);
  it("needs a choice for every initiative: there is no no-opinion", () => {
    expect(answersFor("moscow", two, {}, { coinsTotal: 100 })).toEqual({ ok: false, reason: "Choose for 2 more initiatives." });
    expect(answersFor("moscow", two, { moscow: { a: "must" } }, { coinsTotal: 100 })).toEqual({ ok: false, reason: "Choose for 1 more initiative." });
    expect(answersFor("moscow", two, { moscow: { a: "must", b: "wont" } }, { coinsTotal: 100 })).toEqual({ ok: true, answers: { moscow: { a: "must", b: "wont" } } });
  });
  it("cleanProgress keeps only known initiatives and the four choices", () => {
    const c = cleanProgress({ moscow: { a: "should", zzz: "must", b: "maybe", c: 3 } }, items);
    expect(c.moscow).toEqual({ a: "should" });
  });
});

describe("single-button progress labels (#756)", () => {
  const three = items.slice(0, 3);
  it("shows progress until complete, then 'Submit my vote' or 'Next: duels'", () => {
    expect(submitButtonLabel("moscow", three, {}, { coinsTotal: 100 })).toBe("0 of 3 chosen");
    expect(submitButtonLabel("moscow", three, { moscow: { a: "must", b: "should" } }, { coinsTotal: 100 })).toBe("2 of 3 chosen");
    expect(submitButtonLabel("moscow", three, { moscow: { a: "must", b: "should", c: "wont" } }, { coinsTotal: 100 })).toBe("Submit my vote");

    expect(submitButtonLabel("coins", three, {}, { coinsTotal: 100 })).toBe("100 of 100 coins left");
    expect(submitButtonLabel("coins", three, { coins: { a: 60 } }, { coinsTotal: 100 })).toBe("40 of 100 coins left");
    expect(submitButtonLabel("coins", three, { coins: { a: 50, b: 50 } }, { coinsTotal: 100 })).toBe("Submit my vote");

    expect(submitButtonLabel("ice", three, {}, { coinsTotal: 100 })).toBe("0 of 3 scored");
    expect(submitButtonLabel("ice", three, { ice: { a: { impact: 5, confidence: 5, ease: 5 }, b: { impact: 6, confidence: 6, ease: 6 }, c: { impact: 7, confidence: 7, ease: 7 } } }, { coinsTotal: 100 })).toBe("Submit my vote");

    expect(pickButtonLabel(7, 0)).toBe("0 of 5 picked");
    expect(pickButtonLabel(7, 5)).toBe("Next: duels");
  });
});
