/**
 * The facts the public pages (/connector, /privacy, /terms) and the directory submissions state: who to write to and where the connector lives.
 * One place, so the public pages and the directory submission docs cannot disagree.
 */
export const SUPPORT_CONTACT = { name: "Ashu Mathura", email: "ashu.mathura@gmail.com" } as const;

/** The production address of the connector. A preview deployment has its own address; the public pages always show this one. */
export const CONNECTOR_URL = "https://productvelocity.app/mcp";

/** Shown at the top of the privacy policy; change it when the text changes. */
export const PRIVACY_UPDATED = "28 November 2026";

/** Shown at the top of the terms of service; change it when the text changes. */
export const TERMS_UPDATED = "28 November 2026";

/** The public address of the website. The sitemap, canonical links and structured data always use this one, never a preview address. */
export const SITE_URL = "https://productvelocity.app";
