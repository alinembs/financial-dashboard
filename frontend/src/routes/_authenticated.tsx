import { useEffect } from "react";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AppLayout } from "@/components/Sidebar";
import { LaunchSplash } from "@/components/ui/LaunchSplash";
import { checkReminders } from "@/lib/reminders";

function AuthenticatedLayout() {
  // Lembretes locais de vencimento: no mount e ao voltar ao foco
  // (no máximo 1 aviso por item por dia — ver sentLog em reminderStore).
  useEffect(() => {
    void checkReminders();

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void checkReminders();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  return (
    <>
      <LaunchSplash />
      <AppLayout>
        <Outlet />
      </AppLayout>
    </>
  );
}

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  component: AuthenticatedLayout,
});
