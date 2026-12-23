#!/usr/bin/env node
"use strict";

/**
 * Misión 05 · Prepara la evidencia depurada de G3 (C07/C08/C12 en móvil) y
 * G4 (R01/R03 con reinicio real). Solo lee .turbo y escribe metadatos y copias
 * depuradas en .turbo/m05-g-evidence; no toca producto ni la base.
 */

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const RAW = path.join(ROOT, ".turbo/jury-tournament");
const OUT = path.join(ROOT, ".turbo/m05-g-evidence");
const BRANCH = "codex/mision-05-regresiones";

function readSummary(runId) {
  const file = path.join(RAW, runId, "summary.json");
  if (!fs.existsSync(file)) throw new Error(`Falta summary de ${runId}`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function copyText(src, dst) {
  const content = fs.readFileSync(src, "utf8");
  if (/postgresql:\/\/freestyle_test:freestyle_test_local|judge=[A-Za-z]+&pass=|adminToken["':=]\s*["'][a-f0-9]{12,}|judgePass["':=]\s*["'][a-f0-9]{12,}/i.test(content)) {
    throw new Error(`Posible secreto en ${src}`);
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, content, "utf8");
}

function copyBinary(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function build({ id, runId, dirName, subruns, precondicion, pasos, esperado, roles }) {
  const dir = path.join(OUT, dirName);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const files = [];
  const summaries = [];
  let duration = 0;
  let allPass = true;
  for (const sub of subruns) {
    const summary = readSummary(sub.runId);
    summaries.push({ ...sub, summary });
    duration += Number(summary.duracionMs) || 0;
    if (String(summary.estado).toUpperCase() !== "PASA") allPass = false;
    const prefix = sub.prefix;
    for (const [name, suffix] of [["summary.json", "summary.json"], ["events.jsonl", "events.jsonl"], ["results.jsonl", "results.jsonl"]]) {
      const src = path.join(RAW, sub.runId, name);
      if (!fs.existsSync(src)) continue;
      const dst = path.join(dir, `${prefix}-${suffix}`);
      copyText(src, dst);
      files.push(path.relative(ROOT, dst).replace(/\\/g, "/"));
    }
    const shots = path.join(RAW, sub.runId, "screenshots");
    if (fs.existsSync(shots)) {
      for (const name of fs.readdirSync(shots).sort()) {
        if (!/\.(png|jpe?g|webp)$/i.test(name)) continue;
        if (name.startsWith("fallo-") && String(summary.estado).toUpperCase() === "PASA") continue;
        const src = path.join(shots, name);
        const dst = path.join(dir, `${prefix}-${name}`);
        copyBinary(src, dst);
        files.push(path.relative(ROOT, dst).replace(/\\/g, "/"));
      }
    }
  }
  const observado = summaries.map((s) => `${s.label}: ${s.summary.observado || ""}`).join(" ");
  const metadata = {
    id, runId, profile: "G", sha: summaries[0]?.summary.sha || "", branch: summaries[0]?.summary.branch || BRANCH,
    estado: allPass ? "PASA" : "FALLA", duracionMs: duration, rolesConcurrentes: roles,
    precondicion, pasos, esperado, observado,
    defecto: allPass ? "—" : "Ver subcasos",
    subruns: summaries.map((s) => ({ runId: s.runId, estado: s.summary.estado, duracionMs: s.summary.duracionMs, evidencia: `.turbo/jury-tournament/${s.runId}/summary.json` })),
    files,
  };
  const metaFile = path.join(OUT, `${runId}.json`);
  fs.writeFileSync(metaFile, JSON.stringify(metadata, null, 2) + "\n", "utf8");
  return { id, runId, estado: metadata.estado, duration, files: files.length };
}

const g3 = build({
  id: "G03",
  runId: "m05-g3-mobile-001",
  dirName: "m05-g3-mobile-001",
  subruns: [
    { runId: "m05-g3-c07-m", prefix: "c07", label: "C07 móvil (repetición limpia)" },
    { runId: "m05-g3-c08-m", prefix: "c08", label: "C08 móvil (voto confirmado protegido)" },
    { runId: "m05-g3-c12-m", prefix: "c12", label: "C12 móvil (sustitución tras reconexión)" },
  ],
  roles: "Chromium Playwright con emulación móvil (organizador 390×844, Alba 360×800, Diego 412×915, isMobile y táctil) y 11 contextos aislados",
  precondicion: "Producto b794c82 sobre web propia 3910 y API propia 3911 con PostgreSQL descartable 127.0.0.1:55433/freestyle_test; guion M04 reutilizado con run-id nuevos.",
  pasos: "node scripts/mission04-contingencias.cjs --profile M --case C07 --run-id m05-g3-c07-m; luego --case C08 --run-id m05-g3-c08-m; luego --case C12 --run-id m05-g3-c12-m.",
  esperado: "C07: cancelar repetición conserva votos y planillas; confirmar devuelve a preparación 0/3 sin datos previos. C08: el voto confirmado sobrevive a la desconexión y bloquea la sustitución; anuncio con ausente único. C12: las tres solicitudes desactualizadas se rechazan sin pérdida de votos.",
});

const g4 = build({
  id: "G04",
  runId: "m05-g4-recovery-001",
  dirName: "m05-g4-recovery-001",
  subruns: [
    { runId: "m05-g4-r01-m", prefix: "r01", label: "R01 con reinicio real (2/3 y ausente)" },
    { runId: "m05-g4-r03-m", prefix: "r03", label: "R03 con reinicio real (3/3 antes del anuncio)" },
  ],
  roles: "Chromium Playwright con emulación móvil y 11 contextos aislados; API propia reiniciada en 3911 conservando PostgreSQL descartable",
  precondicion: "Producto b794c82 sobre web propia 3910 y PostgreSQL descartable; el guion levanta y reinicia su propia API en 3911 con PIDs distintos.",
  pasos: "node scripts/mission04-contingencias.cjs --profile M --case R01 --run-id m05-g4-r01-m; luego --case R03 --run-id m05-g4-r03-m.",
  esperado: "R01: PID nuevo; 2/3 y ausencia sobreviven; Alba vuelve con su sesión y vota; anuncio único 2–1. R03: PID nuevo; 3/3 y privacidad sobreviven; solo el host ve vista previa; salidas revocadas y regeneradas; anuncio único 3–0.",
});

console.log(JSON.stringify({ g3, g4 }, null, 2));
