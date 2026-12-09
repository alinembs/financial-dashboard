#!/usr/bin/env node
/**
 * Valida o artefato PWA em dist/client (sem dependências externas).
 *
 * Falha (exit 1) se faltar arquivo obrigatório, se o service worker não citar a
 * shell (index.html) ou algum bundle de assets/, ou se index.html não declarar o
 * manifest e o registro do service worker (direto ou via bundle importado).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distClient = path.join(frontendDir, "dist", "client");

const REQUIRED_FILES = [
  "index.html",
  "sw.js",
  "sw-reminders.js",
  "manifest.webmanifest",
  "_headers",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png",
];

const failures = [];

const read = (rel) => readFileSync(path.join(distClient, rel), "utf8");

// 1) arquivos obrigatórios
for (const rel of REQUIRED_FILES) {
  const abs = path.join(distClient, rel);
  if (!existsSync(abs) || !statSync(abs).isFile()) {
    failures.push(`arquivo ausente em dist/client: ${rel}`);
  }
}

if (failures.length === 0) {
  const sw = read("sw.js");
  const html = read("index.html");

  // 2) o precache precisa conter a shell (navigateFallback depende dela)
  if (!sw.includes("index.html")) {
    failures.push("sw.js não cita 'index.html' (shell fora do precache)");
  }

  // 2b) o bundle auxiliar dos lembretes entra por importScripts
  if (!/importScripts\([^)]*sw-reminders\.js/.test(sw)) {
    failures.push("sw.js não faz importScripts('sw-reminders.js')");
  }

  // 3) todo bundle de assets/ precisa estar no precache
  const assetsDir = path.join(distClient, "assets");
  if (!existsSync(assetsDir)) {
    failures.push("diretório dist/client/assets ausente");
  } else {
    const assets = walk(assetsDir, "assets");
    for (const rel of assets.filter((f) => f.endsWith(".js"))) {
      if (!sw.includes(rel)) failures.push(`sw.js não cita ${rel}`);
    }
    if (!assets.some((f) => f.endsWith(".css"))) {
      failures.push("nenhum CSS encontrado em dist/client/assets");
    }
  }

  // 4) manifest declarado na shell
  if (!/<link[^>]+rel="manifest"[^>]*>/i.test(html)) {
    failures.push('index.html sem <link rel="manifest">');
  }

  // 5) registro do service worker acessível a partir da shell
  if (!citesServiceWorkerFrom(html)) {
    failures.push('index.html não carrega nenhum bundle que registre "/sw.js"');
  }

  // 6) SPA fallback configurado no wrangler.jsonc
  const wranglerPath = path.join(frontendDir, "wrangler.jsonc");
  if (!existsSync(wranglerPath) || !readFileSync(wranglerPath, "utf8").includes("single-page-application")) {
    failures.push('wrangler.jsonc sem not_found_handling: "single-page-application"');
  }
}

if (failures.length > 0) {
  console.error("[check-pwa] falhou:");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}

console.log("[check-pwa] ok: PWA estático completo em dist/client.");

/** Lista recursiva de arquivos, como caminhos relativos à raiz de dist/client. */
function walk(dir, prefix) {
  return readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const rel = `${prefix}/${entry.name}`;
      return entry.isDirectory() ? walk(path.join(dir, entry.name), rel) : [rel];
    });
}

/**
 * Segue os scripts referenciados por index.html (src/modulepreload/import())
 * e suas importações estáticas até achar quem registra "/sw.js".
 */
function citesServiceWorkerFrom(html) {
  const queue = [...html.matchAll(/(?:src|href)="(\/[^"]+\.js)"/g)].map((m) => m[1]);
  const inlineImports = [...html.matchAll(/import\(\s*["'](\/[^"]+\.js)["']\s*\)/g)].map(
    (m) => m[1],
  );
  queue.push(...inlineImports);

  const seen = new Set();
  while (queue.length > 0) {
    const ref = queue.shift();
    const rel = toRel(ref);
    if (!rel || seen.has(rel)) continue;
    seen.add(rel);

    const abs = path.join(distClient, rel);
    if (!existsSync(abs)) continue;
    const code = readFileSync(abs, "utf8");
    if (code.includes("/sw.js")) return true;

    for (const match of code.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
      queue.push(resolveSpecifier(match[1], rel));
    }
  }
  return false;
}

/** Normaliza "/assets/x.js" -> "assets/x.js" (ignora URLs externas e data:). */
function toRel(ref) {
  if (!ref || /^(?:[a-z]+:)?\/\//i.test(ref)) return null;
  const clean = ref.split(/[?#]/)[0].replace(/^\.?\//, "").replace(/^\.\.\//, "");
  if (!clean || clean.startsWith("..") || path.isAbsolute(clean)) return null;
  return clean;
}

function resolveSpecifier(specifier, fromRel) {
  if (!specifier.startsWith(".") && !specifier.startsWith("/")) return null;
  const base = specifier.startsWith("/") ? "" : path.posix.dirname(fromRel);
  return toRel(path.posix.normalize(path.posix.join(base, specifier)));
}
