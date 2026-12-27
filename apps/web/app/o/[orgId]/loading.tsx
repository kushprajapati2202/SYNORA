import { Loading } from "@/components/ui";

/** Shown in place of a workspace page while it loads; the sidebar stays on screen. */
export default function WorkspaceLoading() {
  return <Loading label="Loading page" />;
}
