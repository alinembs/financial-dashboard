import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";

const ONBOARDED_KEY = "lupa_onboarded";
const SESSION_PLAYED_KEY = "lupa_splash_played";

type Phase = "searching" | "welcome" | "opening" | "done";

/**
 * Abertura coreografada em ampulheta (transform + opacity apenas, 100% GPU/CSS):
 * 1. Lupa B2 varre os 4 cantos em movimento de ampulheta (sup-esq → sup-dir →
 *    inf-esq → inf-dir → centro), revelando e apagando os "R$" em cada canto.
 * 2. Trava no centro sobre o "R$" principal e o "L" fino encaixa formando a
 *    logo completa B2 + wordmark (~1.85s total).
 * 3. Na 1ª vez: exibe o botão "Começar" (e atalho de backup).
 *    Nas próximas aberturas: abre a cortina automaticamente.
 * Toque em qualquer lugar ou Esc durante a animação pula direto para o app.
 */
export function LaunchSplash() {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>(() => {
    if (typeof window === "undefined") return "done";
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      return localStorage.getItem(ONBOARDED_KEY) ? "done" : "welcome";
    }
    if (sessionStorage.getItem(SESSION_PLAYED_KEY) === "1") return "done";
    return "searching";
  });

  const [isFirstTime, setIsFirstTime] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || phase === "done") return;

    const first = !localStorage.getItem(ONBOARDED_KEY);
    setIsFirstTime(first);

    if (phase === "searching") {
      const t = window.setTimeout(() => {
        if (first) {
          setPhase("welcome");
        } else {
          sessionStorage.setItem(SESSION_PLAYED_KEY, "1");
          setPhase("opening");
        }
      }, 2500);
      return () => window.clearTimeout(t);
    }

    if (phase === "opening") {
      const t = window.setTimeout(() => {
        setPhase("done");
      }, 520);
      return () => window.clearTimeout(t);
    }
  }, [phase]);

  useEffect(() => {
    if (phase === "done") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleEnter();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  function handleEnter() {
    localStorage.setItem(ONBOARDED_KEY, "1");
    sessionStorage.setItem(SESSION_PLAYED_KEY, "1");
    setPhase("opening");
  }

  function handleRestore() {
    localStorage.setItem(ONBOARDED_KEY, "1");
    sessionStorage.setItem(SESSION_PLAYED_KEY, "1");
    setPhase("opening");
    navigate({ to: "/settings" });
  }

  if (phase === "done") return null;

  const isOpening = phase === "opening";
  const showWelcome = phase === "welcome";

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden select-none"
      onClick={showWelcome ? undefined : handleEnter}
      role="dialog"
      aria-modal="true"
      aria-label="Abertura Lupa Finanças"
    >
      {/* Cortina esquerda */}
      <div
        className={`splash-curtain-left fixed inset-y-0 left-0 w-1/2 bg-bg-base ${
          isOpening ? "border-r-2 border-border-brut splash-curtain-open-left" : ""
        }`}
        aria-hidden="true"
      />
      {/* Cortina direita */}
      <div
        className={`splash-curtain-right fixed inset-y-0 right-0 w-1/2 bg-bg-base ${
          isOpening ? "border-l-2 border-border-brut splash-curtain-open-right" : ""
        }`}
        aria-hidden="true"
      />

      {/* Palco central */}
      <div
        className={`relative z-10 flex flex-col items-center px-6 text-center ${
          isOpening ? "splash-stage-exit" : ""
        }`}
      >
        {/* Arena ampla para o movimento de ampulheta nos 4 cantos + centro */}
        <div className="relative flex h-56 w-80 sm:w-96 items-center justify-center">
          {/* 4 alvos R$ nos cantos + 1 central, aparecendo e sumindo conforme a lupa passa */}
          {!showWelcome && (
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
              <span className="splash-coin-tl money absolute top-3 left-5 flex h-10 w-12 items-center justify-center border-2 border-border-brut bg-bg-card text-xs font-bold text-text-primary">
                R$
              </span>
              <span className="splash-coin-tr money absolute top-3 right-5 flex h-10 w-12 items-center justify-center border-2 border-border-brut bg-bg-card text-xs font-bold text-text-primary">
                R$
              </span>
              <span className="splash-coin-bl money absolute bottom-3 left-5 flex h-10 w-12 items-center justify-center border-2 border-border-brut bg-bg-card text-xs font-bold text-text-primary">
                R$
              </span>
              <span className="splash-coin-br money absolute bottom-3 right-5 flex h-10 w-12 items-center justify-center border-2 border-border-brut bg-bg-card text-xs font-bold text-text-primary">
                R$
              </span>
              <span className="splash-coin-center money absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex h-12 w-14 items-center justify-center border-2 border-border-brut bg-accent-yellow text-sm font-bold text-accent-yellow-fg">
                R$
              </span>
            </div>
          )}

          {/* Logo B2: a lupa faz o percurso de ampulheta e o L fino encaixa no centro */}
          <svg
            width="108"
            height="108"
            viewBox="0 0 256 256"
            className="relative z-10 overflow-visible"
            aria-hidden="true"
          >
            <path
              d="M24 36 H40 V184 H144 V200 H24 Z"
              className={`fill-accent-yellow [[data-theme=light]_&]:fill-text-primary ${
                showWelcome ? "opacity-100" : "splash-l-lock"
              }`}
            />
            <path
              fillRule="evenodd"
              d="M52 36 H184 V136 L232 184 L196 220 L148 172 H52 Z M118 68 A36 36 0 1 0 118.01 68 Z"
              className={`fill-text-primary ${showWelcome ? "" : "splash-lens-search"}`}
            />
          </svg>
        </div>

        {/* Wordmark */}
        <div className={`mt-1 ${showWelcome ? "opacity-100" : "splash-wordmark-in"}`}>
          <div className="font-display text-2xl font-bold uppercase tracking-tight flex items-baseline justify-center gap-1.5">
            <span className="text-text-primary">Lupa</span>
            <span className="bg-accent-yellow text-accent-yellow-fg px-2 py-0.5 text-lg">
              Finanças
            </span>
          </div>
          <p className="mt-2 text-xs uppercase tracking-widest text-text-muted font-display font-semibold">
            Controle pessoal · 100% offline
          </p>
        </div>

        {/* Primeira abertura: botão Começar */}
        {showWelcome && (
          <div className="mt-7 flex w-full max-w-xs flex-col gap-2.5 splash-cta-in">
            <button
              type="button"
              onClick={handleEnter}
              className="brut-btn-primary w-full text-sm"
            >
              Começar
            </button>
            <button
              type="button"
              onClick={handleRestore}
              className="brut-btn-secondary w-full text-xs"
            >
              Já tenho um backup (JSON)
            </button>
          </div>
        )}

        {!showWelcome && !isFirstTime && (
          <span className="mt-5 text-[10px] uppercase tracking-widest text-text-muted opacity-60">
            Toque para pular
          </span>
        )}
      </div>
    </div>
  );
}
