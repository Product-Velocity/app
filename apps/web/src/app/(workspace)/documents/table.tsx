import Link from "next/link";
import { TableTools } from "@/components/table-tools";

const STATUS: Record<string, [string, string]> = { draft: ["Draft", "tone-neutral"], in_review: ["In review", "tone-risk"], approved: ["Approved", "tone-good"] };
export type DocumentLine = { id: string; title: string; kind: string; status: string; aiDraft: boolean; version: number; updated: string; confluence: string | null };
type ProfileLine = { state: "none" | "draft" | "confirmed"; aiDraft: boolean; updated: string | null; version: number | null };

/** Every document of the workspace in one searchable list, the company profile first (issue #833). */
export function DocumentsTable({ profile, documents }: { profile: ProfileLine; documents: DocumentLine[] }) {
  const confluence = documents.some((d) => d.confluence);
  const [word, tone] = profile.state === "confirmed" ? ["Confirmed", "tone-good"] : profile.state === "draft" ? ["Draft", "tone-neutral"] : ["Not set up", "tone-neutral"];
  return (
    <section className="card stack" aria-label="Workspace documents">
      <TableTools tableId="workspace-documents" noun="documents" />
      <div className="table-wrap">
        <table className="data-table docs-table" id="workspace-documents">
          <thead><tr><th scope="col">Document</th><th scope="col">Status</th>{confluence && <th scope="col">Confluence</th>}<th scope="col">Updated</th></tr></thead>
          <tbody>
            <tr>
              <td><Link href="/settings/company-profile"><strong>Company profile</strong></Link><span className="hint setting-note">What Claude knows about your company{profile.version ? ` · version ${profile.version}` : ""}</span></td>
              <td><span className={`pill ${tone}`}>{word}</span>{profile.state === "draft" && profile.aiDraft && <span className="hint setting-note">Written by AI</span>}</td>
              {confluence && <td><span className="muted">–</span></td>}
              <td>{profile.updated ?? <span className="muted">–</span>}</td>
            </tr>
            {documents.map((d) => {
              const [label, t] = STATUS[d.status] ?? [d.status, "tone-neutral"];
              return (
                <tr key={d.id}>
                  <td><Link href={`/documents/${d.id}`}><strong>{d.title}</strong></Link><span className="hint setting-note">{d.kind} · version {d.version}</span></td>
                  <td><span className={`pill ${t}`}>{label}</span>{d.aiDraft && <span className="hint setting-note">Written by AI</span>}</td>
                  {confluence && <td>{d.confluence ?? <span className="muted">–</span>}</td>}
                  <td>{d.updated}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {documents.length === 0 && <p>No documents yet. Ask your AI assistant for <code>pv-vision</code>, <code>pv-strategy</code> or <code>pv-northstar</code>, and the draft appears here.</p>}
      {documents.length > 0 && <p className="hint">Your AI assistant writes these. Type <code>pv-help</code> in it to see what it can draft.</p>}
    </section>
  );
}
