import type { OrgRole, ToolType } from "@devmemory/shared";

/**
 * Verified identity for one request. Built only from a verified session cookie
 * or agent token, never from request-body fields (FR-01).
 */
export interface Actor {
  kind: "user" | "agent";
  userId: string;
  organizationId: string;
  orgRole: OrgRole;
  installationId?: string;
  installationScopes?: readonly string[];
  toolType?: ToolType;
  agentSessionRef?: string;
  requestId?: string;
  ip?: string;
}

export const SYSTEM_ACTOR_ID = "system";
