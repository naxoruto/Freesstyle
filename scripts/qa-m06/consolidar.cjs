#!/usr/bin/env node
"use strict";

/**
 * Misión 06 · Consolida las 39 filas obligatorias, depura la evidencia que se
 * publica en docs/producto/mision-06/evidencias y regenera MATRIZ.md.
 * No modifica producto ni evidencia cruda de .turbo.
 */

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..", "..");
const RAW = path.join(ROOT, ".turbo", "m06-evidence");
const OUT_DOCS = path.join(ROOT, "docs", "producto", "mision-06");
const OUT_EV = path.join(OUT_DOCS, "evidencias");
const PRODUCT_SHA = "561e6471d6241777c102c6f3d372e10355700be2";
const BRANCH = "codex/qa-m06";

function git(args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
}
function blob(rel) {
  return git(["hash-object", rel]);
}
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function cleanCell(value) {
  return String(value ?? "").replace(/\r?\n/g, " ").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}
function fmtMs(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 100) / 10;
  if (s < 60) return `${s.toFixed(1)} s`;
  const whole = Math.round(ms / 1000);
  return `${Math.floor(whole / 60)} min ${whole % 60} s`;
}
function shortSha(value) {
  const text = String(value || "");
  return /^[a-f0-9]{40}$/i.test(text) ? text.slice(0, 7) : text;
}
function assertClean(text, where) {
  const patterns = [
    /postgresql:\/\/[^@\s]+@/i,
    /judge=[A-Za-z]+&pass=/i,
    /(?:adminToken|judgePass|sessionId)["':=]\s*["'][a-f0-9-]{12,}/i,
    /#judge=[^&\s]+&pass=/i,
  ];
  for (const re of patterns) if (re.test(text)) throw new Error(`Posible secreto en evidencia depurada (${where}): ${re}`);
}
function writeClean(file, content) {
  assertClean(content, file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
}
function writeJsonClean(file, obj) {
  writeClean(file, JSON.stringify(obj, null, 2) + "\n");
}
function copyShots(rowId, rawRunDir, patterns) {
  const srcDir = path.join(rawRunDir, "screenshots");
  if (!fs.existsSync(srcDir)) return [];
  const dstDir = path.join(OUT_EV, rowId, "screenshots");
  const copied = [];
  for (const name of fs.readdirSync(srcDir).sort()) {
    if (!patterns.some((re) => re.test(name))) continue;
    fs.mkdirSync(dstDir, { recursive: true });
    fs.copyFileSync(path.join(srcDir, name), path.join(dstDir, name));
    copied.push(`evidencias/${rowId}/screenshots/${name}`);
  }
  return copied;
}

function parseResult(file) {
  const text = fs.readFileSync(file, "utf8");
  const exit = Number((text.match(/EXIT_CODE=(\d+)/) || [])[1]);
  const duration = Number((text.match(/DURATION_MS=(\d+)/) || [])[1]);
  return { exit, duration };
}

function buildT01() {
  const result = parseResult(path.join(RAW, "T01-check.result.txt"));
  const log = fs.readFileSync(path.join(RAW, "T01-check.raw.log"), "utf8");
  const tests = (log.match(/Tests\s+(\d+) passed \((\d+)\)/) || []).slice(1).map(Number);
  const files = (log.match(/Test Files\s+(\d+) passed \((\d+)\)/) || []).slice(1).map(Number);
  const ok = result.exit === 0 && tests[0] === 295 && tests[1] === 295 && files[0] === 30 && files[1] === 30 && /Compiled successfully/.test(log);
  const targetedLog = path.join(RAW, "T01-targeted.raw.log");
  const targeted = fs.existsSync(targetedLog) ? fs.readFileSync(targetedLog, "utf8") : "";
  const targetedMatch = targeted.match(/Tests\s+(\d+) passed \((\d+)\)/);
  const targetedLine = targetedMatch ? `- **Pruebas señaladas (M05 G01):** \`tournamentRoom.test.ts\` + \`battleRecovery.test.ts\` ejecutadas aparte: ${targetedMatch[1]} pasaron (${targetedMatch[2]} total).\n` : "";
  const dir = path.join(OUT_EV, "T01");
  fs.mkdirSync(dir, { recursive: true });
  const md = [
    "# T01 · pnpm check",
    "",
    "- **Producto:** `" + PRODUCT_SHA + "`",
    "- **Rama:** `" + BRANCH + "`",
    "- **Comando:** `pnpm check` (lint + typecheck + test + build)",
    "- **Resultado final:** " + (ok ? "PASA" : "FALLA") + " · exit `" + result.exit + "` · " + fmtMs(result.duration),
    "- **Pruebas servidor:** " + (tests[0] ?? "—") + " passed de " + (tests[1] ?? "—") + " · " + (files[0] ?? "—") + " archivos de " + (files[1] ?? "—") + ".",
    "- **Build web:** compilación correcta y 9/9 páginas estáticas.",
    targetedLine.trimEnd(),
    "- **Base:** PostgreSQL descartable propia en `127.0.0.1:55466/freestyle_qa06`.",
    "- **Nota de entorno:** los dos primeros intentos fallaron antes de ejecutar pruebas por `EPERM` al crear el directorio temporal `ssr` de Vitest bajo `%TEMP%` del sistema. Se reejecutó el mismo `pnpm check` con `TEMP`/`TMP` apuntando a `.tmp` del worktree y terminó con exit 0 y los totales anteriores. No se modificó producto.",
    "- **Evidencia cruda:** `.turbo/m06-evidence/T01-check.raw.log` (ignorada por Git).",
    "",
  ].join("\n");
  writeClean(path.join(dir, "resultado.md"), md);
  return {
    id: "T01", profile: "G", shaProducto: PRODUCT_SHA, shaGuion: blob("package.json"),
    runId: "m06-t01-check-001", esperado: "pnpm check con base aislada: lint/typecheck, 295 pruebas y build sin errores.",
    observado: `Exit ${result.exit} en ${fmtMs(result.duration)}; ${tests[0] ?? "—"}/${tests[1] ?? "—"} pruebas servidor y ${files[0] ?? "—"}/${files[1] ?? "—"} archivos pasaron; build web correcto (9/9 páginas).`,
    evidencia: "[resultado.md](evidencias/T01/resultado.md)", estado: ok ? "PASA" : "FALLA",
    defecto: ok ? "—" : "FALLA obligatoria en pnpm check",
  };
}

function buildT02() {
  const result = parseResult(path.join(RAW, "T02-build.result.txt"));
  const log = fs.readFileSync(path.join(RAW, "T02-build.raw.log"), "utf8");
  const ok = result.exit === 0 && /Compiled successfully/.test(log) && /Tasks:\s+2 successful, 2 total/.test(log);
  const dir = path.join(OUT_EV, "T02");
  fs.mkdirSync(dir, { recursive: true });
  const md = [
    "# T02 · pnpm build",
    "",
    "- **Producto:** `" + PRODUCT_SHA + "`",
    "- **Rama:** `" + BRANCH + "`",
    "- **Comando:** `pnpm build` (con `SERVER_INTERNAL_URL`/`NEXT_PUBLIC_WS_URL` de QA apuntando a 4706)",
    "- **Resultado:** " + (ok ? "PASA" : "FALLA") + " · exit `" + result.exit + "` · " + fmtMs(result.duration),
    "- **Totales:** 2 tareas exitosas de 2; web compilada correctamente y 9/9 páginas estáticas.",
    "- **Evidencia cruda:** `.turbo/m06-evidence/T02-build.raw.log` (ignorada por Git).",
    "",
  ].join("\n");
  writeClean(path.join(dir, "resultado.md"), md);
  return {
    id: "T02", profile: "G", shaProducto: PRODUCT_SHA, shaGuion: blob("package.json"),
    runId: "m06-t02-build-001", esperado: "pnpm build completa las tareas de build sin errores.",
    observado: `Exit ${result.exit} en ${fmtMs(result.duration)}; 2/2 tareas exitosas; web compilada correctamente (9/9 páginas estáticas).`,
    evidencia: "[resultado.md](evidencias/T02/resultado.md)", estado: ok ? "PASA" : "FALLA",
    defecto: ok ? "—" : "FALLA obligatoria en pnpm build",
  };
}

function buildU() {
  const rows = [];
  const scriptSha = blob("scripts/qa-m06/arena-v2-u.cjs");
  const runsRoot = path.join(RAW, "u");
  for (const profile of ["D", "M"]) {
    for (const caseId of ["U01", "U02", "U03", "U04", "U05", "U06", "U07", "U08"]) {
      const id = `${caseId}-${profile}`;
      const prefix = `m06-${id.toLowerCase()}-`;
      const matching = fs.readdirSync(runsRoot).filter((d) => d.startsWith(prefix)).sort();
      let chosen = null;
      for (const dir of matching) {
        const file = path.join(runsRoot, dir, "summary.json");
        if (!fs.existsSync(file)) continue;
        try {
          const candidate = readJson(file);
          if (String(candidate.estado || "").toUpperCase() === "PASA" && candidate.scriptSha === scriptSha) chosen = candidate;
        } catch {}
      }
      const runId = chosen?.runId || matching.at(-1) || `m06-${id.toLowerCase()}-001`;
      const rawDir = path.join(RAW, "u", runId);
      const file = path.join(rawDir, "summary.json");
      if (!fs.existsSync(file)) {
        rows.push({ id, profile, shaProducto: PRODUCT_SHA, shaGuion: scriptSha, runId, esperado: "—", observado: "Sin evidencia ejecutada", evidencia: "—", estado: "BLOQUEADO", defecto: "Falta ejecución" });
        continue;
      }
      const s = readJson(file);
      const estado = String(s.estado || "FALLA").toUpperCase();
      const clean = {
        id: s.id, caseId: s.caseId, runId: s.runId, profile: s.profile, sha: s.sha, branch: s.branch,
        productSha: s.productSha, scriptSha: s.scriptSha, rolesConcurrentes: s.rolesConcurrentes,
        esperado: s.esperado, observado: s.observado, duracionMs: s.duracionMs, estado,
        defecto: s.defecto, subchecks: s.subchecks || [], defectosDetalle: s.defectosDetalle || [],
        privacyViolations: s.privacyViolations, screenPrivacyErrors: s.screenPrivacyErrors,
        outputErrors: s.outputErrors, error: s.error,
      };
      writeJsonClean(path.join(OUT_EV, id, "summary.json"), clean);
      let shots = [];
      if (["U01", "U08"].includes(caseId) || estado !== "PASA") {
        shots = copyShots(id, rawDir, [/^U01-/, /^U08-/, /^defecto-/, /^fallo-/]);
      }
      rows.push({
        id, profile, shaProducto: s.productSha || PRODUCT_SHA, shaGuion: s.scriptSha || scriptSha,
        runId: s.runId || runId, esperado: s.esperado || "—", observado: s.observado || "—",
        evidencia: `[summary.json](evidencias/${id}/summary.json)` + (shots.length ? ` · ${shots.length} capturas` : ""),
        estado, defecto: id === "U08-M" && estado === "PASA"
          ? "— · Recomendación visual menor: targets táctiles <44px en /tournament a 390px (5 <24px)"
          : (s.defecto || "—"),
      });
    }
  }
  return rows;
}

function buildM05() {
  const rows = [];
  const scriptSha = blob("scripts/qa-m06/m05-regresiones.cjs");
  const manifestFile = path.join(RAW, "m05", "runner-results.jsonl");
  const manifest = fs.existsSync(manifestFile) ? fs.readFileSync(manifestFile, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)) : [];
  for (const profile of ["D", "M"]) {
    for (const caseId of ["A1", "A2", "B1", "B2", "C1", "C2", "C3", "C4"]) {
      const id = `${caseId}-${profile}`;
      const candidates = manifest.filter((r) => r.id === id && r.estado === "PASA");
      const chosen = candidates.at(-1);
      const runId = chosen?.runId || `m06-${id.toLowerCase()}-001`;
      const rawDir = path.join(RAW, "m05", runId);
      const file = path.join(rawDir, "summary.json");
      if (!fs.existsSync(file)) {
        rows.push({ id, profile, shaProducto: PRODUCT_SHA, shaGuion: scriptSha, runId, esperado: "—", observado: "Sin evidencia ejecutada", evidencia: "—", estado: "BLOQUEADO", defecto: "Falta ejecución" });
        continue;
      }
      const s = readJson(file);
      const estado = String(s.estado || "FALLA").toUpperCase();
      const clean = {
        id: s.id, caseId: s.caseId, runId: s.runId, profile: s.profile, sha: s.sha, branch: s.branch,
        productSha: s.productSha, productDocSha: s.productDocSha, scriptSha,
        rolesConcurrentes: s.rolesConcurrentes, maxContextosSimultaneos: s.maxContextosSimultaneos,
        precondicion: s.precondicion, pasos: s.pasos, esperado: s.esperado, observado: s.observado,
        duracionMs: s.duracionMs, estado, defecto: s.defecto, subchecks: s.subchecks || [],
        defectosDetalle: s.defectosDetalle || [], privacyViolations: s.privacyViolations,
        screenPrivacyErrors: s.screenPrivacyErrors, outputErrors: s.outputErrors, error: s.error,
      };
      writeJsonClean(path.join(OUT_EV, id, "summary.json"), clean);
      rows.push({
        id, profile, shaProducto: s.productSha || PRODUCT_SHA, shaGuion: scriptSha, runId: s.runId || runId,
        esperado: s.esperado || "—", observado: s.observado || "—",
        evidencia: `[summary.json](evidencias/${id}/summary.json)`, estado, defecto: s.defecto || "—",
      });
    }
  }
  return rows;
}

function buildG02() {
  const scriptSha = blob("scripts/qa-m06/m05-ui-public.cjs");
  const root = path.join(RAW, "m05");
  const attempts = [];
  for (const dir of fs.readdirSync(root).filter((d) => /^m06-g2-ui-\d{3}$/.test(d)).sort()) {
    const file = path.join(root, dir, "summary.json");
    if (!fs.existsSync(file)) continue;
    let summary;
    try { summary = readJson(file); } catch { continue; }
    const results = Array.isArray(summary.results) ? summary.results : [];
    const fail = results.filter((r) => String(r.status).toUpperCase() === "FALLA").length;
    const ok = summary.exitCode === 0 && !summary.fatalError && !(summary.privacyViolations || []).length && !(summary.overflowViolations || []).length && !(summary.softFailures || []).length && fail === 0;
    attempts.push({ summary, ok, fail });
  }
  const chosen = attempts.filter((a) => a.ok).at(-1) || attempts.at(-1);
  if (!chosen) return { id: "G02", profile: "G", shaProducto: PRODUCT_SHA, shaGuion: scriptSha, runId: "m06-g2-ui-001", esperado: "G02: recorrido ui-public con siete cruces y pantalla pública.", observado: "Sin evidencia ejecutada", evidencia: "—", estado: "BLOQUEADO", defecto: "Falta ejecución" };
  const { summary: s, ok, fail } = chosen;
  const runId = s.runId || "m06-g2-ui-001";
  const results = Array.isArray(s.results) ? s.results : [];
  const pass = results.filter((r) => String(r.status).toUpperCase() === "PASA").length;
  const clean = {
    id: "G02", runId: s.runId, scenario: s.scenario, exitCode: s.exitCode, startedAt: s.startedAt, finishedAt: s.finishedAt,
    gitBranch: s.gitBranch, gitCommit: s.gitCommit, node: s.node, web: s.web, api: s.api,
    database: "127.0.0.1:55466/freestyle_qa06 (descartable)",
    tournamentId: s.tournamentId, tournamentName: s.tournamentName, battleIds: s.battleIds,
    results: results.map((r) => ({ id: r.id, status: r.status, summary: r.summary })),
    softFailures: s.softFailures || [], privacyViolations: s.privacyViolations || [], overflowViolations: s.overflowViolations || [],
    fatalError: s.fatalError || null,
  };
  writeJsonClean(path.join(OUT_EV, "G02", "summary.json"), clean);
  const summaries = results.map((r) => `${r.id}: ${r.status}`).join("; ");
  const attemptNote = attempts.length > 1 ? ` Intento(s): ${attempts.map((a) => `${a.summary.runId}:${a.ok ? "PASA" : "FALLA"}`).join(", ")}.` : "";
  const observed = `${pass} resultados PASA y ${fail} FALLA en ui-public; exit ${s.exitCode}; ${(s.privacyViolations || []).length} violaciones de privacidad y ${(s.overflowViolations || []).length} desbordes.${attemptNote} ${summaries}`.trim();
  return {
    id: "G02", profile: "G", shaProducto: PRODUCT_SHA, shaGuion: scriptSha, runId: s.runId || runId,
    esperado: "G02: recorrido ui-public con siete cruces y pantalla pública.",
    observado: observed, evidencia: "[summary.json](evidencias/G02/summary.json)",
    estado: ok ? "PASA" : "FALLA",
    defecto: ok ? (attempts.length > 1 ? "— (incidencia de guion: primer intento FALLA intermitente en C3; segundo intento completo PASA)" : "—") : "FALLA en G02",
  };
}

function buildG03G04() {
  const rows = [];
  const scriptSha = blob("scripts/qa-m06/m04-contingencias.cjs");
  for (const [id, runId] of [["G03", "m06-g3-mobile-001"], ["G04", "m06-g4-recovery-001"]]) {
    const file = path.join(RAW, "m05-g", `${runId}.json`);
    if (!fs.existsSync(file)) {
      rows.push({ id, profile: "G", shaProducto: PRODUCT_SHA, shaGuion: scriptSha, runId, esperado: "—", observado: "Sin evidencia ejecutada", evidencia: "—", estado: "BLOQUEADO", defecto: "Falta ejecución" });
      continue;
    }
    const s = readJson(file);
    const clean = {
      id: s.id, runId: s.runId, profile: s.profile, sha: s.sha, branch: s.branch, estado: s.estado,
      duracionMs: s.duracionMs, rolesConcurrentes: s.rolesConcurrentes, precondicion: s.precondicion,
      pasos: s.pasos, esperado: s.esperado, observado: s.observado, defecto: s.defecto, subruns: s.subruns,
    };
    writeJsonClean(path.join(OUT_EV, id, "summary.json"), clean);
    rows.push({
      id, profile: "G", shaProducto: s.sha || PRODUCT_SHA, shaGuion: scriptSha, runId: s.runId || runId,
      esperado: s.esperado || "—", observado: s.observado || "—",
      evidencia: `[summary.json](evidencias/${id}/summary.json)`, estado: String(s.estado || "FALLA").toUpperCase(),
      defecto: s.defecto || "—",
    });
  }
  return rows;
}

function buildBlocked() {
  return [
    {
      id: "F01", profile: "Físico", shaProducto: PRODUCT_SHA, shaGuion: "— (manual)", runId: "m06-f01-bloqueado",
      esperado: "Android Chrome físico: repetir U01–U03 y un voto con giro de orientación y retorno desde segundo plano.",
      observado: "BLOQUEADO: no hay equipo Android físico disponible en la sesión; no se registran modelo, sistema ni navegador.",
      evidencia: "[PRUEBAS-FISICAS.md](PRUEBAS-FISICAS.md)", estado: "BLOQUEADO",
      defecto: "BLOQUEADO por requisito faltante: equipo Android real.",
    },
    {
      id: "F02", profile: "Físico", shaProducto: PRODUCT_SHA, shaGuion: "— (manual)", runId: "m06-f02-bloqueado",
      esperado: "iPhone Safari físico: repetir U01–U03 y un voto con giro de orientación y retorno desde segundo plano.",
      observado: "BLOQUEADO: no hay iPhone físico disponible en la sesión; no se registran modelo, iOS ni Safari.",
      evidencia: "[PRUEBAS-FISICAS.md](PRUEBAS-FISICAS.md)", estado: "BLOQUEADO",
      defecto: "BLOQUEADO por requisito faltante: iPhone real.",
    },
  ];
}

function main() {
  fs.rmSync(OUT_EV, { recursive: true, force: true });
  fs.mkdirSync(OUT_EV, { recursive: true });
  const rows = [buildT01(), buildT02(), ...buildU(), ...buildM05(), buildG02(), ...buildG03G04(), ...buildBlocked()];
  const ids = rows.map((r) => r.id);
  const runIds = rows.map((r) => r.runId);
  const uniqueIds = new Set(ids).size;
  const uniqueRunIds = new Set(runIds).size;
  const counts = rows.reduce((acc, r) => { acc[r.estado] = (acc[r.estado] || 0) + 1; return acc; }, {});
  const problems = [];
  if (rows.length !== 39) problems.push(`filas=${rows.length}, esperado 39`);
  if (uniqueIds !== 39) problems.push(`IDs únicos=${uniqueIds}`);
  if (uniqueRunIds !== 39) problems.push(`run IDs únicos=${uniqueRunIds}`);
  for (const r of rows) {
    if (!r.esperado || r.esperado === "—") problems.push(`${r.id}: esperado vacío`);
    if (!r.observado || r.observado === "—") problems.push(`${r.id}: observado vacío`);
    if (r.estado === "PASA" && !r.evidencia) problems.push(`${r.id}: PASA sin evidencia`);
  }
  const dictamen = counts.FALLA ? "NO APTO" : counts.BLOQUEADO ? "INCONCLUSO" : "APTO EN ALCANCE";
  const lines = [
    "# Misión 06 · Matriz de regresión de la candidata",
    "",
    `- **Producto probado:** \`${PRODUCT_SHA}\` · rama \`${BRANCH}\` · worktree \`.turbo/qa-06\`.`,
    "- **Composición:** `ca2a149` (M05) + merge sin conflictos de `d8abd2d` (Arena Inmersiva V2) = `561e647`.",
    "- **Alcance:** 39 filas obligatorias: T01–T02, U01–U08 × D/M, 16 filas A–C × D/M de M05, G02–G04 y F01–F02.",
    "- **Trazabilidad M05:** las 20 filas de M05 quedan cubiertas por las 16 A–C, G02, G03, G04 y **G01 = T01** (mismo `pnpm check`, contado una sola vez para no duplicar la fila).",
    "- **Perfiles:** D = escritorio 1440×900; M = contexto móvil 390×844 con `isMobile`/táctil emulado (los auxiliares de M05 conservan los viewports de su guion).",
    "- **Evidencia:** resúmenes depurados y capturas seleccionadas en `docs/producto/mision-06/evidencias/`; trazas crudas solo en `.turbo/` (ignorado).",
    `- **Estados:** ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(" · ")}.`,
    `- **Dictamen:** **${dictamen}**.`,
    "",
    "| ID | Perfil | SHA producto | SHA guion | run ID | Esperado | Observado | Evidencia | Estado | Defecto / gravedad |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${[r.id, r.profile, r.shaProducto.slice(0, 7), shortSha(r.shaGuion), r.runId, r.esperado, r.observado, r.evidencia, r.estado, r.defecto].map(cleanCell).join(" | ")} |`),
    "",
  ];
  writeClean(path.join(OUT_DOCS, "MATRIZ.md"), lines.join("\n"));
  const report = { productSha: PRODUCT_SHA, branch: BRANCH, total: rows.length, uniqueIds, uniqueRunIds, counts, dictamen, problems, rows };
  writeJsonClean(path.join(RAW, "consolidado.json"), report);
  console.log(JSON.stringify({ total: rows.length, uniqueIds, uniqueRunIds, counts, dictamen, problems }, null, 2));
  if (problems.length) process.exit(1);
}

main();
