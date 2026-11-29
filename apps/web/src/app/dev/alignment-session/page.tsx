import { notFound } from "next/navigation";
import type { SessionState } from "@/lib/alignment";
import type { StepId } from "@/app/(workspace)/alignment/[id]/session-steps";
import { SessionSetupHarness } from "./harness";

/** Test page for alignment session setup and mailing composer (fictional data). Disabled unless NEXT_PUBLIC_E2E_HARNESS=1. */
export default async function AlignmentSessionDevPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (process.env.NEXT_PUBLIC_E2E_HARNESS !== "1") notFound();
  const q = await searchParams;
  const state: SessionState = q.state === "open" || q.state === "closed" || q.state === "archived" ? q.state : "draft";
  const step: StepId = q.step === "preview" || q.step === "launch" ? q.step : "setup";
  return <SessionSetupHarness initialState={state} initialStep={step} initialScreen={q.screen === "mail" ? "mail" : "session"} />;
}
