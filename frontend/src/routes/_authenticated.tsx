import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { getToken, isTokenExpired, tryRefreshTokens } from "@/lib/api";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    if (typeof window === "undefined") return;
    const token = getToken();
    if (!token) throw redirect({ to: "/login" });
    // Access válido → entra direto. Expirado → tenta 1x o refresh antes de expulsar.
    if (!isTokenExpired(token)) return;
    const ok = await tryRefreshTokens();
    if (!ok) throw redirect({ to: "/login" });
  },
  component: () => <Outlet />,
});
