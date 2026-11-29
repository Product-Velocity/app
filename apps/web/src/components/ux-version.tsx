"use client";

import { createContext, useContext, type ReactNode } from "react";
import { withUxPrefix, type UxVersion } from "@/lib/account-path";

const UxVersionContext = createContext<UxVersion>("v2");

export function UxVersionProvider({ version, children }: { version: UxVersion; children: ReactNode }) {
  return <UxVersionContext.Provider value={version}>{children}</UxVersionContext.Provider>;
}

/** Current workspace UX version: "v2" by default (and in standalone component renders), "v1" under `/v1`. */
export function useUxVersion(): UxVersion {
  return useContext(UxVersionContext);
}

/** Prefixes a workspace link with `/v1` when browsing the preserved v1 UX. */
export function useUxHref(): (href: string) => string {
  const ux = useUxVersion();
  return (href: string) => withUxPrefix(href, ux);
}
