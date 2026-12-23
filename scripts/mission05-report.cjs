#!/usr/bin/env node
"use strict";

/**
 * Misión 05 · Consolida y valida la evidencia depurada de las 20 filas.
 * Uso: node scripts/mission05-report.cjs [--check]
 *
 * No modifica producto. Lee las trazas crudas de .turbo, copia la evidencia
 * depurada a docs/producto/evidencia/jurado-torneos/fase-5 y regenera MATRIZ.md.
 */

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const MATRIX = path.join(ROOT, "docs/producto/mision-05/MATRIZ.md");
const REVIEWED = path.join(ROOT, "docs/producto/evidencia/jurado-torneos/fase-5");
const RAW_BASE = path.join(ROOT, ".turbo/jury-tournament");
const G_BASE = path.join(ROOT, ".turbo/m05-g-evidence");
const CHECK_ONLY = process.argv.includes("--check");

const PRODUCT_SHA = "b794c826258943e8420c02a4f6935aa7bdfc1118";
const SCRIPT_SHA = "ee5f4d4baffbf7edbf76dfb5e4eafb38ead69f6f";
const ADAPT_SHA = "adc4d7736c7b469c2809cb3c16b801e47a50cc2a";

const EXPECTED = [
  "A1-D", "A2-D", "B1-D", "B2-D", "C1-D", "C2-D", "C3-D", "C4-D",
  "A1-M", "A2-M", "B1-M", "B2-M", "C1-M", "C2-M", "C3-M", "C4-M",
  "G01", "G02", "G03", "G04",
];

const RUN_IDS = {
  "A1-D": "m05-d-a1-001", "A2-D": "m05-d-a2-001", "B1-D": "m05-d-b1-001", "B2-D": "m05-d-b2-001",
  "C1-D": "m05-d-c1-001", "C2-D": "m05-d-c2-001", "C3-D": "m05-d-c3-001", "C4-D": "m05-d-c4-001",
  "A1-M": "m05-m-a1-001", "A2-M": "m05-m-a2-001", "B1-M": "m05-m-b1-001", "B2-M": "m05-m-b2-001",
  "C1-M": "m05-m-c1-001", "C2-M": "m05-m-c2-001", "C3-M": "m05-m-c3-001", "C4-M": "m05-m-c4-001",
  "G01": "m05-g01-check-001", "G02": "m05-ui-001", "G03": "m05-g3-mobile-001", "G04": "m05-g4-recovery-001",
};

function assertNoSecrets(content, file) {
  if (/postgresql:\/\/freestyle_test:freestyle_test_local|judge=[A-Za-z]+&pass=|adminToken["':=]\s*["'][a-f0-9]{12,}|judgePass["':=]\s*["'][a-f0-9]{12,}/i.test(content)) {
    throw new Error(`Posible secreto en evidencia de texto: ${path.relative(ROOT, file)}`);
  }
  return content;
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

function copyText(src, dst) {
  const content = assertNoSecrets(fs.readFileSync(src, "utf8"), src);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, content, "utf8");
}

function readSource(id, runId) {
  if (id.startsWith("G")) {
    const file = path.join(G_BASE, `${runId}.json`);
    if (!fs.existsSync(file)) return null;
    return { summary: JSON.parse(fs.readFileSync(file, "utf8")), rawDir: null, gFile: file };
  }
  const rawDir = path.join(RAW_BASE, runId);
  const file = path.join(rawDir, "summary.json");
  if (!fs.existsSync(file)) return null;
  return { summary: JSON.parse(fs.readFileSync(file, "utf8")), rawDir, gFile: null };
}

function copyReviewed(id, meta, source) {
  const target = path.join(REVIEWED, meta.runId);
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.join(target, "screenshots"), { recursive: true });
  const { summary, rawDir, gFile } = source;
  const summaryCopy = { ...summary };
  if (Array.isArray(summaryCopy.mobileAudits)) delete summaryCopy.mobileAudits;
  const tmpSummary = path.join(ROOT, ".turbo", `m05-clean-${meta.runId}.json`);
  fs.mkdirSync(path.dirname(tmpSummary), { recursive: true });
  fs.writeFileSync(tmpSummary, JSON.stringify(summaryCopy, null, 2) + "\n", "utf8");
  copyText(tmpSummary, path.join(target, "summary.json"));
  fs.rmSync(tmpSummary, { force: true });
  if (rawDir) {
    for (const name of ["events.jsonl", "results.jsonl"]) {
      const file = path.join(rawDir, name);
      if (fs.existsSync(file)) copyText(file, path.join(target, name));
    }
    const events = fs.existsSync(path.join(rawDir, "events.jsonl"))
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
      if (base.startsWith("fallo-") && summary.estado === "PASA") continue;
      if (copied.has(base)) continue;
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
      const dst = path.join(target, path.basename(rel));
      if (/\.(png|jpe?g|webp)$/i.test(rel)) {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(src, dst);
      } else {
        copyText(src, dst);
      }
    }
  }
  return target;
}

