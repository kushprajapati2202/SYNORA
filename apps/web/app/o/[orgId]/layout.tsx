"use client";
import { use, useEffect } from "react";
import { Shell } from "@/components/shell";

export default function OrgLayout({ children, params }: { children: React.ReactNode; params: Promise<{ orgId: string }> }) {
  const { orgId } = use(params);
  useEffect(() => localStorage.setItem("dm:lastOrg", orgId), [orgId]);
  return <Shell orgId={orgId}>{children}</Shell>;
}
