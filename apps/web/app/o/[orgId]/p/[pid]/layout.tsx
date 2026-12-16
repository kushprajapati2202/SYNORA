"use client";
import { use } from "react";
import { ProjectTabs, useProject } from "@/components/shell";
import { Badge, ErrorBox, PageHeader } from "@/components/ui";

export default function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ orgId: string; pid: string }> }) {
  const { orgId, pid } = use(params);
  const { data, error } = useProject(orgId, pid);
  return (
    <>
      <PageHeader
        crumbs={[{ href: `/o/${orgId}/projects`, label: data?.client?.name ?? "Projects" }]}
        title={<span className="flex items-center gap-2">{data?.project.name ?? "…"}{data?.project.status === "archived" && <Badge status="archived" />}{data?.project.restricted && <Badge>restricted</Badge>}</span>}
        subtitle={data ? `${data.project.description || "No description"}${data.project.framework ? ` · ${data.project.framework}` : ""} · your role: ${data.role ?? "org admin"}` : undefined}
      />
      <ErrorBox error={error} />
      <ProjectTabs orgId={orgId} projectId={pid} />
      {children}
    </>
  );
}
