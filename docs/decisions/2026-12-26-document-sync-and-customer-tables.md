---
date: 2026-12-26
by: Ashu, with the design detail proposed by Claude
request: 802
status: planned, not built
---
**One create, import and sync logic for every document, and the customer list and adoption matrix are tables in company documents, not a database.**

## Decided by Ashu
- There are two document places, initiative documents and company documents. The customer list belongs in company documents.
- Product Velocity does not become a CRM: no per-company customer database with structured columns. A table on a Confluence page, which others can edit and which syncs back, is good enough for the first use. The adoption matrix can live there too.
- The logic is the same everywhere: a document is created in Product Velocity and synced to Confluence, or imported from Confluence, one way or both ways. In most cases both ways is used. The set-up and choice of sync need a clearer interface.
- **A person confirms every update, in both directions.** Page changes are never brought in automatically, also when nothing changed in Product Velocity.

## Proposed by Claude (change them here if they turn out wrong)
- **One Confluence panel per document**, with both ways as the default for a new link, one state and one next action.
- **Company documents** get what initiative documents have (`2026-11-26-document-home-in-confluence.md`), including import by page address.
- **Tables merge by row and cell**, and writing a page must not silently remove content the page had.
- **Customer list:** the first column is the official name, an "Aliases" column is optional, the other columns are the company's own. Skills use these names and mark others "(new)".
- **Adoption matrix:** customers as rows, products or features as columns, defined by the page headers. Cells: "Live <date>", "Planned <quarter>", "Target", "Piloting", "Declined: <reason>", "n/a", blank. `pv-adoption` reads and proposes; it never overwrites a filled cell. It is edited by hand in Confluence until the table merge is built.

## Known limits
- Anyone who can read company documents sees every column; Confluence page restrictions do not carry over.
- Target Customers, Customers Live and % Adoption stay typed by hand.
- Page changes are detected when someone checks, so a skill says when the page is newer before it uses the list.

## Parity
Confluence only (GitHub has no hosted document store), as in the 2026-11-26 decision.
