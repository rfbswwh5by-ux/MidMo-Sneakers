import { createFileRoute, Outlet } from "@tanstack/react-router";
import AccessGate from "@/components/access/AccessGate";
import MgmtShell from "@/components/mgmt/MgmtShell";
import { AccessProvider } from "@/lib/access";

export const Route = createFileRoute("/_authed")({
  ssr: false,
  component: AuthedLayout,
});

function AuthedLayout() {
  return (
    <AccessProvider>
      <AccessGate>
        <MgmtShell>
          <Outlet />
        </MgmtShell>
      </AccessGate>
    </AccessProvider>
  );
}