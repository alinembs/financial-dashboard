/**
 * Registro do service worker (PWA).
 *
 * O manifest.webmanifest e o sw.js são gerados/entregues como arquivos
 * estáticos (`public/` e `vite-plugin-pwa`), então basta registrar o worker
 * depois do load. `registerType: 'autoUpdate'` no vite.config.ts gera um SW
 * com skipWaiting + clientsClaim: uma nova versão assume no próximo load.
 */
export function registerPwa(): void {
  if (typeof window === "undefined") return;
  if (!("serviceWorker" in navigator)) return;
  // Em dev não existe /sw.js servido pelo Vite.
  if (import.meta.env.DEV) return;

  const register = () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => registration.update())
      .catch((error: unknown) => {
        console.warn("[pwa] falha ao registrar o service worker", error);
      });
  };

  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}
