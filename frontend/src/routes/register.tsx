import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Rota /register DESABILITADA por padrão (registro público fechado).
 *
 * Por que não deletar o arquivo?
 * - O TanStack Router é file-based: deletar recria a rota se o arquivo
 *   voltar; manter o stub garante que /register SEMPRE caia no login.
 * - O backend (POST /auth/register) responde 404 quando
 *   ALLOW_REGISTRATION !== 'true' — esta página é só a camada visual.
 *
 * Para reativar: restaure o formulário via git + defina
 * ALLOW_REGISTRATION=true no .env da API.
 */
export const Route = createFileRoute("/register")({
  // SEM ssr:false de propósito: o redirect abaixo roda no SERVIDOR (SSR) e
  // responde 3xx direto — /register nunca renderiza nada, nem no curl.
  beforeLoad: () => {
    throw redirect({ to: "/login" });
  },
  component: () => null,
});
