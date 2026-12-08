// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  tanstackStart: {
    // Build estático (SPA) para hospedar no Cloudflare Pages: o TanStack Start
    // pré-renderiza apenas a shell do app e todo o resto roda no cliente, sem
    // SSR/nitro em runtime. src/server.ts e src/start.ts existem apenas para o
    // modo servidor e não entram no bundle cliente.
    spa: {
      enabled: true,
      prerender: {
        // Por padrão a shell sai como `_shell.html` (o servidor do Start a serve
        // como documento). Em hospedagem estática precisamos do nome `index.html`
        // e não queremos pré-renderizar nenhuma outra rota: o roteador resolve
        // tudo no cliente a partir do fallback.
        outputPath: "/index",
        crawlLinks: false,
      },
    },
  },
  // O service worker NÃO é gerado por plugin do Vite: o build multi-ambiente
  // (client + server) do preset pré-renderiza a shell e só escreve index.html
  // depois que os plugins fecham o bundle. O worker é gerado depois do
  // `vite build`, por scripts/build-sw.mjs (workbox-build sobre dist/client).
  // Manifest e ícones são estáticos em public/.
});
