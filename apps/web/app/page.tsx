"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useApi } from "@/lib/api";
import { Loading } from "@/components/ui";

export default function Home() {
  const { data, error } = useApi<any>("/api/me");
  const router = useRouter();
  useEffect(() => {
    if (!data) return;
    const last = typeof window !== "undefined" ? localStorage.getItem("dm:lastOrg") : null;
    const org = data.organizations.find((o: any) => o.id === last) ?? data.organizations[0];
    router.replace(org ? `/o/${org.id}` : "/onboarding");
  }, [data, router]);
  return <div className="p-10">{error ? <span className="text-rose-300">{error.message}</span> : <Loading label="Opening your workspace" />}</div>;
}
