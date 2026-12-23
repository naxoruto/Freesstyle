#!/usr/bin/env node
"use strict";

/**
 * Misión 06 · Prepara la evidencia depurada de G3 (C07/C08/C12 en móvil) y
 * G4 (R01/R03 con reinicio real) para la candidata M05 + Arena V2.
 * Solo lee .turbo y escribe metadatos y copias depuradas en
 * .turbo/m06-evidence/m05-g; no toca producto ni la base.
 */

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..", "..");
const RAW = path.join(ROOT, ".turbo/m06-evidence/m05");
const OUT = path.join(ROOT, ".turbo/m06-evidence/m05-g");
const BRANCH = "codex/qa-m06";
const PRODUCT_SHA = "561e6471d6241777c102c6f3d372e10355700be2";

function readSummary(runId) {
  const file = path.join(RAW, runId, "summary.json");
  if (!fs.existsSync(file)) throw new Error(`Falta summary de ${runId}`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function assertClean(content, file) {
  if (/postgresql:\/\/[^@\s]+@|judge=[A-Za-z]+&pass=|(?:adminToken|judgePass)["':=]\s*["'][a-f0-9]{12,}/i.test(content)) {
    throw new Error(`Posible secreto en ${file}`);
  }
}

function copyText(src, dst) {
  const content = fs.readFileSync(src, "utf8");
  assertClean(content, src);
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
    id, runId, profile: "G", sha: PRODUCT_SHA, branch: BRANCH,
    estado: allPass ? "PASA" : "FALLA", duracionMs: duration,
    rolesConcurrentes: roles, precondicion, pasos, esperado, observado,
    defecto: allPass ? "—" : "Ver subcasos",
    subruns: summaries.map((s) => ({
      runId: s.runId, estado: s.summary.estado, duracionMs: s.summary.duracionMs,
      evidencia: `.turbo/m06-evidence/m05/${s.runId}/summary.json`,
    })),
    files,
  };
  fs.mkdirSync(OUT, { recursive: true });
  const metaFile = path.join(OUT, `${runId}.json`);
  fs.writeFileSync(metaFile, JSON.stringify(metadata, null, 2) + "\n", "utf8");
  return { id, runId, estado: metadata.estado, duration, files: files.length };
}

const g3 = build({
  id: "G03",
  runId: "m06-g3-mobile-001",
  dirName: "m06-g3-mobile-001",
  subruns: [
    { runId: "m06-g3-c07-m", prefix: "c07", label: "C07 móvil (repetición limpia)" },
    { runId: "m06-g3-c08-m", prefix: "c08", label: "C08 móvil (voto confirmado protegido)" },
    { runId: "m06-g3-c12-m", prefix: "c12", label: "C12 móvil (sustitución tras reconexión)" },
  ],
  roles: "Chromium Playwright con emulación móvil (organizador 390×844, Alba 360×800, Diego 412×915, isMobile y táctil) y contextos aislados",
  precondicion: `Producto ${PRODUCT_SHA.slice(0, 7)} sobre web propia 4606 y API propia 4706 con PostgreSQL descartable 127.0.0.1:55466/freestyle_qa06; guion M04 reutilizado con run-id nuevos.`,
  pasos: "node scripts/qa-m06/m04-contingencias.cjs --profile M --case C07 --run-id m06-g3-c07-m --web http://127.0.0.1:4606 --api http://127.0.0.1:4706 --evidence-dir .turbo/m06-evidence/m05/m06-g3-c07-m; luego C08 y C12 con run-ids m06-g3-c08-m y m06-g3-c12-m.",
  esperado: "C07: cancelar repetición conserva votos y planillas; confirmar devuelve a preparación 0/3 sin datos previos. C08: el voto confirmado sobrevive a la desconexión y bloquea la sustitución; anuncio con ausente único. C12: las tres solicitudes desactualizadas se rechazan sin pérdida de votos.",
});

const g4 = build({
  id: "G04",
  runId: "m06-g4-recovery-001",
  dirName: "m06-g4-recovery-001",
  subruns: [
    { runId: "m06-g4-r01-m", prefix: "r01", label: "R01 con reinicio real (2/3 y ausente)" },
    { runId: "m06-g4-r03-m", prefix: "r03", label: "R03 con reinicio real (3/3 antes del anuncio)" },
  ],
  roles: "Chromium Playwright con emulación móvil y contextos aislados; API propia reiniciada en 4706 conservando PostgreSQL descartable",
  precondicion: `Producto ${PRODUCT_SHA.slice(0, 7)} sobre web propia 4606 y PostgreSQL descartable 127.0.0.1:55466/freestyle_qa06; el guion levanta y reinicia su propia API en 4706 con PIDs distintos.`,
  pasos: "node scripts/qa-m06/m04-contingencias.cjs --profile M --case R01 --run-id m06-g4-r01-m --web http://127.0.0.1:4606 --api http://127.0.0.1:4706 --evidence-dir .turbo/m06-evidence/m05/m06-g4-r01-m; luego R03 con run-id m06-g4-r03-m.",
  esperado: "R01: PID nuevo; 2/3 y ausencia sobreviven; Alba vuelve con su sesión y vota; anuncio único 2–1. R03: PID nuevo; 3/3 y privacidad sobreviven; solo el host ve vista previa; salidas revocadas y regeneradas; anuncio único 3–0.",
});

console.log(JSON.stringify({ g3, g4 }, null, 2));
