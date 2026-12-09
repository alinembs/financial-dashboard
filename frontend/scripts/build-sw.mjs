#!/usr/bin/env node
/**
 * Gera dist/client/sw.js depois do `vite build`.
 *
 * O preset @lovable.dev/vite-tanstack-config faz build multi-ambiente
 * (client + server) e o prerender da shell escreve dist/client/index.html só no
 * fim do build, então plugins do Vite (closeBundle) rodam cedo demais e não
 * enxergam a árvore final — foi por isso que o vite-plugin-pwa não emitia o
 * worker. Aqui o Workbox varre dist/client já completo.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "vite";
import { generateSW } from "workbox-build";

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const globDirectory = path.join(frontendDir, "dist", "client");

if (!existsSync(path.join(globDirectory, "index.html"))) {
  console.error(`[build-sw] dist/client/index.html não encontrado — rode "vite build" antes.`);
  process.exit(1);
}

// Bundle auxiliar do worker (lembretes de vencimento), em IIFE clássico: o
// sw.js do Workbox não é módulo, então o código extra entra por importScripts.
// Precisa existir ANTES do generateSW para entrar no precache.
await build({
  configFile: false,
  logLevel: "warn",
  build: {
    outDir: globDirectory,
    emptyOutDir: false,
    target: "es2020",
    minify: "esbuild",
    lib: {
      entry: path.join(frontendDir, "src", "sw", "reminders-sw.ts"),
      formats: ["iife"],
      name: "FdRemindersSw",
      fileName: () => "sw-reminders.js",
    },
  },
});

const { count, size, warnings } = await generateSW({
  globDirectory,
  globPatterns: ["**/*.{js,css,html,svg,png,ico,webmanifest,woff2}"],
  swDest: path.join(globDirectory, "sw.js"),
  importScripts: ["sw-reminders.js"],
  // Qualquer rota do roteador cai na shell quando offline.
  navigateFallback: "/index.html",
  navigateFallbackDenylist: [/^\/api\//],
  cleanupOutdatedCaches: true,
  clientsClaim: true,
  skipWaiting: true,
  // Um único arquivo em dist/client (nada de workbox-*.js extra).
  inlineWorkboxRuntime: true,
  runtimeCaching: [
    {
      // O __root carrega Google Fonts; sem cache o app offline perde a tipografia.
      urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
      handler: "CacheFirst",
      options: {
        cacheName: "google-fonts-stylesheets",
        expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
      },
    },
    {
      urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
      handler: "CacheFirst",
      options: {
        cacheName: "google-fonts-webfonts",
        cacheableResponse: { statuses: [0, 200] },
        expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
      },
    },
  ],
});

for (const warning of warnings) console.warn(`[build-sw] ${warning.message}`);
console.log(
  `[build-sw] sw.js gerado em dist/client com ${count} arquivos precacheados (${(
    size / 1024
  ).toFixed(0)} KiB).`,
);
