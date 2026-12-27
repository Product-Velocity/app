"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Older links point at #brand on this page; the brand is a section with its own address now. */
export function BrandHash() {
  const router = useRouter();
  useEffect(() => { if (window.location.hash === "#brand") router.replace("/settings/company-profile?tab=brand"); }, [router]);
  return null;
}