function main() {
  const outRows = [];
  const problems = [];
  const runIds = new Set();
  for (const id of EXPECTED) {
    const runId = RUN_IDS[id];
    if (runIds.has(runId)) problems.push(`run-id duplicado: ${runId}`);
    runIds.add(runId);
    const source = readSource(id, runId);
    const meta = {
      id, runId,
      profile: id.startsWith("G") ? "G" : id.slice(-1),
      shaProducto: PRODUCT_SHA.slice(0, 7),
      shaGuion: SCRIPT_SHA.slice(0, 7),
      roles: "—", precondicion: "—", pasos: "—", esperado: "—", observado: "—",
      duracion: "—", estado: "NO EJECUTADO", evidencia: "—", defecto: "—",
    };
    if (!source) {
      problems.push(`${id}: sin resultado para ${runId}`);
      outRows.push(meta);
      continue;
    }
    const { summary } = source;
    const estado = String(summary.estado || "").toUpperCase();
    if (estado !== "PASA") problems.push(`${id}: estado ${estado || "vacío"}`);
    meta.roles = summary.rolesConcurrentes || meta.roles;
    meta.precondicion = summary.precondicion || meta.precondicion;
    meta.pasos = summary.pasos || meta.pasos;
    meta.esperado = summary.esperado || meta.esperado;
    meta.observado = summary.observado || summary.observadoResumen || "—";
    meta.duracion = formatMs(summary.duracionMs);
    meta.estado = estado || "FALLA";
    meta.defecto = summary.defecto || (summary.defectosDetalle?.length
      ? summary.defectosDetalle.map((d) => `${d.severity}: ${d.title}`).join("; ")
      : "—");
    meta.shaProducto = (summary.productSha || PRODUCT_SHA).slice(0, 7);
    meta.shaGuion = (summary.scriptSha || SCRIPT_SHA).slice(0, 7);
    if (summary.defectosDetalle?.length) {
      problems.push(`${id}: ${summary.defectosDetalle.length} defecto(s) en la evidencia`);
    }
    if (!meta.observado || meta.observado === "—") problems.push(`${id}: observado vacío`);
    if (!CHECK_ONLY) copyReviewed(id, meta, source);
    const rel = `docs/producto/evidencia/jurado-torneos/fase-5/${runId}/summary.json`;
    if (!fs.existsSync(path.join(ROOT, rel))) {
      if (CHECK_ONLY) problems.push(`${id}: evidencia depurada inexistente ${rel}`);
    }
    meta.evidencia = `[summary.json](../evidencia/jurado-torneos/fase-5/${runId}/summary.json)`;
    if (source.rawDir && summary.estado === "PASA") {
      const reviewed = path.join(REVIEWED, runId, "screenshots");
      const shots = fs.existsSync(reviewed) ? fs.readdirSync(reviewed).length : 0;
      if (shots) meta.evidencia += ` · ${shots} capturas`;
    }
    outRows.push(meta);
  }
  const seen = new Set(outRows.map((row) => row.id));
  if (seen.size !== 20) problems.push(`IDs únicos: ${seen.size}/20`);
  if (runIds.size !== 20) problems.push(`run-id únicos: ${runIds.size}/20`);
  if (outRows.some((row) => Object.values(row).some((value) => String(value ?? "").trim() === ""))) problems.push("Hay celdas vacías");
  const statusCounts = outRows.reduce((acc, row) => { acc[row.estado] = (acc[row.estado] || 0) + 1; return acc; }, {});
  if (!CHECK_ONLY) {
    const lines = [
      "# Misión 05 · Matriz obligatoria",
      "",
      `Producto verificado: \`${PRODUCT_SHA}\` (incluye las correcciones de M04 y la documentación \`1b6be732b1367a55b9ea83e915b5e29a7def0f78\`).`,
      `Guion: \`${SCRIPT_SHA}\` (\`scripts/mission05-regresiones.cjs\`, con \`scripts/mission04-harness.cjs\` y los casos C07/C08/C12/R01/R03 de M04 reutilizados para G3/G4); adaptación de expectativas de G2 y consolidación: \`${ADAPT_SHA}\`.`,
      `Ajustes posteriores de evidencia: \`scripts/mission05-regresiones.cjs\` extrae el mensaje de rechazo real en A2 y comprueba que Alba no quede conectada como miembro.`,
      "Evidencia depurada: `docs/producto/evidencia/jurado-torneos/fase-5/`. Trazas crudas solo en `.turbo/`.",
      `Resumen de estados: ${Object.entries(statusCounts).map(([k, v]) => `${v} ${k}`).join(" · ")}.`,
      "",
      "| ID | SHA producto | SHA guion | run-id | Perfil | Roles concurrentes | Precondición | Pasos | Esperado | Observado | Duración | Estado | Evidencia | Defecto |",
      "|---|---|---|---|---|---|---|---|---|---|---:|---|---|---|",
      ...outRows.map((row) => `| ${[
        row.id, row.shaProducto, row.shaGuion, row.runId, row.profile, row.roles, row.precondicion, row.pasos, row.esperado,
        row.observado, row.duracion, row.estado, row.evidencia, row.defecto,
      ].map(cleanCell).join(" | ")} |`),
      "",
    ];
    fs.mkdirSync(path.dirname(MATRIX), { recursive: true });
    fs.writeFileSync(MATRIX, lines.join("\n"), "utf8");
  }
  const report = {
    total: outRows.length,
    uniqueIds: seen.size,
    uniqueRunIds: runIds.size,
    statusCounts,
    problems,
    rows: outRows.map((row) => ({ id: row.id, runId: row.runId, estado: row.estado, duracion: row.duracion })),
  };
  fs.mkdirSync(path.join(ROOT, ".turbo"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, ".turbo/mision05-validacion.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(JSON.stringify(report, null, 2));
  if (problems.length) process.exit(1);
}

main();

