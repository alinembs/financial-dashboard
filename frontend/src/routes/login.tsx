import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { api, setToken, setTokens } from "@/lib/api";
import type { AuthResponse } from "@/types";

export const Route = createFileRoute("/login")({
  ssr: false,
  component: LoginPage,
});

/* ─── Lupa SVG animada ─────────────────────────────────────── */
function LupaIcon({ animate }: { animate: boolean }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 200 200"
      className="w-full h-full overflow-visible"
    >
      <style>{`
        .ring-snap {
          transform-origin: 100px 100px;
          opacity: 0;
          transform: scale(0.5);
          ${animate ? "animation: ring-snap 2.5s linear forwards;" : "opacity:1;transform:scale(1);"}
        }
        @keyframes ring-snap {
          0%,70.9% { opacity:0; transform:scale(0.5); }
          71%,100%  { opacity:1; transform:scale(1);   }
        }
      `}</style>
      <g transform="translate(100,100)">
        <g transform="translate(4,4)" fill="#F5D800">
          <g transform="rotate(-45)">
            <rect x="-12" y="45" width="24" height="60" />
          </g>
          <circle cx="0" cy="0" r="50" />
        </g>
        <g transform="rotate(-45)">
          <rect x="-12" y="45" width="24" height="60" fill="#F0F0F0" stroke="#F0F0F0" strokeWidth="3" strokeLinecap="square" strokeLinejoin="miter" />
        </g>
        <circle cx="0" cy="0" r="50" fill="#1A1A1A" stroke="#F0F0F0" strokeWidth="3" />
        <circle cx="0" cy="0" r="44" fill="none" stroke="#F5D800" strokeWidth="2" className="ring-snap" />
        <text x="0" y="4" fill="#F5D800" fontSize="54" fontFamily="'IBM Plex Mono', monospace" fontWeight="700" textAnchor="middle" dominantBaseline="central">R$</text>
      </g>
    </svg>
  );
}

/* ─── Animação de entrada da lupa ──────────────────────────── */
function AnimatedLupa() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.cssText = "transform:translateX(-200vw)";
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        el.style.cssText = "animation: lupa-scan 2.5s linear forwards";
      });
    });
  }, []);

  return (
    <>
      <style>{`
        @keyframes lupa-scan {
          0%   { transform: translateX(-200vw); }
          10%  { transform: translateX(0); }
          15%  { transform: translateX(0); }
          18%  { transform: translateX(-30px); }
          25%  { transform: translateX(-30px); }
          28%  { transform: translateX(30px); }
          35%  { transform: translateX(30px); }
          38%  { transform: translateX(-30px); }
          45%  { transform: translateX(-30px); }
          48%  { transform: translateX(30px); }
          55%  { transform: translateX(30px); }
          58%  { transform: translateX(-30px); }
          65%  { transform: translateX(-30px); }
          68%  { transform: translateX(0); }
          100% { transform: translateX(0); }
        }
      `}</style>
      <div ref={ref} className="w-32 h-32 flex-shrink-0">
        <LupaIcon animate />
      </div>
    </>
  );
}

/* ─── Página de Login ──────────────────────────────────────── */
function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail]       = useState("");
  const [password, setPassword] = useState("");
  const [error, setError]       = useState<string | null>(null);
  const [loading, setLoading]   = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.post<AuthResponse>("/auth/login", { email, password });
      if (data.refresh_token) setTokens(data.access_token, data.refresh_token);
      else setToken(data.access_token);
      navigate({ to: "/dashboard" });
    } catch (err: any) {
      setError(err?.response?.data?.message ?? "Falha no login");
    } finally {
      setLoading(false);
    }
  }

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
        <div className="flex flex-col items-center gap-4">
          <AnimatedLupa />
          <div className="flex flex-col items-center" style={{ animation: "wordmark-slam 2.5s linear forwards" }}>
            <style>{`
              @keyframes wordmark-slam {
                0%,74.9% { opacity:0; transform:translateY(40px); }
                75%,100% { opacity:1; transform:translateY(0);     }
              }
            `}</style>
            <h1 className="font-display text-4xl font-bold uppercase tracking-tight leading-none flex gap-2">
              <span style={{ color: "#F5D800" }}>Lupa</span>
              <span style={{ color: "#F0F0F0" }}>Finanças</span>
            </h1>
            <div className="w-full h-[3px] my-2" style={{ backgroundColor: "#F5D800" }} />
            <p className="font-mono text-xs tracking-widest uppercase" style={{ color: "#777" }}>
              Controle. Clareza. Sem enrolação.
            </p>
          </div>
        </div>

        <div
          className="w-full border-2 p-6 space-y-4"
          style={{ borderColor: "#F0F0F0", backgroundColor: "#1A1A1A", boxShadow: "4px 4px 0 #F5D800" }}
        >
          <h2 className="font-display text-xl font-bold uppercase tracking-wider">Entrar</h2>

          <form onSubmit={onSubmit} className="space-y-4">
            <div>
              <label className="block font-display text-xs font-bold uppercase tracking-widest mb-1" style={{ color: "#777" }}>Email</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="brut-input" />
            </div>
            <div>
              <label className="block font-display text-xs font-bold uppercase tracking-widest mb-1" style={{ color: "#777" }}>Senha</label>
              <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className="brut-input" />
            </div>

            {error && (
              <div className="border-2 p-3 font-mono text-sm" style={{ borderColor: "#FF3B3B", color: "#FF3B3B", backgroundColor: "#1A0000" }}>
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full font-display font-bold uppercase text-base flex items-center justify-center gap-3 py-3 px-6 disabled:opacity-50"
              style={{ backgroundColor: "#F5D800", color: "#0D0D0D", border: "2px solid #F0F0F0", boxShadow: "4px 4px 0 #FF3B3B", transition: "transform 0s, box-shadow 0s" }}
              onMouseDown={(e) => { (e.currentTarget as HTMLButtonElement).style.cssText += "transform:translate(4px,4px);box-shadow:0 0 0 #FF3B3B;"; }}
              onMouseUp={(e) => { (e.currentTarget as HTMLButtonElement).style.removeProperty("transform"); (e.currentTarget as HTMLButtonElement).style.cssText += "box-shadow:4px 4px 0 #FF3B3B;"; }}
            >
              {loading ? "Verificando..." : "Entrar"}
              {!loading && (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <path d="M5 12H19M19 12L12 5M19 12L12 19" stroke="#0D0D0D" strokeWidth="3" strokeLinecap="square" strokeLinejoin="miter" />
                </svg>
              )}
            </button>
          </form>
        </div>

        <p className="font-mono text-sm" style={{ color: "#777" }}>
          Não tem conta?{" "}
          <Link to="/register" className="underline underline-offset-4 font-bold" style={{ color: "#F5D800" }}>Criar agora</Link>
        </p>
      </div>
    </div>
  );
}
