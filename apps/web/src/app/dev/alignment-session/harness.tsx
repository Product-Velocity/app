"use client";

import { useMemo, useState } from "react";
import { SessionSteps, type SessionMailing, type SessionPerson, type StepId } from "@/app/(workspace)/alignment/[id]/session-steps";
import { MailingComposer } from "@/app/(workspace)/alignment/[id]/mail/[mid]/mailing-composer";
import type { EditableSession } from "@/app/(workspace)/alignment/[id]/settings-form";
import { validateSettings, type SessionState } from "@/lib/alignment";
import { DEFAULT_TEXT, parseParticipants } from "@/lib/alignment-mail";
import { cardRows, cleanVoterFields, DEFAULT_VOTER_FIELDS } from "@/lib/voter-card";

const ITEMS = [
  {
    id: "i-1",
    name: "Advertiser Dashboard: external campaign reporting",
    summary: "**Hypothesis:** IF advertisers and agencies log in themselves, THEN they see daily trends and proof of delivery.\n\n**Why:** Direct · Clearer proof of delivery across demand platforms.",
    value: "Higher advertiser trust and retained budgets.",
    businessLine: "Direct",
    valueType: "Grow existing revenue",
    businessValue: 250000,
    effort: "L",
  },
  {
    id: "i-2",
    name: "SPA-Compatible Tag Integration",
    summary: "**Hypothesis:** IF ad slots re-initialise on SPA navigation, THEN impressions stop being lost.\n\n**Why:** Programmatic · Stops lost impressions on React and Vue publisher sites.",
    value: "More impressions on single-page publishers.",
    businessLine: "Programmatic",
    valueType: "Defend revenue",
    businessValue: 180000,
    effort: "M",
  },
];

