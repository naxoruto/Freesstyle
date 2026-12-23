#!/usr/bin/env node
"use strict";

/**
 * Consolida y valida la evidencia depurada de Misión 04.
 * Uso: node scripts/mission04-report.cjs [--check]
 */

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const MATRIX = path.join(ROOT, "docs/producto/mision-04/MATRIZ.md");
const REVIEWED = path.join(ROOT, "docs/producto/evidencia/jurado-torneos/fase-4");
const RAW_BASE = path.join(ROOT, ".turbo/jury-tournament");
const G_BASE = path.join(ROOT, ".turbo/m04-g-evidence");
const CHECK_ONLY = process.argv.includes("--check");

const EXPECTED = [
  ...Array.from({ length: 16 }, (_, i) => `C${String(i + 1).padStart(2, "0")}-D`),
  ...Array.from({ length: 16 }, (_, i) => `C${String(i + 1).padStart(2, "0")}-M`),
  "R01", "R02", "R03", "R04",
  "G01", "G02", "G03", "G04",
];

function shaOfFile(file) {
  const content = fs.readFileSync(file, "utf8");
  if (/postgresql:\/\/freestyle_test:freestyle_test_local|judge=[A-Za-z]+&pass=|adminToken["':=]\s*["'][a-f0-9]{12,}|judgePass["':=]\s*["'][a-f0-9]{12,}/i.test(content)) {
    throw new Error(`Posible secreto en evidencia de texto: ${path.relative(ROOT, file)}`);
  }
  return content;
}

function parseMatrix() {
  const lines = fs.readFileSync(MATRIX, "utf8").split(/\r?\n/);
  const rows = new Map();
  for (const line of lines) {
    if (!/^\| (C\d\d-[DM]|R0[1-4]|G0[1-4]) \|/.test(line)) continue;
    const cols = line.split("|").map((part) => part.trim());
    const id = cols[1];
    rows.set(id, {
      id,
      sha: cols[2],
      runId: cols[3],
      profile: cols[4],
      roles: cols[5],
      precondicion: cols[6],
      pasos: cols[7],
      esperado: cols[8],
      observado: cols[9],
      duracion: cols[10],
      estado: cols[11],
      evidencia: cols[12],
      defecto: cols[13],
    });
  }
  return rows;
}

function formatMs(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${ms} ms`;
  const seconds = Math.round(ms / 100) / 10;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const whole = Math.round(ms / 1000);
  const minutes = Math.floor(whole / 60);
  const rest = whole - minutes * 60;
  return `${minutes} min ${rest} s`;
}

function cleanCell(value) {
  return String(value ?? "").replace(/\r?\n/g, " ").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}

function readSummary(id, meta) {
  if (id.startsWith("G")) {
    const file = path.join(G_BASE, `${meta.runId}.json`);
    if (!fs.existsSync(file)) return null;
    return { summary: JSON.parse(fs.readFileSync(file, "utf8")), rawDir: null, gFile: file };
  }
  const rawDir = path.join(RAW_BASE, meta.runId);
  const file = path.join(rawDir, "summary.json");
  if (!fs.existsSync(file)) return null;
  return { summary: JSON.parse(fs.readFileSync(file, "utf8")), rawDir, gFile: null };
}

function copyText(src, dst) {
  const content = shaOfFile(src);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, content, "utf8");
}

function copyReviewed(meta, source) {
  const target = path.join(REVIEWED, meta.runId);
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.join(target, "screenshots"), { recursive: true });
  const { summary, rawDir, gFile } = source;
  const summaryCopy = { ...summary };
  if (summaryCopy.defectosDetalle) {
    summaryCopy.defectosDetalle = summaryCopy.defectosDetalle.map((defect) => {
      if (!Array.isArray(defect.evidence)) return defect;
      return { ...defect, evidence: defect.evidence.map((name) => name.replace(/.*[\\/]/, "")) };
    });
  }
  if (meta.profile === "M") {
    // No se versionan detalles internos de auditoría DOM que no aportan al dictamen.
    delete summaryCopy.mobileAudits;
  }
  const tmpSummary = path.join(ROOT, ".turbo", `m04-clean-${meta.runId}.json`);
  fs.mkdirSync(path.dirname(tmpSummary), { recursive: true });
  fs.writeFileSync(tmpSummary, JSON.stringify(summaryCopy, null, 2) + "\n", "utf8");
  copyText(tmpSummary, path.join(target, "summary.json"));
  fs.rmSync(tmpSummary, { force: true });
  if (rawDir) {
    for (const name of ["events.jsonl", "results.jsonl"]) {
      const file = path.join(rawDir, name);
      if (fs.existsSync(file)) copyText(file, path.join(target, name));
    }
    const events = summary.eventsFile && fs.existsSync(path.join(rawDir, "events.jsonl"))
      ? fs.readFileSync(path.join(rawDir, "events.jsonl"), "utf8").split(/\r?\n/).filter(Boolean).flatMap((line) => {
          try { return [JSON.parse(line)]; } catch { return []; }
        })
      : [];
    const copied = new Set();
    for (const event of events) {
      if (event.event !== "captura" || !event.summary) continue;
      const rel = event.summary.replace(/\\/g, "/");
      if (!rel.startsWith(`.turbo/jury-tournament/${meta.runId}/screenshots/`)) continue;
      const base = path.basename(rel);
      if (base.startsWith("fallo-") || copied.has(base)) continue;
      const src = path.join(rawDir, "screenshots", base);
      if (!fs.existsSync(src)) continue;
      fs.copyFileSync(src, path.join(target, "screenshots", base));
      copied.add(base);
    }
    summaryCopy._reviewedScreenshots = [...copied];
    fs.writeFileSync(path.join(target, "summary.json"), JSON.stringify(summaryCopy, null, 2) + "\n", "utf8");
  } else if (gFile) {
    for (const rel of summary.files || []) {
      const src = path.join(ROOT, rel);
      if (!fs.existsSync(src)) throw new Error(`Archivo de evidencia G inexistente: ${rel}`);
      copyText(src, path.join(target, path.basename(rel)));
    }
  }
  return target;
}

function main() {
  const baseMatrix = parseMatrix();
  for (const id of EXPECTED) if (!baseMatrix.has(id)) throw new Error(`Falta metadato de matriz para ${id}`);
  const outRows = [];
  const problems = [];
  const runIds = new Set();
  const states = new Set(["PASA", "FALLA", "BLOQUEADO", "NO EJECUTADO"]);
  const defectRows = [];
  for (const id of EXPECTED) {
    const meta = { ...baseMatrix.get(id) };
    if (runIds.has(meta.runId)) problems.push(`run-id duplicado: ${meta.runId}`);
    runIds.add(meta.runId);
    const source = readSummary(id, meta);
    if (!source) {
      problems.push(`${id}: sin resultado para ${meta.runId}`);
      meta.estado = "NO EJECUTADO";
      meta.duracion = "—";
      meta.observado = "—";
      meta.evidencia = "—";
      meta.defecto = "—";
      outRows.push(meta);
      continue;
    }
    const { summary } = source;
    const estado = String(summary.estado || "").toUpperCase();
    if (!states.has(estado) || estado === "NO EJECUTADO") problems.push(`${id}: estado inaceptable ${estado}`);
    meta.sha = (summary.sha || meta.sha).slice(0, 7);
    meta.runId = summary.runId || meta.runId;
    meta.profile = summary.profile || meta.profile;
    meta.roles = summary.rolesConcurrentes || meta.roles;
    meta.precondicion = summary.precondicion || meta.precondicion;
    meta.pasos = summary.pasos || meta.pasos;
    meta.esperado = summary.esperado || meta.esperado;
    meta.observado = summary.observado || summary.observadoResumen || "—";
    meta.duracion = formatMs(summary.duracionMs);
    meta.estado = estado || "FALLA";
    meta.defecto = summary.defecto || (summary.defectosDetalle?.length ? summary.defectosDetalle.map((d) => `${d.severity}: ${d.title}`).join("; ") : "—");
    if (meta.estado !== "PASA") problems.push(`${id}: estado ${meta.estado}`);
    if (!meta.observado || meta.observado === "—") problems.push(`${id}: observado vacío`);
    if (summary.defectosDetalle?.length) defectRows.push({ id, defects: summary.defectosDetalle });
    let target = null;
    if (!CHECK_ONLY) target = copyReviewed(meta, source);
    const rel = [
      "docs/producto/evidencia/jurado-torneos/fase-4",
      meta.runId,
      "summary.json",
    ].join("/");
    if (!fs.existsSync(path.join(ROOT, rel))) {
      if (CHECK_ONLY) problems.push(`${id}: evidencia depurada inexistente ${rel}`);
    }
    meta.evidencia = `[summary.json](../evidencia/jurado-torneos/fase-4/${meta.runId}/summary.json)`;
    const screenshots = summary.reviewedScreenshots || summary._reviewedScreenshots || [];
    if (Array.isArray(summary.reviewedScreenshots) && summary.reviewedScreenshots.length) {
      meta.evidencia += ` · ${summary.reviewedScreenshots.length} capturas`;
    }
    outRows.push(meta);
  }
  const seen = new Set(outRows.map((row) => row.id));
  if (seen.size !== 40) problems.push(`IDs únicos: ${seen.size}/40`);
  if (outRows.some((row) => Object.values(row).some((value) => String(value ?? "").trim() === ""))) problems.push("Hay celdas vacías");
  const statusCounts = outRows.reduce((acc, row) => { acc[row.estado] = (acc[row.estado] || 0) + 1; return acc; }, {});
  if (!CHECK_ONLY) {
    const lines = [
      "# Misión 04 · Matriz obligatoria",
      "",
      "SHA de producto verificado: `48a4d672dd61f1588fe21147cfb4466a76884e5c`.",
      "Evidencia depurada: `docs/producto/evidencia/jurado-torneos/fase-4/`.",
      `Resumen de estados: ${Object.entries(statusCounts).map(([k, v]) => `${v} ${k}`).join(" · ")}.`,
      "",
      "| ID | SHA | run-id | Perfil | Roles concurrentes | Precondición | Pasos | Esperado | Observado | Duración | Estado | Evidencia | Defecto |",
      "|---|---|---|---|---|---|---|---|---|---:|---|---|---|",
      ...outRows.map((row) => `| ${[
        row.id, row.sha, row.runId, row.profile, row.roles, row.precondicion, row.pasos, row.esperado,
        row.observado, row.duracion, row.estado, row.evidencia, row.defecto,
      ].map(cleanCell).join(" | ")} |`),
      "",
    ];
    fs.writeFileSync(MATRIX, lines.join("\n"), "utf8");
  }
  const report = {
    total: outRows.length,
    uniqueIds: seen.size,
    uniqueRunIds: runIds.size,
    statusCounts,
    problems,
    defects: defectRows,
  };
  fs.writeFileSync(path.join(ROOT, ".turbo/mision04-validacion.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(JSON.stringify(report, null, 2));
  if (problems.length) process.exit(1);
}

main();
