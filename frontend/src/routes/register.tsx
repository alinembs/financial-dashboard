import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { api, setToken } from "@/lib/api";
import type { AuthResponse } from "@/types";

export const Route = createFileRoute("/register")({
  ssr: false,
  component: RegisterPage,
});

function RegisterPage() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.post<AuthResponse>("/auth/register", { name, email, password });
      setToken(data.token);
      navigate({ to: "/dashboard" });
    } catch (err: any) {
      setError(err?.response?.data?.message ?? "Falha no cadastro");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen grid-cols-1 lg:grid-cols-2">
      <aside className="hidden flex-col justify-between border-r-2 border-border-brut bg-bg-card p-12 lg:flex">
        <div className="inline-block border-2 border-border-brut bg-accent-yellow px-3 py-1 font-display text-sm font-bold uppercase text-bg-base">
          novo
        </div>
        <h1 className="font-display text-7xl font-bold uppercase leading-none tracking-tight">
          Criar<br /><span className="text-accent-yellow">Conta</span>
        </h1>
        <p className="font-mono text-sm text-text-muted">// 30 segundos. sem ladainha.</p>
      </aside>

      <main className="flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-md">
          <h2 className="font-display text-3xl font-bold uppercase">Cadastro</h2>
          <form onSubmit={onSubmit} className="mt-8 space-y-4">
            <div>
              <label className="block font-display text-xs font-bold uppercase tracking-wider">Nome</label>
              <input required value={name} onChange={(e) => setName(e.target.value)} className="brut-input mt-2" />
            </div>
            <div>
              <label className="block font-display text-xs font-bold uppercase tracking-wider">Email</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="brut-input mt-2" />
            </div>
            <div>
              <label className="block font-display text-xs font-bold uppercase tracking-wider">Senha</label>
              <input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className="brut-input mt-2" />
            </div>

            {error && (
              <div className="border-2 border-accent-red bg-bg-card p-3 text-sm text-accent-red">{error}</div>
            )}

            <button type="submit" disabled={loading} className="brut-btn-primary w-full disabled:opacity-60">
              {loading ? "Criando..." : "Criar conta"}
            </button>
          </form>

          <p className="mt-6 text-sm text-text-muted">
            Já tem conta?{" "}
            <Link to="/login" className="text-accent-blue underline underline-offset-4">Entrar</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
