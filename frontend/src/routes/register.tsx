import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "@/lib/api";
import type { User } from "@/types";

export const Route = createFileRoute("/register")({
  ssr: false,
  component: RegisterPage,
});

/* ─── Lupa estática (sem animação de scan) ─────────────────────── */
function LupaStatic() {
  return (
    <div className="w-20 h-20 flex-shrink-0">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" className="w-full h-full overflow-visible">
        <g transform="translate(100,100)">
          <g transform="translate(4,4)" fill="#F5D800">
            <g transform="rotate(-45)"><rect x="-12" y="45" width="24" height="60" /></g>
            <circle cx="0" cy="0" r="50" />
          </g>
          <g transform="rotate(-45)">
            <rect x="-12" y="45" width="24" height="60" fill="#F0F0F0" stroke="#F0F0F0" strokeWidth="3" strokeLinecap="square" strokeLinejoin="miter" />
          </g>
          <circle cx="0" cy="0" r="50" fill="#1A1A1A" stroke="#F0F0F0" strokeWidth="3" />
          <circle cx="0" cy="0" r="44" fill="none" stroke="#F5D800" strokeWidth="2" />
          <text x="0" y="4" fill="#F5D800" fontSize="54" fontFamily="'IBM Plex Mono',monospace" fontWeight="700" textAnchor="middle" dominantBaseline="central">R$</text>
        </g>
      </svg>
    </div>
  );
}

/* ─── Página de Registro ────────────────────────────────────── */
function RegisterPage() {
  const navigate = useNavigate();
  const [email, setEmail]       = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm]   = useState("");
  const [error, setError]       = useState<string | null>(null);
  const [loading, setLoading]   = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) { setError("As senhas não coincidem."); return; }
    setLoading(true);
    setError(null);
    try {
      // O backend (POST /auth/register) retorna { message, user } — sem tokens.
      // Conta criada → segue para o login (sem auto-login fantasma).
      await api.post<{ message: string; user: User }>("/auth/register", { email, password });
      navigate({ to: "/login" });
    } catch (err: any) {
      setError(err?.response?.data?.message ?? "Falha no cadastro");
    } finally {
      setLoading(false);
    }
  }

  const brutBtn: React.CSSProperties = {
    backgroundColor: "#F5D800",
    color: "#0D0D0D",
    border: "2px solid #F0F0F0",
    boxShadow: "4px 4px 0 #FF3B3B",
    transition: "transform 0s, box-shadow 0s",
  };

  return (
    <div
      className="relative min-h-screen flex flex-col items-center justify-center px-4 overflow-hidden"
      style={{ backgroundColor: "#0D0D0D", color: "#F0F0F0" }}
    >
      <div
        className="fixed inset-0 pointer-events-none z-0"
        style={{
          backgroundSize: "40px 40px",
          backgroundImage:
            "linear-gradient(to right,#1A1A1A 1px,transparent 1px),linear-gradient(to bottom,#1A1A1A 1px,transparent 1px)",
        }}
      />

      <div className="relative z-10 w-full max-w-md flex flex-col items-center gap-8">
        {/* ── Header: lupa + wordmark inline ── */}
        <div className="flex items-center gap-4 self-start w-full">
          <LupaStatic />
          <div className="flex-1">
            <h1 className="font-display text-3xl font-bold uppercase tracking-tight leading-none flex gap-2">
              <span style={{ color: "#F5D800" }}>Lupa</span>
              <span style={{ color: "#F0F0F0" }}>Finanças</span>
            </h1>
            <div className="w-full h-[3px] my-1" style={{ backgroundColor: "#F5D800" }} />
            <p className="font-mono text-xs tracking-widest uppercase" style={{ color: "#777" }}>// nova conta</p>
          </div>
        </div>

        {/* ── Formulário ── */}
        <div
          className="w-full border-2 p-6 space-y-4"
          style={{ borderColor: "#F0F0F0", backgroundColor: "#1A1A1A", boxShadow: "4px 4px 0 #F5D800" }}
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold uppercase tracking-wider">Criar Conta</h2>
            <span className="font-mono text-xs font-bold uppercase px-2 py-0.5" style={{ backgroundColor: "#F5D800", color: "#0D0D0D" }}>novo</span>
          </div>

          <form onSubmit={onSubmit} className="space-y-4">
            <div>
              <label className="block font-display text-xs font-bold uppercase tracking-widest mb-1" style={{ color: "#777" }}>Email</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="brut-input" />
            </div>
            <div>
              <label className="block font-display text-xs font-bold uppercase tracking-widest mb-1" style={{ color: "#777" }}>Senha</label>
              <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className="brut-input" />
              <p className="font-mono text-xs mt-1" style={{ color: "#555" }}>mín. 8 caracteres · maiúscula + número</p>
            </div>
            <div>
              <label className="block font-display text-xs font-bold uppercase tracking-widest mb-1" style={{ color: "#777" }}>Confirmar Senha</label>
              <input
                type="password"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                className="brut-input"
                style={confirm && confirm !== password ? { borderColor: "#FF3B3B" } : {}}
              />
              {confirm && confirm !== password && (
                <p className="font-mono text-xs mt-1" style={{ color: "#FF3B3B" }}>As senhas não coincidem</p>
              )}
            </div>

            {error && (
              <div className="border-2 p-3 font-mono text-sm" style={{ borderColor: "#FF3B3B", color: "#FF3B3B", backgroundColor: "#1A0000" }}>
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || (!!confirm && confirm !== password)}
              className="w-full font-display font-bold uppercase text-base flex items-center justify-center gap-3 py-3 px-6 disabled:opacity-50"
              style={brutBtn}
              onMouseDown={(e) => { if (!(e.currentTarget as HTMLButtonElement).disabled) (e.currentTarget as HTMLButtonElement).style.cssText += "transform:translate(4px,4px);box-shadow:0 0 0 #FF3B3B;"; }}
              onMouseUp={(e) => { (e.currentTarget as HTMLButtonElement).style.removeProperty("transform"); (e.currentTarget as HTMLButtonElement).style.cssText += "box-shadow:4px 4px 0 #FF3B3B;"; }}
            >
              {loading ? "Criando conta..." : "Criar conta"}
              {!loading && (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <path d="M5 12H19M19 12L12 5M19 12L12 19" stroke="#0D0D0D" strokeWidth="3" strokeLinecap="square" strokeLinejoin="miter" />
                </svg>
              )}
            </button>
          </form>
        </div>

        <p className="font-mono text-sm" style={{ color: "#777" }}>
          Já tem conta?{" "}
          <Link to="/login" className="underline underline-offset-4 font-bold" style={{ color: "#F5D800" }}>Entrar</Link>
        </p>
      </div>
    </div>
  );
}
