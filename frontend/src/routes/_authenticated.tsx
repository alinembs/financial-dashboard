import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AppLayout } from "@/components/Sidebar";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  component: () => (
    <AppLayout>
      <Outlet />
    </AppLayout>
  ),
});
