import type { ReactNode } from "react";
import Link from "next/link";
import { PROFILE_SECTIONS, PROFILE_STALE_DAYS } from "@pv/domain";
import { SettingsHeader } from "@/components/settings-header";
import { ProfileParts, ProfileStatusForm } from "./form";

export const PROFILE_TABS = [{ id: "profile", label: "Profile" }, { id: "brand", label: "Brand" }] as const;
export type ProfileTabId = (typeof PROFILE_TABS)[number]["id"];

export type ProfileView = {
  sections: Record<string, string>; version: number | null; state: "none" | "draft" | "confirmed"; aiDraft: boolean; stale: boolean;
  confirmedOn: string | null; researchedOn: string | null;
};
const STATE = { none: "Not set up", draft: "Draft", confirmed: "Confirmed" } as const;

export function ProfileHeader({ profile, brand, current }: { profile: ProfileView["state"]; brand: ProfileView["state"]; current: ProfileTabId }) {
  const state = current === "brand" ? brand : profile;
  return <SettingsHeader title="Company profile" base="/settings/company-profile" tabs={PROFILE_TABS} current={current} state={STATE[state]} tone={state === "confirmed" ? "ok" : state === "draft" ? "warn" : "off"} />;
}

export function ProfileTab({ profile: p, url, canEdit }: { profile: ProfileView; url: string | null; canEdit: boolean }) {
  const filled = PROFILE_SECTIONS.filter((s) => (p.sections[s.key] ?? "").trim() !== "").length;
  let line: ReactNode = "Nothing is written yet.";
  if (p.state === "draft") line = <><strong>{p.aiDraft ? "An AI wrote this draft." : "This is a draft."}</strong> An admin has to confirm it.</>;
  if (p.state === "confirmed") line = <><strong>Confirmed{p.confirmedOn ? ` on ${p.confirmedOn}` : ""}.</strong></>;
  return (
    <>
      <section className="card stack" aria-labelledby="cp-about">
        <h2 id="cp-about">What Claude knows about your company</h2>
        <p className="muted">Discovery and PRD documents use this so they sound like you. It is never sent to GitHub or Jira.{!canEdit && " Only admins can change it."}</p>
        <p>{line} {filled} of {PROFILE_SECTIONS.length} parts filled in.{p.researchedOn && ` Researched ${p.researchedOn}.`}{p.stale && ` That is more than ${PROFILE_STALE_DAYS} days ago: ask Claude to refresh it.`}</p>
        {canEdit && p.state !== "none" && <ProfileStatusForm status={p.state} />}
        <details>
          <summary>Let Claude write or refresh it</summary>
          <p className="muted">
            Ask your assistant for <code>pv-company</code>. It reads public sources, shows you what it found and saves a draft here.{" "}
            {url ? <>It starts from <a href={url} rel="noopener noreferrer" target="_blank">{url}</a>.</> : canEdit ? <>Add your company website under <Link href="/settings/workspace">Workspace settings</Link> first.</> : "No company website is set yet; an admin can add it."}
          </p>
        </details>
      </section>
      <section className="card" aria-labelledby="cp-parts">
        <h2 id="cp-parts" className="visually-hidden">The profile</h2>
        <ProfileParts sections={p.sections} version={p.version} canEdit={canEdit} />
      </section>
    </>
  );
}
