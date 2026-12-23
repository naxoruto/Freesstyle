#!/usr/bin/env node
"use strict";

/**
 * Misión 06 · Adaptación de mission05-report.cjs para la candidata M05 + Arena V2.
 * Valida las 20 filas de M05 (16 A–C + G01–G04) con evidencia nueva y escribe
 * solo .turbo/m06-evidence/m05-resumen.json. No regenera la matriz histórica.
 */

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..", "..");
const RAW = path.join(ROOT, ".turbo", "m06-evidence");
const OUT = path.join(RAW, "m05-resumen.json");
const PRODUCT_SHA = "561e6471d6241777c102c6f3d372e10355700be2";

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function result(file) {
  const text = fs.readFileSync(file, "utf8");
  return {
    exit: Number((text.match(/EXIT_CODE=(\d+)/) || [])[1]),
    duration: Number((text.match(/DURATION_MS=(\d+)/) || [])[1]),
  };
}

const rows = [];
for (const profile of ["D", "M"]) {
  for (const caseId of ["A1", "A2", "B1", "B2", "C1", "C2", "C3", "C4"]) {
    const id = `${caseId}-${profile}`;
    const runId = `m06-${id.toLowerCase()}-001`;
    const file = path.join(RAW, "m05", runId, "summary.json");
    if (!fs.existsSync(file)) {
      rows.push({ id, runId, estado: "BLOQUEADO", observado: "Sin summary" });
      continue;
    }
    const s = readJson(file);
    rows.push({ id, runId, estado: s.estado, observado: s.observado, duracionMs: s.duracionMs });
  }
}

const t01 = result(path.join(RAW, "T01-check.result.txt"));
const t01log = fs.readFileSync(path.join(RAW, "T01-check.raw.log"), "utf8");
rows.push({
  id: "G01", runId: "m06-t01-check-001",
  estado: t01.exit === 0 && /Tests\s+295 passed \(295\)/.test(t01log) ? "PASA" : "FALLA",
  observado: "G01 cubierto por T01: pnpm check con base aislada; 295 pruebas y build.",
  duracionMs: t01.duration,
});

const g2dirs = fs.existsSync(path.join(RAW, "m05")) ? fs.readdirSync(path.join(RAW, "m05")).filter((d) => /^m06-g2-ui-\d{3}$/.test(d)).sort() : [];
let g2 = null;
for (const dir of g2dirs) {
  const file = path.join(RAW, "m05", dir, "summary.json");
  if (!fs.existsSync(file)) continue;
  try { g2 = readJson(file); } catch {}
}
if (g2) {
  const fail = (g2.results || []).filter((r) => String(r.status).toUpperCase() === "FALLA").length;
  rows.push({
    id: "G02", runId: g2.runId || "m06-g2-ui-001",
    estado: g2.exitCode === 0 && !g2.fatalError && fail === 0 && !(g2.privacyViolations || []).length && !(g2.overflowViolations || []).length ? "PASA" : "FALLA",
    observado: `${(g2.results || []).filter((r) => String(r.status).toUpperCase() === "PASA").length} PASA / ${fail} FALLA; exit ${g2.exitCode}`,
  });
} else {
  rows.push({ id: "G02", runId: "m06-g2-ui-001", estado: "BLOQUEADO", observado: "Sin summary" });
}

for (const [id, runId] of [["G03", "m06-g3-mobile-001"], ["G04", "m06-g4-recovery-001"]]) {
  const file = path.join(RAW, "m05-g", `${runId}.json`);
  if (!fs.existsSync(file)) {
    rows.push({ id, runId, estado: "BLOQUEADO", observado: "Sin metadatos" });
    continue;
  }
  const s = readJson(file);
  rows.push({ id, runId, estado: s.estado, observado: s.observado, duracionMs: s.duracionMs });
}

const counts = rows.reduce((acc, r) => { acc[r.estado] = (acc[r.estado] || 0) + 1; return acc; }, {});
const ids = new Set(rows.map((r) => r.id));
const runIds = new Set(rows.map((r) => r.runId));
const problems = [];
if (rows.length !== 20) problems.push(`filas=${rows.length}`);
if (ids.size !== 20) problems.push(`ids únicos=${ids.size}`);
if (runIds.size !== 20) problems.push(`run IDs únicos=${runIds.size}`);
for (const r of rows) if (r.estado !== "PASA") problems.push(`${r.id}: ${r.estado}`);
const report = { productSha: PRODUCT_SHA, total: rows.length, uniqueIds: ids.size, uniqueRunIds: runIds.size, counts, problems, rows };
fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(JSON.stringify({ total: report.total, uniqueIds: report.uniqueIds, uniqueRunIds: report.uniqueRunIds, counts, problems }, null, 2));
if (problems.length) process.exit(1);
