import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AppLayout } from "@/components/Sidebar";
import { LaunchSplash } from "@/components/ui/LaunchSplash";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  component: () => (
    <>
      <LaunchSplash />
      <AppLayout>
        <Outlet />
      </AppLayout>
    </>
  ),
});
