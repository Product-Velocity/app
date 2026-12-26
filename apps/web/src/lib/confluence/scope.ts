/**
 * A written document belongs to one initiative or to the workspace itself (company documents, issue #804). Confluence works the same for both; only the tables
 * differ, so every Confluence request names them from here.
 */
export type DocScope = "item" | "workspace";
export const CONFLUENCE_TABLES = {
  item: { docs: "item_documents", versions: "item_document_versions", pages: "item_document_pages", publishRequests: "item_document_publish_requests", readRequests: "item_confluence_read_requests" },
  workspace: { docs: "workspace_documents", versions: "workspace_document_versions", pages: "workspace_document_pages", publishRequests: "workspace_document_publish_requests", readRequests: "workspace_confluence_read_requests" },
} as const;
