import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/login")({
  ssr: false,
  beforeLoad: () => {
    if (typeof window === "undefined") return;
    throw redirect({ to: "/dashboard" });
  },
  component: () => null,
});
