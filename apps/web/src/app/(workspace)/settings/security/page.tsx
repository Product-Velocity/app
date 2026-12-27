import { redirect } from "next/navigation";
import { withUxPrefix } from "@/lib/account-path";
import { accountTabHref } from "@/lib/account-tabs";
import { requestedUx } from "@/lib/session";

/** Security moved into Account (issue #831). Emails and bookmarks still point here. */
export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  redirect(withUxPrefix(accountTabHref("security", status === "recovered" ? status : undefined), await requestedUx()));
}
