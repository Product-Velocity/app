import { createHash, randomBytes } from "node:crypto";

// 32 characters without the look-alikes 0/O and 1/I, so five random bits map to one character without bias.
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const CODE_COUNT = 10;
const LENGTH = 16; // 80 random bits: a plain hash is enough, nobody can try them all

/** A new set of recovery codes, as shown to the person (four groups of four). */
export function newRecoveryCodes(): string[] {
  return Array.from({ length: CODE_COUNT }, () =>
    Array.from(randomBytes(LENGTH), (b) => ALPHABET[b & 31]).join("").match(/.{4}/g)!.join("-"));
}

/** What the database keeps. Null when the text cannot be a code; case, spaces and dashes do not matter. */
export function recoveryCodeHash(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]+/g, "");
  if (code.length !== LENGTH || [...code].some((c) => !ALPHABET.includes(c))) return null;
  return createHash("sha256").update(code).digest("hex");
}
