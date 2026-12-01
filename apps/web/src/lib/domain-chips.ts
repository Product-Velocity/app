import { MAX_EMAIL_DOMAINS, parseEmailDomains } from "@pv/domain";

// Settings, Workspace: the authorized email domains as chips (issue #784). The same rule as the server (`parseEmailDomains`), so a chip the screen takes is one the server takes.

export type AddResult = { domains: string[]; error?: string };

/** Adds what was typed or pasted (one domain, or several split by commas, spaces or new lines) to the list. A bad entry changes nothing and says why. */
export function addDomains(current: string[], input: string): AddResult {
  const typed = input.trim();
  if (!typed) return { domains: current };
  const parsed = parseEmailDomains(typed);
  if (!parsed.ok) return { domains: current, error: parsed.error };
  const merged = [...new Set([...current, ...parsed.domains])];
  if (merged.length > MAX_EMAIL_DOMAINS) return { domains: current, error: `Use at most ${MAX_EMAIL_DOMAINS} domains.` };
  return { domains: merged };
}

export const removeDomain = (current: string[], domain: string): string[] => current.filter((d) => d !== domain);

/** The one value the form posts: the server reads it as the comma list it always has. */
export const domainsToField = (domains: string[]): string => domains.join(", ");
