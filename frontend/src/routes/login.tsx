import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { api, setToken } from "@/lib/api";
import type { AuthResponse } from "@/types";

export const Route = createFileRoute("/login")({
  ssr: false,
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.post<AuthResponse>("/auth/login", { email, password });
      setToken(data.access_token);

      navigate({ to: "/dashboard" });
    } catch (err: any) {
      setError(err?.response?.data?.message ?? "Falha no login");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen grid-cols-1 lg:grid-cols-2">
      <aside className="hidden flex-col justify-between border-r-2 border-border-brut bg-bg-card p-12 lg:flex">
        <div>
          <div className="inline-block border-2 border-border-brut bg-accent-yellow px-3 py-1 font-display text-sm font-bold uppercase text-bg-base">
            v1.0
          </div>
        </div>
        <h1 className="font-display text-7xl font-bold uppercase leading-none tracking-tight">
          Finanças<br />
          <span className="text-accent-yellow">Brutais</span>
        </h1>
        <p className="font-mono text-sm text-text-muted">
          // controle exposto. sem disfarces.
        </p>
      </aside>

      <main className="flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-md">
          <h2 className="font-display text-3xl font-bold uppercase">Entrar</h2>
          <p className="mt-2 text-sm text-text-muted">Acesse sua conta</p>

          <form onSubmit={onSubmit} className="mt-8 space-y-4">
            <div>
              <label className="block font-display text-xs font-bold uppercase tracking-wider">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="brut-input mt-2"
                autoComplete="email"
              />
            </div>
            <div>
              <label className="block font-display text-xs font-bold uppercase tracking-wider">Senha</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="brut-input mt-2"
                autoComplete="current-password"
              />
            </div>

            {error && (
              <div className="border-2 border-accent-red bg-bg-card p-3 text-sm text-accent-red">
                {error}
              </div>
            )}

            <button type="submit" disabled={loading} className="brut-btn-primary w-full disabled:opacity-60">
              {loading ? "Entrando..." : "Entrar"}
            </button>
          </form>

          <p className="mt-6 text-sm text-text-muted">
            Não tem conta?{" "}
            <Link to="/register" className="text-accent-blue underline underline-offset-4">
              Criar agora
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