export function SessionSetupHarness({
  initialState = "draft",
  initialStep = "setup",
  initialScreen = "session",
}: {
  initialState?: SessionState;
  initialStep?: StepId;
  initialScreen?: "session" | "mail";
}) {
  const [screen, setScreen] = useState<"session" | "mail">(initialScreen);
  const [state, setState] = useState<SessionState>(initialState);
  const [notice, setNotice] = useState<string | null>(null);
  const [mailNotice, setMailNotice] = useState<string | null>(null);
  const [session, setSession] = useState<EditableSession>({
    id: "00000000-0000-4000-8000-000000000099",
    name: "Q1 2027 priorities",
    method: "moscow",
    groups: [{ id: "everyone", name: "Everyone" }],
    weighting: "equal",
    excluded: [],
    coinsTotal: 100,
    coinsMax: 40,
    showResults: false,
    showGroupResult: false,
    retention: 12,
    closesAt: null,
    voterFields: [...DEFAULT_VOTER_FIELDS],
    useBrand: true,
    consentRequired: false,
    namesAck: false,
  });

  const [people, setPeople] = useState<SessionPerson[]>(
    initialScreen === "mail"
      ? [
          { id: "p-1", email: "ann@example.test", name: "Ann Rivera", group_id: "everyone", invited_at: null, email_status: "pending", email_error: null, consent_at: null, unsubscribed_at: null, removed_at: null, voted: false },
          { id: "p-2", email: "bob@example.test", name: null, group_id: "everyone", invited_at: null, email_status: "pending", email_error: null, consent_at: null, unsubscribed_at: null, removed_at: null, voted: false },
        ]
      : [],
  );

  const [mailings, setMailings] = useState<SessionMailing[]>(
    initialScreen === "mail"
      ? [{ id: "m-1", kind: "invitation", status: "draft", sent_count: 0, failed_count: 0, created_at: "2026-11-28T12:00:00Z" }]
      : [],
  );
  const [activeMail, setActiveMail] = useState<{ id: string; kind: "invitation" | "reminder"; subject: string; body: string; status: string; sent: number }>({
    id: "m-1",
    kind: "invitation",
    subject: DEFAULT_TEXT.invitation.subject,
    body: DEFAULT_TEXT.invitation.body,
    status: "draft",
    sent: 0,
  });

  const shown = useMemo(
    () =>
      ITEMS.map((r) => ({
        id: r.id,
        name: r.name,
        summary: r.summary,
        value: r.value,
        more: cardRows(
          {
            businessLine: session.voterFields.includes("business_line") ? r.businessLine : null,
            valueType: session.voterFields.includes("business_value_type") ? r.valueType : null,
            businessValue: session.voterFields.includes("business_value") ? r.businessValue : null,
            effort: session.voterFields.includes("effort") ? r.effort : null,
          },
          "EUR",
        ),
      })),
    [session.voterFields],
  );

  const activeUninvited = people.filter((p) => !p.removed_at && !p.invited_at).length;

  if (screen === "mail") {
    return (
      <div className="page-narrow">
        <MailingComposer
          sessionId={session.id}
          sessionName={session.name}
          sessionStatus={state}
          closesAt={session.closesAt}
          mailingId={activeMail.id}
          kind={activeMail.kind}
          mailingStatus={activeMail.status}
          recipientCount={Math.max(1, activeUninvited || activeMail.sent)}
          sentCount={activeMail.sent}
          failedCount={0}
          initialSubject={activeMail.subject}
          initialBody={activeMail.body}
          emailBrand={{ name: "Meridian Media", logoUrl: null, color: "#0f5e57", onColor: "#ffffff", linkColor: "#0f5e57" }}
          notice={mailNotice}
          backHref="#back"
          actions={{
            saveMailing: async (f) => {
              setActiveMail((m) => ({ ...m, subject: String(f.get("subject") ?? "").trim(), body: String(f.get("body") ?? "").trim() }));
              setMailNotice("Draft saved.");
            },
            openSessionFromMailing: async () => {
              setState("open");
              setMailNotice("The session is now open and its settings are locked. Review your message below and confirm when ready to send.");
            },
            confirmAndSend: async (f) => {
              const sub = String(f.get("subject") ?? activeMail.subject).trim();
              const bdy = String(f.get("body") ?? activeMail.body).trim();
              if (f.get("open_first") === "1") setState("open");
              const n = Number(f.get("expected") ?? 1);
              setActiveMail((m) => ({ ...m, subject: sub, body: bdy, status: "done", sent: n }));
              setPeople((prev) => prev.map((p) => (p.removed_at ? p : { ...p, invited_at: "2026-11-28T12:05:00Z", email_status: "delivered" })));
              setMailings((prev) => prev.map((m) => (m.id === activeMail.id ? { ...m, status: "done", sent_count: n } : m)));
              setMailNotice(`${n} sent.`);
            },
            cancelMailing: async () => {
              setScreen("session");
              setNotice("The mailing was cancelled.");
            },
          }}
        />
      </div>
    );
  }

  return (
    <div className="page-narrow">
      <p className="al-back"><a href="#all">← All sessions</a></p>
      <SessionSteps
        state={state}
        isAdmin={true}
        brandAvailable={true}
        brandName="Meridian Media"
        shown={shown}
        people={people}
        mailings={mailings}
        initialStep={initialStep}
        notice={notice}
        session={session}
        actions={{
          saveSettings: async (_prev, f) => {
            const v = validateSettings({
              name: f.get("name"),
              method: f.get("method"),
              groups: f.get("groups"),
              weighting: f.get("weighting"),
              excluded: f.getAll("excluded"),
              coinsTotal: f.get("coins_total"),
              coinsMax: f.get("coins_max"),
              showResults: f.get("show_results") === "on",
              retention: f.get("retention"),
              closesAt: f.get("closes_at_iso"),
            });
            if (!v.ok) return { error: v.error };
            const s = v.settings;
            setSession((prev) => ({
              ...prev,
              name: s.name,
              method: s.method,
              groups: s.groups,
              weighting: s.weighting,
              excluded: s.excluded,
              coinsTotal: s.coinsTotal,
              coinsMax: s.coinsMax,
              showResults: s.showResults,
              retention: s.retentionMonths,
              closesAt: s.closesAt,
              voterFields: f.get("voter_fields_present") === "1" ? cleanVoterFields(f.getAll("voter_fields")) : prev.voterFields,
              useBrand: f.get("use_brand") === "on",
              consentRequired: f.get("consent_required") === "on",
              namesAck: f.get("names_ack") === "on",
            }));
            return { ok: "Saved." };
          },
          addParticipants: async (_prev, f) => {
            const defaultGroup = String(f.get("default_group") ?? session.groups[0]?.id ?? "everyone");
            const parsed = parseParticipants(String(f.get("people") ?? ""), session.groups, defaultGroup);
            if (parsed.rows.length === 0) return { error: parsed.problems[0] ?? "Paste at least one email address." };
            setPeople((prev) => {
              const next = [...prev];
              for (const r of parsed.rows) {
                const idx = next.findIndex((p) => p.email?.toLowerCase() === r.email.toLowerCase());
                if (idx >= 0) next[idx] = { ...next[idx]!, name: r.name || next[idx]!.name, group_id: r.group };
                else {
                  next.push({
                    id: `p-${next.length + 1}`,
                    email: r.email,
                    name: r.name || null,
                    group_id: r.group,
                    invited_at: null,
                    email_status: "pending",
                    email_error: null,
                    consent_at: null,
                    unsubscribed_at: null,
                    removed_at: null,
                    voted: false,
                  });
                }
              }
              return next;
            });
            return { ok: `Added ${parsed.rows.length}.`, problems: parsed.problems };
          },
          changeState: async (f) => {
            const to = String(f.get("to")) as SessionState;
            setState(to);
            setNotice(to === "open" ? "The session is open. Its settings are now locked." : `The session is ${to}.`);
          },
          openAndStartMailing: async () => {
            setState("open");
            const mId = "m-combined";
            setActiveMail({
              id: mId,
              kind: "invitation",
              subject: DEFAULT_TEXT.invitation.subject,
              body: DEFAULT_TEXT.invitation.body,
              status: "draft",
              sent: 0,
            });
            setMailings((prev) => [{ id: mId, kind: "invitation", status: "draft", sent_count: 0, failed_count: 0, created_at: new Date().toISOString() }, ...prev]);
            setMailNotice("The session is now open and its settings are locked. Review your message below and confirm when ready to send.");
            setScreen("mail");
          },
          startMailing: async (f) => {
            const kind = (String(f.get("kind")) === "reminder" ? "reminder" : "invitation") as "invitation" | "reminder";
            const mId = `m-${mailings.length + 1}`;
            setActiveMail({
              id: mId,
              kind,
              subject: DEFAULT_TEXT[kind].subject,
              body: DEFAULT_TEXT[kind].body,
              status: "draft",
              sent: 0,
            });
            setMailings((prev) => [{ id: mId, kind, status: "draft", sent_count: 0, failed_count: 0, created_at: new Date().toISOString() }, ...prev]);
            setMailNotice(null);
            setScreen("mail");
          },
          removeParticipant: async (f) => {
            const pid = String(f.get("id"));
            setPeople((prev) => prev.map((p) => (p.id === pid ? { ...p, email: null, name: null, removed_at: new Date().toISOString() } : p)));
            setNotice("The person's personal data was cleared.");
          },
        }}
      />
    </div>
  );
}
