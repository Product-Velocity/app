"use client";

import { useMemo } from "react";
import { SettingsHeader } from "@/components/settings-header";
import { IncomingView } from "@/features/incoming/incoming-view";
import { IncomingRules } from "@/features/incoming/incoming-rules";
import { MemoryIncomingSource } from "@/features/incoming/memory-source";

const PROJECTS = [{ id: "p1", name: "Platform" }, { id: "p2", name: "Marketplace" }];

export function IncomingHarness({ role }: { role: string }) {
  const source = useMemo(() => new MemoryIncomingSource(), []);
  return (
    <div className="shell" data-ux="v2"><main className="content"><div className="page-full settings-page">
      <SettingsHeader title="Incoming" base="/incoming" />
      <IncomingView source={source} projects={PROJECTS} canEdit={role === "creator" || role === "admin"} canAdmin={role === "admin"} now={Date.UTC(2026, 9, 23)} />
      {/* the Settings card, on the same data, so the list and its rules can be tried together */}
      <IncomingRules source={source} canAdmin={role === "admin"} />
    </div></main></div>
  );
}
