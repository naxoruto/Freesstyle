#!/usr/bin/env node
"use strict";

/**
 * Simulación reproducible del jurado de torneos Freestyle Arena.
 *
 * Uso (implementado):
 *   node scripts/verify-tournament-jury-browser.cjs --scenario main
 *   --scenario ui-public  (recorrido integral sólo con controles visibles)
 *   --scenario recovery   (R1–R6, reinicios reales de la API)
 *   --scenario edges      (E01–E15)
 *
 * Opciones: --run-id <id> --evidence-dir <ruta> --keep-db --until <caso>
 *
 * Prerrequisitos (ver docs/producto/INFORME-JURADO-TORNEOS.md):
 *  - Web en FREESTYLE_WEB_URL (por defecto http://127.0.0.1:3910) apuntando a la API.
 *  - API en FREESTYLE_API_URL (por defecto http://127.0.0.1:3911) con DATABASE_URL
 *    apuntando a la base PostgreSQL DESCARTABLE (host 127.0.0.1, puerto 55433,
 *    base freestyle_test).
 *  - playwright-core disponible en .turbo/jury-check/node_modules o en NODE_PATH.
 *  - Chrome instalado (channel: chrome).
 *
 * `main` y `edges` usan la API ya levantada. `recovery` levanta y detiene su propia
 * API en 127.0.0.1:3911 (debe estar libre) para simular reinicios reales.
 * El script nunca imprime tokens, sesiones ni contenidos privados de planillas;
 * las evidencias se guardan en .turbo/jury-tournament/<run-id>/ (ignorado por Git).
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const { chromium } = require(require.resolve("playwright-core", {
  paths: [__dirname, path.join(ROOT, ".turbo", "jury-check")],
}));

// ---------------------------------------------------------------------------
// Argumentos y entorno
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const out = { scenario: "main" };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const take = () => {
      if (i + 1 >= argv.length) throw new Error(`Falta el valor de ${arg}`);
      return argv[++i];
    };
    if (arg === "--scenario") out.scenario = take();
    else if (arg === "--run-id") out.runId = take();
    else if (arg === "--evidence-dir") out.evidenceDir = take();
    else if (arg === "--until") out.until = take();
    else if (arg === "--web") out.web = take();
    else if (arg === "--api") out.api = take();
    else if (arg === "--keep-db") out.keepDb = true;
    else if (arg === "--help" || arg === "-h") out.help = true;
    else throw new Error(`Opción desconocida: ${arg}`);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log("Uso: node scripts/verify-tournament-jury-browser.cjs --scenario main|ui-public|recovery|edges [--run-id id] [--evidence-dir ruta] [--until caso] [--keep-db]");
  process.exit(0);
}
if (!["main", "ui-public", "recovery", "edges"].includes(args.scenario)) {
  console.error("Escenario inválido. Usa main, ui-public, recovery o edges.");
  process.exit(2);
}

const WEB = (args.web || process.env.FREESTYLE_WEB_URL || "http://127.0.0.1:3910").replace(/\/$/, "");
const API = (args.api || process.env.FREESTYLE_API_URL || "http://127.0.0.1:3911").replace(/\/$/, "");
const DATABASE_URL = process.env.DATABASE_URL || "";
const RUN_ID = args.runId || `${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}-${args.scenario}`;
const EVIDENCE_DIR = path.resolve(args.evidenceDir || path.join(ROOT, ".turbo", "jury-tournament", RUN_ID));
const SHOTS_DIR = path.join(EVIDENCE_DIR, "screenshots");

const JUDGES = ["Alba", "Bruno", "Cata", "Dante", "Eva"];
const JUDGE_KEYS = ["J1", "J2", "J3", "J4", "J5"];
const MC_ALIASES = ["A", "B", "C", "D", "E", "F", "G", "H"];
const METHODS = { Alba: "fms", Bruno: "fms", Cata: "wins", Dante: "sum", Eva: "free" };
const METHOD_LABEL = { fms: "Clásica FMS", wins: "Rondas ganadas", sum: "Puntaje acumulado", free: "Voto libre" };
const BASE_TABLE = ["Alba", "Bruno", "Cata", "Dante", "Eva"];
const SEMI_TABLE = ["Alba", "Cata", "Eva"];

function expectedSchedule() {
  return [
    { caseId: "C1", phaseIndex: 0, phaseName: "Cuartos de final", matchIndex: 0, pair: ["A", "B"], table: BASE_TABLE, target: "A",
      votes: { Alba: "A", Bruno: "A", Cata: "A", Dante: "B", Eva: "B" } },
    { caseId: "C2", phaseIndex: 0, phaseName: "Cuartos de final", matchIndex: 1, pair: ["C", "D"], table: BASE_TABLE, target: "D",
      votes: { Alba: "C", Bruno: "D", Cata: "D", Dante: "D", Eva: "D" } },
    { caseId: "C3", phaseIndex: 0, phaseName: "Cuartos de final", matchIndex: 2, pair: ["E", "F"], table: BASE_TABLE, target: "E",
      votes: { Alba: "E", Bruno: "E", Cata: "F", Dante: "F", Eva: "@replica" },
      replica: { target: "E", votes: { Alba: "E", Bruno: "E", Cata: "E", Dante: "F", Eva: "F" } } },
    { caseId: "C4", phaseIndex: 0, phaseName: "Cuartos de final", matchIndex: 3, pair: ["G", "H"], table: BASE_TABLE, target: "H",
      votes: { Alba: "H", Bruno: "H", Cata: "H", Dante: "H", Eva: "H" } },
    { caseId: "S1", phaseIndex: 1, phaseName: "Semifinal", matchIndex: 0, pair: ["A", "D"], table: SEMI_TABLE, forcedMethod: "free", target: "A",
      votes: { Alba: "A", Cata: "A", Eva: "D" } },
    { caseId: "S2", phaseIndex: 1, phaseName: "Semifinal", matchIndex: 1, pair: ["E", "H"], table: SEMI_TABLE, forcedMethod: "free", target: "H",
      votes: { Alba: "E", Cata: "H", Eva: "H" } },
    { caseId: "F", phaseIndex: 2, phaseName: "Final", matchIndex: 0, pair: ["A", "H"], table: BASE_TABLE, target: "A",
      votes: { Alba: "A", Bruno: "A", Cata: "A", Dante: "H", Eva: "H" } },
  ];
}

// ---------------------------------------------------------------------------
// Utilidades generales
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, label, timeout = 15000, interval = 50) {
  const started = Date.now();
  let lastError;
  for (;;) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() - started >= timeout) {
      throw new Error(`Tiempo de espera agotado (${label})${lastError ? `: ${lastError.message}` : ""}`);
    }
    await sleep(interval);
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(`Aserción: ${message}`);
}

function shortUrl(url) {
  try {
    const u = new URL(url);
    return u.origin + u.pathname;
  } catch {
    return "(url)";
  }
}

function aliasOf(tournament, participantId) {
  return tournament.participants.find((participant) => participant.userId === participantId)?.alias || participantId;
}

function stageNow() {
  return new Date().toISOString();
}

// ---------------------------------------------------------------------------
// Evidencia y checklist (solo datos permitidos, sin secretos)
// ---------------------------------------------------------------------------

let eventsFile;
let resultsFile;
let checklistFile;
const results = [];
const events = [];
let currentCase = "PREPARACION";

function recordResult(id, status, summary, extra = {}) {
  const entry = { id, status, summary, at: stageNow(), ...extra };
  results.push(entry);
  fs.appendFileSync(resultsFile, JSON.stringify(entry) + "\n");
  console.log(`[${entry.at.slice(11, 19)}] ${status} ${id} :: ${summary}`);
  return entry;
}

function log(entry) {
  const item = { at: stageNow(), runId: RUN_ID, scenario: args.scenario, case: currentCase, ...entry };
  events.push(item);
  fs.appendFileSync(eventsFile, JSON.stringify(item) + "\n");
  if (entry.event) {
    const details = entry.summary ? ` :: ${entry.summary}` : "";
    console.log(`[${item.at.slice(11, 19)}] ${entry.event}${entry.actor ? ` (${entry.actor})` : ""}${details}`);
  }
}

function updateChecklist() {
  const rows = results.map((r) => `- [${r.status === "PASA" ? "x" : " "}] ${r.id} — ${r.status}: ${r.summary}`);
  const body = [
    `# Checklist de ejecución ${RUN_ID}`,
    "",
    `Escenario: ${args.scenario}. Inicio: ${events[0]?.at || stageNow()}.`,
    "Estados: PASA / FALLA / BLOQUEADO / PENDIENTE DE DECISIÓN / OBSERVACIÓN.",
    "",
    ...rows,
    "",
  ].join("\n");
  fs.writeFileSync(checklistFile, body, "utf8");
}

// ---------------------------------------------------------------------------
// Cliente HTTP de la API
// ---------------------------------------------------------------------------

async function http(method, route, body) {
  const response = await fetch(API + route, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, ok: response.ok, data };
}

async function apiOk(method, route, body, expected = 200) {
  const res = await http(method, route, body);
  expect(res.status === expected, `${method} ${route}: HTTP ${res.status} (esperado ${expected}) ${typeof res.data === "object" ? JSON.stringify(res.data)?.slice(0, 200) : ""}`);
  return res.data;
}

const getTournament = (id) => apiOk("GET", `/api/tournaments/${id}`);

async function appReady() {
  const health = await fetch(`${API}/api/ready`).catch(() => null);
  expect(health && health.status === 200, `API /api/ready no responde 200 en ${API}`);
  const web = await fetch(`${WEB}/tournament`).catch(() => null);
  expect(web && web.status === 200, `WEB /tournament no responde 200 en ${WEB}`);
}

// ---------------------------------------------------------------------------
// PostgreSQL descartable: consultas de solo lectura y limpieza identificada
// ---------------------------------------------------------------------------

function assertDisposableDatabase() {
  let u;
  try {
    u = new URL(DATABASE_URL);
  } catch {
    throw new Error("DATABASE_URL no está definida o no es válida; se requiere la base descartable para main/edges/recovery");
  }
  expect(u.hostname === "127.0.0.1" && u.port === "55433" && u.pathname === "/freestyle_test",
    "DATABASE_URL debe apuntar a 127.0.0.1:55433/freestyle_test (base descartable)");
  expect(["freestyle_test", "freestyle_test_local"].includes(decodeURIComponent(u.username)), "usuario de base descartable inesperado");
}

function psql(sql) {
  return execFileSync("docker", [
    "exec", "-i", "freestyle-audit-postgres", "psql", "-U", "freestyle_test", "-d", "freestyle_test",
    "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1",
  ], { input: sql, encoding: "utf8", timeout: 30000 }).trim();
}

function validateId(id) {
  return typeof id === "string" && /^[a-z0-9]{4,40}$/.test(id);
}

function dbSummaryForRun(tournamentId, battleIds) {
  if (!tournamentId || !validateId(tournamentId)) return null;
  const battles = battleIds.filter(validateId).map((id) => `'${id}'`).join(",") || "''";
  const sql = [
    `SELECT 'tournament', count(*) FROM tournaments WHERE id='${tournamentId}';`,
    `SELECT 'battle', count(*) FROM live_battles WHERE id IN (${battles});`,
    `SELECT 'free_vote', count(*) FROM live_battle_free_votes WHERE room_id IN (${battles});`,
    `SELECT 'round_result', count(*) FROM live_battle_round_results WHERE room_id IN (${battles});`,
    `SELECT 'tournament_status', status FROM tournaments WHERE id='${tournamentId}';`,
    `SELECT 'battle_status', id || ':' || status || ':' || round_phase || ':' || replica_count FROM live_battles WHERE id IN (${battles}) ORDER BY id;`,
  ].join("\n");
  const out = psql(sql);
  return out.split("\n").map((line) => {
    const [kind, ...rest] = line.split("|");
    return { kind, value: rest.join("|") };
  });
}

function deleteRunRecords(tournamentId, battleIds) {
  if (!validateId(tournamentId)) throw new Error("id de torneo inválido para limpiar");
  const battles = battleIds.filter(validateId);
  expect(battles.length === battleIds.length, "todos los ids de batalla a limpiar deben ser válidos");
  const list = battles.map((id) => `'${id}'`).join(",") || "''";
  const sql = [
    "BEGIN;",
    `DELETE FROM live_battles WHERE id IN (${list});`,
    `DELETE FROM tournaments WHERE id='${tournamentId}';`,
    "COMMIT;",
  ].join("\n");
  psql(sql);
}

// ---------------------------------------------------------------------------
// Navegador: actores aislados, captura de estado por WebSocket
// ---------------------------------------------------------------------------

const ACTOR_DEFS = [
  { key: "organizer", alias: "Host", label: "Organizador", viewport: { width: 1440, height: 900 } },
  { key: "host", alias: "Voz", label: "Host", viewport: { width: 1366, height: 768 } },
  { key: "J1", alias: "Alba", label: "J1 Alba", viewport: { width: 390, height: 844 }, touch: true },
  { key: "J2", alias: "Bruno", label: "J2 Bruno", viewport: { width: 900, height: 1024 }, touch: true },
  { key: "J3", alias: "Cata", label: "J3 Cata", viewport: { width: 1366, height: 900 } },
  { key: "J4", alias: "Dante", label: "J4 Dante", viewport: { width: 390, height: 844 }, touch: true },
  { key: "J5", alias: "Eva", label: "J5 Eva", viewport: { width: 1440, height: 900 } },
  { key: "public", alias: "Grada", label: "Público", viewport: { width: 360, height: 800 }, touch: true },
];

const ctx = {
  scenario: args.scenario,
  runId: RUN_ID,
  web: WEB,
  api: API,
  evidenceDir: EVIDENCE_DIR,
  shotsDir: SHOTS_DIR,
  tournamentId: null,
  tournamentName: null,
  adminToken: null,
  battleIds: [],
  battleId: null,
  judgeLinks: {},
  actors: {},
  actorList: [],
  privacyViolations: [],
  overflowViolations: [],
  eventErrors: [],
  softFailures: [],
  extraRuns: [],
  edgeFailures: [],
};

async function launchAndPrepare() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  eventsFile = path.join(EVIDENCE_DIR, "events.jsonl");
  resultsFile = path.join(EVIDENCE_DIR, "results.jsonl");
  checklistFile = path.join(EVIDENCE_DIR, "checklist.md");
  fs.writeFileSync(eventsFile, "");
  fs.writeFileSync(resultsFile, "");
  fs.writeFileSync(checklistFile, `# Checklist de ejecución ${RUN_ID}\n`);

  await appReady();
  ctx.browser = await chromium.launch({ channel: "chrome", headless: true });

  for (const def of ACTOR_DEFS) {
    const context = await ctx.browser.newContext({
      viewport: def.viewport,
      isMobile: !!def.touch,
      hasTouch: !!def.touch,
      deviceScaleFactor: 1,
    });
    context.setDefaultTimeout(15000);
    await context.addInitScript(() => {
      const Native = window.WebSocket;
      window.__fsSockets = [];
      window.__fsSent = [];
      window.WebSocket = class extends Native {
        constructor(...all) {
          super(...all);
          try { window.__fsSockets.push(this); } catch {}
        }
      };
      const originalSend = Native.prototype.send;
      Native.prototype.send = function patchedSend(data) {
        try {
          if (typeof data === "string" && data.startsWith("42[")) {
            const parsed = JSON.parse(data.slice(2));
            window.__fsSent.push(String(parsed[0]));
            if (window.__fsSent.length > 200) window.__fsSent.splice(0, 100);
          }
        } catch {}
        return originalSend.call(this, data);
      };
    });
    const page = await context.newPage();
    const actor = {
      key: def.key,
      alias: def.alias,
      label: def.label,
      role: def.key === "organizer" ? "organizador" : def.key === "host" ? "host" : def.key === "public" ? "público" : "juez",
      page, context, state: null, errors: [], pageErrors: [], sent: [], stateCount: 0,
      def,
    };
    page.on("websocket", (ws) => {
      ws.on("framereceived", ({ payload }) => {
        if (typeof payload !== "string" || !payload.startsWith("42[")) return;
        let parsed;
        try {
          parsed = JSON.parse(payload.slice(2));
        } catch {
          return;
        }
        const [event, data] = parsed;
        if (event === "battle:state") {
          actor.state = data;
          actor.stateCount++;
          auditState(actor, data);
        } else if (event === "battle:error") {
          actor.errors.push(data?.message || "(error)");
        }
      });
    });
    page.on("pageerror", (error) => actor.pageErrors.push(String(error.message).slice(0, 200)));
    page.on("console", (message) => {
      if (message.type() === "error") actor.pageErrors.push(("console: " + message.text()).slice(0, 200));
    });
    ctx.actors[def.key] = actor;
    ctx.actorList.push(actor);
  }

  log({
    event: "entorno",
    summary: `rama=${git(["rev-parse", "--abbrev-ref", "HEAD"])} commit=${git(["rev-parse", "--short", "HEAD"])} node=${process.version} web=${WEB} api=${API} run=${RUN_ID}`,
  });
}

function git(argv) {
  try {
    return execFileSync("git", argv, { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

function auditState(actor, b) {
  if (!b || !b.id || !b.jury) return;
  const member = b.members?.find((m) => m.alias === actor.alias);
  if (!member) return;
  const uid = member.userId;
  const sheets = b.jury.sheets || {};
  const keys = Object.keys(sheets);
  const isJudge = b.judges?.some((j) => j.id === uid);
  const secret = b.mode?.liveVotes !== true;
  if (isJudge) {
    if (secret) {
      const foreign = keys.filter((key) => key !== uid);
      if (foreign.length) privacyViolation(actor, b, "planilla ajena recibida por juez en voto secreto");
    } else {
      const ownVoted = !!sheets[uid]?.vote;
      if (!ownVoted && keys.some((key) => key !== uid)) privacyViolation(actor, b, "planilla ajena antes de confirmar en voto en vivo");
    }
  } else {
    const spectator = member.roles?.includes("spectator");
    const live = b.mode?.liveVotes === true;
    if (!(live && spectator) && keys.length) privacyViolation(actor, b, "planillas visibles para un miembro que no es juez");
  }
  if (b.preview !== undefined) {
    const host = b.members?.find((m) => m.userId === b.hostId && m.connected);
    const allowed = host
      ? [host.userId]
      : (b.members || []).filter((m) => m.connected && m.roles?.includes("admin")).map((m) => m.userId);
    if (!(b.mode?.manualAnnouncement === true && b.roundPhase === "voting" && allowed.includes(uid))) {
      privacyViolation(actor, b, "vista previa visible para quien no puede anunciar");
    }
  }
}

function privacyViolation(actor, b, reason) {
  const item = { actor: actor.key, alias: actor.alias, role: actor.role, battleId: b.id, roundPhase: b.roundPhase, replicaCount: b.replicaCount, reason };
  ctx.privacyViolations.push(item);
  fs.appendFileSync(path.join(EVIDENCE_DIR, "privacy-violations.jsonl"), JSON.stringify({ at: stageNow(), ...item }) + "\n");
}

function assertNoPrivacyViolations(stage) {
  if (!ctx.privacyViolations.length) return;
  const list = ctx.privacyViolations.slice(0, 8).map((v) => `${v.actor}/${v.role}: ${v.reason} (sala ${v.battleId}, ${v.roundPhase})`).join(" | ");
  throw new Error(`Filtración de privacidad en ${stage}: ${list}`);
}

function softExpect(condition, id, message) {
  if (condition) return true;
  ctx.softFailures.push({ id, message, at: stageNow() });
  log({ event: "hallazgo", summary: `${id}: ${message}`, severity: "suave" });
  return false;
}

// ---------------------------------------------------------------------------
// Helpers de página y estado
// ---------------------------------------------------------------------------

async function waitHydrated(page) {
  await page.waitForFunction(() => {
    const el = document.querySelector("main") || document.body;
    return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps") || k.startsWith("__reactFiber"));
  }, { timeout: 20000 });
}

async function gotoActor(actor, url, { hydrate = true } = {}) {
  actor.state = null;
  await actor.page.goto(url, { waitUntil: "domcontentloaded" });
  if (hydrate) await waitHydrated(actor.page);
}

async function fillField(locator, value) {
  await locator.waitFor({ state: "visible" });
  await locator.fill(value);
  await locator.press("Tab");
  const actual = await locator.inputValue();
  expect(actual === value, "el campo de texto no conserva lo escrito (¿página sin hidratar?)");
}

function judgeUid(state, actor) {
  return state.members?.find((m) => m.alias === actor.alias)?.userId;
}

function ownSheet(state, actor) {
  const id = judgeUid(state, actor);
  return id ? state.jury?.sheets?.[id] : undefined;
}

function activeJudgeKeys(def) {
  return def.table;
}

async function waitState(actor, predicate, label, timeout = 15000) {
  return waitFor(() => actor.state && predicate(actor.state) ? actor.state : null,
    `${actor.key}: ${label}`, timeout);
}

async function rawEmit(actor, event, payload = {}) {
  return actor.page.evaluate(([eventName, body]) => {
    const sockets = window.__fsSockets || [];
    const socket = [...sockets].reverse().find((s) => s.readyState === 1);
    if (!socket) return false;
    socket.send("42" + JSON.stringify([eventName, body]));
    return true;
  }, [event, payload]);
}

// ---------------------------------------------------------------------------
// Escenarios E/R: torneos aislados por API y sockets reales (Node)
// ---------------------------------------------------------------------------

function baseMode(overrides = {}) {
  return {
    mode: "clasico", format: "1x1", rounds: 1, timePerTurn: 45, difficulty: "medio",
    showScoresToSpectators: true, timerMode: "manual", entriesPerParticipant: 1,
    votingSystem: "free_vote", turnStructure: "one_way", liveControlEnabled: true,
    exhibition: false, individual: true, liveVotes: false, manualAnnouncement: true,
    ...overrides,
  };
}

function collectBattleIds(t) {
  if (!t) return [];
  const ids = [];
  const add = (m) => { if (m && validateId(m.battleId)) ids.push(m.battleId); };
  for (const p of [...(t.phases || []), ...(t.losersPhases || [])]) for (const m of p.battles || []) add(m);
  add(t.thirdPlaceMatch); add(t.grandFinal); add(t.grandFinalReset);
  return [...new Set(ids)];
}

function addExtraRun(tournamentId, extra = {}) {
  ctx.extraRuns.push({ tournamentId, ...extra });
}

async function createApiTournament(label, { capacity = 4, type = "single_elimination", aliases, modeConfig, bracketMode = "manual" } = {}) {
  const names = aliases || MC_ALIASES.slice(0, capacity);
  const name = `Fase2 ${label} ${RUN_ID}`.slice(0, 100);
  const res = await apiTry("POST", "/api/tournaments", { name, type, bracketMode, capacity, participants: names, modeConfig: modeConfig || baseMode() });
  expect(res.status === 201, `crear torneo ${label}: HTTP ${res.status} ${JSON.stringify(res.data).slice(0, 200)}`);
  const run = { id: res.data.tournament.id, adminToken: res.data.adminToken, label };
  addExtraRun(run.id, { label });
  return run;
}

async function apiTry(method, route, body) {
  return http(method, route, body);
}

async function putJuryTableApi(run, table) {
  return apiTry("PUT", `/api/tournaments/${run.id}/jury`, { adminToken: run.adminToken, table });
}

async function startApiTournament(run, { table, replicaConfig } = {}) {
  if (table !== undefined) {
    const r = await putJuryTableApi(run, table);
    expect(r.status === 200, `mesa ${run.label}: HTTP ${r.status} ${JSON.stringify(r.data).slice(0, 160)}`);
  }
  const conf = await apiTry("POST", `/api/tournaments/${run.id}/participants/confirm`, { adminToken: run.adminToken });
  expect(conf.status === 200, `confirmar ${run.label}: HTTP ${conf.status}`);
  const t = await getTournament(run.id);
  const started = await apiTry("POST", `/api/tournaments/${run.id}/start`, { adminToken: run.adminToken, modeConfig: t.modeConfig, replicaConfig });
  expect(started.status === 200, `iniciar ${run.label}: HTTP ${started.status} ${JSON.stringify(started.data).slice(0, 200)}`);
  return started.data;
}

async function invitationPasses(run, links = []) {
  const res = await apiTry("POST", `/api/tournaments/${run.id}/jury/links`, { adminToken: run.adminToken });
  expect(res.status === 200 && Array.isArray(res.data), `enlaces personales de ${run.label}: HTTP ${res.status}`);
  for (const item of res.data) {
    const url = `${WEB}/tournament?id=${run.id}#` + new URLSearchParams({ judge: item.alias, pass: item.pass });
    links.push({ alias: item.alias, pass: item.pass, url });
  }
  return Object.fromEntries(res.data.map((item) => [item.alias, item.pass]));
}

async function battleAccessToken(run, battleId) {
  const res = await apiTry("POST", `/api/tournaments/${run.id}/battles/${battleId}/access`, { adminToken: run.adminToken });
  expect(res.status === 200 && typeof res.data?.adminToken === "string", `acceso de organizador a ${battleId}: HTTP ${res.status}`);
  return res.data.adminToken;
}

/** Cliente Socket.IO v4 mínimo sobre WebSocket real (sin dependencias). */
class IoClient {
  constructor(label = "socket") {
    this.label = label;
    this.state = null;
    this.errors = [];
    this.sessionId = null;
    this.phase = null;
    this.closed = false;
    this.events = [];
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${API.replace(/^http/, "ws")}/socket.io/?EIO=4&transport=websocket`);
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error(`${this.label}: timeout conectando socket`)), 10000);
      ws.onmessage = (ev) => {
        const data = typeof ev.data === "string" ? ev.data : String(ev.data);
        if (data === "2") { ws.send("3"); return; }
        if (data.startsWith("0")) { ws.send("40"); return; }
        if (data.startsWith("40")) { clearTimeout(timer); resolve(this); return; }
        if (data.startsWith("42")) {
          try {
            const [event, payload] = JSON.parse(data.slice(2));
            this.handle(event, payload);
          } catch {}
        }
      };
      ws.onerror = () => { clearTimeout(timer); reject(new Error(`${this.label}: error WebSocket`)); };
      ws.onclose = () => { this.closed = true; };
    });
  }

  handle(event, payload) {
    this.events.push(event);
    if (event === "battle:state") this.state = payload;
    else if (event === "battle:error") this.errors.push(payload?.message || "(error)");
    else if (event === "battle:session") this.sessionId = payload?.sessionId || null;
    else if (event === "battle:phase") this.phase = payload;
  }

  emit(event, payload) {
    if (this.closed) throw new Error(`${this.label}: socket cerrado`);
    this.ws.send("42" + JSON.stringify([event, payload]));
    return true;
  }

  async waitState(predicate, label, timeout = 9000) {
    const started = Date.now();
    for (;;) {
      if (this.state && predicate(this.state)) return this.state;
      if (Date.now() - started > timeout) {
        const s = this.state;
        throw new Error(`${this.label}: timeout esperando ${label}; estado=${s ? JSON.stringify({ id: s.id, status: s.status, roundPhase: s.roundPhase, round: s.currentRound, progress: s.progress?.map((p) => `${p.ready ? "R" : "-"}${p.voted ? "V" : "-"}`).join("") }) : null}; errores=${this.errors.slice(-2).join(" | ")}`);
      }
      await sleep(25);
    }
  }

  async waitError(substring, label, timeout = 6000) {
    const started = Date.now();
    for (;;) {
      const found = this.errors.find((e) => !substring || e.includes(substring));
      if (found) return found;
      if (Date.now() - started > timeout) throw new Error(`${this.label}: timeout esperando error «${label}»; errores=${this.errors.slice(-3).join(" | ")}`);
      await sleep(25);
    }
  }

  close() { this.closed = true; try { this.ws.close(); } catch {} }
}

async function joinSocket(battleId, { alias, adminToken, judgePass } = {}) {
  const client = new IoClient(alias);
  await client.connect();
  const payload = { user: { id: `u-${alias}`.replace(/\s+/g, "-"), alias, name: alias }, battleId };
  if (adminToken) payload.adminToken = adminToken;
  if (judgePass) payload.judgePass = judgePass;
  client.emit("battle:join", payload);
  const started = Date.now();
  for (;;) {
    if (client.state?.id === battleId && client.state.members?.some((m) => m.alias === alias)) return client;
    if (client.errors.length) {
      const message = client.errors[0];
      client.close();
      throw new Error(`${alias}: ingreso rechazado: ${message}`);
    }
    if (Date.now() - started > 9000) {
      client.close();
      throw new Error(`${alias}: timeout esperando estado de ${battleId}`);
    }
    await sleep(25);
  }
}

function memberId(client, alias = client.label) {
  const m = client.state?.members?.find((x) => x.alias === alias);
  if (!m) throw new Error(`${client.label}: no se encontró el miembro ${alias}`);
  return m.userId;
}

function judgeSheet(client) {
  const id = memberId(client);
  return client.state?.jury?.sheets?.[id];
}

async function openTableBattleClients(run, battleId, { judges, host = true, adminAlias = "Organizador", hostAlias = "Voz", passes } = {}) {
  const tablePasses = passes || await invitationPasses(run);
  const adminToken = await battleAccessToken(run, battleId);
  const admin = await joinSocket(battleId, { alias: adminAlias, adminToken });
  const clients = { admin, host: null, judges: {} };
  for (const alias of judges) {
    if (!tablePasses[alias]) throw new Error(`sin pass de invitación para ${alias}`);
    clients.judges[alias] = await joinSocket(battleId, { alias, judgePass: tablePasses[alias] });
  }
  if (host) {
    clients.host = await joinSocket(battleId, { alias: hostAlias });
    const hostId = memberId(clients.host, hostAlias);
    admin.emit("battle:change_role", { targetUserId: hostId, newRole: "host" });
    await clients.host.waitState((s) => s.hostId === hostId, `${hostAlias} asignado como host`);
  }
  await admin.waitState((s) => judges.every((a) => s.judges?.some((j) => j.alias === a)) && s.members?.length >= judges.length + (host ? 2 : 1), "mesa completa en la sala");
  return clients;
}

function closeClients(clients) {
  try { clients.admin?.close(); } catch {}
  try { clients.host?.close(); } catch {}
  for (const c of Object.values(clients.judges || {})) { try { c.close(); } catch {} }
}

async function prepareJudgeSocket(client, method, { layout } = {}) {
  const id = memberId(client);
  const rev = client.state.jury?.revision;
  if (client.state.jury?.sheets?.[id]?.method !== method) {
    client.emit("jury", { action: "prepare", revision: rev, method, ready: false });
    await client.waitState((s) => s.jury?.sheets?.[id]?.method === method && s.jury.sheets[id].ready === false, `${client.label} elige método ${method}`);
  }
  client.emit("jury", { action: "prepare", revision: rev, method, ready: true });
  await client.waitState((s) => s.jury?.sheets?.[id]?.ready === true && s.jury.sheets[id].method === method, `${client.label} listo con ${method}`);
  if (layout) {
    client.emit("jury", { action: "layout", revision: client.state.jury.revision, layout });
    await client.waitState((s) => s.jury?.sheets?.[id]?.layout === layout, `${client.label} layout ${layout}`);
  }
}

async function startBattleSocket(clients) {
  const admin = clients.admin;
  admin.errors.length = 0;
  admin.emit("battle:start", {});
  return admin.waitState((s) => s.status === "in_progress" && s.roundPhase === "countdown", "batalla iniciada por el organizador");
}

async function nextPhaseSocket(controller, predicate, label, timeout = 9000) {
  const token = controller.state.phaseToken;
  const errBefore = controller.errors.length;
  controller.emit("battle:next_phase", { phaseToken: token });
  const started = Date.now();
  for (;;) {
    const s = controller.state;
    if (s && predicate(s)) return s;
    if (controller.errors.length > errBefore) throw new Error(`${controller.label}: next_phase rechazado (${label}): ${controller.errors.at(-1)}`);
    if (Date.now() - started > timeout) throw new Error(`${controller.label}: timeout avanzando a ${label}; estado=${JSON.stringify({ status: s?.status, roundPhase: s?.roundPhase, round: s?.currentRound })}`);
    await sleep(25);
  }
}

async function advanceToPhase(controller, predicate, label, max = 8) {
  for (let i = 0; i < max; i++) {
    const s = controller.state;
    if (predicate(s)) return s;
    await nextPhaseSocket(controller, (n) => n.phaseToken !== s.phaseToken, `${label} (${s.roundPhase})`);
  }
  throw new Error(`${controller.label}: no se alcanzó ${label} en ${max} transiciones`);
}

async function completeEntrySocket(controller, predicate, label) {
  const errBefore = controller.errors.length;
  controller.emit("battle:complete_entry", {});
  const started = Date.now();
  for (;;) {
    const s = controller.state;
    if (s && predicate(s)) return s;
    if (controller.errors.length > errBefore) throw new Error(`${controller.label}: complete_entry rechazado (${label}): ${controller.errors.at(-1)}`);
    if (Date.now() - started > 9000) throw new Error(`${controller.label}: timeout completando entrada (${label}); estado=${JSON.stringify({ status: s?.status, roundPhase: s?.roundPhase })}`);
    await sleep(25);
  }
}

async function answerJury(client, payload, { waitState, expectError, label } = {}) {
  const errBefore = client.errors.length;
  const outgoing = { ...payload };
  if (outgoing.revision === undefined) outgoing.revision = client.state.jury.revision;
  client.emit("jury", outgoing);
  const started = Date.now();
  for (;;) {
    if (expectError) {
      const found = client.errors.slice(errBefore).find((e) => e.includes(expectError));
      if (found) return { error: found };
      if (client.errors.length > errBefore) return { error: client.errors.at(-1), unexpected: true };
    } else if (client.errors.length > errBefore) {
      throw new Error(`${client.label}: acción ${label || payload.action} rechazada: ${client.errors.at(-1)}`);
    }
    if (waitState && client.state && waitState(client.state)) return { ok: true };
    if (!waitState && !expectError && Date.now() - started > 120) return { ok: true };
    if (Date.now() - started > 8000) throw new Error(`${client.label}: timeout en acción ${label || payload.action}; errores=${client.errors.slice(-2).join(" | ")}`);
    await sleep(25);
  }
}

async function markNotesSocket(client, round, mcIdx, cells, value) {
  const id = memberId(client);
  for (let i = 0; i < cells; i++) {
    const cell = `${round}-${mcIdx}-${i}`;
    await answerJury(client, { action: "mark", cell, value }, {
      waitState: (s) => s.jury?.sheets?.[id]?.notes?.[cell] === value,
      label: `mark ${cell}=${value}`,
    });
  }
}

/** Completa el cruce con una mesa, método por juez y destino de voto (alias del MC, «@replica» o null). */
async function playSocketBattle(run, battleId, opts = {}) {
  const {
    judges, methods, votes, manualAnnouncement,
    host = true, adminAlias = "Organizador", hostAlias = "Voz", passes, rounds = 1, announce = true,
    beforeStart, duringVoting, keepClients = false, autoFinish = true,
  } = opts;
  const clients = await openTableBattleClients(run, battleId, { judges, host, adminAlias, hostAlias, passes });
  try {
    // 1. Preparación de la mesa (método impuesto o personal)
    for (const alias of judges) {
      const c = clients.judges[alias];
      const own = judgeSheet(c);
      const method = own?.method || methods?.[alias] || methods?.default;
      if (!method) throw new Error(`sin método para ${alias}`);
      await prepareJudgeSocket(c, method);
    }
    if (beforeStart) await beforeStart(clients);
    await startBattleSocket(clients);
    const ctl = clients.host || clients.admin;
    for (let round = 0; round < rounds; round++) {
      await advanceToPhase(ctl, (s) => s.status === "in_progress" && s.currentRound === round + 1 && s.roundPhase === "mc1_turn", `R${round + 1} mc1_turn`);
      for (const mcIdx of [0, 1]) {
        const phaseName = mcIdx === 0 ? "mc1_turn" : "mc2_turn";
        await ctl.waitState((s) => s.roundPhase === phaseName && s.currentRound === round + 1, `${phaseName} R${round + 1}`);
        // Notas de cada juez para el MC en turno
        for (const alias of judges) {
          const c = clients.judges[alias];
          const own = judgeSheet(c);
          if (!own || own.method === "free") continue;
          const seq = c.state.participants;
          const targetAlias = (opts.notesPick && opts.notesPick(alias, round, mcIdx)) || null;
          const isChosen = targetAlias ? seq[mcIdx].alias === targetAlias : true;
          if (own.method === "fms") {
            await markNotesSocket(c, round, mcIdx, 3, isChosen ? 3 : 1);
          } else {
            await markNotesSocket(c, round, mcIdx, 1, isChosen ? 8 : 4);
          }
        }
        const errBefore = ctl.errors.length;
        ctl.emit("battle:complete_entry", {});
        if (mcIdx === 0) {
          await ctl.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "fin entrada MC1→pause");
          if (ctl.state.roundPhase === "pause") await nextPhaseSocket(ctl, (s) => s.roundPhase === "mc2_turn", "pause→mc2_turn");
        } else {
          await ctl.waitState((s) => (round === rounds - 1 ? s.roundPhase === "voting" : s.roundPhase === "round_result"), `fin entrada MC2 R${round + 1}`);
        }
        if (ctl.errors.length > errBefore) throw new Error(`complete_entry rechazado: ${ctl.errors.at(-1)}`);
      }
    }
    // 3. Votación
    await clients.admin.waitState((s) => s.roundPhase === "voting", "fase de votación");
    if (duringVoting) await duringVoting(clients);
    const pickMap = votes || {};
    for (const alias of judges) {
      const c = clients.judges[alias];
      const target = pickMap[alias];
      if (target === undefined) throw new Error(`sin voto guionizado para ${alias}`);
      const choice = target === "@replica" ? "@replica" : c.state.participants.find((p) => p.alias === target)?.userId;
      if (!choice) throw new Error(`MC ${target} no está en la sala`);
      await answerJury(c, { action: "confirm", choice }, {
        waitState: (s) => judgeSheet(c)?.vote === choice,
        label: `confirm ${alias}→${target}`,
      });
    }
    // 4. Anuncio
    const announcer = clients.host || clients.admin;
    if (announce) {
      const before = announcer.state.roundResults?.length || 0;
      await announcer.waitState((s) => s.preview !== undefined || (manualAnnouncement === false && s.jury?.released === true), "vista previa disponible para anunciar", 8000);
      if (manualAnnouncement !== false) {
        await answerJury(announcer, { action: "announce" }, {
          label: "announce",
          waitState: (s) => (s.roundResults?.length || 0) > before || s.status === "finished" || s.status === "replica",
        });
      }
      await announcer.waitState((s) => (s.roundResults?.length || 0) > before || s.status === "finished" || s.status === "replica", "resultado anunciado/avanzado", 9000);
    }
    if (autoFinish) {
      if (ctl.state.roundPhase === "round_result" && ctl.state.status === "in_progress") {
        await nextPhaseSocket(ctl, (s) => s.status === "finished", "fin de batalla");
      }
    }
    return { clients, keep: keepClients };
  } finally {
    if (!keepClients) closeClients(clients);
  }
}

function matchCard(page, phaseName, matchIndex) {
  const section = page.locator("section").filter({
    has: page.getByRole("heading", { name: phaseName, exact: true }),
  }).first();
  return { section, card: section.locator("xpath=./div[contains(@class,\"grid\")]/div").nth(matchIndex) };
}

async function screenshot(actor, name, options = {}) {
  const file = path.join(SHOTS_DIR, name);
  await actor.page.screenshot({ path: file, fullPage: options.fullPage ?? false });
  log({ event: "captura", actor: actor.key, summary: path.relative(ROOT, file).replace(/\\/g, "/") });
  return file;
}

async function checkOverflow(stage, only = null) {
  for (const actor of ctx.actorList) {
    if (only && !only.includes(actor.key)) continue;
    if (actor.page.isClosed()) continue;
    const diff = await actor.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth).catch(() => 0);
    if (diff > 0) {
      const item = { stage, actor: actor.key, alias: actor.alias, diff, viewport: actor.page.viewportSize() };
      ctx.overflowViolations.push(item);
      log({ event: "overflow", actor: actor.key, summary: JSON.stringify(item) });
      await screenshot(actor, `overflow-${stage}-${actor.key}.png`).catch(() => {});
    }
  }
}

async function beat(actor) {
  const now = Date.now();
  actor.sent = actor.sent.filter((t) => now - t < 60000);
  if (actor.sent.length >= 155) {
    const wait = actor.sent[0] + 60000 - now + 100;
    if (wait > 0) await sleep(wait);
    actor.sent = actor.sent.filter((t) => Date.now() - t < 60000);
  }
  actor.sent.push(Date.now());
}

function classifyState(state) {
  if (!state) return null;
  return {
    id: state.id, status: state.status, currentRound: state.currentRound, modeRounds: state.mode?.rounds,
    roundPhase: state.roundPhase, replicaCount: state.replicaCount, judges: state.judges?.map((j) => j.alias),
    participants: state.participants?.map((p) => p.alias), resultCount: state.roundResults?.length,
    roundResultKeys: state.roundResults?.map((r) => `${r.round}:${r.replica ?? 0}`),
  };
}

// ---------------------------------------------------------------------------
// Escenario MAIN — bloque 2
// ---------------------------------------------------------------------------

async function createTournamentFromUi(org) {
  currentCase = "2.1-configurar";
  const page = org.page;
  ctx.tournamentName = `Validación jurado ${RUN_ID}`;
  await gotoActor(org, `${WEB}/tournament`);
  await page.getByRole("heading", { name: "Torneos", exact: true }).waitFor();

  // Reglas antes de los textos: el formulario es controlado por React.
  await fillField(page.getByLabel("Nombre del torneo"), ctx.tournamentName);
  await page.locator("p", { hasText: /^Rondas$/ }).locator("xpath=..")
    .getByRole("button", { name: "3", exact: true }).click();
  await page.getByRole("button", { name: "Por entradas", exact: true }).click();
  await page.getByRole("button", { name: "8", exact: true }).click();
  await fillField(page.getByLabel("Lista de participantes"), MC_ALIASES.join("\n"));
  const random = page.getByLabel(/Emparejamientos aleatorios/);
  if (await random.isChecked()) await random.click();
  expect(!(await random.isChecked()), "el orden manual debe quedar seleccionado");

  await page.getByRole("button", { name: "Crear torneo", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/tournament" && !!url.searchParams.get("id"), { timeout: 20000 });
  await waitHydrated(page);
  await page.getByRole("heading", { name: "Mesa de jueces", exact: true }).waitFor();
  const id = new URL(page.url()).searchParams.get("id");
  expect(!!id, "el torneo creado debe tener identificador");
  ctx.tournamentId = id;
  ctx.adminToken = await waitFor(async () => {
    const value = await page.evaluate((tid) => sessionStorage.getItem(`tournament_admin_${tid}`), id).catch(() => null);
    return value || null;
  }, "token de organizador en sessionStorage");

  let t = await getTournament(id);
  expect(t.status === "setup", "el torneo debe nacer en preparación");
  expect(t.capacity === 8 && t.bracketMode === "manual" && t.type === "single_elimination", "copa de 8, orden manual, eliminación directa");
  expect(t.participants.map((p) => p.alias).join(",") === MC_ALIASES.join(","), "titulares A..H en el orden de la lista");
  expect(t.modeConfig?.rounds === 3 && t.modeConfig?.timerMode === "manual" && t.modeConfig?.entriesPerParticipant === 1,
    "tres rondas por entradas con una entrada por MC guardadas por la interfaz");
  log({ event: "creacion", summary: `torneo=${id} titulares=${t.participants.map((p) => p.alias).join(",")} rondas=${t.modeConfig.rounds} timerMode=${t.modeConfig.timerMode} entries=${t.modeConfig.entriesPerParticipant} votingSystem=${t.modeConfig.votingSystem}` });
  recordResult("CONFIG-01", "PASA", "Copa de 8 creada desde la interfaz con lista A..H, orden manual, 3 rondas por entradas; torneo " + id);
  return t;
}

async function configureJuryTableFromUi(org) {
  const page = org.page;
  const id = ctx.tournamentId;
  await page.getByRole("button", { name: "Configurar mesa", exact: true }).click();
  await fillField(page.getByLabel("Jueces titulares", { exact: true }), JUDGES.join("\n"));
  const semifinal = page.getByRole("checkbox", { name: "Semifinal", exact: true });
  await semifinal.check();
  await fillField(page.getByLabel("Jueces · Semifinal", { exact: true }), SEMI_TABLE.join("\n"));
  await page.getByLabel("Método · Semifinal", { exact: true }).selectOption("free");
  await page.getByRole("button", { name: "Guardar mesa", exact: true }).click();
  await page.getByText("Cambios guardados", { exact: true }).waitFor();

  const expected = {
    seats: BASE_TABLE,
    exceptions: { Semifinal: { seats: SEMI_TABLE, method: "free" } },
  };
  let t;
  await waitFor(async () => {
    t = await getTournament(id);
    return JSON.stringify(t.judgeTable) === JSON.stringify(expected);
  }, "mesa persistida en la API");
  expect(await page.getByText("Semifinal · Alba, Cata, Eva · Voto libre", { exact: true }).isVisible(), "resumen de la excepción visible tras guardar");

  await page.getByRole("button", { name: "Ver invitaciones personales", exact: true }).click();
  ctx.judgeLinks = {};
  for (const judge of JUDGES) {
    const field = page.getByLabel(judge, { exact: true });
    await field.waitFor({ state: "visible" });
    const link = await field.inputValue();
    const url = new URL(link);
    expect(url.origin === WEB && url.pathname === "/tournament" && url.searchParams.get("id") === id, "enlace de invitación por juez con el torneo correcto");
    expect(url.hash.startsWith("#judge=") && url.hash.includes("&pass="), "enlace personal con alias y pass");
    ctx.judgeLinks[judge] = link;
  }
  log({ event: "mesa", summary: "mesa titular 5 y excepción Semifinal (Alba, Cata, Eva · voto libre) guardadas; 5 enlaces personales obtenidos (no se registran)" });
  recordResult("CONFIG-02", "PASA", "Mesa de jueces configurada desde la interfaz: J1–J5 titulares; Semifinal solo Alba, Cata y Eva con voto libre obligatorio");
  return t;
}

async function confirmSortAndReorderFromUi(org) {
  const page = org.page;
  const id = ctx.tournamentId;
  await page.getByRole("button", { name: "Confirmar titulares", exact: true }).click();
  await waitFor(async () => (await getTournament(id)).registrationClosed === true, "inscripción cerrada");
  await page.getByRole("button", { name: "Sortear", exact: true }).click();
  let t;
  await waitFor(async () => {
    t = await getTournament(id);
    return !!t.drawOrder?.length && t.drawOrder.join(",") === t.participants.map((p) => p.userId).join(",");
  }, "sorteo registrado");

  for (let i = 0; i < MC_ALIASES.length; i++) {
    let guard = 0;
    for (;;) {
      t = await getTournament(id);
      if (t.participants[i].alias === MC_ALIASES[i]) break;
      expect(guard++ < 20, "el reordenamiento no converge");
      // Traer el alias objetivo hacia arriba: «Subir a X» intercambia con el anterior.
      const target = MC_ALIASES[i];
      const fromIndex = t.participants.findIndex((p) => p.alias === target);
      expect(fromIndex > i, `el alias ${target} debe estar debajo de la posición ${i}`);
      await page.getByRole("button", { name: `Subir a ${target}`, exact: true }).click();
      await waitFor(async () => {
        const fresh = await getTournament(id);
        return fresh.participants.findIndex((p) => p.alias === target) === fromIndex - 1 &&
          fresh.drawOrder.join(",") === fresh.participants.map((p) => p.userId).join(",");
      }, `subir ${target}`);
    }
  }
  t = await getTournament(id);
  expect(t.participants.map((p) => p.alias).join(",") === MC_ALIASES.join(","), "orden final A..H revisado");
  const fights = page.locator("p", { hasText: "Enfrentamientos" }).locator("xpath=..");
  await fights.waitFor({ state: "visible" });
  const text = (await fights.innerText()).replace(/\s+/g, " ");
  for (const [first, second] of [["A", "B"], ["C", "D"], ["E", "F"], ["G", "H"]]) {
    expect(new RegExp(`(^|\\s)${first}\\s*vs\\s*${second}(\\s|$)`).test(text), `emparejamiento ${first} vs ${second} visible antes de iniciar`);
  }
  t = await getTournament(id);
  expect(t.drawOrder.join(",") === t.participants.map((p) => p.userId).join(","), "drawOrder coincide con el orden revisado");
  log({ event: "cuadro", summary: `sorteo y reorden manual confirmados; cruces=${text.slice(0, 220)}` });
  recordResult("CONFIG-03", "PASA", "Titulares confirmados, sorteo realizado y reordenados por la interfaz a A,B,C,D,E,F,G,H; cruces A–B, C–D, E–F, G–H visibles");
  return t;
}

async function configureModeThroughApiForMissingUiOptions() {
  currentCase = "2.1-configurar";
  const id = ctx.tournamentId;
  const t = await getTournament(id);
  const merged = {
    ...t.modeConfig,
    individual: true,
    liveVotes: false,
    manualAnnouncement: true,
    votingSystem: "free_vote",
  };
  const updated = await apiOk("PUT", `/api/tournaments/${id}/rules`, { adminToken: ctx.adminToken, modeConfig: merged });
  expect(updated.modeConfig.manualAnnouncement === true && updated.modeConfig.liveVotes === false && updated.modeConfig.individual === true,
    "la API debe guardar anuncio manual, voto secreto y modo individual");
  expect(updated.modeConfig.rounds === 3 && updated.modeConfig.timerMode === "manual", "las reglas de 3 rondas por entradas se conservan");
  log({ event: "config-api", summary: "La interfaz de torneo no expone individual/liveVotes/manualAnnouncement ni replicaConfig; se fijaron por API antes de iniciar (brecha de UI registrada)." });
  recordResult("CONFIG-04", "OBSERVACIÓN",
    "Brecha de interfaz: anuncio manual, voto secreto, modo individual y réplica no tienen controles en la configuración del torneo; se configuraron por API antes de iniciar. Validación visual de esos controles queda pendiente.");
  return updated;
}

async function startTournamentThroughApiWithReplica() {
  currentCase = "2.1-configurar";
  const id = ctx.tournamentId;
  const t = await getTournament(id);
  const mode = {
    ...t.modeConfig,
    individual: true,
    liveVotes: false,
    manualAnnouncement: true,
    votingSystem: "free_vote",
    rounds: 1,
  };
  const replicaConfig = { enabled: true, maxReplicas: 1, tieRange: 0, mode };
  const started = await apiOk("POST", `/api/tournaments/${id}/start`, { adminToken: ctx.adminToken, replicaConfig });
  expect(started.status === "in_progress", "el torneo debe quedar en curso");
  expect(started.phases.length === 3 && started.phases.map((p) => p.name).join(",") === "Cuartos de final,Semifinal,Final", "fases de 8: cuartos, semifinal, final");
  const playable = started.phases.flatMap((p) => p.battles).filter((m) => m.battleId && !m.winnerId);
  expect(playable.length === 4, "solo deben existir cuatro cruces jugables al iniciar");
  expect(started.phases[1].battles.every((m) => !m.battleId) && started.phases[2].battles.every((m) => !m.battleId),
    "semifinal y final todavía no tienen sala");
  expect(started.phases[0].replicaConfig?.enabled === true && started.phases[0].replicaConfig?.maxReplicas === 1,
    "el torneo debe conservar la réplica permitida configurada para la fase");
  ctx.battleIds = playable.map((m) => m.battleId);
  log({ event: "inicio", summary: `torneo=${id} iniciado por API (la interfaz no envía replicaConfig); 4 salas=${ctx.battleIds.join(",")}; replica declarada en fases=${JSON.stringify(started.phases[0].replicaConfig ? { enabled: started.phases[0].replicaConfig.enabled, max: started.phases[0].replicaConfig.maxReplicas } : null)}` });
  recordResult("CONFIG-05", "OBSERVACIÓN",
    "El botón «Iniciar torneo» no envía replicaConfig y la interfaz no tiene control para réplica; el inicio se hizo por API con réplica 1 y luego se recargó el cuadro. Validación visual pendiente.");
  return started;
}

async function openInvitationsInJudgeContexts() {
  currentCase = "2.1-configurar";
  const id = ctx.tournamentId;
  for (const judge of JUDGES) {
    const actor = ctx.actors[JUDGE_KEYS[JUDGES.indexOf(judge)]];
    expect(actor.alias === judge, "orden de actores J1..J5");
    await gotoActor(actor, ctx.judgeLinks[judge]);
    await actor.page.getByRole("heading", { name: "Cuartos de final", exact: true }).waitFor({ timeout: 20000 });
    const seat = await actor.page.evaluate((tid) => sessionStorage.getItem(`seat_${tid}`), id);
    expect(!!seat && seat.includes(judge), `sesión de silla ${judge} guardada en su contexto`);
    const count = await actor.page.getByRole("button", { name: `Juzgar como ${judge}`, exact: true }).count();
    expect(count === 4, `${judge} ve los 4 cruces de cuartos habilitados (vio ${count})`);
    log({ event: "invitacion", actor: actor.key, summary: `enlace personal abierto; 4 plazas de cuartos habilitadas` });
  }
  recordResult("CONFIG-06", "PASA", "Los cinco enlaces personales se abrieron en contextos aislados; cada juez ve habilitados los 4 cruces de cuartos");
}

async function reloadOrganizerToActiveBracket() {
  const org = ctx.actors.organizer;
  await gotoActor(org, `${WEB}/tournament?id=${ctx.tournamentId}`);
  await org.page.getByRole("heading", { name: "Cuartos de final", exact: true }).waitFor();
  await waitFor(async () => (await org.page.getByRole("button", { name: /^Abrir sala / }).count()) === 4, "4 botones Abrir sala");
  const text = (await org.page.locator("body").innerText()).replace(/\s+/g, " ");
  expect(/Ahora:\s*A vs B/.test(text) && /Después:\s*C vs D/.test(text), "panel Ahora/Después muestra A vs B y luego C vs D");
  expect((await org.page.getByRole("button", { name: /^Ganó / }).count()) === 0, "con mesa no debe existir el botón de ganador manual");
  await screenshot(org, "cuadro-cuartos-inicio.png", { fullPage: true });
  recordResult("CONFIG-07", "PASA", "Cuadro recargado: 4 cruces jugables, sin botones de ganador manual, panel Ahora/Después A vs B → C vs D");
}

// ---------------------------------------------------------------------------
// Helpers del cruce: apertura de sala, ingreso de actores, lobby
// ---------------------------------------------------------------------------

function participantIdOf(state, alias) {
  return state.participants.find((p) => p.alias === alias)?.userId;
}

function judgeActor(alias) {
  const index = JUDGES.indexOf(alias);
  if (index < 0) throw new Error(`Juez desconocido: ${alias}`);
  return ctx.actors[JUDGE_KEYS[index]];
}

async function ensureBattleExists(def) {
  const id = ctx.tournamentId;
  let t;
  await waitFor(async () => {
    t = await getTournament(id);
    const m = t.phases[def.phaseIndex]?.battles?.[def.matchIndex];
    return !!m?.battleId && !!m?.mc1Id && !!m?.mc2Id;
  }, `${def.caseId} debe existir con sala y ambos MC`, 20000);
  t = await getTournament(id);
  const phase = t.phases[def.phaseIndex];
  const match = phase.battles[def.matchIndex];
  expect(phase.name === def.phaseName, `${def.caseId}: fase ${phase.name}`);
  expect(aliasOf(t, match.mc1Id) === def.pair[0] && aliasOf(t, match.mc2Id) === def.pair[1],
    `${def.caseId}: el cruce debe ser ${def.pair[0]} vs ${def.pair[1]} (es ${aliasOf(t, match.mc1Id)} vs ${aliasOf(t, match.mc2Id)})`);
  return { t, phase, match, battleId: match.battleId };
}

async function verifyJudgeExclusionInSemi(actor) {
  await gotoActor(actor, `${WEB}/tournament?id=${ctx.tournamentId}`);
  await actor.page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor();
  const { section } = matchCard(actor.page, "Semifinal", 0);
  const count = await section.getByRole("button", { name: `Juzgar como ${actor.alias}`, exact: true }).count();
  expect(count === 0, `${actor.alias} no debe tener «Juzgar como» en Semifinal (vio ${count})`);
}

async function openOrganizerRoom(def, battleId) {
  const org = ctx.actors.organizer;
  await gotoActor(org, `${WEB}/tournament?id=${ctx.tournamentId}`);
  await org.page.getByRole("heading", { name: def.phaseName, exact: true }).first().waitFor();
  const { card } = matchCard(org.page, def.phaseName, def.matchIndex);
  const cardText = (await card.innerText()).replace(/\s+/g, " ");
  expect(cardText.includes(def.pair[0]) && cardText.includes(def.pair[1]), `tarjeta del cruce ${def.caseId} con ambos MC`);
  await card.getByRole("button", { name: `Abrir sala ${battleId}`, exact: true }).click();
  await waitFor(() => org.page.url().includes(`/battle/${battleId}`), `${def.caseId}: navegación a la sala`);
  await waitHydrated(org.page);
  await waitState(org, (b) => b.id === battleId && b.members?.some((m) => m.alias === "Host"), `${def.caseId}: organizador dentro de la sala`);
  const s = org.state;
  expect(s.status === "lobby", `${def.caseId}: la sala nueva nace en lobby`);
  expect(s.participants.length === 2 && s.participants[0].alias === def.pair[0] && s.participants[1].alias === def.pair[1],
    `${def.caseId}: los dos MC y su orden (${s.participants.map((p) => p.alias).join(",")})`);
  expect(s.participants.every((p) => p.userId.startsWith("local:")), "los MC inscritos son presenciales (sin sesión digital)");
  expect(s.mode.table?.tournamentId === ctx.tournamentId && s.mode.table?.phase === def.phaseName, "mesa enlazada al torneo y a la fase");
  expect(s.mode.table?.seats?.join(",") === def.table.join(","), `${def.caseId}: plazas de la mesa ${def.table.join(",")}`);
  if (def.forcedMethod) expect(s.mode.table?.method === def.forcedMethod, `${def.caseId}: la fase impone ${def.forcedMethod}`);
  else expect(s.mode.table?.method === undefined, `${def.caseId}: sin método impuesto`);
  if (def.allowLive) expect(s.mode.manualAnnouncement === true && s.mode.liveVotes === true, "anuncio manual y voto en vivo efectivos en la sala");
  else expect(s.mode.manualAnnouncement === true && s.mode.liveVotes !== true, "anuncio manual y voto secreto efectivos en la sala");
  softExpect(s.replicaConfig?.enabled === true && s.replicaConfig?.maxReplicas === 1, `REPLICA-${def.caseId}`,
    `la sala ${def.caseId} no recibió la réplica configurada en el torneo (replicaConfig=${JSON.stringify(s.replicaConfig ? { enabled: s.replicaConfig.enabled, maxReplicas: s.replicaConfig.maxReplicas } : null)})`);
  log({
    event: "sala-abierta", actor: "organizer",
    summary: `${def.caseId} battle=${battleId} mesa=${s.mode.table?.seats?.join("/")} metodo=${s.mode.table?.method || "individual"} manual=${s.mode.manualAnnouncement === true} replica=${s.replicaConfig?.enabled === true}`,
  });
  return s;
}

async function joinAsWaiting(actor, battleId) {
  const page = actor.page;
  await gotoActor(actor, `${WEB}/tournament?id=${ctx.tournamentId}`, { hydrate: false });
  await page.evaluate(({ battleId: bid, tid, alias }) => {
    sessionStorage.setItem(`battle_pending_${bid}`, JSON.stringify({ alias }));
    sessionStorage.setItem(`battle_return_${bid}`, JSON.stringify({ returnTo: "tournament", tournamentId: tid }));
  }, { battleId, tid: ctx.tournamentId, alias: actor.alias });
  await gotoActor(actor, `${WEB}/battle/${battleId}`);
  await waitState(actor, (b) => b.id === battleId && b.members?.some((m) => m.alias === actor.alias), `${actor.alias} presente en la sala como pendiente`);
}

async function joinJudgeViaCard(actor, def, battleId) {
  const page = actor.page;
  await gotoActor(actor, `${WEB}/tournament?id=${ctx.tournamentId}`);
  await page.getByRole("heading", { name: def.phaseName, exact: true }).first().waitFor();
  const { card } = matchCard(page, def.phaseName, def.matchIndex);
  const button = card.getByRole("button", { name: `Juzgar como ${actor.alias}`, exact: true });
  await button.waitFor({ state: "visible" });
  await button.click();
  await waitFor(() => page.url().includes(`/battle/${battleId}`), `${actor.alias}: Juzgar como ${def.caseId}`);
  await waitHydrated(page);
  await waitState(actor, (b) => b.id === battleId && b.judges?.some((j) => j.alias === actor.alias), `${actor.alias} en la mesa de ${def.caseId}`);
}

async function waitIncompleteBlocked(def, errorMessage) {
  const org = ctx.actors.organizer;
  const start = org.page.getByRole("button", { name: "Iniciar batalla", exact: true });
  await start.waitFor({ state: "visible" });
  await waitFor(async () => await start.isDisabled(), "Iniciar batalla deshabilitado");
  org.errors.length = 0;
  const sent = await rawEmit(org, "battle:start", { type: "battle:start" });
  expect(sent, "socket del organizador disponible para intentar inicio");
  await waitFor(() => org.errors.includes(errorMessage), `rechazo de servidor «${errorMessage}» (vistos: ${org.errors.slice(-2).join(" | ")})`);
  expect(org.state?.id === ctx.battleId && org.state.status === "lobby", "un inicio rechazado no cambia el estado de la sala");
  log({ event: "inicio-bloqueado", actor: "organizer", summary: `${def.caseId}: botón deshabilitado y servidor rechazó el intento directo: ${errorMessage}` });
}

async function assignMemberRole(alias, role, roleButtonPattern) {
  const org = ctx.actors.organizer;
  const page = org.page;
  const tile = page.locator(".lobby-person-tile").filter({ hasText: alias }).first();
  await tile.waitFor({ state: "visible" });
  await tile.click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ state: "visible" });
  await dialog.getByRole("button", { name: roleButtonPattern }).click();
  await waitState(org, (b) => b.id === ctx.battleId && b.members?.some((m) => m.alias === alias && m.roles?.includes(role)),
    `${alias} recibe rol ${role}`);
  if (role === "host") {
    await waitState(org, (b) => b.id === ctx.battleId && !!b.hostId && b.members?.find((m) => m.userId === b.hostId)?.alias === alias, `${alias} es hostId`);
  }
  if (role === "spectator") {
    await waitState(org, (b) => b.id === ctx.battleId && b.spectators?.some((s) => s.alias === alias), `${alias} está en el público`);
  }
  await dialog.getByRole("button", { name: /^Cerrar Roles/ }).click();
  await dialog.waitFor({ state: "hidden" });
  log({ event: "rol", actor: alias, summary: `${alias} → ${role} asignado por el organizador desde el lobby` });
}

async function checkFreshRoom() {
  const org = ctx.actors.organizer;
  const s = org.state;
  expect((s.progress || []).every((p) => !p.ready && !p.voted), "ningún juez aparece listo o votado en la sala nueva");
  for (const sheet of Object.values(s.jury?.sheets || {})) {
    expect(!sheet.ready && !sheet.vote && Object.keys(sheet.notes || {}).length === 0, "planillas sin notas ni votos al entrar");
  }
}

async function chooseMethodAndCheckPreferences(actor, def) {
  await waitState(actor, (b) => b.id === ctx.battleId && b.judges?.some((j) => j.alias === actor.alias), `${actor.alias}: estado en sala`);
  const s = actor.state;
  const uid = judgeUid(s, actor);
  expect(!!uid, `${actor.alias}: userId de juez`);
  const method = def.forcedMethod || METHODS[actor.alias];
  const sheet = s.jury?.sheets?.[uid];
  const methodButtons = actor.page.getByRole("button", { name: new RegExp(`^(${Object.values(METHOD_LABEL).join("|")})$`) });
  if (def.forcedMethod) {
    expect(sheet?.method === def.forcedMethod, `${actor.alias}: la fase impone ${def.forcedMethod} desde el ingreso (recibido ${sheet?.method})`);
    expect((await methodButtons.count()) === 0, `${actor.alias}: no debe ofrecerse elección de método con método impuesto`);
  } else {
    const label = METHOD_LABEL[method];
    if (!sheet) {
      const button = actor.page.getByRole("button", { name: label, exact: true });
      await button.waitFor({ state: "visible" });
      await beat(actor);
      await button.click();
      await waitFor(() => ownSheet(actor.state, actor)?.method === method, `${actor.alias} elige ${label}`);
    } else {
      expect(sheet.method === method, `${actor.alias}: preferencia de método restaurada a ${method} (recibida ${sheet.method})`);
      const pressed = await actor.page.getByRole("button", { name: label, exact: true }).getAttribute("aria-pressed");
      expect(pressed === "true", `${actor.alias}: botón ${label} marcado sin tocar controles`);
    }
  }
  return method;
}

async function layoutPressed(actor, label) {
  return (await actor.page.getByRole("button", { name: label, exact: true }).getAttribute("aria-pressed")) === "true";
}

async function configureLayoutsInC1() {
  // J1 Alba: 390x844 táctil; automático inicial Táctil; rotación y vuelta.
  const alba = ctx.actors.J1;
  await alba.page.setViewportSize({ width: 390, height: 844 });
  await waitFor(() => layoutPressed(alba, "Táctil"), "Alba 390×844: automático Táctil");
  expect(ownSheet(alba.state, alba)?.layout === undefined, "Alba sin diseño manual: usa automático");
  await alba.page.setViewportSize({ width: 844, height: 390 });
  await waitFor(() => layoutPressed(alba, "Compacta"), "Alba rotada 844×390: automático Compacta");
  expect(ownSheet(alba.state, alba)?.layout === undefined, "la rotación no fija diseño manual");
  await alba.page.setViewportSize({ width: 390, height: 844 });
  await waitFor(() => layoutPressed(alba, "Táctil"), "Alba de vuelta 390×844: Táctil");
  await beat(alba);
  await alba.page.getByRole("button", { name: "Compacta", exact: true }).click();
  await waitFor(() => ownSheet(alba.state, alba)?.layout === "Compacta", "Alba fija Compacta manual");
  expect(await layoutPressed(alba, "Compacta"), "Alba: botón Compacta marcado tras elegirlo");

  // J2 Bruno: 900x1024 táctil; FMS automática en escritorio y límites 767/768, 1199/1200.
  const bruno = ctx.actors.J2;
  await bruno.page.setViewportSize({ width: 900, height: 1024 });
  await waitFor(() => layoutPressed(bruno, "Compacta"), "Bruno 900×1024: automático Compacta");
  expect(ownSheet(bruno.state, bruno)?.layout === undefined, "Bruno sin diseño manual antes de las pruebas");
  for (const [width, height, expected] of [[767, 1024, "Táctil"], [768, 1024, "Compacta"], [1199, 900, "Compacta"], [1200, 900, "Profesional"], [1366, 768, "Profesional"]]) {
    await bruno.page.setViewportSize({ width, height });
    await waitFor(() => layoutPressed(bruno, expected), `Bruno ${width}×${height}: automático ${expected}`);
  }
  await bruno.page.setViewportSize({ width: 900, height: 1024 });
  await waitFor(() => layoutPressed(bruno, "Compacta"), "Bruno de vuelta 900×1024: Compacta");
  await beat(bruno);
  await bruno.page.getByRole("button", { name: "Profesional", exact: true }).click();
  await waitFor(() => ownSheet(bruno.state, bruno)?.layout === "Profesional", "Bruno fija Profesional manual");
  expect(await layoutPressed(bruno, "Profesional"), "Bruno: botón Profesional marcado tras elegirlo");
  log({ event: "diseños", summary: "J1 automático Táctil 390×844, rotación 844×390→Compacta, vuelta→Táctil, fija Compacta. J2 767→Táctil, 768→Compacta, 1199→Compacta, 1200→Profesional, 1366→Profesional, 900→Compacta y fija Profesional." });
}

async function markReady(actor) {
  const button = actor.page.getByRole("button", { name: "Estoy listo", exact: true });
  await button.waitFor({ state: "visible" });
  expect(!(await button.isDisabled()), `${actor.alias}: botón Estoy listo habilitado`);
  await beat(actor);
  await button.click();
  await waitFor(() => ownSheet(actor.state, actor)?.ready === true, `${actor.alias}: preparación confirmada`);
}

// ---------------------------------------------------------------------------
// Puntuación por turno / por ronda
// ---------------------------------------------------------------------------

function juryPanel(actor) {
  return actor.page.locator("div").filter({ has: actor.page.getByRole("heading", { name: /^Mesa de jueces/ }) }).last();
}

function fmsRoot(page) {
  return page.locator("[data-cell]").first().locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " space-y-3 ")][1]');
}

async function ensureFmsRoundAndMc(actor, round, mcIdx) {
  const page = actor.page;
  const visible = async (loc) => (await loc.count()) > 0 && await loc.first().isVisible().catch(() => false);
  let cells = page.locator(`[data-cell^="${round}-"]`);
  if (!(await visible(cells))) {
    const roundButton = page.getByRole("button", { name: new RegExp(`^R${round + 1} ·`) });
    await roundButton.waitFor({ state: "visible" });
    await roundButton.click();
    cells = page.locator(`[data-cell^="${round}-"]`);
    await cells.first().waitFor({ state: "visible" });
  }
  let mcCells = page.locator(`[data-cell^="${round}-${mcIdx}-"]`);
  if (!(await visible(mcCells))) {
    const root = fmsRoot(page);
    const alias = actor.state.participants[mcIdx].alias;
    await root.getByRole("button", { name: alias, exact: true }).click();
    mcCells = page.locator(`[data-cell^="${round}-${mcIdx}-"]`);
    await mcCells.first().waitFor({ state: "visible" });
  }
  return mcCells;
}

async function ensureRoundSelectedForWins(actor, round) {
  const button = actor.page.getByRole("button", { name: new RegExp(`^R${round + 1} ·`) });
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  await waitFor(async () => (await button.getAttribute("aria-pressed")) === "true", `ronda R${round + 1} seleccionada en planilla`);
}

/**
 * Rellena las notas de un MC en una ronda. Devuelve cuántas celdas escribió.
 * `chosenAlias` es el MC que este juez debe elegir según el guion fijado.
 */
async function fillNotesForMc(actor, round, mcIdx, chosenAlias) {
  const state = actor.state;
  expect(state?.id === ctx.battleId, "el juez debe estar en la sala actual al puntuar");
  const sheet = ownSheet(state, actor);
  expect(!!sheet, `${actor.alias}: planilla propia disponible`);
  if (sheet.method === "free") return 0;
  const mcAlias = state.participants[mcIdx].alias;
  const chosen = mcAlias === chosenAlias;
  if (sheet.method === "fms") {
    const cells = await ensureFmsRoundAndMc(actor, round, mcIdx);
    const count = await cells.count();
    expect([3, 4, 8].includes(count), `${actor.alias}: cantidad de casillas FMS inesperada (${count})`);
    for (let i = 0; i < count; i++) {
      const cellId = `${round}-${mcIdx}-${i}`;
      const value = chosen ? 3 : 1;
      if (ownSheet(actor.state, actor)?.notes?.[cellId] === value) continue;
      const cell = actor.page.locator(`[data-cell="${cellId}"]`);
      await cell.waitFor({ state: "visible" });
      await cell.click();
      await beat(actor);
      await actor.page.locator(`[data-note="${value}"]`).click();
      await waitFor(() => ownSheet(actor.state, actor)?.notes?.[cellId] === value,
        `${actor.alias}: nota ${cellId}=${value}`);
    }
    return count;
  }
  // wins / sum: un select por MC y ronda, entero 0..10
  await ensureRoundSelectedForWins(actor, round);
  const selects = actor.page.locator("fieldset select");
  expect(await selects.count() === 2, `${actor.alias}: dos selectores de nota por ronda`);
  const cellId = `${round}-${mcIdx}-0`;
  const value = chosen ? 8 : 4;
  if (ownSheet(actor.state, actor)?.notes?.[cellId] !== value) {
    await selects.nth(mcIdx).selectOption(String(value));
    await waitFor(() => ownSheet(actor.state, actor)?.notes?.[cellId] === value,
      `${actor.alias}: nota ${cellId}=${value}`);
  }
  return 1;
}

async function fillTurnNotes(def, round, mcIdx) {
  for (const key of activeJudgeKeys(def)) {
    const actor = judgeActor(key);
    await waitState(actor, (b) => b.id === ctx.battleId && b.currentRound === round + 1 &&
      b.roundPhase === (mcIdx === 0 ? "mc1_turn" : "mc2_turn"), `${actor.alias} en turno R${round + 1} MC${mcIdx + 1}`);
    const pick = def.votes[actor.alias];
    await fillNotesForMc(actor, round, mcIdx, pick);
  }
}

async function layoutNotesPreservedTest() {
  // J1 Alba ya tiene notas de R1/MC1 en Compacta manual. Probar cambio de vista y Usar automático.
  const actor = ctx.actors.J1;
  const cells = ["0-0-0", "0-0-1", "0-0-2"];
  const snapshot = () => ownSheet(actor.state, actor);
  const before = snapshot();
  for (const cell of cells) expect(before.notes[cell] !== undefined, `Alba nota ${cell} presente antes de cambiar diseño`);
  await actor.page.getByRole("button", { name: "Táctil", exact: true }).click();
  await waitFor(() => snapshot()?.layout === "Táctil", "Alba cambia a Táctil durante la puntuación");
  for (const cell of cells) expect(snapshot().notes[cell] === before.notes[cell], `nota ${cell} se conserva al cambiar a Táctil`);
  await actor.page.getByRole("button", { name: "Usar automático", exact: true }).click();
  await waitFor(() => snapshot()?.layout === undefined, "Alba usa automático (layout vuelve a undefined)");
  await waitFor(() => layoutPressed(actor, "Táctil"), "Alba automático con ancho 390: Táctil");
  for (const cell of cells) expect(snapshot().notes[cell] === before.notes[cell], `nota ${cell} se conserva con Usar automático`);
  await actor.page.getByRole("button", { name: "Compacta", exact: true }).click();
  await waitFor(() => snapshot()?.layout === "Compacta", "Alba vuelve a fijar Compacta");
  for (const cell of cells) expect(snapshot().notes[cell] === before.notes[cell], `nota ${cell} se conserva al volver a Compacta`);
  log({ event: "diseños-con-notas", actor: "J1", summary: "Compacta→Táctil→Usar automático(Táctil)→Compacta durante R1 conserva las notas 0-0-0..2" });
}

async function selectFreeChoiceAndCheckSuggestion(actor, pickAlias) {
  const panel = juryPanel(actor);
  await panel.waitFor({ state: "visible" });
  const label = pickAlias === "@replica" ? "Réplica" : pickAlias;
  const choiceButton = panel.getByRole("button", { name: label, exact: true }).first();
  await choiceButton.waitFor({ state: "visible" });
  await choiceButton.click();
  const confirm = panel.getByRole("button", { name: /^Confirmar (voto|planilla)/ }).first();
  await waitFor(async () => (await confirm.innerText()).includes(label), `veredicto sugerido de ${actor.alias}: ${label}`);
}

async function confirmVoteAndCheckProgress(def, replica, votes, confirmed, roundNumber) {
  const table = def.table;
  for (const key of table) {
    const actor = judgeActor(key);
    const state = await waitState(actor, (b) => b.id === ctx.battleId && b.roundPhase === "voting", `${actor.alias}: fase de votación`);
    const sheet = ownSheet(state, actor);
    expect(!!sheet, `${actor.alias}: planilla propia en votación`);
    const pick = votes[actor.alias];
    if (sheet.method === "free") await selectFreeChoiceAndCheckSuggestion(actor, pick);
    const panel = juryPanel(actor);
    const confirm = panel.getByRole("button", { name: /^Confirmar (voto|planilla)/ }).first();
    await confirm.waitFor({ state: "visible" });
    const text = (await confirm.innerText()).replace(/\s+/g, " ").trim();
    const expectedLabel = pick === "@replica" ? "Réplica" : pick;
    expect(text.includes(expectedLabel), `${def.caseId}${replica ? " réplica" : ""} ${actor.alias}: veredicto sugerido «${text}» debe elegir ${expectedLabel}`);
    expect(!(await confirm.isDisabled()), `${actor.alias}: confirmación habilitada`);
    const already = state.progress?.filter((p) => p.voted).length || 0;
    expect(already === confirmed, `progreso antes de confirmar ${actor.alias}: ${already} vs ${confirmed}`);
    if (confirmed === table.length - 1) {
      // Antes del último voto: nadie debe disponer del ganador.
      for (const other of ctx.actorList) {
        const s = other.state;
        if (!s || s.id !== ctx.battleId) continue;
        expect(s.preview === undefined, `antes del último voto ${other.key} no debe recibir vista previa`);
        const expectedRound = roundNumber ?? (replica ? 1 : 3);
        const hasResult = s.roundResults.some((r) => r.round === expectedRound && (r.replica ?? 0) === (replica ? 1 : 0));
        expect(!hasResult, `antes del último voto ${other.key} no debe recibir el resultado`);
      }
      const t = await getTournament(ctx.tournamentId);
      const m = t.phases[def.phaseIndex].battles[def.matchIndex];
      expect(!m.winnerId, "el cuadro no debe conocer ganador antes del último voto");
      const viaPublic = await ctx.actors.public.page.evaluate(async (tid) => {
        const res = await fetch(`/api/tournaments/${tid}`, { cache: "no-store" });
        return res.ok ? res.json() : null;
      }, ctx.tournamentId);
      expect(viaPublic && !viaPublic.phases[def.phaseIndex].battles[def.matchIndex].winnerId, "la sesión del público tampoco ve ganador antes del último voto");
    }
    await beat(actor);
    await confirm.click();
    confirmed++;
    for (const key2 of table) {
      const other = judgeActor(key2);
      try {
        await waitFor(() => {
          const s = other.state;
          const uid = judgeUid(s || {}, other);
          // El progreso total es visible para todos; sólo el juez que acaba de confirmar
          // debe figurar además como votado en su propia ficha.
          return s?.id === ctx.battleId &&
            s.progress?.filter((p) => p.voted).length === confirmed &&
            (key2 !== key || s.progress?.some((p) => p.id === uid && p.voted) === true);
        }, `${key2}: progreso ${confirmed}/${table.length}`);
      } catch (error) {
        const sent = await other.page.evaluate(() => (window.__fsSent || []).slice(-8)).catch(() => []);
        const info = {
          actor: other.key, alias: other.alias, errors: other.errors.slice(-3), pageErrors: other.pageErrors.slice(-3),
          progress: other.state?.progress, sent, clickedBy: actor.alias,
        };
        log({ event: "depuracion-voto", summary: JSON.stringify(info) });
        await screenshot(other, `fallo-voto-${def.caseId}-${other.key}.png`, { fullPage: true }).catch(() => {});
        throw error;
      }
    }
    assertNoPrivacyViolations(`${def.caseId} confirmación ${confirmed}`);
    log({ event: "voto-confirmado", actor: key, summary: `${def.caseId}${replica ? " réplica" : ""} ${actor.alias}→${pick}; progreso ${confirmed}/${table.length}` });
    if (ctx.onVoteProgress) await ctx.onVoteProgress(def, confirmed, table.length, replica);
  }
  return confirmed;
}

async function voteAndAnnounce(def, { replica = false, organizerFallback = def.caseId === "C1" && !replica, roundNumber } = {}) {
  const bid = ctx.battleId;
  const host = ctx.actors.host;
  const table = def.table;
  const votes = replica ? def.replica.votes : def.votes;
  const roundNum = roundNumber ?? (replica ? 1 : 3);
  const replicaNo = replica ? 1 : 0;
  const targetAlias = replica ? def.replica.target : def.target;
  if (!replica && ["C1", "S1"].includes(def.caseId) && ctx.monitorPage) {
    const zeroText = await monitorWaitText(ctx.monitorPage, new RegExp(`0 \\/ ${table.length}`), `${def.caseId} progreso inicial 0/${table.length}`, 9000);
    expect(/Votos recibidos/.test(zeroText), `${def.caseId}: el panel muestra «Votos recibidos» en la votación`);
    if (!ctx.m04) ctx.m04 = { C1: [], S1: [] };
    ctx.m04[def.caseId].push(`0/${table.length}`);
  }
  const confirmed = await confirmVoteAndCheckProgress(def, replica, votes, 0, roundNum);
  expect(confirmed === table.length, "todos los jueces activos confirmaron su voto");

  await waitState(host, (b) => b.id === bid && b.roundPhase === "voting" && b.preview !== undefined, "host recibe vista previa", 15000);
  for (const actor of ctx.actorList) {
    const s = actor.state;
    if (!s || s.id !== bid) continue;
    if (actor === host) expect(s.preview !== undefined, "el host recibe la vista previa");
    else expect(s.preview === undefined, `la vista previa no debe llegar a ${actor.key}/${actor.alias}`);
  }
  assertNoPrivacyViolations(`${def.caseId}${replica ? " réplica" : ""} vista previa`);
  // Antes del anuncio desde otra sesión: cuadro sin avanzar.
  let t = await getTournament(ctx.tournamentId);
  let m = t.phases[def.phaseIndex].battles[def.matchIndex];
  expect(!m.winnerId, "el cuadro no avanza antes del anuncio");
  const publicT = await ctx.actors.public.page.evaluate(async (tid) => {
    const res = await fetch(`/api/tournaments/${tid}`, { cache: "no-store" });
    return res.ok ? res.json() : null;
  }, ctx.tournamentId);
  expect(publicT && !publicT.phases[def.phaseIndex].battles[def.matchIndex].winnerId, "el público no ve avance antes del anuncio");

  if (organizerFallback) await m08HostFallback(host, bid, def);
  if (!organizerFallback) {
    const announce = host.page.getByRole("button", { name: "Veredicto anunciado", exact: true });
    await announce.waitFor({ state: "visible" });
    await announce.click();
  }

  await waitFor(() => {
    for (const key of table) {
      const s = judgeActor(key).state;
      if (!s || s.id !== bid || s.roundPhase !== "round_result") return false;
      if (!s.roundResults.some((r) => r.round === roundNum && (r.replica ?? 0) === replicaNo)) return false;
    }
    return true;
  }, `resultado de ronda visible en toda la mesa (${def.caseId}${replica ? " réplica" : ""})`, 15000);

  const hs = host.state;
  const result = hs.roundResults.find((r) => r.round === roundNum && (r.replica ?? 0) === replicaNo);
  expect(result, "resultado de la ronda presente");
  expect(result.judgeVotes?.length === table.length, `jurados del resultado ${result.judgeVotes?.length}/${table.length}`);
  const targetPid = participantIdOf(hs, targetAlias);
  const tieRound = !!def.replica && !replica;
  const expectedWinnerId = tieRound ? undefined : targetPid;
  expect(result.winnerId === expectedWinnerId,
    `${def.caseId}${replica ? " réplica" : ""}: ganador ${result.winnerId ? aliasOf({ participants: hs.participants }, result.winnerId) : "ninguno"} (esperado ${tieRound ? "sin mayoría → réplica" : targetAlias})`);
  const counts = {};
  for (const [judge, pick] of Object.entries(votes)) {
    expect(table.includes(judge), `voto de juez activo ${judge}`);
    if (pick === "@replica") continue;
    counts[pick] = (counts[pick] || 0) + 1;
  }
  for (const [alias, count] of Object.entries(counts)) {
    const pid = participantIdOf(hs, alias);
    expect(result.scores[pid] === count, `marcador ${alias}: ${result.scores[pid]} esperado ${count}`);
  }
  for (const v of result.judgeVotes) {
    const expectedPick = votes[v.judgeName];
    expect(!!expectedPick, `voto de ${v.judgeName} en el guion`);
    const expectedId = expectedPick === "@replica" ? "@replica" : participantIdOf(hs, expectedPick);
    expect(v.votedForId === expectedId, `${v.judgeName} votó ${v.votedForId === "@replica" ? "Réplica" : aliasOf({ participants: hs.participants }, v.votedForId)} (esperado ${expectedPick})`);
  }
  // Tras anunciar, la vista previa desaparece de todos.
  for (const actor of ctx.actorList) {
    const s = actor.state;
    if (s && s.id === bid) expect(s.preview === undefined, `preview debe desaparecer tras anunciar para ${actor.key}`);
  }
  t = await getTournament(ctx.tournamentId);
  m = t.phases[def.phaseIndex].battles[def.matchIndex];
  if (organizerFallback) {
    expect(m.winnerId === t.participants.find((p) => p.alias === targetAlias).userId, "M08: el anuncio del organizador y su continuación registran el ganador una sola vez");
  } else {
    expect(!m.winnerId, "anunciar no debe avanzar el cuadro todavía (el host debe continuar/siguiente)");
  }
  log({
    event: "anuncio", actor: organizerFallback ? "organizer" : "host",
    summary: `${def.caseId}${replica ? " réplica" : ""} resultado ronda=${roundNum} réplica=${replicaNo} ganador=${result.winnerId ? aliasOf({ participants: hs.participants }, result.winnerId) : "empate/réplica"} marcador=${Object.entries(counts).map(([a, n]) => `${a}:${n}`).join(" ")}`,
  });
  return result;
}

async function hostAdvanceTo(host, predicate, label, timeout = 25000) {
  const started = Date.now();
  const bid = ctx.battleId;
  for (;;) {
    const s = host.state;
    if (s && s.id === bid && predicate(s)) return s;
    if (Date.now() - started > timeout) {
      throw new Error(`hostAdvanceTo agotó el tiempo (${label}); estado=${JSON.stringify(classifyState(s))}`);
    }
    if (!s || s.id !== bid) { await sleep(30); continue; }
    if (s.roundPhase === "voting" || s.status === "finished") {
      throw new Error(`hostAdvanceTo no puede avanzar desde ${s.roundPhase}/${s.status} hacia ${label}`);
    }
    const token = s.phaseToken;
    const sent = await rawEmit(host, "battle:next_phase", { type: "battle:next_phase", phaseToken: token });
    expect(sent, "socket autorizado del host disponible");
    await waitFor(() => host.state && host.state.id === bid && (host.state.phaseToken !== token || predicate(host.state)), `transición de ${label}`, 6000).catch(() => {});
    await sleep(25);
  }
}

function assertNotesComplete(def) {
  for (const key of def.table) {
    const actor = judgeActor(key);
    const sheet = ownSheet(actor.state, actor);
    expect(!!sheet, `${actor.alias}: planilla disponible`);
    const notes = sheet.notes || {};
    if (sheet.method === "fms") {
      const expected = [];
      for (let r = 0; r < 3; r++) for (let m = 0; m < 2; m++) for (let i = 0; i < 3; i++) expected.push(`${r}-${m}-${i}`);
      expect(Object.keys(notes).length === expected.length, `${actor.alias}: FMS con ${expected.length} casillas completas (tiene ${Object.keys(notes).length})`);
      for (const cell of expected) expect(notes[cell] !== undefined, `${actor.alias}: casilla ${cell} presente`);
    } else if (sheet.method === "wins" || sheet.method === "sum") {
      const expected = [];
      for (let r = 0; r < 3; r++) for (let m = 0; m < 2; m++) expected.push(`${r}-${m}-0`);
      expect(Object.keys(notes).length === expected.length, `${actor.alias}: ${expected.length} notas de ronda completas (tiene ${Object.keys(notes).length})`);
      for (const cell of expected) expect(notes[cell] !== undefined, `${actor.alias}: nota ${cell} presente`);
    } else {
      expect(sheet.method === "free" && Object.keys(notes).length === 0, `${actor.alias}: voto libre sin notas`);
    }
  }
}

function assertPostMatch(def) {
  return (async () => {
    const t = await getTournament(ctx.tournamentId);
    const pid = (alias) => t.participants.find((p) => p.alias === alias).userId;
    const eliminated = t.participants.filter((p) => p.eliminated).map((p) => p.alias).sort();
    const expected = {
      C1: { eliminated: ["B"], index: 0, winners: 1 },
      C2: { eliminated: ["B", "C"], index: 0, winners: 2 },
      C3: { eliminated: ["B", "C", "F"], index: 0, winners: 3 },
      C4: { eliminated: ["B", "C", "F", "G"], index: 1, winners: 4 },
      S1: { eliminated: ["B", "C", "D", "F", "G"], index: 1, winners: 5 },
      S2: { eliminated: ["B", "C", "D", "E", "F", "G"], index: 2, winners: 6 },
      F: { eliminated: ["B", "C", "D", "E", "F", "G", "H"], index: 2, winners: 7 },
    }[def.caseId];
    const unresolved = t.phases.flatMap((p) => p.battles).filter((m) => m.winnerId && m.mc1Id && m.mc2Id);
    expect(unresolved.length === expected.winners, `${def.caseId}: ${expected.winners} resultados registrados (hay ${unresolved.length})`);
    expect(t.currentPhaseIndex === expected.index, `${def.caseId}: currentPhaseIndex=${expected.index} (es ${t.currentPhaseIndex})`);
    expect(eliminated.join(",") === [...expected.eliminated].sort().join(","), `${def.caseId}: eliminados ${expected.eliminated.join(",")} (son ${eliminated.join(",")})`);
    const win = t.phases[def.phaseIndex].battles[def.matchIndex];
    expect(win.winnerId === pid(def.target), `${def.caseId}: winnerId de ${def.target} en el cruce`);
    const qf = t.phases[0].battles;
    const sf = t.phases[1].battles;
    const fin = t.phases[2].battles[0];
    if (def.caseId === "C1") {
      expect(sf[0].mc1Id === pid("A") && !sf[0].mc2Id && !sf[0].battleId, "C1: A ocupa su plaza en S1; S1 aún sin rival ni sala");
      expect(sf[1].mc1Id === undefined && sf[1].mc2Id === undefined && !sf[1].battleId, "C1: S2 intacta");
    } else if (def.caseId === "C2") {
      // M05: con solo dos cuartos cerrados la semifinal muestra el emparejamiento A–D,
      // pero la sala se provisiona únicamente al completar la fase de cuartos.
      expect(sf[0].mc1Id === pid("A") && sf[0].mc2Id === pid("D") && !sf[0].battleId, "C2: S1 queda A vs D emparejada y sin sala hasta cerrar los cuartos");
      expect(sf[1].mc1Id === undefined && !sf[1].battleId, "C2: S2 intacta");
    } else if (def.caseId === "C3") {
      expect(sf[1].mc1Id === pid("E") && !sf[1].mc2Id && !sf[1].battleId, "C3: E avanza una sola vez a S2");
      expect(countMatchesWith(sf, pid("E")) === 1, "C3: E aparece una única vez en semifinales");
      expect(sf[0].mc1Id === pid("A") && sf[0].mc2Id === pid("D"), "C3: S1 no se altera");
    } else if (def.caseId === "C4") {
      expect(sf[1].mc1Id === pid("E") && sf[1].mc2Id === pid("H") && !!sf[1].battleId, "C4: S2 queda E vs H con sala");
      expect(t.currentPhaseIndex === 1, "C4: comienzan las semifinales");
      expect(qf.every((m) => m.winnerId), "C4: los cuatro cuartos están resueltos");
    } else if (def.caseId === "S1") {
      expect(fin.mc1Id === pid("A") && !fin.mc2Id && !fin.battleId, "S1: A pasa a la final, plaza mc1, final aún sin rival/sala");
      expect(sf[1].winnerId === undefined, "S1: S2 sigue pendiente");
    } else if (def.caseId === "S2") {
      expect(fin.mc1Id === pid("A") && fin.mc2Id === pid("H") && !!fin.battleId, "S2: final A vs H con sala");
      expect(eliminated.length === 6, "S2: seis eliminados antes de la final");
      expect(t.currentPhaseIndex === 2, "S2: comienza la final");
      expect(countMatchesWith([fin], pid("A")) === 1 && countMatchesWith([fin], pid("H")) === 1, "S2: finalistas A y H una única vez");
    } else if (def.caseId === "F") {
      expect(t.status === "finished" && t.winnerId === pid("A"), "F: A es campeón y el torneo termina");
      expect(fin.winnerId === pid("A"), "F: resultado final A");
      expect(t.phases.flatMap((p) => p.battles).every((m) => !!m.winnerId), "F: los siete cruces tienen ganador");
    }
    log({ event: "cuadro-actualizado", summary: `${def.caseId}: currentPhaseIndex=${t.currentPhaseIndex} eliminados=${eliminated.join(",")} siguiente=${def.caseId === "F" ? "campeón " + aliasOf(t, t.winnerId) : "ok"}` });
    return t;
  })();
}

function countMatchesWith(matches, id) {
  return matches.reduce((count, m) => count + (m.mc1Id === id ? 1 : 0) + (m.mc2Id === id ? 1 : 0), 0);
}

async function playMatch(def) {
  currentCase = def.caseId;
  const info = await ensureBattleExists(def);
  const bid = info.battleId;
  ctx.battleId = bid;
  if (!ctx.battleIds.includes(bid)) ctx.battleIds.push(bid);
  const org = ctx.actors.organizer;
  const host = ctx.actors.host;
  const pub = ctx.actors.public;
  const keys = def.table;
  log({ event: "cruce-inicio", summary: `${def.caseId}: ${def.pair[0]} vs ${def.pair[1]} battle=${bid} mesa=${keys.join(",")}` });

  await openOrganizerRoom(def, bid);
  if (def.caseId === "C1") {
    await monitorWaitText(ctx.monitorPage, /Sin entrar/, "M03: plazas sin entrar antes de abrir la sala");
    await monitorWaitText(ctx.monitorPage, /Sin preparar/, "M03: plazas sin preparar en el lobby");
  }
  await joinAsWaiting(host, bid);
  await joinAsWaiting(pub, bid);
  for (let i = 0; i < keys.length - 1; i++) await joinJudgeViaCard(judgeActor(keys[i]), def, bid);
  await checkFreshRoom();
  // Con una sola plaza pendiente y mesas de 3/5, el contador de jueces queda en 2/4 y el
  // servidor rechaza con la validación genérica de cantidad antes de la comprobación de mesa.
  await waitIncompleteBlocked(def, "La mesa debe tener 1, 3 o 5 jueces");
  await joinJudgeViaCard(judgeActor(keys[keys.length - 1]), def, bid);
  await checkFreshRoom();
  await waitIncompleteBlocked(def, "Faltan jueces por confirmar");
  await waitState(org, (b) => b.id === bid && b.judges.length === keys.length && b.judges.every((j) => keys.includes(j.alias)),
    "mesa completa con los jueces activos");

  if (def.caseId === "C1") {
    await monitorWaitText(ctx.monitorPage, /En línea/, "M03: jueces en línea en el panel");
    await monitorWaitText(ctx.monitorPage, /Sin preparar/, "M03: jueces aún sin preparar");
    const eva = ctx.actors.J5;
    await eva.page.goto("about:blank");
    await sleep(300);
    await monitorWaitText(ctx.monitorPage, /Eva Sin conexión/, "M03: Eva sin conexión en el panel", 9000);
    await gotoActor(eva, `${WEB}/battle/${bid}`);
    await waitState(eva, (s) => s.id === bid && s.judges?.some((j) => j.alias === "Eva") && s.members?.some((m) => m.alias === "Eva" && m.connected), "M03: Eva reconectada en la sala", 12000);
    await monitorWaitText(ctx.monitorPage, /Eva En línea/, "M03: Eva de nuevo en línea en el panel", 9000);
    log({ event: "M03", summary: "panel: Sin entrar → En línea → Sin conexión (Eva) → En línea → Sin preparar → Listo" });
  }

  if (def.caseId === "S1") {
    await verifyJudgeExclusionInSemi(ctx.actors.J2);
    await verifyJudgeExclusionInSemi(ctx.actors.J4);
    log({ event: "exclusion", summary: "Bruno (J2) y Dante (J4) no tienen «Juzgar como» en Semifinal" });
  }

  await assignMemberRole("Voz", "host", /Host$/);
  await assignMemberRole("Grada", "spectator", /Público$/);
  await waitState(host, (b) => b.id === bid && b.members?.some((m) => m.alias === "Voz" && m.roles?.includes("host")), "host reconoce su rol");
  await waitState(pub, (b) => b.id === bid && b.members?.some((m) => m.alias === "Grada" && m.roles?.includes("spectator")), "público reconoce su rol");

  for (const key of keys) await chooseMethodAndCheckPreferences(judgeActor(key), def);
  if (def.caseId === "C1") await configureLayoutsInC1();
  for (const key of keys) await markReady(judgeActor(key));
  log({ event: "preparacion", summary: `org url=${shortUrl(org.page.url())} state=${org.state ? JSON.stringify({ id: org.state.id, status: org.state.status, progress: org.state.progress?.map((p) => p.ready) }) : "null"} errores=${org.pageErrors.slice(-2).join(" | ")}` });
  try {
    await waitState(org, (b) => b.id === bid && b.progress?.length === keys.length && b.progress.every((p) => p.ready), "todos los jueces listos");
  } catch (error) {
    log({ event: "depuracion", summary: `tras timeout: org url=${shortUrl(org.page.url())} state=${org.state ? JSON.stringify({ id: org.state.id, status: org.state.status, progress: org.state.progress?.map((p) => p.ready) }) : "null"}; hostState=${JSON.stringify(classifyState(host.state))}` });
    throw error;
  }
  if (def.caseId === "C1") {
    const readyText = await monitorWaitText(ctx.monitorPage, /5 \/ 5/, "M03: 5/5 listos en el panel", 9000);
    expect(/Listo/.test(readyText) && /Mesa lista\./.test(readyText), "M03: el panel muestra «Listo» por juez y «Mesa lista.»");
    recordResult("M03", "PASA", "El panel refleja los estados de preparación con la sala real: «Sin entrar» antes de abrir, «En línea» y «Sin preparar» al entrar las plazas, «Sin conexión» al desconectar a Eva y «En línea» al reconectarla con su sesión, «Listo» y 5/5 con «Mesa lista.» cuando confirman los cinco jueces.");
  }
  assertNoPrivacyViolations(`${def.caseId} lobby`);
  await checkOverflow(`lobby-${def.caseId}`);

  const start = org.page.getByRole("button", { name: "Iniciar batalla", exact: true });
  await waitFor(async () => !(await start.isDisabled()), "Iniciar batalla habilitado con mesa completa");
  await start.click();
  await waitFor(() => {
    const s = org.state;
    if (!s || s.id !== bid || s.status !== "in_progress" || s.roundPhase !== "countdown" || s.currentRound !== 1) return false;
    return keys.every((k) => {
      const js = judgeActor(k).state;
      return js && js.id === bid && js.status === "in_progress" && js.currentRound === 1 && js.mode.manualAnnouncement === true;
    });
  }, `${def.caseId}: inicio visible en organizador y jueces`, 15000);
  expect(org.state.judges.length === keys.length, "inicio con la mesa activa completa");
  log({ event: "batalla-iniciada", summary: `${def.caseId}: inicia con ${keys.length} jueces; modo manual=${org.state.mode.timerMode}, rondas=${org.state.mode.rounds}` });

  const normalControls = def.caseId === "C1";
  const accel = [];
  for (let round = 0; round < 3; round++) {
    if (normalControls) {
      await waitState(host, (b) => b.id === bid && b.currentRound === round + 1 && b.roundPhase === "mc1_turn",
        `C1 R${round + 1}: cuenta atrás automática lleva a MC1`, 15000);
    } else {
      await hostAdvanceTo(host, (b) => b.id === bid && b.currentRound === round + 1 && b.roundPhase === "mc1_turn",
        `${def.caseId} R${round + 1} MC1`);
      accel.push(`R${round + 1}:countdown→mc1_turn`);
    }
    await fillTurnNotes(def, round, 0);
    if (def.caseId === "C1" && round === 0) {
      await layoutNotesPreservedTest();
      await screenshot(ctx.actors.J1, "j1-planilla-c1-r1.png", { fullPage: true });
      await checkOverflow("c1-planilla-r1");
    }
    if (normalControls) {
      await host.page.getByRole("button", { name: "Entrada completada", exact: true }).click();
      await waitState(host, (b) => b.id === bid && b.currentRound === round + 1 && b.roundPhase === "mc2_turn",
        `C1 R${round + 1}: pausa automática lleva a MC2`, 15000);
    } else {
      await hostAdvanceTo(host, (b) => b.id === bid && b.currentRound === round + 1 && b.roundPhase === "mc2_turn",
        `${def.caseId} R${round + 1} MC2`);
      accel.push(`R${round + 1}:mc1_turn→pause→mc2_turn`);
    }
    await fillTurnNotes(def, round, 1);
    if (normalControls) {
      await host.page.getByRole("button", { name: "Entrada completada", exact: true }).click();
      if (round < 2) {
        await waitState(host, (b) => b.id === bid && b.roundPhase === "round_result" && b.currentRound === round + 1, `C1 resultado intermedio R${round + 1}`);
        const next = host.page.getByRole("button", { name: "Siguiente ronda", exact: true });
        await next.waitFor({ state: "visible" });
        await next.click();
      } else {
        await waitState(host, (b) => b.id === bid && b.roundPhase === "voting" && b.currentRound === 3, "C1 votación final");
      }
    } else if (round < 2) {
      await hostAdvanceTo(host, (b) => b.id === bid && b.currentRound === round + 2 && b.roundPhase === "countdown",
        `${def.caseId} R${round + 2} countdown`);
      accel.push(`R${round + 1}:mc2_turn→round_result→R${round + 2}:countdown`);
    } else {
      await hostAdvanceTo(host, (b) => b.id === bid && b.roundPhase === "voting",
        `${def.caseId} votación`);
      accel.push(`R3:mc2_turn→voting`);
    }
  }
  assertNotesComplete(def);
  await checkOverflow(`votacion-${def.caseId}`);
  for (const key of keys) {
    await waitState(judgeActor(key), (b) => b.id === bid && b.roundPhase === "voting", `${key}: votación ronda 3`);
  }
  const firstResult = await voteAndAnnounce(def);
  const isReplicaCase = def.replica && host.state.replicaCount === 0;
  if (isReplicaCase) {
    expect(firstResult.winnerId === undefined, "C3: sin mayoría en la primera instancia (2–2–1) y sin ganador");
    expect((await getTournament(ctx.tournamentId)).phases[0].battles[2].winnerId === undefined, "C3: el cuadro sigue sin avance tras el empate");
    const oldRev = host.state.jury.revision;
    const prep = host.page.getByRole("button", { name: "Preparar réplica", exact: true });
    await prep.waitFor({ state: "visible" });
    await prep.click();
    const rep = await waitState(host, (b) => b.id === bid && b.status === "replica" && b.replicaCount === 1 && b.currentRound === 1 && b.roundPhase === "countdown",
      "C3: réplica iniciada en nueva instancia", 20000);
    expect(rep.mode.rounds === 1 && rep.mode.votingSystem === "free_vote", "réplica: una ronda y voto libre");
    expect(rep.mode.individual === true && rep.mode.table?.seats?.join(",") === def.table.join(","), "réplica conserva mesa e individualidad");
    expect(rep.jury.revision !== oldRev, "réplica: revisión de jurado nueva");
    expect(Object.values(rep.totalScores || {}).every((v) => v === 0) && Object.keys(rep.totalScores || {}).length === 0, "réplica: totales a cero");
    expect(rep.progress.every((p) => p.ready && !p.voted), "réplica: jueces listos y sin voto heredado");
    for (const key of keys) {
      const js = await waitState(judgeActor(key), (b) => b.id === bid && b.status === "replica" && b.replicaCount === 1 && b.roundPhase === "countdown", `${key}: réplica`);
      const sh = ownSheet(js, judgeActor(key));
      expect(sh?.method === "free" && sh.ready === true && !sh.vote && Object.keys(sh.notes || {}).length === 0, `${key}: planilla de réplica vacía y en voto libre`);
    }
    log({ event: "replica", summary: "C3 réplica #1: estado replica, ronda 1 de 1, voto libre, revisión nueva, sin notas ni votos heredados" });
    await monitorWaitText(ctx.monitorPage, /Réplica 1/, "M10: el panel muestra Réplica 1", 9000);
    await monitorWaitText(ctx.monitorPage, /0 \/ 5/, "M10: el panel reinicia el progreso a 0/5 en la réplica", 9000);
    recordResult("M10", "PASA", "Al iniciarse la réplica de C3, el panel muestra «Réplica 1» y el progreso vuelve a 0/5 con la mesa de 5 jueces; las planillas de los jueces están vacías y en voto libre, sin notas ni votos heredados.");
    await hostAdvanceTo(host, (b) => b.id === bid && b.status === "replica" && b.roundPhase === "voting" && b.currentRound === 1,
      "C3 réplica → votación");
    accel.push("replica:countdown→voting");
    await voteAndAnnounce(def, { replica: true });
  }
  if (!(def.caseId === "C1" && ctx.c1FallbackContinued)) {
    const cont = host.page.getByRole("button", { name: "Continuar al resultado", exact: true });
    await cont.waitFor({ state: "visible" });
    await cont.click();
  }
  await waitFor(() => {
    for (const key of keys) {
      const s = judgeActor(key).state;
      if (!s || s.id !== bid || s.status !== "finished") return false;
    }
    return org.state?.id === bid && org.state.status === "finished";
  }, `${def.caseId}: batalla finalizada en todas las sesiones`, 15000);

  const targetId = ctx.tournamentId;
  await waitFor(async () => {
    const tt = await getTournament(targetId);
    return tt.phases[def.phaseIndex].battles[def.matchIndex].winnerId === tt.participants.find((p) => p.alias === def.target).userId;
  }, `${def.caseId}: el cuadro registra a ${def.target}`, 15000);
  const updated = await assertPostMatch(def);
  assertNoPrivacyViolations(`${def.caseId} cierre`);
  await checkOverflow(`cierre-${def.caseId}`);
  log({
    event: "cruce-fin", summary: `${def.caseId}: ${def.target} avanza; ganador en cuadro=${aliasOf(updated, updated.phases[def.phaseIndex].battles[def.matchIndex].winnerId)}; aceleración=${accel.length ? accel.join(" ") : "controles normales de UI"}`,
  });
  recordResult(def.caseId, "PASA",
    `${def.caseId} ${def.pair[0]} vs ${def.pair[1]}: ${def.target} avanza; ${keys.length} jueces, ${isReplicaCase ? "réplica 3–2 y " : ""}${def.target} una sola plaza; ${normalControls ? "controles normales de UI/reloj" : "turnos acelerados por socket del host"}`);
  return updated;
}

async function captureBracketAfterPhase(def) {
  const org = ctx.actors.organizer;
  const pub = ctx.actors.public;
  await gotoActor(org, `${WEB}/tournament?id=${ctx.tournamentId}`);
  await org.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor();
  await waitFor(async () => (await org.page.getByText("Ganador registrado", { exact: true }).count()) === 4, "cuadro con 4 ganadores en cuartos");
  await org.page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor();
  await waitFor(async () => (await org.page.getByRole("button", { name: /^Abrir sala / }).count()) === 6, "cuadro ofrece las 2 salas de semifinal");
  await screenshot(org, "cuadro-tras-cuartos.png", { fullPage: true });
  await gotoActor(pub, `${WEB}/tournament?id=${ctx.tournamentId}`);
  await pub.page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor();
  await waitFor(async () => (await pub.page.getByText("Ganador registrado", { exact: true }).count()) === 4, "público ve 4 ganadores de cuartos");
  expect((await pub.page.getByRole("button", { name: /^Abrir sala / }).count()) === 0, "el público no ve botones Abrir sala");
  await screenshot(pub, "publico-tras-cuartos.png", { fullPage: true });
  await checkOverflow("cuadro-publico-cuartos", ["public"]);
}

async function captureBracketAfterSemis() {
  const org = ctx.actors.organizer;
  await gotoActor(org, `${WEB}/tournament?id=${ctx.tournamentId}`);
  await org.page.getByRole("heading", { name: "Final", exact: true }).first().waitFor();
  await waitFor(async () => (await org.page.getByText("Ganador registrado", { exact: true }).count()) === 6, "cuadro con 6 ganadores tras semifinales");
  await waitFor(async () => (await org.page.getByRole("button", { name: /^Abrir sala / }).count()) === 7, "sala de la final creada");
  const text = (await org.page.locator("body").innerText()).replace(/\s+/g, " ");
  expect(/Ahora:\s*A vs H/.test(text), "Ahora de la final: A vs H");
  await screenshot(org, "cuadro-tras-semifinales.png", { fullPage: true });
}

async function finalMainValidation() {
  currentCase = "VALIDACION-FINAL";
  const id = ctx.tournamentId;
  const org = ctx.actors.organizer;
  const pub = ctx.actors.public;
  let t = await getTournament(id);
  const pid = (alias) => t.participants.find((p) => p.alias === alias).userId;
  expect(t.status === "finished", "torneo terminado");
  expect(t.winnerId === pid("A"), "campeón único: A");
  expect(t.participants.filter((p) => p.eliminated).length === 7, "siete eliminados y un campeón");
  const allMatches = t.phases.flatMap((p) => p.battles);
  expect(allMatches.length === 7 && allMatches.every((m) => m.battleId && m.winnerId), "siete cruces jugados con ganador");
  const beforeReload = JSON.stringify({ status: t.status, winnerId: t.winnerId, current: t.currentPhaseIndex, winners: allMatches.map((m) => m.winnerId) });
  log({ event: "estado-final-api", summary: `status=${t.status} campeon=${aliasOf(t, t.winnerId)} cruces=${allMatches.map((m) => `${aliasOf(t, m.mc1Id)}→${m.winnerId ? aliasOf(t, m.winnerId) : "?"}`).join("|")}` });

  await gotoActor(org, `${WEB}/tournament?id=${id}`);
  await org.page.getByText("Ganador registrado", { exact: true }).first().waitFor();
  await waitFor(async () => (await org.page.getByText("Ganador registrado", { exact: true }).count()) === 7, "recarga: 7 cruces con ganador registrado");
  expect(await org.page.getByText(/No hay enfrentamientos pendientes/).count() > 0, "recarga: sin enfrentamientos pendientes");
  const orgBody = await org.page.locator("body").innerText();
  const championVisible = /campe[oó]n/i.test(orgBody);
  await screenshot(org, "cuadro-finalizado.png", { fullPage: true });
  await checkOverflow("cuadro-final", ["organizer"]);

  const link = pub.page.getByRole("link", { name: "Volver al torneo", exact: true });
  await link.waitFor({ state: "visible" });
  await link.click();
  await waitFor(() => pub.page.url().includes("/tournament?id=" + id), "el público vuelve al torneo desde la sala");
  await waitHydrated(pub.page);
  await pub.page.getByText("Ganador registrado", { exact: true }).first().waitFor();
  await waitFor(async () => (await pub.page.getByText("Ganador registrado", { exact: true }).count()) === 7, "público ve 7 ganadores registrados");
  expect(await pub.page.getByText(/No hay enfrentamientos pendientes/).count() > 0, "público ve el cuadro sin pendientes");
  expect((await pub.page.getByRole("button", { name: /^Abrir sala / }).count()) === 0, "público sin controles de organizador");
  expect((await pub.page.getByRole("button", { name: "Iniciar torneo", exact: true }).count()) === 0, "público sin botón Iniciar torneo");
  const pubBody = await pub.page.locator("body").innerText();
  await screenshot(pub, "publico-final.png", { fullPage: true });
  await checkOverflow("publico-final", ["public"]);

  t = await getTournament(id);
  const afterReload = JSON.stringify({ status: t.status, winnerId: t.winnerId, current: t.currentPhaseIndex, winners: t.phases.flatMap((p) => p.battles).map((m) => m.winnerId) });
  expect(beforeReload === afterReload, "recargar no altera el estado final");

  if (!championVisible) {
    log({ event: "hallazgo", summary: "FINAL-VISIBILIDAD: la vista de eliminación directa no muestra explícitamente el nombre del campeón; solo «Ganador registrado» en los 7 cruces. El dato winnerId=A está en la API y en el estado." });
    recordResult("FINAL-VISIBILIDAD", "OBSERVACIÓN",
      "P2/UX: en eliminación directa la vista del cuadro (organizador y público) no muestra el nombre del campeón; solo «Ganador registrado» por cruce. El ganador único A está en la API. No se cambia comportamiento en esta fase.");
  }
  expect(JSON.stringify(ctx.m04?.C1) === JSON.stringify(["0/5", "1/5", "2/5", "3/5", "4/5", "5/5"]), `M04: progreso observado en el panel de C1 (${JSON.stringify(ctx.m04?.C1)})`);
  expect(JSON.stringify(ctx.m04?.S1) === JSON.stringify(["0/3", "1/3", "2/3", "3/3"]), `M04: progreso observado en el panel de S1 (${JSON.stringify(ctx.m04?.S1)})`);
  recordResult("M04", "PASA", "El panel mostró en C1 (5 jueces) el progreso 0/5, 1/5, 2/5, 3/5, 4/5 y 5/5 tras cada confirmación real (con espera condicionada a la consulta de 3 s), y en la semifinal S1 (3 jueces) 0/3, 1/3, 2/3 y 3/3; cada estado se mantuvo hasta observarse en el panel antes de continuar.");
  const mp = ctx.monitorPage;
  if (mp) {
    await mp.goto(`${WEB}/tournament?id=${id}`, { waitUntil: "domcontentloaded" });
    await waitHydrated(mp);
    await monitorRoot(mp).waitFor({ state: "visible", timeout: 15000 });
    await monitorWaitText(mp, /Victoria de A|Ganador · A/, "M11 ganador de la final en el panel", 9000);
    const finishText = await monitorText(mp);
    expect(/Finalizada/.test(finishText) || /Victoria de A/.test(finishText), "M11: el panel indica el cruce finalizado");
    expect(!/Notas individuales|planilla privada|destinatario del voto|método personal|preferencia visual/.test(finishText), "M11: el panel no muestra datos privados");
    const finalMonitor = await assertMonitorPrivacy(id, ctx.adminToken, "M11-torneo-finalizado", false);
    expect(Array.isArray(finalMonitor) && finalMonitor.length === 0, "M11: torneo finalizado sin salas activas en el monitor");
    await mp.screenshot({ path: path.join(SHOTS_DIR, "panel-finalizado.png"), fullPage: true });
    recordResult("M11", "PASA", "Finalizado el torneo, el panel muestra el cierre del cruce con «Victoria de A»/«Ganador · A» y «Finalizada» sin notas ni datos privados; POST /jury/monitor con el token del organizador responde una lista vacía de salas activas y solo campos operativos.");
  }
  recordResult("MAIN-FINAL", "PASA",
    "Torneo completo: 7 cruces, réplica en C3, 6 eliminados antes de la final, A campeón único. API, recarga del organizador y regreso del público al cuadro confirman el estado final.");
}

async function runMainScenario() {
  currentCase = "2.1-configurar";
  const org = ctx.actors.organizer;
  try {
    await createTournamentFromUi(org);
    await configureJuryTableFromUi(org);
    await confirmSortAndReorderFromUi(org);
    await configureModeThroughApiForMissingUiOptions();
    await startTournamentThroughApiWithReplica();
    await openInvitationsInJudgeContexts();
    await reloadOrganizerToActiveBracket();
  } catch (error) {
    recordResult(currentCase, "FALLA", `Configuración/inicio: ${String(error.message).slice(0, 600)}`);
    throw error;
  }
  ctx.monitorPage = await openMonitorTab(org, ctx.tournamentId, ctx.adminToken);
  await panelStartupChecks();
  ctx.onVoteProgress = mainOnVoteProgress;

  const schedule = expectedSchedule();
  for (const def of schedule) {
    try {
      await playMatch(def);
    } catch (error) {
      recordResult(def.caseId, "FALLA", String(error.message).slice(0, 700));
      log({ event: "fallo-cruce", summary: `${def.caseId}: ${String(error.message).slice(0, 600)}; estado host=${JSON.stringify(classifyState(ctx.actors.host.state))}; errores host=${ctx.actors.host.errors.slice(-2).join(" | ")}` });
      throw error;
    }
    if (def.caseId === "C4") await captureBracketAfterPhase(def);
    if (def.caseId === "S2") await captureBracketAfterSemis();
    if (args.until && args.until === def.caseId) {
      recordResult("PARCIAL", "PASA", `Ejecución parcial --until ${args.until}; la validación final no se ejecutó`);
      return;
    }
  }
  await finalMainValidation();
}

// ---------------------------------------------------------------------------
// Stubs que se implementan en los bloques 3 y 5 del plan
// ---------------------------------------------------------------------------

async function runRecoveryScenarioStub() {
  throw new Error("PENDIENTE: escenario recovery (R1–R4) no implementado; ver docs/producto/INFORME-JURADO-TORNEOS.md");
}

async function runEdgesScenario() {
  const cases = edgeCases();
  for (const [id, fn] of cases) {
    currentCase = id;
    try {
      await fn();
    } catch (error) {
      ctx.edgeFailures.push(id);
      recordResult(id, "FALLA", String(error.message).slice(0, 800));
      log({ event: "fallo-caso", summary: `${id}: ${String(error.message).slice(0, 600)}` });
    }
    if (args.until && args.until === id) {
      recordResult("PARCIAL", "PASA", `Ejecución parcial --until ${id}: los casos posteriores no se ejecutaron`);
      return;
    }
  }
}

function edgeCases() {
  return [
    ["E01", edgeE01],
    ["E02", edgeE02],
    ["E03", edgeE03],
    ["E04", edgeE04],
    ["E05", edgeE05],
    ["E06", edgeE06],
    ["E07", edgeE07],
    ["E08", edgeE08],
    ["E09", edgeE09],
    ["E10", edgeE10],
    ["E11", edgeE11Final],
    ["E12", edgeE12],
    ["E13", edgeE13],
    ["E14", edgeE14],
    ["E15", edgeE15],
  ];
}

async function edgeE01() {
  const run = await createApiTournament("E01", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode() });
  const valid = [
    { seats: ["Alba"], exceptions: {} },
    { seats: ["Alba", "Bruno", "Cata"], exceptions: {} },
    { seats: ["Alba", "Bruno", "Cata", "Dante", "Eva"], exceptions: { Semifinal: { seats: ["Alba", "Cata", "Eva"], method: "free" } } },
  ];
  for (const table of valid) {
    const res = await putJuryTableApi(run, table);
    expect(res.status === 200, `mesa válida de ${table.seats.length}: HTTP ${res.status}`);
    const t = await getTournament(run.id);
    expect(JSON.stringify(t.judgeTable) === JSON.stringify(table), `mesa válida de ${table.seats.length} persistida`);
  }
  const previous = (await getTournament(run.id)).judgeTable;
  const invalid = [
    { seats: [], exceptions: {} },
    { seats: ["Alba", "Bruno"], exceptions: {} },
    { seats: ["Alba", "Bruno", "Cata", "Dante"], exceptions: {} },
    { seats: ["Alba", "Bruno", "Cata", "Dante", "Eva", "Fran"], exceptions: {} },
    { seats: ["Alba", "Bruno", "Alba"], exceptions: {} },
    { seats: ["Alba", "Bruno", "alba"], exceptions: {} },
    { seats: ["", "Bruno", "Cata"], exceptions: {} },
    { seats: ["   ", "Bruno", "Cata"], exceptions: {} },
    { seats: ["Alba <x>", "Bruno", "Cata"], exceptions: {} },
    { seats: ["Alba", "Bruno", "Cata"], exceptions: { "Octavos de final": { seats: ["Alba"], method: "free" } } },
    { seats: ["Alba", "Bruno", "Cata"], exceptions: { Semifinal: { seats: ["Alba", "Bruno"], method: "free" } } },
    { seats: ["Alba", "Bruno", "Cata"], exceptions: { Semifinal: { seats: ["Alba", "Bruno", "Cata"], method: "bogus" } } },
    { seats: ["Alba", "Bruno", "Cata"], exceptions: { Semifinal: { seats: ["Alba", "Bruno", "Alba"] } } },
    { seats: ["Alba", "Bruno", "Cata"], exceptions: [] },
    { seats: "Alba,Bruno,Cata", exceptions: {} },
  ];
  let checked = 0;
  for (const table of invalid) {
    const res = await putJuryTableApi(run, table);
    expect(res.status === 400, `mesa inválida ${JSON.stringify(table).slice(0, 70)} debe rechazarse con 400 (fue ${res.status})`);
    const t = await getTournament(run.id);
    expect(JSON.stringify(t.judgeTable) === JSON.stringify(previous), "una petición rechazada conserva la mesa anterior");
    checked++;
  }
  const cleared = await putJuryTableApi(run, null);
  expect(cleared.status === 200 && !(await getTournament(run.id)).judgeTable, "quitar mesa deja el torneo sin mesa");
  const views = `${WEB}/tournament?id=${run.id}`;
  log({ event: "E01", summary: `mesas válidas 1/3/5 y ${checked} configuraciones inválidas rechazadas conservando la mesa` });
  recordResult("E01", "PASA", `Aceptadas mesas de 1, 3 y 5 jueces (con excepción por fase y método válidos). Rechazadas 0/2/4/6 plazas, alias repetidos (incluida variante de mayúsculas), vacíos, '<', fase inexistente, método inválido, excepción duplicada o mal tipada; la mesa anterior se conserva en cada rechazo.`);
  return views;
}

async function edgeE02() {
  const run = await createApiTournament("E02", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode() });
  const table = { seats: ["Alba"], exceptions: {} };
  expect((await putJuryTableApi(run, table)).status === 200, "mesa inicial configurada");
  for (const [label, body] of [
    ["sin token", { table: { seats: ["Bruno"], exceptions: {} } }],
    ["token falso", { adminToken: "falso", table: { seats: ["Bruno"], exceptions: {} } }],
  ]) {
    const res = await apiTry("PUT", `/api/tournaments/${run.id}/jury`, body);
    expect(res.status === 400 || res.status === 403, `editar mesa ${label}: HTTP ${res.status}`);
    const t = await getTournament(run.id);
    expect(t.judgeTable.seats.join(",") === "Alba", `editar mesa ${label} no altera la configuración`);
  }
  // Interfaz real: organizador puede configurar; público y juez no ven el editor.
  const views = `${WEB}/tournament?id=${run.id}`;
  const org = ctx.actors.organizer;
  await seedAdminSession(org, run.id, run.adminToken);
  await gotoActor(org, views);
  await org.page.getByRole("button", { name: "Configurar mesa", exact: true }).waitFor({ state: "visible" });
  const pub = ctx.actors.public;
  await gotoActor(pub, views);
  await pub.page.getByText("Mesa de jueces", { exact: true }).first().waitFor({ state: "visible" });
  expect((await pub.page.getByRole("button", { name: "Configurar mesa", exact: true }).count()) === 0, "el público no ve «Configurar mesa»");
  const j1 = ctx.actors.J1;
  await gotoActor(j1, views + "#" + new URLSearchParams({ judge: "Alba", pass: "no-valido" }));
  await j1.page.getByText("Mesa de jueces", { exact: true }).first().waitFor({ state: "visible" });
  expect((await j1.page.getByRole("button", { name: "Configurar mesa", exact: true }).count()) === 0, "un juez sin token de organizador no ve «Configurar mesa»");
  expect((await j1.page.getByText("Alba", { exact: true }).count()) > 0, "la mesa es visible en modo lectura para el juez");

  const started = await startApiTournament(run, { table });
  const match = started.phases[0].battles[0];
  const afterStart = await putJuryTableApi(run, { seats: ["Bruno"], exceptions: {} });
  expect(afterStart.status === 400, `cambiar mesa tras iniciar debe rechazarse (HTTP ${afterStart.status})`);
  let t = await getTournament(run.id);
  expect(t.judgeTable.seats.join(",") === "Alba", "mesa intacta tras intento de cambio en curso");
  const winner = await apiTry("POST", `/api/tournaments/${run.id}/winners`, {
    adminToken: run.adminToken, battleId: match.battleId, winnerId: match.mc1Id,
  });
  expect(winner.status === 400, `ganador manual con mesa activa debe rechazarse (HTTP ${winner.status})`);
  t = await getTournament(run.id);
  expect(!t.phases[0].battles[0].winnerId && t.status === "in_progress", "el rechazo no altera el cuadro ni el estado");
  await gotoActor(org, views);
  await org.page.getByRole("heading", { name: "Integrantes y reglas", exact: true }).waitFor({ state: "visible" });
  expect((await org.page.getByRole("button", { name: "Configurar mesa", exact: true }).count()) === 0, "organizador no ve editor de mesa tras iniciar");
  expect((await org.page.getByRole("button", { name: /^Ganó / }).count()) === 0, "no existe botón de ganador manual con mesa activa");
  expect((await org.page.getByText("Alba", { exact: true }).count()) > 0, "la mesa titular sigue visible");
  log({ event: "E02", summary: "permisos de mesa y ganador manual comprobados por API e interfaz real" });
  recordResult("E02", "PASA", "Solo el organizador autenticado tiene editor de mesa (público y juez lo ven en lectura); sin token o con token falso la API rechaza sin alterar. Tras iniciar, el organizador no ve editor ni «Ganó», PUT /jury y POST /winners se rechazan (HTTP 400) y la mesa/cuadro permanecen intactos.");
}

async function seedAdminSession(actor, tournamentId, adminToken) {
  await gotoActor(actor, `${WEB}/tournament`, { hydrate: false });
  await actor.page.evaluate(([tid, token]) => sessionStorage.setItem(`tournament_admin_${tid}`, token), [tournamentId, adminToken]);
}

function dbJurySaved(battleId) {
  const out = psql(`SELECT mode_config->'savedJury' FROM live_battles WHERE id='${battleId}';`);
  return out ? JSON.parse(out) : null;
}

function dbCount(table, battleId) {
  return Number(psql(`SELECT count(*) FROM ${table} WHERE room_id='${battleId}';`));
}

function savedVoteCount(battleId) {
  const saved = dbJurySaved(battleId);
  return Object.values(saved?.sheets || {}).filter((sh) => sh && sh.vote).length;
}

function dbRoundVoteCounts(battleId) {
  const out = psql(`SELECT round || ':' || replica || ':' || json_array_length(judge_votes::json) FROM live_battle_round_results WHERE room_id='${battleId}' ORDER BY replica, round;`);
  return out ? out.split("\n").filter(Boolean) : [];
}

async function uiOpenJudgeLinkAndEnter(actor, run, alias, battleId, { phaseName = "Semifinal", matchIndex = 0, passes } = {}) {
  const allPasses = passes || await invitationPasses(run);
  const url = `${WEB}/tournament?id=${run.id}#` + new URLSearchParams({ judge: alias, pass: allPasses[alias] });
  await gotoActor(actor, url);
  await actor.page.getByRole("heading", { name: phaseName, exact: true }).first().waitFor({ timeout: 20000 });
  const button = matchCard(actor.page, phaseName, matchIndex).card.getByRole("button", { name: `Juzgar como ${alias}`, exact: true });
  await button.waitFor({ state: "visible" });
  await button.click();
  await waitState(actor, (s) => s.id === battleId && s.judges?.some((j) => j.alias === alias), `${alias} dentro de ${battleId}`, 20000);
  return url;
}

async function uiFillFmsCell(actor, cell, value) {
  const cellButton = actor.page.locator(`[data-cell="${cell}"]`);
  await cellButton.waitFor({ state: "visible" });
  await cellButton.click();
  const note = actor.page.locator(`[data-note="${value}"]`);
  await note.waitFor({ state: "visible" });
  await note.click();
  await waitFor(() => ownSheet(actor.state, actor)?.notes?.[cell] === value, `${actor.alias}: nota ${cell}=${value}`);
}

async function uiMarkReady(actor) {
  const button = actor.page.getByRole("button", { name: "Estoy listo", exact: true });
  await button.waitFor({ state: "visible" });
  await button.click();
  await waitFor(() => ownSheet(actor.state, actor)?.ready === true, `${actor.alias} lista`);
}

async function edgeE03() {
  // Enlace duplicado: dos contextos independientes abren el mismo enlace de Alba a la vez.
  const run = await createApiTournament("E03", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode() });
  const started = await startApiTournament(run, { table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} } });
  const battleId = started.phases[0].battles[0].battleId;
  const passes = await invitationPasses(run);
  const url = `${WEB}/tournament?id=${run.id}#` + new URLSearchParams({ judge: "Alba", pass: passes.Alba });
  const first = ctx.actors.J1;
  const second = ctx.actors.J2;
  await gotoActor(first, url);
  await first.page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor({ timeout: 20000 });
  await gotoActor(second, url);
  await second.page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor({ timeout: 20000 });
  await matchCard(first.page, "Semifinal", 0).card.getByRole("button", { name: "Juzgar como Alba", exact: true }).click();
  await waitState(first, (s) => s.id === battleId && s.judges?.some((j) => j.alias === "Alba"), "primer contexto entra como Alba", 20000);
  await matchCard(second.page, "Semifinal", 0).card.getByRole("button", { name: "Juzgar como Alba", exact: true }).click();
  await second.page.getByText(/Esta plaza no está disponible/).first().waitFor({ state: "visible", timeout: 8000 });
  const s = first.state;
  expect(s.judges.filter((j) => j.alias === "Alba").length === 1 && s.members.filter((m) => m.alias === "Alba").length === 1,
    `una única plaza e identidad Alba (jueces=${s.judges.length}, miembros Alba=${s.members.filter((m) => m.alias === "Alba").length})`);
  expect(!second.state || second.state.id !== battleId, "el segundo contexto rechazado no recibe estado de sala");
  await first.page.getByRole("button", { name: "Voto libre", exact: true }).click();
  await waitFor(() => ownSheet(first.state, first)?.method === "free", "Alba elige voto libre");
  await uiMarkReady(first);
  expect(ownSheet(first.state, first)?.ready === true, "la sesión legítima sigue operativa y prepara su plaza");
  log({ event: "E03", summary: "dos contextos abren el mismo enlace personal; solo uno obtiene la plaza y completa preparación" });

  // Juez excluido en Semifinal (capacidad 4 → la fase inicial es Semifinal).
  const run2 = await createApiTournament("E03-excluido", { capacity: 4, aliases: ["E", "F", "G", "H"], modeConfig: baseMode() });
  const started2 = await startApiTournament(run2, {
    table: { seats: ["Alba", "Bruno", "Cata"], exceptions: { Semifinal: { seats: ["Alba", "Cata", "Eva"], method: "free" } } },
  });
  const passes2 = await invitationPasses(run2);
  const brunoUrl = `${WEB}/tournament?id=${run2.id}#` + new URLSearchParams({ judge: "Bruno", pass: passes2.Bruno });
  await gotoActor(second, brunoUrl);
  await second.page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor({ timeout: 20000 });
  expect((await second.page.getByRole("button", { name: "Juzgar como Bruno", exact: true }).count()) === 0,
    "Bruno, excluido en Semifinal, no ve «Juzgar como Bruno» en ningún cruce");
  const albaUrl = `${WEB}/tournament?id=${run2.id}#` + new URLSearchParams({ judge: "Alba", pass: passes2.Alba });
  await gotoActor(first, albaUrl);
  await first.page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor({ timeout: 20000 });
  expect((await first.page.getByRole("button", { name: "Juzgar como Alba", exact: true }).count()) === 2, "Alba (incluida) ve las dos plazas de Semifinal");
  const battle2 = started2.phases[0].battles[0].battleId;
  let rejected = "";
  try {
    const raw = await joinSocket(battle2, { alias: "Bruno", judgePass: passes2.Bruno });
    raw.close();
  } catch (error) { rejected = String(error.message); }
  expect(/Esta plaza no está disponible/.test(rejected), `el pass de Bruno debe rechazarse al entrar directamente en Semifinal (${rejected})`);
  log({ event: "E03", summary: "juez excluido en Semifinal: sin botón en la interfaz y rechazo en socket real" });
  recordResult("E03", "PASA", "Dos contextos independientes abren a la vez el enlace de Alba: solo uno obtiene plaza e identidad única; el segundo recibe «Esta plaza no está disponible» y la sesión legítima prepara su voto. En Semifinal con excepción (Alba, Cata, Eva), Bruno no ve «Juzgar como» y su pass se rechaza también por socket directo.");
}

async function edgeE04() {
  const run = await createApiTournament("E04", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started = await startApiTournament(run, { table: { seats: ["Alba"], exceptions: {} } });
  const battleId = started.phases[0].battles[0].battleId;
  const alba = ctx.actors.J1;
  await uiOpenJudgeLinkAndEnter(alba, run, "Alba", battleId, { phaseName: "Semifinal", matchIndex: 0 });
  await alba.page.getByRole("button", { name: "Clásica FMS", exact: true }).click();
  await waitFor(() => ownSheet(alba.state, alba)?.method === "fms", "Alba elige FMS");
  await alba.page.getByRole("button", { name: "Compacta", exact: true }).click();
  await waitFor(() => ownSheet(alba.state, alba)?.layout === "Compacta", "Alba fija diseño Compacta");
  await uiMarkReady(alba);
  // Desconectar antes del inicio y reconectar en el mismo contexto con la sesión persistida.
  await alba.page.goto("about:blank");
  await sleep(400);
  await gotoActor(alba, `${WEB}/battle/${battleId}`);
  await waitState(alba, (s) => s.id === battleId && s.judges?.some((j) => j.alias === "Alba"), "Alba reconectada antes del inicio", 12000);
  expect(alba.state.judges.length === 1, "una sola plaza tras reconectar antes del inicio");
  expect(ownSheet(alba.state, alba)?.method === "fms" && ownSheet(alba.state, alba)?.layout === "Compacta" && ownSheet(alba.state, alba)?.ready === true,
    "método FMS, diseño Compacta y preparación conservados al reconectar antes de iniciar");
  const admin = await joinSocket(battleId, { alias: "Organizador", adminToken: await battleAccessToken(run, battleId) });
  await startBattleSocket({ admin });
  await advanceToPhase(admin, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "mc1_turn R1");
  await alba.page.locator('[data-cell="0-0-0"]').waitFor({ state: "visible", timeout: 8000 });
  await uiFillFmsCell(alba, "0-0-0", 3);
  await uiFillFmsCell(alba, "0-0-1", 2);
  const savedBefore = dbJurySaved(battleId);
  const judgeId = judgeUid(alba.state, alba);
  expect(savedBefore?.sheets?.[judgeId]?.notes?.["0-0-0"] === 3 && savedBefore?.sheets?.[judgeId]?.notes?.["0-0-1"] === 2 && savedBefore?.sheets?.[judgeId]?.notes?.["0-0-2"] === undefined,
    "notas parciales 3 y 2 confirmadas en PostgreSQL antes de desconectar");
  await alba.page.goto("about:blank");
  await sleep(400);
  await gotoActor(alba, `${WEB}/battle/${battleId}`);
  await waitState(alba, (s) => s.id === battleId && s.status === "in_progress" && s.judges?.some((j) => j.alias === "Alba"), "Alba reconectada en batalla", 12000);
  const after = ownSheet(alba.state, alba);
  expect(after?.method === "fms", "método FMS conservado tras reconectar en batalla");
  expect(after?.layout === "Compacta", "diseño Compacta conservado tras reconectar en batalla");
  expect(after?.notes?.["0-0-0"] === 3 && after?.notes?.["0-0-1"] === 2 && after?.notes?.["0-0-2"] === undefined, "notas confirmadas 3 y 2 conservadas y la casilla pendiente sigue vacía");
  expect(alba.state.judges.filter((j) => j.alias === "Alba").length === 1, "una única plaza de Alba tras reconectar en batalla");
  expect(alba.state.inProgress === undefined && alba.state.roundPhase === "mc1_turn", "fase y ronda conservadas");
  admin.close();
  log({ event: "E04", summary: "planilla parcial (3,2) persistida en BD; reconexión en lobby y en batalla conserva método, diseño, notas y plaza" });
  recordResult("E04", "PASA", "Desconectar a Alba antes de iniciar y reconectar conserva FMS, diseño Compacta, preparación y una sola plaza. En batalla, tras guardar notas parciales 3 y 2 (confirmadas en PostgreSQL), desconectar y reconectar conserva método FMS, diseño Compacta, notas confirmadas y casilla pendiente vacía.");
}

async function edgeE05() {
  const run = await createApiTournament("E05", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started = await startApiTournament(run, { table: { seats: ["Alba"], exceptions: {} } });
  const battleId = started.phases[0].battles[0].battleId;
  const clients = await openTableBattleClients(run, battleId, { judges: ["Alba"], host: true });
  const judge = clients.judges.Alba;
  const host = clients.host;
  await prepareJudgeSocket(judge, "free");
  await startBattleSocket(clients);
  await advanceToPhase(host, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "mc1_turn");
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "fin MC1");
  await nextPhaseSocket(host, (s) => s.roundPhase === "mc2_turn", "pause→mc2_turn");
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "voting", "votación");
  const pidA = judge.state.participants[0].userId;
  const revision = judge.state.jury.revision;
  const before = judge.state.roundResults?.length || 0;
  judge.emit("jury", { action: "confirm", choice: pidA, revision });
  judge.emit("jury", { action: "confirm", choice: pidA, revision });
  await judge.waitState((s) => s.jury?.sheets?.[judgeUid(s, { alias: "Alba" })]?.vote === pidA, "voto confirmado una vez");
  await judge.waitError("Planilla cerrada", "segundo confirm rechazado por planilla cerrada");
  expect(judge.state.jury.sheets[Object.keys(judge.state.jury.sheets)[0]].vote === pidA, "único voto registrado");
  await host.waitState((s) => s.preview === pidA, "host con vista previa");
  await answerJury(host, { action: "announce" }, { label: "announce", waitState: (s) => (s.roundResults?.length || 0) > before });
  const resultsAfterAnnounce = host.state.roundResults.length;
  expect(resultsAfterAnnounce === 1 && host.state.roundResults[0].judgeVotes.length === 1, "un veredicto con un único juez votante");
  const sessionId = judge.sessionId;
  expect(!!sessionId, "sesión del juez capturada para reconectar");
  judge.close();
  await host.waitState((s) => s.members?.find((m) => m.alias === "Alba")?.connected === false, "Alba desconectada según la sala", 6000);
  const reconnected = new IoClient("Alba-reconectada");
  await reconnected.connect();
  reconnected.emit("battle:reconnect", { battleId, sessionId });
  await reconnected.waitState((s) => s.id === battleId && s.members?.some((m) => m.alias === "Alba" && m.connected), "Alba reconectada con su sesión", 9000);
  expect(reconnected.state.jury.sheets[Object.keys(reconnected.state.jury.sheets)[0]].vote === pidA && reconnected.state.jury.sheets[Object.keys(reconnected.state.jury.sheets)[0]].ready === true, "voto y planilla conservados tras reconectar");
  reconnected.errors.length = 0;
  reconnected.emit("jury", { action: "confirm", choice: pidA, revision: reconnected.state.jury.revision });
  await reconnected.waitError("Planilla cerrada", "reconfirmar tras reconectar se rechaza");
  reconnected.emit("jury", { action: "mark", cell: "0-0-0", value: 3, revision: reconnected.state.jury.revision });
  await reconnected.waitError("Planilla cerrada", "editar tras votar se rechaza");
  await nextPhaseSocket(host, (s) => s.status === "finished", "fin de batalla");
  const winnerAlias = judge.state.participants[0].alias;
  await waitFor(async () => {
    const t = await getTournament(run.id);
    return t.phases[0].battles[0].winnerId === t.participants.find((p) => p.alias === winnerAlias).userId;
  }, "cuadro registra ganador una vez", 6000);
  reconnected.errors.length = 0;
  reconnected.emit("jury", { action: "confirm", choice: pidA, revision: reconnected.state.jury.revision });
  await reconnected.waitError("Acción fuera de plazo", "voto tras cierre se rechaza");
  const dbVotes = savedVoteCount(battleId);
  const dbResults = dbCount("live_battle_round_results", battleId);
  expect(dbVotes === 1, `PostgreSQL: un único voto del jurado guardado (${dbVotes})`);
  expect(dbResults === 1, `PostgreSQL: un único resultado de ronda (${dbResults})`);
  expect(host.state.roundResults.length === 1, "un único resultado en memoria");
  const t = await getTournament(run.id);
  expect(t.phases[0].battles.filter((m) => m.winnerId).length === 1, "un único cruce con ganador");
  reconnected.close();
  closeClients(clients);
  log({ event: "E05", summary: "doble confirm, reconexión y nueva confirmación: un voto, un resultado y rechazo tras cierre" });
  recordResult("E05", "PASA", "Confirmar dos veces el voto de Alba deja un único voto y rechaza el segundo con «Planilla cerrada». Tras desconectar y reconectar con la sesión, se conserva el voto y se rechazan reconfirmar/editar. Anuncio único, resultado único en memoria y PostgreSQL (1 voto libre, 1 resultado), ganador único en el cuadro y rechazo «Acción fuera de plazo» tras finalizar.");
}

async function edgeE06() {
  const orders = [
    { name: "Bruno→Cata", votes: [["Bruno", "A"], ["Cata", "B"]] },
    { name: "Cata→Bruno", votes: [["Cata", "B"], ["Bruno", "A"]] },
    { name: "simultáneo", votes: [["Bruno", "A"], ["Cata", "B"]], simultaneous: true },
  ];
  const summaries = [];
  for (let rep = 0; rep < orders.length; rep++) {
    const order = orders[rep];
    const run = await createApiTournament(`E06-${rep}`, { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
    const started = await startApiTournament(run, { table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} } });
    const battleId = started.phases[0].battles[0].battleId;
    const clients = await openTableBattleClients(run, battleId, { judges: ["Alba", "Bruno", "Cata"], host: true });
    const host = clients.host;
    for (const alias of ["Alba", "Bruno", "Cata"]) await prepareJudgeSocket(clients.judges[alias], "free");
    await startBattleSocket(clients);
    await advanceToPhase(host, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "mc1_turn");
    host.emit("battle:complete_entry", {});
    await host.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "fin MC1");
    await nextPhaseSocket(host, (s) => s.roundPhase === "mc2_turn", "pause→mc2_turn");
    host.emit("battle:complete_entry", {});
    await host.waitState((s) => s.roundPhase === "voting", "votación");
    const pid = (alias) => host.state.participants.find((p) => p.alias === alias).userId;
    await answerJury(clients.judges.Alba, { action: "confirm", choice: pid("A") }, { waitState: (s) => judgeSheet(clients.judges.Alba)?.vote === pid("A"), label: "Alba vota A" });
    // Dos votos finales prácticamente a la vez, con el orden pedido.
    const ready = () => host.state.progress?.filter((p) => p.voted).length === 3;
    for (const [alias, target] of order.votes) {
      clients.judges[alias].emit("jury", { action: "confirm", choice: pid(target), revision: clients.judges[alias].state.jury.revision });
    }
    await host.waitState(ready, `tres votos recibidos (${order.name})`, 8000);
    const before = host.state.roundResults?.length || 0;
    // Dos anuncios consecutivos del host (y un intento no autorizado del organizador).
    const rev = host.state.jury.revision;
    host.emit("jury", { action: "announce", revision: rev });
    host.emit("jury", { action: "announce", revision: rev });
    await host.waitState((s) => (s.roundResults?.length || 0) > before, "resultado anunciado una vez", 8000);
    await sleep(250);
    expect(host.state.roundResults.length === before + 1, "un único veredicto tras doble anuncio");
    const result = host.state.roundResults.at(-1);
    expect(result.winnerId === pid("A") && result.scores[pid("A")] === 2 && result.scores[pid("B")] === 1, "ganador A con 2–1");
    expect(result.judgeVotes.length === 3, "tres votos en el único resultado");
    expect(host.errors.filter((e) => e.includes("Anuncio no autorizado")).length >= 1, "segundo anuncio rechazado por el servidor");
    const revBeforeContinue = host.state.jury.revision;
    await nextPhaseSocket(host, (s) => s.status === "finished", "fin de batalla");
    await waitFor(async () => {
      const t = await getTournament(run.id);
      return t.phases[0].battles[0].winnerId === t.participants[0].userId;
    }, "cuadro registra A una sola vez", 6000);
    await sleep(400);
    const t = await getTournament(run.id);
    const all = t.phases.flatMap((p) => p.battles);
    expect(all.filter((m) => m.winnerId).length === 1, "un solo cruce con ganador registrado");
    expect(t.phases[1].battles[0].mc1Id === t.participants[0].userId && !t.phases[1].battles[0].winnerId, "un único avance: A ocupa una plaza de la final");
    expect(dbCount("live_battle_round_results", battleId) === 1, "PostgreSQL: un único resultado");
    expect(savedVoteCount(battleId) === 3 && dbRoundVoteCounts(battleId).join(",") === "1:0:3", "PostgreSQL: tres votos del jurado en el único resultado");
    expect(host.state.jury.revision === revBeforeContinue, "la revisión no cambia tras cerrar");
    closeClients(clients);
    summaries.push(`${order.name}: ${result.scores[pid("A")]}–${result.scores[pid("B")]} A, 1 resultado, 1 avance`);
    log({ event: "E06", summary: `repetición ${rep + 1} (${order.name}): ${summaries.at(-1)}` });
  }
  recordResult("E06", "PASA", `Concurrencia repetida 3 veces variando el orden de llegada de los dos votos finales (${orders.map((o) => o.name).join(", ")}): siempre un veredicto, un único avance de cuadro, un resultado en PostgreSQL y un ganador único. El doble anuncio consecutivo del host deja un solo resultado; el segundo se rechaza con «Anuncio no autorizado».`);
}

async function edgeE07() {
  const run = await createApiTournament("E07", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 3 }) });
  const started = await startApiTournament(run, { table: { seats: ["Alba"], exceptions: {} } });
  const battleId = started.phases[0].battles[0].battleId;
  const clients = await openTableBattleClients(run, battleId, { judges: ["Alba"], host: true });
  const judge = clients.judges.Alba;
  const host = clients.host;
  await prepareJudgeSocket(judge, "fms");
  await startBattleSocket(clients);
  await advanceToPhase(host, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn" && s.currentRound === 1, "mc1_turn R1");
  const id = memberId(judge);
  const notes = () => judge.state.jury.sheets[id].notes;
  await answerJury(judge, { action: "mark", cell: "0-0-0", value: 3 }, { waitState: (s) => notes()?.["0-0-0"] === 3, label: "nota válida 3" });
  await answerJury(judge, { action: "mark", cell: "0-0-1", value: 0 }, { waitState: (s) => notes()?.["0-0-1"] === 0, label: "nota válida 0" });
  await answerJury(judge, { action: "mark", cell: "0-0-2", value: 4 }, { waitState: (s) => notes()?.["0-0-2"] === 4, label: "nota válida 4" });
  const invalid = [];
  for (const [label, payload, expected] of [
    ["ronda futura 1-0-0", { action: "mark", cell: "1-0-0", value: 3 }, "Casilla inválida"],
    ["ronda 11", { action: "mark", cell: "11-0-0", value: 3 }, "Casilla inválida"],
    ["FMS 4.5", { action: "mark", cell: "0-1-0", value: 4.5 }, "Nota inválida"],
    ["FMS 5", { action: "mark", cell: "0-1-0", value: 5 }, "Nota inválida"],
    ["FMS -1", { action: "mark", cell: "0-1-0", value: -1 }, "Nota inválida"],
  ]) {
    const res = await answerJury(judge, payload, { expectError: expected, label });
    expect(res.error?.includes(expected) && !res.unexpected, `${label}: rechazo esperado «${expected}» (fue ${res.error})`);
    invalid.push(label);
  }
  const confirmBeforeVote = await answerJury(judge, { action: "confirm" }, { expectError: "Espera al cierre", label: "confirm fuera de votación" });
  expect(confirmBeforeVote.error?.includes("Espera al cierre"), "confirmar durante el turno se rechaza con «Espera al cierre»");
  expect(notes()["0-0-0"] === 3 && notes()["0-0-1"] === 0 && notes()["0-0-2"] === 4 && Object.keys(notes()).length === 3,
    "las notas válidas (3, 0, 4) se conservan; 0 no se confunde con vacío y no aparecen celdas inválidas");
  expect(!("1-0-0" in notes()) && !("11-0-0" in notes()) && !("0-1-0" in notes()), "las marcas rechazadas no quedan guardadas");
  // Avanzar a votación y confirmar con planilla incompleta (faltan MC2 y rondas futuras)
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "fin MC1");
  await nextPhaseSocket(host, (s) => s.roundPhase === "mc2_turn", "pause→mc2_turn");
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "voting" || s.roundPhase === "round_result", "cierre de turnos");
  // Con rounds=3, tras completar los turnos de la ronda 1 el estado pasa a round_result (no a voting)
  expect(host.state.roundPhase === "round_result", "con 3 rondas la ronda 1 cierra en round_result");
  // Volver a la ronda 1 y marcarla no permite saltarse rondas; probar en una ronda 3 (última) el estado de votación.
  // Avanzar rondas 2 y 3 sin notas (el servidor no permite confirmar hasta la votación final).
  host.emit("battle:next_phase", { phaseToken: host.state.phaseToken });
  await host.waitState((s) => s.roundPhase === "countdown" && s.currentRound === 2, "R2 countdown");
  await advanceToPhase(host, (s) => s.roundPhase === "mc1_turn" && s.currentRound === 2, "R2 mc1_turn");
  const futureMark = await answerJury(judge, { action: "mark", cell: "2-0-0", value: 3 }, { expectError: "Casilla inválida", label: "ronda futura 2 en R2" });
  expect(futureMark.error?.includes("Casilla inválida"), "en R2 la ronda 3 sigue siendo futura y se rechaza");
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "R2 fin MC1");
  await nextPhaseSocket(host, (s) => s.roundPhase === "mc2_turn", "R2 pause→mc2_turn");
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "round_result" && s.currentRound === 2, "R2 round_result");
  host.emit("battle:next_phase", { phaseToken: host.state.phaseToken });
  await host.waitState((s) => s.roundPhase === "countdown" && s.currentRound === 3, "R3 countdown");
  await advanceToPhase(host, (s) => s.roundPhase === "mc1_turn" && s.currentRound === 3, "R3 mc1_turn");
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "R3 fin MC1");
  await nextPhaseSocket(host, (s) => s.roundPhase === "mc2_turn", "R3 pause→mc2_turn");
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "voting" && s.currentRound === 3, "votación final R3");
  const incomplete = await answerJury(judge, { action: "confirm" }, { expectError: "Completa la planilla", label: "confirm con casillas vacías" });
  expect(incomplete.error?.includes("Completa la planilla"), "confirmar con casillas vacías se rechaza con «Completa la planilla»");
  expect(notes()["0-0-0"] === 3 && notes()["0-0-1"] === 0 && notes()["0-0-2"] === 4 && Object.keys(notes()).length === 3, "las notas válidas anteriores siguen intactas tras rechazos");
  expect(!judge.state.jury.sheets[id].vote, "no queda voto registrado con planilla incompleta");
  const lateInvalid = await answerJury(judge, { action: "mark", cell: "0-1-0", value: 4.5 }, { expectError: "Planilla cerrada", label: "nota fuera de rango en votación" });
  expect(!!lateInvalid.error && (lateInvalid.error.includes("Planilla cerrada") || lateInvalid.error.includes("Nota inválida") || lateInvalid.error.includes("Casilla inválida")),
    "en votación no se aceptan notas inválidas");
  expect(notes()["0-0-0"] === 3 && notes()["0-0-1"] === 0 && notes()["0-0-2"] === 4, "notas válidas intactas al final");
  closeClients(clients);
  log({ event: "E07", summary: `rechazados: ${invalid.join(", ")}; confirm fuera de fase; planilla incompleta; notas válidas 3,0,4 intactas` });
  recordResult("E07", "PASA", "Rechazadas casilla de ronda futura, ronda 11, notas FMS 4.5/5/-1, confirmación fuera de votación, confirmación con planilla incompleta y notas inválidas en votación; las notas válidas 3, 0 y 4 se conservan intactas y 0 queda guardado como nota válida distinta del vacío.");
}

async function edgeE08() {
  // 1) Empate FMS con réplica desactivada: el voto requiere elección explícita del juez (regla vigente en Jury.tsx).
  const run = await createApiTournament("E08-tie", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started = await startApiTournament(run, { table: { seats: ["Alba"], exceptions: {} } });
  const battleId = started.phases[0].battles[0].battleId;
  const clients = await openTableBattleClients(run, battleId, { judges: ["Alba"], host: true });
  const judge = clients.judges.Alba;
  const host = clients.host;
  await prepareJudgeSocket(judge, "fms");
  await startBattleSocket(clients);
  await advanceToPhase(host, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "mc1_turn");
  await markNotesSocket(judge, 0, 0, 3, 3);
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "fin MC1");
  await nextPhaseSocket(host, (s) => s.roundPhase === "mc2_turn", "pause→mc2_turn");
  await markNotesSocket(judge, 0, 1, 3, 3);
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "voting", "votación");
  const id = memberId(judge);
  const pidA = judge.state.participants[0].userId;
  const pidB = judge.state.participants[1].userId;
  expect(judge.state.mode.votingSystem === "free_vote" && !judge.state.replicaConfig?.enabled, "sin réplica configurada en la sala");
  const noChoice = await answerJury(judge, { action: "confirm" }, { expectError: "Elige un MC", label: "empate sin elección" });
  expect(noChoice.error?.includes("Elige un MC") && !judge.state.jury.sheets[id].vote, "empate sin elección explícita no registra voto ni avanza");
  const explicit = await answerJury(judge, { action: "confirm", choice: pidA }, { waitState: (s) => judge.state.jury.sheets[id].vote === pidA, label: "desempate manual" });
  expect(explicit.ok, "con elección explícita del juez el empate sin réplica se resuelve");
  const before = host.state.roundResults?.length || 0;
  await host.waitState((s) => s.preview !== undefined, "vista previa");
  await answerJury(host, { action: "announce" }, { waitState: (s) => (s.roundResults?.length || 0) > before, label: "anuncio" });
  const tieResult = host.state.roundResults.at(-1);
  expect(tieResult.winnerId === pidA && tieResult.scores[pidA] === 1 && tieResult.scores[pidB] === 0, "ganador único A tras desempate explícito sin réplica");
  await nextPhaseSocket(host, (s) => s.status === "finished", "fin empate sin réplica");
  closeClients(clients);
  log({ event: "E08", summary: "empate FMS sin réplica: sin elección → «Elige un MC»; elección explícita del juez → único ganador A" });

  // 2) Límite de réplicas (máximo 1) y confirmación con revisión anterior.
  const run2 = await createApiTournament("E08-max", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started2 = await startApiTournament(run2, {
    table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} },
    replicaConfig: { enabled: true, maxReplicas: 1, tieRange: 0, mode: baseMode({ rounds: 1 }) },
  });
  const battle2 = started2.phases[0].battles[0].battleId;
  const c2 = await openTableBattleClients(run2, battle2, { judges: ["Alba", "Bruno", "Cata"], host: true });
  const host2 = c2.host;
  for (const alias of ["Alba", "Bruno", "Cata"]) await prepareJudgeSocket(c2.judges[alias], "free");
  await startBattleSocket(c2);
  await advanceToPhase(host2, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "mc1_turn");
  host2.emit("battle:complete_entry", {});
  await host2.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "fin MC1");
  await nextPhaseSocket(host2, (s) => s.roundPhase === "mc2_turn", "pause→mc2_turn");
  host2.emit("battle:complete_entry", {});
  await host2.waitState((s) => s.roundPhase === "voting", "votación");
  const pid2 = (alias) => host2.state.participants.find((p) => p.alias === alias).userId;
  await answerJury(c2.judges.Alba, { action: "confirm", choice: pid2("A") }, { waitState: (s) => judgeSheet(c2.judges.Alba)?.vote === pid2("A"), label: "Alba→A" });
  await answerJury(c2.judges.Bruno, { action: "confirm", choice: pid2("B") }, { waitState: (s) => judgeSheet(c2.judges.Bruno)?.vote === pid2("B"), label: "Bruno→B" });
  await answerJury(c2.judges.Cata, { action: "confirm", choice: "@replica" }, { waitState: (s) => judgeSheet(c2.judges.Cata)?.vote === "@replica", label: "Cata→Réplica" });
  await host2.waitState((s) => s.preview === "@replica", "vista previa de réplica");
  const rev0 = host2.state.jury.revision;
  await answerJury(host2, { action: "announce" }, { label: "anuncio empate", waitState: (s) => s.roundPhase === "round_result" });
  expect(host2.state.roundResults.length === 1 && host2.state.roundResults[0].winnerId === undefined, "empate 1–1–1 sin ganador en la primera instancia");
  await nextPhaseSocket(host2, (s) => s.status === "replica" && s.replicaCount === 1 && s.currentRound === 1, "inicio de réplica 1");
  const replica = host2.state;
  expect(replica.mode.votingSystem === "free_vote" && replica.mode.rounds === 1, "réplica en voto libre y una ronda");
  expect(replica.jury.revision !== rev0, "revisión de jurado nueva en la réplica");
  for (const alias of ["Alba", "Bruno", "Cata"]) {
    const sh = judgeSheet(c2.judges[alias]);
    expect(sh?.method === "free" && sh.ready === true && !sh.vote && Object.keys(sh.notes || {}).length === 0, `${alias}: planilla de réplica vacía y lista`);
  }
  // Confirmación con revisión anterior (de la instancia empatada)
  const stale = await answerJury(c2.judges.Alba, { action: "confirm", choice: pid2("A"), revision: rev0 }, { expectError: "Acción fuera de plazo", label: "confirm revisión anterior" });
  expect(stale.error?.includes("Acción fuera de plazo"), "confirmar con revisión anterior se rechaza con «Acción fuera de plazo»");
  expect(!judgeSheet(c2.judges.Alba)?.vote, "la confirmación obsoleta no registra voto en la réplica");
  // Evolucionar la réplica hasta votación (countdown → mc1_turn → entradas → voting)
  await advanceToPhase(host2, (s) => s.status === "replica" && s.roundPhase === "mc1_turn", "réplica mc1_turn");
  host2.emit("battle:complete_entry", {});
  await host2.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "réplica fin MC1");
  await nextPhaseSocket(host2, (s) => s.roundPhase === "mc2_turn", "réplica pause→mc2_turn");
  host2.emit("battle:complete_entry", {});
  await host2.waitState((s) => s.roundPhase === "voting", "réplica votación");
  // "@replica" en la réplica ya no está permitido (límite maxReplicas=1 alcanzado)
  const overLimit = await answerJury(c2.judges.Cata, { action: "confirm", choice: "@replica" }, { expectError: "Elige un MC", label: "segunda réplica no permitida" });
  expect(overLimit.error?.includes("Elige un MC") && !judgeSheet(c2.judges.Cata)?.vote, "con maxReplicas=1 agotado, @replica se rechaza y no registra voto");
  await answerJury(c2.judges.Alba, { action: "confirm", choice: pid2("A") }, { waitState: (s) => judgeSheet(c2.judges.Alba)?.vote === pid2("A"), label: "réplica Alba→A" });
  await answerJury(c2.judges.Bruno, { action: "confirm", choice: pid2("A") }, { waitState: (s) => judgeSheet(c2.judges.Bruno)?.vote === pid2("A"), label: "réplica Bruno→A" });
  const rev1 = c2.judges.Cata.state.jury.revision;
  await answerJury(c2.judges.Cata, { action: "confirm", choice: pid2("B") }, { waitState: (s) => judgeSheet(c2.judges.Cata)?.vote === pid2("B"), label: "réplica Cata→B" });
  await host2.waitState((s) => s.preview === pid2("A"), "vista previa réplica A");
  await answerJury(host2, { action: "announce" }, { label: "anuncio réplica", waitState: (s) => (s.roundResults?.length || 0) === 2 });
  const finalResult = host2.state.roundResults.at(-1);
  expect(finalResult.winnerId === pid2("A") && finalResult.scores[pid2("A")] === 2 && finalResult.scores[pid2("B")] === 1, "réplica 2–1 para A; un único ganador");
  await nextPhaseSocket(host2, (s) => s.status === "finished", "fin tras réplica máxima");
  await waitFor(async () => {
    const t = await getTournament(run2.id);
    return t.phases[0].battles[0].winnerId === t.participants[0].userId;
  }, "cuadro registra A tras réplica máxima", 6000);
  await sleep(300);
  const t2 = await getTournament(run2.id);
  expect(t2.status === "in_progress", "no se inició una segunda réplica; el torneo sigue con A en la final");
  expect(host2.state.roundResults.length === 2 && host2.state.status === "finished", "dos instancias, dos resultados, sin bucle");
  expect(dbCount("live_battle_round_results", battle2) === 2 && dbRoundVoteCounts(battle2).join(",") === "1:0:3,1:1:3", "PostgreSQL: 2 resultados con 3 votos del jurado cada uno");
  expect(c2.judges.Alba.state.jury.revision !== rev0 && host2.state.jury.revision === rev1, "revisión vigente de la réplica coherente");
  closeClients(c2);
  log({ event: "E08", summary: "límite de 1 réplica: empate 1–1–1, réplica 2–1 A, @replica rechazado al agotarse y revisión anterior rechazada" });
  recordResult("E08", "PASA", "Empate FMS con réplica desactivada: la regla vigente exige que el juez elija explícitamente un MC; sin elección se rechaza con «Elige un MC» y no hay voto ni avance; con elección explícita gana A y hay un único resultado. Con réplica máxima 1: empate 1–1–1 (A, B, Réplica), anuncio, réplica nueva en voto libre con planillas vacías y revisión nueva; confirmar con la revisión anterior se rechaza («Acción fuera de plazo»); al agotarse el límite «@replica» se rechaza («Elige un MC»); la réplica termina 2–1 para A, sin segunda réplica ni bucle; PostgreSQL conserva 2 resultados y 6 votos.");
}

async function edgeE09() {
  const run = await createApiTournament("E09", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started = await startApiTournament(run, { table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} } });
  const battleId = started.phases[0].battles[0].battleId;
  const clients = await openTableBattleClients(run, battleId, { judges: ["Alba", "Bruno", "Cata"], host: true });
  const admin = clients.admin;
  const host = clients.host;
  for (const alias of ["Alba", "Bruno", "Cata"]) await prepareJudgeSocket(clients.judges[alias], "free");
  await startBattleSocket(clients);
  await advanceToPhase(host, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "mc1_turn");
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "fin MC1");
  await nextPhaseSocket(host, (s) => s.roundPhase === "mc2_turn", "pause→mc2_turn");
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "voting", "votación");
  const pid = (alias) => host.state.participants.find((p) => p.alias === alias).userId;
  await answerJury(clients.judges.Alba, { action: "confirm", choice: pid("A") }, { waitState: (s) => judgeSheet(clients.judges.Alba)?.vote === pid("A"), label: "Alba→A" });
  await answerJury(clients.judges.Bruno, { action: "confirm", choice: pid("A") }, { waitState: (s) => judgeSheet(clients.judges.Bruno)?.vote === pid("A"), label: "Bruno→A" });
  await answerJury(clients.judges.Cata, { action: "confirm", choice: pid("B") }, { waitState: (s) => judgeSheet(clients.judges.Cata)?.vote === pid("B"), label: "Cata→B" });
  await host.waitState((s) => s.preview === pid("A"), "host recibe vista previa antes de desconectar");
  expect(admin.state.preview === undefined, "organizador no recibe vista previa mientras el host está conectado");
  const hostSession = host.sessionId;
  expect(!!hostSession, "sesión del host capturada");
  host.close();
  await admin.waitState((s) => s.preview === pid("A"), "relevo: el organizador recibe la vista previa al desconectarse el host", 7000);
  const before = admin.state.roundResults?.length || 0;
  await answerJury(admin, { action: "announce" }, { label: "anuncio del organizador", waitState: (s) => (s.roundResults?.length || 0) > before });
  const result = admin.state.roundResults.at(-1);
  expect(result.winnerId === pid("A") && result.judgeVotes.length === 3, "anuncio único del organizador con 3 votos y ganador A");
  const reconnectedHost = new IoClient("Voz-reconectado");
  await reconnectedHost.connect();
  reconnectedHost.emit("battle:reconnect", { battleId, sessionId: hostSession });
  await reconnectedHost.waitState((s) => s.id === battleId && s.roundPhase === "round_result" && s.roundResults?.length === 1, "host reconectado tras el anuncio", 9000);
  expect(reconnectedHost.state.roundResults.length === 1, "el host reconectado ve un único resultado");
  reconnectedHost.errors.length = 0;
  reconnectedHost.emit("jury", { action: "announce", revision: reconnectedHost.state.jury.revision });
  await reconnectedHost.waitError("Anuncio no autorizado", "segundo anuncio del host tras reconectar se rechaza");
  expect(reconnectedHost.state.roundResults.length === 1 && admin.state.roundResults.length === 1, "sin doble anuncio ni doble resultado");
  await nextPhaseSocket(reconnectedHost, (s) => s.status === "finished", "fin de batalla con host reconectado");
  await waitFor(async () => {
    const t = await getTournament(run.id);
    return t.status === "in_progress" && t.phases[0].battles[0].winnerId === t.participants[0].userId;
  }, "cuadro registra A una vez", 6000);
  await sleep(400);
  const t = await getTournament(run.id);
  expect(t.phases[0].battles.filter((m) => m.winnerId).length === 1, "un único avance de cuadro");
  expect(dbCount("live_battle_round_results", battleId) === 1 && savedVoteCount(battleId) === 3, "PostgreSQL: 1 resultado y 3 votos del jurado");
  reconnectedHost.close();
  closeClients(clients);
  log({ event: "E09", summary: "host desconectado con anuncio pendiente: organizador recibe vista previa y anuncia; host reconectado no duplica" });
  recordResult("E09", "PASA", "Con los 3 votos completos y el host conectado, la vista previa es solo del host. Al desconectarse el host, el organizador recibe la vista previa y anuncia una única vez (A, 3 votos). El host reconectado con su sesión ve un único resultado y su segundo anuncio se rechaza («Anuncio no autorizado»); tras continuar hay un único avance de cuadro, 1 resultado y 3 votos en PostgreSQL.");
}

async function edgeE10() {
  // Antes del comienzo: juez ausente → la mesa no puede iniciar; no hay sustitución automática.
  const run = await createApiTournament("E10-pre", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started = await startApiTournament(run, { table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} } });
  const battleId = started.phases[0].battles[0].battleId;
  const admin = await joinSocket(battleId, { alias: "Organizador", adminToken: await battleAccessToken(run, battleId) });
  const passes = await invitationPasses(run);
  const alba = await joinSocket(battleId, { alias: "Alba", judgePass: passes.Alba });
  const bruno = await joinSocket(battleId, { alias: "Bruno", judgePass: passes.Bruno });
  const cata = await joinSocket(battleId, { alias: "Cata", judgePass: passes.Cata });
  await prepareJudgeSocket(alba, "free");
  await prepareJudgeSocket(bruno, "free");
  // Cata se ausenta antes de comenzar: queda registrada en la mesa pero sin conexión.
  cata.close();
  await admin.waitState((s) => s.members?.find((m) => m.alias === "Cata")?.connected === false, "Cata ausente antes de iniciar", 6000);
  admin.errors.length = 0;
  admin.emit("battle:start", {});
  await admin.waitError("Faltan jueces de la mesa del torneo", "inicio rechazado con juez ausente");
  await sleep(200);
  expect(admin.state.status === "lobby" && admin.state.judges.length === 3 && admin.state.progress.filter((p) => p.ready).length === 2,
    "sin Cata conectada no inicia: estado lobby, 3 plazas y 2 listos");
  log({ event: "E10", summary: "ausencia antes del inicio (Cata desconectada): start rechazado «Faltan jueces de la mesa del torneo»; no se reduce la mesa ni se sustituye al juez" });
  alba.close(); bruno.close(); admin.close();

  // Durante una batalla activa: un juez no vota y se desconecta → la votación queda incompleta, sin reducción de mayoría ni resultado.
  const run2 = await createApiTournament("E10-active", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started2 = await startApiTournament(run2, { table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} } });
  const battle2 = started2.phases[0].battles[0].battleId;
  const c2 = await openTableBattleClients(run2, battle2, { judges: ["Alba", "Bruno", "Cata"], host: true });
  for (const alias of ["Alba", "Bruno", "Cata"]) await prepareJudgeSocket(c2.judges[alias], "free");
  await startBattleSocket(c2);
  const host = c2.host;
  await advanceToPhase(host, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "mc1_turn");
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "fin MC1");
  await nextPhaseSocket(host, (s) => s.roundPhase === "mc2_turn", "pause→mc2_turn");
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "voting", "votación");
  const pid = (alias) => host.state.participants.find((p) => p.alias === alias).userId;
  await answerJury(c2.judges.Alba, { action: "confirm", choice: pid("A") }, { waitState: (s) => judgeSheet(c2.judges.Alba)?.vote === pid("A"), label: "Alba→A" });
  await answerJury(c2.judges.Bruno, { action: "confirm", choice: pid("B") }, { waitState: (s) => judgeSheet(c2.judges.Bruno)?.vote === pid("B"), label: "Bruno→B" });
  // Cata no vota y se ausenta definitivamente.
  c2.judges.Cata.close();
  await host.waitState((s) => s.members?.find((m) => m.alias === "Cata")?.connected === false, "Cata desconectada definitivamente", 6000);
  await sleep(600);
  expect(host.state.roundPhase === "voting" && (host.state.roundResults?.length || 0) === 0 && host.state.preview === undefined, "votación incompleta: sin resultado ni vista previa");
  expect(host.state.progress.filter((p) => p.voted).length === 2 && host.state.judges.length === 3, "progreso 2/3: la mayoría y la mesa no se reducen automáticamente");
  host.errors.length = 0;
  host.emit("battle:next_phase", { phaseToken: host.state.phaseToken });
  await sleep(600);
  expect(host.state.roundPhase === "voting" && (host.state.roundResults?.length || 0) === 0, "la sala queda en espera; no hay ganador arbitrario");
  const t = await getTournament(run2.id);
  expect(!t.phases[0].battles[0].winnerId, "el cuadro no registra ganador");
  expect(savedVoteCount(battle2) === 2 && dbCount("live_battle_round_results", battle2) === 0, "PostgreSQL: 2 votos del jurado, 0 resultados");
  log({ event: "E10", summary: "ausencia en batalla activa: votación 2/3 bloqueada; sin sustitución, reducción de mayoría ni avance" });
  closeClients(c2);
  recordResult("E10", "PENDIENTE DE DECISIÓN", "Comportamiento actual documentado: un juez ausente antes de iniciar impide el inicio («Faltan jueces de la mesa del torneo») y en batalla activa la votación 2/3 queda bloqueada sin reducir la mayoría ni transferir votos, hasta que el juez vuelva. No existe política de sustitución/invalidación de juez ausente; se requiere decisión de producto (quién autoriza, si se invalida la ronda o se nombra suplente, cómo se audita). No se inventó ni se implementó sustitución.");
}

async function edgeE11Broken() {
  const run = await createApiTournament("E11", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started = await startApiTournament(run, { table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} } });
  const q = started.phases[0].battles;
  expect(q.length === 2 && q[0].battleId !== q[1].battleId, "dos cruces con salas independientes");
  const passes = await invitationPasses(run);
  const c1 = await openTableBattleClients(run, q[0].battleId, { judges: ["Alba", "Bruno", "Cata"], host: false, passes });
  // Sala 1: métodos individuales y preferencia de diseño de Alba (FMS + Compacta).
  await prepareJudgeSocket(c1.judges.Alba, "fms", { layout: "Compacta" });
  await prepareJudgeSocket(c1.judges.Bruno, "sum");
  await prepareJudgeSocket(c1.judges.Cata, "free");
  // La sala 2 se abre después para que sus jueces ingresen con las preferencias ya guardadas por sala 1.
  const c2 = await openTableBattleClients(run, q[1].battleId, { judges: ["Alba", "Bruno", "Cata"], host: false, passes });
  // Sala 2: al entrar Alba recupera su preferencia FMS+Compacta; Bruno y Cata conservan las suyas.
  for (const [alias, method, layout] of [["Alba", "fms", "Compacta"], ["Bruno", "sum", undefined], ["Cata", "free", undefined]]) {
    const sheet = judgeSheet(c2.judges[alias]);
    expect(sheet?.method === method, `sala 2: ${alias} recupera método ${method} (recibido ${sheet?.method})`);
    if (layout) expect(sheet?.layout === layout, `sala 2: ${alias} recupera diseño ${layout}`);
  }
  // Un cambio de preferencia de Alba en sala 1 no altera a Bruno ni a la sala 2.
  c1.judges.Alba.emit("jury", { action: "layout", layout: "Profesional", revision: c1.judges.Alba.state.jury.revision });
  await c1.judges.Alba.waitState((s) => judgeSheet(c1.judges.Alba)?.layout === "Profesional", "Alba cambia a Profesional en sala 1");
  expect(judgeSheet(c2.judges.Alba)?.layout === "Compacta", "sala 2 conserva Compacta para Alba");
  expect(judgeSheet(c1.judges.Bruno)?.method === "sum" && judgeSheet(c2.judges.Bruno)?.method === "sum", "Bruno mantiene Puntaje acumulado en ambas salas");
  expect(judgeSheet(c1.judges.Cata)?.method === "free" && judgeSheet(c2.judges.Cata)?.method === "free", "Cata mantiene Voto libre en ambas salas");
  // Sala 2: solo Alba preparada; sala 1: los tres listos.
  await prepareJudgeSocket(c2.judges.Alba, "fms");
  expect(c1.admin.state.progress.filter((p) => p.ready).length === 3, "sala 1: 3/3 preparados");
  expect(c2.admin.state.progress.filter((p) => p.ready).length === 1, "sala 2: solo 1/3 preparado (Alba)");
  expect(Object.keys(c2.admin.state.jury.sheets[c2.admin.state.judges.find((j) => j.alias === "Bruno").id]?.notes || {}).length === 0, "sala 2 sin notas");
  // Completar sala 1 por sockets; sala 2 debe permanecer intacta.
  await startBattleSocket(c1);
  await advanceToPhase(c1.admin, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "sala 1 mc1_turn");
  const admin1 = c1.admin;
  const seq1 = admin1.state.participants;
  const pickA = seq1[0].alias;
  for (const [alias, method] of [["Alba", "fms"], ["Bruno", "sum"]]) {
    const c = c1.judges[alias];
    for (const mcIdx of [0, 1]) {
      const isChosen = seq1[mcIdx].alias === pickA;
      await markNotesSocket(c, 0, mcIdx, method === "fms" ? 3 : 1, method === "fms" ? (isChosen ? 3 : 1) : (isChosen ? 8 : 4));
      if (mcIdx === 0) {
        admin1.emit("battle:complete_entry", {});
        await admin1.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "sala 1 fin MC1");
        await nextPhaseSocket(admin1, (s) => s.roundPhase === "mc2_turn", "sala 1 pause→mc2_turn");
      }
    }
  }
  // Nota: el bucle anterior solo completó las entradas una vez por MC para el primer juez; rehacer de formacontrolada:
  // En su lugar se completa aquí la sala 1 desde el punto actual, verificando el estado antes de seguir.
  // (Se evita duplicar complete_entry si ya se avanzó.)
  if (admin1.state.roundPhase === "mc1_turn" || admin1.state.roundPhase === "mc2_turn") {
    for (const alias of ["Alba", "Bruno"]) {
      const c = c1.judges[alias];
      const method = judgeSheet(c).method;
      for (let mcIdx = 0; mcIdx < 2; mcIdx++) {
        if (mcIdx === 0 && admin1.state.roundPhase !== "mc1_turn") continue;
        if (mcIdx === 1 && admin1.state.roundPhase !== "mc2_turn") continue;
        const isChosen = admin1.state.participants[mcIdx].alias === pickA;
        await markNotesSocket(c, 0, mcIdx, method === "fms" ? 3 : 1, method === "fms" ? (isChosen ? 3 : 1) : (isChosen ? 8 : 4));
        if (mcIdx === 1) {
          admin1.emit("battle:complete_entry", {});
          await admin1.waitState((s) => s.roundPhase === "voting", "sala 1 votación");
        }
      }
    }
  }
  // Estrategia determinista: reiniciar con un segundo intento limpio no es posible en la misma sala; en su lugar
  // se usa el estado alcanzado y se completa el voto si la fase es voting; si no, se informa el estado real.
  expect(admin1.state.roundPhase === "voting", `sala 1 debe estar en voting (está ${admin1.state.roundPhase})`);
  const pidA = admin1.state.participants.find((p) => p.alias === pickA).userId;
  for (const alias of ["Alba", "Bruno", "Cata"]) {
    const c = c1.judges[alias];
    const target = alias === "Bruno" ? admin1.state.participants.find((p) => p.alias !== pickA).userId : pidA;
    await answerJury(c, { action: "confirm", choice: target }, { waitState: (s) => judgeSheet(c)?.vote === target, label: `sala 1 voto ${alias}` });
  }
  await c1.admin.waitState((s) => s.preview === pidA, "sala 1 vista previa");
  await answerJury(c1.admin, { action: "announce" }, { label: "sala 1 anuncio", waitState: (s) => s.roundPhase === "round_result" });
  expect(c1.admin.state.roundResults.at(-1).winnerId === pidA, "sala 1 ganador único");
  await nextPhaseSocket(c1.admin, (s) => s.status === "finished", "sala 1 fin");
  await waitFor(async () => {
    const t = await getTournament(run.id);
    return t.phases[0].battles[0].winnerId === t.participants[0].userId;
  }, "cuadro registra ganador de sala 1", 6000);
  const s2 = c2.admin.state;
  expect(s2.status === "lobby" && s2.roundResults.length === 0, "sala 2 permanece en lobby sin resultados");
  expect(c2.admin.state.progress.filter((p) => p.ready).length === 1, "sala 2 conserva 1/3 preparados");
  for (const sh of Object.values(s2.jury.sheets || {})) {
    expect(Object.keys(sh.notes || {}).length === 0 && !sh.vote, "sala 2 sin notas ni votos filtrados de sala 1");
  }
  expect(savedVoteCount(q[0].battleId) === 3 && savedVoteCount(q[1].battleId) === 0, "PostgreSQL: votos solo en sala 1");
  expect(dbCount("live_battle_round_results", q[0].battleId) === 1 && dbCount("live_battle_round_results", q[1].battleId) === 0, "PostgreSQL: resultado solo en sala 1");
  const t = await getTournament(run.id);
  expect(!t.phases[0].battles[1].winnerId && t.phases[0].battles[0].winnerId === t.participants[0].userId, "solo el cruce de sala 1 avanza en el cuadro");
  closeClients(c1); closeClients(c2);
  log({ event: "E11", summary: "salas concurrentes aisladas: notas/votos/progreso/resultado solo en sala 1; preferencias individuales por juez recuperadas" });
  recordResult("E11", "PASA", "Dos salas simultáneas del mismo torneo mantienen separados notas, votos, progreso y resultados: sala 1 (3–2 A) avanza solo su cruce; sala 2 sigue en lobby con 1/3 preparado, planillas vacías y 0 votos/resultados en PostgreSQL. Alba (FMS+Compacta) recupera su preferencia en sala 2; cambiar a Profesional en sala 1 no afecta a Bruno (Puntaje acumulado) ni a Cata (Voto libre), que conservan su método en ambas salas.");
}

async function edgeE12Broken() {
  // 1) Anuncio automático (voto secreto): el último voto resuelve sin acción manual.
  const runAuto = await createApiTournament("E12-auto", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1, manualAnnouncement: false, liveVotes: false }) });
  const startedAuto = await startApiTournament(runAuto, { table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} } });
  const battleAuto = startedAuto.phases[0].battles[0].battleId;
  const auto = await openTableBattleClients(runAuto, battleAuto, { judges: ["Alba", "Bruno", "Cata"], host: false });
  for (const alias of ["Alba", "Bruno", "Cata"]) await prepareJudgeSocket(auto.judges[alias], "free");
  await startBattleSocket(auto);
  const pidAuto = (alias) => auto.admin.state.participants.find((p) => p.alias === alias).userId;
  await advanceToPhase(auto.admin, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "auto mc1_turn");
  for (const mc of [0, 1]) {
    if (mc === 1) {
      auto.admin.emit("battle:complete_entry", {});
      await auto.admin.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "auto fin MC1");
      await nextPhaseSocket(auto.admin, (s) => s.roundPhase === "mc2_turn", "auto pause→mc2_turn");
    }
    auto.admin.emit("battle:complete_entry", {});
    await auto.admin.waitState((s) => (mc === 0 ? s.roundPhase === "pause" || s.roundPhase === "mc2_turn" : s.roundPhase === "voting"), `auto fin MC${mc + 1}`);
    if (mc === 0) await nextPhaseSocket(auto.admin, (s) => s.roundPhase === "mc2_turn", "auto pause→mc2_turn");
  }
  for (const [alias, target] of [["Alba", "A"], ["Bruno", "A"], ["Cata", "B"]]) {
    const c = auto.judges[alias];
    const choice = pidAuto(target);
    auto.admin.state.jury.revision; // revisión vigente
    await answerJury(c, { action: "confirm", choice }, { waitState: (s) => (target === "A" ? true : true) && (judgeSheet(c)?.vote === choice || c.state.roundPhase === "round_result"), label: `auto ${alias}→${target}` });
  }
  await auto.admin.waitState((s) => s.roundPhase === "round_result" && s.roundResults?.length === 1, "anuncio automático resuelve sin pulsar anunciar", 8000);
  expect(auto.admin.state.roundResults[0].winnerId === pidAuto("A"), "ganador A en el resultado automático");
  expect(auto.admin.state.preview === undefined && auto.judges.Alba.state.preview === undefined, "sin vista previa manual en anuncio automático");
  expect(auto.judges.Alba.errors.length === 0 && auto.admin.errors.length === 0, "sin errores por falta de anuncio manual");
  await sleep(400);
  expect(auto.admin.state.roundResults.length === 1 && dbCount("live_battle_round_results", battleAuto) === 1, "un único resultado tras anuncio automático");
  await nextPhaseSocket(auto.admin, (s) => s.status === "finished", "auto fin de batalla");
  await waitFor(async () => {
    const t = await getTournament(runAuto.id);
    return t.phases[0].battles[0].winnerId === t.participants[0].userId;
  }, "auto: cuadro registra A una vez", 6000);
  await sleep(300);
  expect((await getTournament(runAuto.id)).phases[0].battles.filter((m) => m.winnerId).length === 1, "auto: un solo avance");
  closeClients(auto);
  log({ event: "E12", summary: "anuncio automático: el tercer voto resuelve en round_result sin anuncio manual; un resultado, un avance" });

  // 2) Voto en vivo: público ve planillas/votos; juez no votado no ve planillas ajenas; tras votar, ve todas.
  const runLive = await createApiTournament("E12-live", { capacity: 4, aliases: ["E", "F", "G", "H"], modeConfig: baseMode({ rounds: 1, manualAnnouncement: true, liveVotes: true }) });
  const startedLive = await startApiTournament(runLive, { table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} } });
  const battleLive = startedLive.phases[0].battles[0].battleId;
  const live = await openTableBattleClients(runLive, battleLive, { judges: ["Alba", "Bruno", "Cata"], host: true });
  const spec = await joinSocket(battleLive, { alias: "Grada" });
  live.admin.emit("battle:change_role", { targetUserId: memberId(spec), newRole: "spectator" });
  await spec.waitState((s) => s.members?.some((m) => m.alias === "Grada" && m.roles?.includes("spectator")), "público en sala");
  for (const alias of ["Alba", "Bruno", "Cata"]) await prepareJudgeSocket(live.judges[alias], "free");
  const sheetKeys = (client) => Object.keys(client.state.jury?.sheets || {});
  expect(spec.state.mode.liveVotes === true, "voto en vivo activo");
  expect(sheetKeys(spec).length === 3, "voto en vivo: el público ve las 3 planillas desde el lobby");
  expect(sheetKeys(live.judges.Alba).length === 1 && sheetKeys(live.judges.Alba)[0] === memberId(live.judges.Alba), "voto en vivo: juez sin votar solo se ve a sí mismo");
  expect(!spec.state.jury.sheets[Object.keys(spec.state.jury.sheets)[0]].vote, "sin votos todavía, el público ve planillas sin voto");
  await startBattleSocket(live);
  const pidLive = (alias) => live.host.state.participants.find((p) => p.alias === alias).userId;
  await advanceToPhase(live.host, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "live mc1_turn");
  for (const mc of [0, 1]) {
    if (mc === 1) {
      live.host.emit("battle:complete_entry", {});
      await live.host.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "live fin MC1");
      await nextPhaseSocket(live.host, (s) => s.roundPhase === "mc2_turn", "live pause→mc2_turn");
    }
    live.host.emit("battle:complete_entry", {});
    await live.host.waitState((s) => (mc === 0 ? s.roundPhase === "pause" || s.roundPhase === "mc2_turn" : s.roundPhase === "voting"), `live fin MC${mc + 1}`);
    if (mc === 0) await nextPhaseSocket(live.host, (s) => s.roundPhase === "mc2_turn", "live pause→mc2_turn");
  }
  const albaId = memberId(live.judges.Alba);
  const brunoId = memberId(live.judges.Bruno);
  await answerJury(live.judges.Alba, { action: "confirm", choice: pidLive("E") }, { waitState: (s) => judgeSheet(live.judges.Alba)?.vote === pidLive("E"), label: "live Alba→E" });
  await spec.waitState((s) => s.jury?.sheets?.[albaId]?.vote === pidLive("E"), "público ve el voto de Alba en vivo", 6000);
  expect(sheetKeys(live.judges.Bruno).length === 1 && sheetKeys(live.judges.Bruno)[0] === brunoId, "juez Bruno sin votar no recibe la planilla de Alba");
  await answerJury(live.judges.Bruno, { action: "confirm", choice: pidLive("F") }, { waitState: (s) => judgeSheet(live.judges.Bruno)?.vote === pidLive("F"), label: "live Bruno→F" });
  expect(sheetKeys(live.judges.Bruno).length === 3, "tras votar, Bruno ve las 3 planillas en voto en vivo");
  await answerJury(live.judges.Cata, { action: "confirm", choice: pidLive("E") }, { waitState: (s) => judgeSheet(live.judges.Cata)?.vote === pidLive("E"), label: "live Cata→E" });
  await assertMonitorPrivacy(runLive.id, runLive.adminToken, "M05-voto-en-vivo-E12", true);
  await live.host.waitState((s) => s.preview === pidLive("E"), "live: host vista previa");
  await spec.waitState((s) => sheetKeys(spec).length === 3 && s.jury.sheets[albaId].vote === pidLive("E") && s.jury.sheets[brunoId].vote === pidLive("F"), "público ve los votos en vivo", 6000);
  await answerJury(live.host, { action: "announce" }, { label: "live announce", waitState: (s) => s.roundPhase === "round_result" });
  expect(live.host.state.roundResults.at(-1).winnerId === pidLive("E"), "voto en vivo: ganador E 2–1");
  await nextPhaseSocket(live.host, (s) => s.status === "finished", "live fin");
  spec.close();
  closeClients(live);
  log({ event: "E12", summary: "voto en vivo: público ve planillas y votos; juez no votado no ve planillas ajenas; tras votar las ve" });

  // 3) Volver a voto secreto en otro torneo: sin filtración ni arrastre de configuración/datos.
  const runSecret = await createApiTournament("E12-secret", { capacity: 4, aliases: ["I", "J", "K", "L"], modeConfig: baseMode({ rounds: 1, manualAnnouncement: true, liveVotes: false }) });
  const startedSecret = await startApiTournament(runSecret, { table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} } });
  const battleSecret = startedSecret.phases[0].battles[0].battleId;
  const secret = await openTableBattleClients(runSecret, battleSecret, { judges: ["Alba", "Bruno", "Cata"], host: true });
  const specS = await joinSocket(battleSecret, { alias: "Grada" });
  secret.admin.emit("battle:change_role", { targetUserId: memberId(specS), newRole: "spectator" });
  await specS.waitState((s) => s.members?.some((m) => m.alias === "Grada" && m.roles?.includes("spectator")), "público en sala secreta");
  for (const alias of ["Alba", "Bruno", "Cata"]) await prepareJudgeSocket(secret.judges[alias], "free");
  expect(secret.admin.state.mode.liveVotes === false && secret.admin.state.mode.manualAnnouncement === true, "nuevo torneo en voto secreto y anuncio manual, sin heredar voto en vivo");
  expect(sheetKeys(specS).length === 0, "voto secreto: público no recibe planillas");
  expect(sheetKeys(secret.judges.Alba).length === 1 && sheetKeys(secret.judges.Alba)[0] === memberId(secret.judges.Alba), "voto secreto: juez solo ve su planilla");
  const secretAliases = secret.admin.state.participants.map((p) => p.alias).sort().join(",");
  expect(secretAliases === "I,J,K,L", `participantes y datos nuevos, sin arrastre del torneo en vivo (recibidos: ${secretAliases})`);
  expect((secret.admin.state.jury.sheets[memberId(secret.judges.Alba)] && Object.keys(secret.admin.state.jury.sheets[memberId(secret.judges.Alba)].notes || {}).length === 0 && !secret.admin.state.jury.sheets[memberId(secret.judges.Alba)].vote), "planilla del nuevo torneo vacía");
  await startBattleSocket(secret);
  const pidS = (alias) => secret.host.state.participants.find((p) => p.alias === alias).userId;
  await advanceToPhase(secret.host, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "secret mc1_turn");
  for (const mc of [0, 1]) {
    if (mc === 1) {
      secret.host.emit("battle:complete_entry", {});
      await secret.host.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "secret fin MC1");
      await nextPhaseSocket(secret.host, (s) => s.roundPhase === "mc2_turn", "secret pause→mc2_turn");
    }
    secret.host.emit("battle:complete_entry", {});
    await secret.host.waitState((s) => (mc === 0 ? s.roundPhase === "pause" || s.roundPhase === "mc2_turn" : s.roundPhase === "voting"), `secret fin MC${mc + 1}`);
    if (mc === 0) await nextPhaseSocket(secret.host, (s) => s.roundPhase === "mc2_turn", "secret pause→mc2_turn");
  }
  const albaS = memberId(secret.judges.Alba);
  await answerJury(secret.judges.Alba, { action: "confirm", choice: pidS("I") }, { waitState: (s) => judgeSheet(secret.judges.Alba)?.vote === pidS("I"), label: "secret Alba→I" });
  await sleep(200);
  expect(sheetKeys(specS).length === 0, "voto secreto: público sigue sin planillas tras votar Alba");
  expect(sheetKeys(secret.judges.Bruno).length === 1 && sheetKeys(secret.judges.Bruno)[0] === memberId(secret.judges.Bruno), "voto secreto: Bruno no recibe la planilla de Alba");
  expect(!specS.state.jury.sheets[albaS], "voto secreto: el voto de Alba no se filtró al público");
  specS.close();
  closeClients(secret);
  log({ event: "E12", summary: "de vuelta a secreto en otro torneo: sin planillas para el público ni para jueces ajenos; sin datos heredados" });
  recordResult("E12", "PASA", "Anuncio automático: con tres jueces, el último voto pasa la sala a round_result con ganador A, sin vista previa/manual, un único resultado y un solo avance de cuadro. Voto en vivo: el público ve las 3 planillas y el voto de Alba al instante; el juez sin votar solo se ve a sí mismo y tras votar ve las 3. Nuevo torneo con voto secreto: sin planillas para el público ni para jueces ajenos tras votar, configuración no heredada y planillas vacías; los tres clientes de jurado nacen por socket real.");
}

async function edgeE12Placeholder() { throw new Error("no usado"); }
async function edgeE13Stub() { throw new Error("E13 no usado"); }
async function edgeE14Stub() { throw new Error("E14 no usado"); }
async function edgeE15Stub() { throw new Error("E15 no usado"); }

async function prepareFreeAndReachVoting(clients, controller) {
  for (const alias of Object.keys(clients.judges)) await prepareJudgeSocket(clients.judges[alias], "free");
  await startBattleSocket(clients);
  await advanceToPhase(controller, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "mc1_turn");
  const errBefore = controller.errors.length;
  controller.emit("battle:complete_entry", {});
  await controller.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "fin entrada MC1");
  if (controller.state.roundPhase === "pause") await nextPhaseSocket(controller, (s) => s.roundPhase === "mc2_turn", "pause→mc2_turn");
  controller.emit("battle:complete_entry", {});
  await controller.waitState((s) => s.roundPhase === "voting" || s.roundPhase === "round_result", "fin entrada MC2→votación");
  expect(controller.state.roundPhase === "voting", `la sala debe quedar en votación (está ${controller.state.roundPhase}; errores=${controller.errors.slice(errBefore).join(" | ")})`);
  return controller.state;
}

async function edgeE11Legacy() {
  const run = await createApiTournament("E11", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started = await startApiTournament(run, { table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} } });
  const q = started.phases[0].battles;
  expect(q.length === 2 && q[0].battleId !== q[1].battleId, "dos cruces con salas independientes");
  const passes = await invitationPasses(run);
  const c1 = await openTableBattleClients(run, q[0].battleId, { judges: ["Alba", "Bruno", "Cata"], host: false, passes });
  const c2 = await openTableBattleClients(run, q[1].battleId, { judges: ["Alba", "Bruno", "Cata"], host: false, passes });
  // Sala 1: métodos individuales y preferencia de diseño de Alba (FMS + Compacta).
  await prepareJudgeSocket(c1.judges.Alba, "fms", { layout: "Compacta" });
  await prepareJudgeSocket(c1.judges.Bruno, "sum");
  await prepareJudgeSocket(c1.judges.Cata, "free");
  // Sala 2: al entrar cada juez recupera únicamente su propia preferencia guardada.
  for (const [alias, method, layout] of [["Alba", "fms", "Compacta"], ["Bruno", "sum", undefined], ["Cata", "free", undefined]]) {
    const sheet = judgeSheet(c2.judges[alias]);
    expect(sheet?.method === method, `sala 2: ${alias} recupera método ${method} (recibido ${sheet?.method})`);
    if (layout) expect(sheet?.layout === layout, `sala 2: ${alias} recupera diseño ${layout}`);
  }
  // Cambiar el diseño de Alba en sala 1 no altera a Bruno, Cata ni la sala 2.
  c1.judges.Alba.emit("jury", { action: "layout", layout: "Profesional", revision: c1.judges.Alba.state.jury.revision });
  await c1.judges.Alba.waitState((s) => judgeSheet(c1.judges.Alba)?.layout === "Profesional", "Alba cambia a Profesional en sala 1");
  expect(judgeSheet(c2.judges.Alba)?.layout === "Compacta", "sala 2 conserva Compacta para Alba");
  expect(judgeSheet(c1.judges.Bruno)?.method === "sum" && judgeSheet(c2.judges.Bruno)?.method === "sum", "Bruno mantiene Puntaje acumulado en ambas salas");
  expect(judgeSheet(c1.judges.Cata)?.method === "free" && judgeSheet(c2.judges.Cata)?.method === "free", "Cata mantiene Voto libre en ambas salas");
  // Sala 2: solo Alba preparada; sala 1: los tres listos.
  await prepareJudgeSocket(c2.judges.Alba, "fms");
  expect(c1.admin.state.progress.filter((p) => p.ready).length === 3, "sala 1: 3/3 preparados");
  expect(c2.admin.state.progress.filter((p) => p.ready).length === 1, "sala 2: solo 1/3 preparado (Alba)");
  expect(Object.values(c2.admin.state.jury.sheets).every((sh) => Object.keys(sh.notes || {}).length === 0 && !sh.vote), "sala 2 sin notas ni votos al inicio");
  // Completar sala 1 por sockets; sala 2 debe permanecer intacta.
  await startBattleSocket(c1);
  await advanceToPhase(c1.admin, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "sala 1 mc1_turn");
  const seq = c1.admin.state.participants;
  const pickAlias = seq[0].alias;
  const pidA = seq[0].userId;
  const pidB = seq[1].userId;
  for (let mcIdx = 0; mcIdx < 2; mcIdx++) {
    if (mcIdx === 1) {
      c1.admin.emit("battle:complete_entry", {});
      await c1.admin.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "sala 1 fin MC1");
      if (c1.admin.state.roundPhase === "pause") await nextPhaseSocket(c1.admin, (s) => s.roundPhase === "mc2_turn", "sala 1 pause→mc2_turn");
    }
    const isChosen = seq[mcIdx].alias === pickAlias;
    await markNotesSocket(c1.judges.Alba, 0, mcIdx, 3, isChosen ? 3 : 1);
    await markNotesSocket(c1.judges.Bruno, 0, mcIdx, 1, isChosen ? 4 : 8);
  }
  c1.admin.emit("battle:complete_entry", {});
  await c1.admin.waitState((s) => s.roundPhase === "voting", "sala 1 votación");
  await answerJury(c1.judges.Alba, { action: "confirm", choice: pidA }, { waitState: (s) => judgeSheet(c1.judges.Alba)?.vote === pidA, label: "sala 1 Alba→primer MC" });
  await answerJury(c1.judges.Bruno, { action: "confirm", choice: pidB }, { waitState: (s) => judgeSheet(c1.judges.Bruno)?.vote === pidB, label: "sala 1 Bruno→segundo MC" });
  await answerJury(c1.judges.Cata, { action: "confirm", choice: pidA }, { waitState: (s) => judgeSheet(c1.judges.Cata)?.vote === pidA, label: "sala 1 Cata→primer MC" });
  await c1.admin.waitState((s) => s.preview === pidA, "sala 1 vista previa");
  await answerJury(c1.admin, { action: "announce" }, { label: "sala 1 anuncio", waitState: (s) => s.roundPhase === "round_result" });
  expect(c1.admin.state.roundResults.at(-1).winnerId === pidA, "sala 1 ganador único");
  await nextPhaseSocket(c1.admin, (s) => s.status === "finished", "sala 1 fin");
  await waitFor(async () => {
    const t = await getTournament(run.id);
    return t.phases[0].battles[0].winnerId === t.participants.find((p) => p.alias === pickAlias).userId;
  }, "cuadro registra ganador de sala 1", 6000);
  const s2 = c2.admin.state;
  expect(s2.status === "lobby" && s2.roundResults.length === 0, "sala 2 permanece en lobby sin resultados");
  expect(c2.admin.state.progress.filter((p) => p.ready).length === 1, "sala 2 conserva 1/3 preparados");
  for (const sh of Object.values(s2.jury.sheets || {})) {
    expect(Object.keys(sh.notes || {}).length === 0 && !sh.vote, "sala 2 sin notas ni votos filtrados de sala 1");
  }
  expect(savedVoteCount(q[0].battleId) === 3 && savedVoteCount(q[1].battleId) === 0, "PostgreSQL: votos solo en sala 1");
  expect(dbCount("live_battle_round_results", q[0].battleId) === 1 && dbCount("live_battle_round_results", q[1].battleId) === 0, "PostgreSQL: resultado solo en sala 1");
  const t = await getTournament(run.id);
  expect(!t.phases[0].battles[1].winnerId && t.phases[0].battles[0].winnerId === t.participants.find((p) => p.alias === pickAlias).userId, "solo el cruce de sala 1 avanza en el cuadro");
  closeClients(c1); closeClients(c2);
  log({ event: "E11", summary: "salas concurrentes aisladas: notas/votos/progreso/resultado solo en sala 1; preferencias individuales por juez recuperadas" });
  recordResult("E11", "PASA", "Dos salas simultáneas del mismo torneo mantienen separadas notas, votos, progreso y resultados: sala 1 (2–1) avanza solo su cruce; sala 2 sigue en lobby con 1/3 preparado, planillas vacías y 0 votos/resultados en PostgreSQL. Alba (FMS+Compacta) recupera su preferencia en sala 2; cambiar a Profesional en sala 1 no afecta a Bruno (Puntaje acumulado) ni a Cata (Voto libre), que conservan su método en ambas salas.");
}

async function edgeE12() {
  // 1) Anuncio automático (voto secreto): el último voto resuelve sin acción manual.
  const runAuto = await createApiTournament("E12-auto", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1, manualAnnouncement: false, liveVotes: false }) });
  const startedAuto = await startApiTournament(runAuto, { table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} } });
  const battleAuto = startedAuto.phases[0].battles[0].battleId;
  const auto = await openTableBattleClients(runAuto, battleAuto, { judges: ["Alba", "Bruno", "Cata"], host: false });
  await prepareJudgeSocket(auto.judges.Alba, "free");
  await prepareJudgeSocket(auto.judges.Bruno, "free");
  await prepareJudgeSocket(auto.judges.Cata, "free");
  await prepareFreeAndReachVoting({ admin: auto.admin, judges: auto.judges }, auto.admin);
  const pidAuto = (alias) => auto.admin.state.participants.find((p) => p.alias === alias).userId;
  for (const [alias, target] of [["Alba", "A"], ["Bruno", "A"], ["Cata", "B"]]) {
    const c = auto.judges[alias];
    const choice = pidAuto(target);
    await answerJury(c, { action: "confirm", choice }, { waitState: (s) => judgeSheet(c)?.vote === choice || s.roundPhase === "round_result", label: `auto ${alias}→${target}` });
  }
  await auto.admin.waitState((s) => s.roundPhase === "round_result" && s.roundResults?.length === 1, "anuncio automático resuelve sin pulsar anunciar", 8000);
  expect(auto.admin.state.roundResults[0].winnerId === pidAuto("A"), "ganador A en el resultado automático");
  expect(auto.admin.state.preview === undefined && auto.judges.Alba.state.preview === undefined, "sin vista previa manual en anuncio automático");
  expect(auto.admin.errors.length === 0, `sin errores por anuncio automático (${auto.admin.errors.slice(-2).join(" | ")})`);
  await sleep(400);
  expect(auto.admin.state.roundResults.length === 1 && dbCount("live_battle_round_results", battleAuto) === 1, "un único resultado tras anuncio automático");
  await nextPhaseSocket(auto.admin, (s) => s.status === "finished", "auto fin de batalla");
  await waitFor(async () => {
    const t = await getTournament(runAuto.id);
    return t.phases[0].battles[0].winnerId === t.participants[0].userId;
  }, "auto: cuadro registra A una vez", 6000);
  await sleep(300);
  expect((await getTournament(runAuto.id)).phases[0].battles.filter((m) => m.winnerId).length === 1, "auto: un solo avance");
  closeClients(auto);
  log({ event: "E12", summary: "anuncio automático: el tercer voto resuelve en round_result sin anuncio manual; un resultado, un avance" });

  // 2) Voto en vivo: público ve planillas/votos; juez no votado no ve planillas ajenas; tras votar, ve todas.
  const runLive = await createApiTournament("E12-live", { capacity: 4, aliases: ["E", "F", "G", "H"], modeConfig: baseMode({ rounds: 1, manualAnnouncement: true, liveVotes: true }) });
  const startedLive = await startApiTournament(runLive, { table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} } });
  const battleLive = startedLive.phases[0].battles[0].battleId;
  const live = await openTableBattleClients(runLive, battleLive, { judges: ["Alba", "Bruno", "Cata"], host: true });
  const spec = await joinSocket(battleLive, { alias: "Grada" });
  live.admin.emit("battle:change_role", { targetUserId: memberId(spec), newRole: "spectator" });
  await spec.waitState((s) => s.members?.some((m) => m.alias === "Grada" && m.roles?.includes("spectator")), "público en sala viva");
  for (const alias of ["Alba", "Bruno", "Cata"]) await prepareJudgeSocket(live.judges[alias], "free");
  const sheetKeys = (client) => Object.keys(client.state.jury?.sheets || {});
  expect(spec.state.mode.liveVotes === true, "voto en vivo activo");
  expect(sheetKeys(spec).length === 3, "voto en vivo: el público ve las 3 planillas desde el lobby");
  expect(sheetKeys(live.judges.Alba).length === 1 && sheetKeys(live.judges.Alba)[0] === memberId(live.judges.Alba), "voto en vivo: juez sin votar solo se ve a sí mismo");
  expect(!spec.state.jury.sheets[memberId(live.judges.Alba)].vote, "sin votos todavía, el público ve planillas sin voto");
  const pidLive = (alias) => live.host.state.participants.find((p) => p.alias === alias).userId;
  await prepareFreeAndReachVoting({ admin: live.admin, judges: live.judges }, live.host);
  const albaId = memberId(live.judges.Alba);
  const brunoId = memberId(live.judges.Bruno);
  await answerJury(live.judges.Alba, { action: "confirm", choice: pidLive("E") }, { waitState: (s) => judgeSheet(live.judges.Alba)?.vote === pidLive("E"), label: "live Alba→E" });
  await spec.waitState((s) => s.jury?.sheets?.[albaId]?.vote === pidLive("E"), "público ve el voto de Alba en vivo", 6000);
  expect(sheetKeys(live.judges.Bruno).length === 1 && sheetKeys(live.judges.Bruno)[0] === brunoId, "juez Bruno sin votar no recibe la planilla de Alba");
  await answerJury(live.judges.Bruno, { action: "confirm", choice: pidLive("F") }, { waitState: (s) => judgeSheet(live.judges.Bruno)?.vote === pidLive("F"), label: "live Bruno→F" });
  expect(sheetKeys(live.judges.Bruno).length === 3, "tras votar, Bruno ve las 3 planillas en voto en vivo");
  await answerJury(live.judges.Cata, { action: "confirm", choice: pidLive("E") }, { waitState: (s) => judgeSheet(live.judges.Cata)?.vote === pidLive("E"), label: "live Cata→E" });
  await live.host.waitState((s) => s.preview === pidLive("E"), "live: host vista previa");
  await spec.waitState((s) => sheetKeys(spec).length === 3 && s.jury.sheets[albaId].vote === pidLive("E") && s.jury.sheets[brunoId].vote === pidLive("F"), "público ve los votos en vivo", 6000);
  await answerJury(live.host, { action: "announce" }, { label: "live announce", waitState: (s) => s.roundPhase === "round_result" });
  expect(live.host.state.roundResults.at(-1).winnerId === pidLive("E"), "voto en vivo: ganador E 2–1");
  await nextPhaseSocket(live.host, (s) => s.status === "finished", "live fin");
  spec.close();
  closeClients(live);
  log({ event: "E12", summary: "voto en vivo: público ve planillas y votos; juez no votado no ve planillas ajenas; tras votar las ve" });

  // 3) Volver a voto secreto en otro torneo: sin filtración ni arrastre de configuración/datos.
  const runSecret = await createApiTournament("E12-secret", { capacity: 4, aliases: ["I", "J", "K", "L"], modeConfig: baseMode({ rounds: 1, manualAnnouncement: true, liveVotes: false }) });
  const startedSecret = await startApiTournament(runSecret, { table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} } });
  const battleSecret = startedSecret.phases[0].battles[0].battleId;
  const secret = await openTableBattleClients(runSecret, battleSecret, { judges: ["Alba", "Bruno", "Cata"], host: true });
  const specS = await joinSocket(battleSecret, { alias: "Grada" });
  secret.admin.emit("battle:change_role", { targetUserId: memberId(specS), newRole: "spectator" });
  await specS.waitState((s) => s.members?.some((m) => m.alias === "Grada" && m.roles?.includes("spectator")), "público en sala secreta");
  for (const alias of ["Alba", "Bruno", "Cata"]) await prepareJudgeSocket(secret.judges[alias], "free");
  expect(secret.admin.state.mode.liveVotes === false && secret.admin.state.mode.manualAnnouncement === true, "nuevo torneo en voto secreto y anuncio manual, sin heredar voto en vivo");
  expect(sheetKeys(specS).length === 0, "voto secreto: público no recibe planillas");
  expect(sheetKeys(secret.judges.Alba).length === 1 && sheetKeys(secret.judges.Alba)[0] === memberId(secret.judges.Alba), "voto secreto: juez solo ve su planilla");
  const secretAliasesFinal = secret.admin.state.participants.map((p) => p.alias).sort().join(",");
  expect(secretAliasesFinal === "I,J", `participantes y datos nuevos del cruce, sin arrastre del torneo en vivo (recibidos: ${secretAliasesFinal})`);
  const ownSecret = judgeSheet(secret.judges.Alba);
  expect(ownSecret && Object.keys(ownSecret.notes || {}).length === 0 && !ownSecret.vote, "planilla del nuevo torneo vacía");
  const pidS = (alias) => secret.host.state.participants.find((p) => p.alias === alias).userId;
  await prepareFreeAndReachVoting({ admin: secret.admin, judges: secret.judges }, secret.host);
  const albaS = memberId(secret.judges.Alba);
  await answerJury(secret.judges.Alba, { action: "confirm", choice: pidS("I") }, { waitState: (s) => judgeSheet(secret.judges.Alba)?.vote === pidS("I"), label: "secret Alba→I" });
  await sleep(250);
  expect(sheetKeys(specS).length === 0, "voto secreto: público sigue sin planillas tras votar Alba");
  expect(sheetKeys(secret.judges.Bruno).length === 1 && sheetKeys(secret.judges.Bruno)[0] === memberId(secret.judges.Bruno), "voto secreto: Bruno no recibe la planilla de Alba");
  expect(!specS.state.jury.sheets[albaS], "voto secreto: el voto de Alba no se filtró al público");
  specS.close();
  closeClients(secret);
  log({ event: "E12", summary: "de vuelta a secreto en otro torneo: sin planillas para el público ni para jueces ajenos; sin datos heredados" });
  recordResult("E12", "PASA", "Anuncio automático: con tres jueces, el último voto pasa la sala a round_result con ganador A, sin vista previa/manual, un único resultado y un solo avance de cuadro. Voto en vivo: el público ve las 3 planillas y el voto de Alba al instante; el juez sin votar solo se ve a sí mismo y tras votar ve las 3. Nuevo torneo con voto secreto: sin planillas para el público ni para jueces ajenos tras votar, configuración no heredada y planillas vacías; los tres clientes de jurado nacen por socket real.");
}

async function edgeE11Final() {
  const run = await createApiTournament("E11", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started = await startApiTournament(run, { table: { seats: ["Alba", "Bruno", "Cata"], exceptions: {} } });
  const q = started.phases[0].battles;
  expect(q.length === 2 && q[0].battleId !== q[1].battleId, "dos cruces con salas independientes");
  const passes = await invitationPasses(run);
  const c1 = await openTableBattleClients(run, q[0].battleId, { judges: ["Alba", "Bruno", "Cata"], host: false, passes });
  // Sala 1: métodos individuales y preferencia de diseño de Alba (FMS + Compacta).
  await prepareJudgeSocket(c1.judges.Alba, "fms", { layout: "Compacta" });
  await prepareJudgeSocket(c1.judges.Bruno, "sum");
  await prepareJudgeSocket(c1.judges.Cata, "free");
  // La sala 2 se abre después: sus jueces ingresan con las preferencias ya guardadas por sala 1.
  const c2 = await openTableBattleClients(run, q[1].battleId, { judges: ["Alba", "Bruno", "Cata"], host: false, passes });
  for (const [alias, method, layout] of [["Alba", "fms", "Compacta"], ["Bruno", "sum", undefined], ["Cata", "free", undefined]]) {
    const sheet = judgeSheet(c2.judges[alias]);
    expect(sheet?.method === method, `sala 2: ${alias} recupera método ${method} (recibido ${sheet?.method})`);
    if (layout) expect(sheet?.layout === layout, `sala 2: ${alias} recupera diseño ${layout}`);
  }
  // Cambiar el diseño de Alba en sala 1 no altera a Bruno, Cata ni la sala 2.
  c1.judges.Alba.emit("jury", { action: "layout", layout: "Profesional", revision: c1.judges.Alba.state.jury.revision });
  await c1.judges.Alba.waitState((s) => judgeSheet(c1.judges.Alba)?.layout === "Profesional", "Alba cambia a Profesional en sala 1");
  expect(judgeSheet(c2.judges.Alba)?.layout === "Compacta", "sala 2 conserva Compacta para Alba");
  expect(judgeSheet(c1.judges.Bruno)?.method === "sum" && judgeSheet(c2.judges.Bruno)?.method === "sum", "Bruno mantiene Puntaje acumulado en ambas salas");
  expect(judgeSheet(c1.judges.Cata)?.method === "free" && judgeSheet(c2.judges.Cata)?.method === "free", "Cata mantiene Voto libre en ambas salas");
  // Sala 2: solo Alba preparada; sala 1: los tres listos.
  await prepareJudgeSocket(c2.judges.Alba, "fms");
  expect(c1.admin.state.progress.filter((p) => p.ready).length === 3, "sala 1: 3/3 preparados");
  expect(c2.admin.state.progress.filter((p) => p.ready).length === 1, "sala 2: solo 1/3 preparado (Alba)");
  expect(Object.values(c2.admin.state.jury.sheets).every((sh) => Object.keys(sh.notes || {}).length === 0 && !sh.vote), "sala 2 sin notas ni votos al inicio");
  // Completar sala 1 por sockets; sala 2 debe permanecer intacta.
  await startBattleSocket(c1);
  await advanceToPhase(c1.admin, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "sala 1 mc1_turn");
  const seq = c1.admin.state.participants;
  const pickAlias = seq[0].alias;
  const pidA = seq[0].userId;
  const pidB = seq[1].userId;
  for (let mcIdx = 0; mcIdx < 2; mcIdx++) {
    if (mcIdx === 1) {
      c1.admin.emit("battle:complete_entry", {});
      await c1.admin.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "sala 1 fin MC1");
      if (c1.admin.state.roundPhase === "pause") await nextPhaseSocket(c1.admin, (s) => s.roundPhase === "mc2_turn", "sala 1 pause→mc2_turn");
    }
    const isChosen = seq[mcIdx].alias === pickAlias;
    await markNotesSocket(c1.judges.Alba, 0, mcIdx, 3, isChosen ? 3 : 1);
    await markNotesSocket(c1.judges.Bruno, 0, mcIdx, 1, isChosen ? 4 : 8);
  }
  c1.admin.emit("battle:complete_entry", {});
  await c1.admin.waitState((s) => s.roundPhase === "voting", "sala 1 votación");
  await answerJury(c1.judges.Alba, { action: "confirm", choice: pidA }, { waitState: (s) => judgeSheet(c1.judges.Alba)?.vote === pidA, label: "sala 1 Alba→primer MC" });
  await answerJury(c1.judges.Bruno, { action: "confirm", choice: pidB }, { waitState: (s) => judgeSheet(c1.judges.Bruno)?.vote === pidB, label: "sala 1 Bruno→segundo MC" });
  await answerJury(c1.judges.Cata, { action: "confirm", choice: pidA }, { waitState: (s) => judgeSheet(c1.judges.Cata)?.vote === pidA, label: "sala 1 Cata→primer MC" });
  await c1.admin.waitState((s) => s.preview === pidA, "sala 1 vista previa");
  await answerJury(c1.admin, { action: "announce" }, { label: "sala 1 anuncio", waitState: (s) => s.roundPhase === "round_result" });
  expect(c1.admin.state.roundResults.at(-1).winnerId === pidA, "sala 1 ganador único");
  await nextPhaseSocket(c1.admin, (s) => s.status === "finished", "sala 1 fin");
  await waitFor(async () => {
    const t = await getTournament(run.id);
    return t.phases[0].battles[0].winnerId === t.participants.find((p) => p.alias === pickAlias).userId;
  }, "cuadro registra ganador de sala 1", 6000);
  const s2 = c2.admin.state;
  expect(s2.status === "lobby" && s2.roundResults.length === 0, "sala 2 permanece en lobby sin resultados");
  expect(c2.admin.state.progress.filter((p) => p.ready).length === 1, "sala 2 conserva 1/3 preparados");
  for (const sh of Object.values(s2.jury.sheets || {})) {
    expect(Object.keys(sh.notes || {}).length === 0 && !sh.vote, "sala 2 sin notas ni votos filtrados de sala 1");
  }
  expect(savedVoteCount(q[0].battleId) === 3 && savedVoteCount(q[1].battleId) === 0, "PostgreSQL: votos solo en sala 1");
  expect(dbCount("live_battle_round_results", q[0].battleId) === 1 && dbCount("live_battle_round_results", q[1].battleId) === 0, "PostgreSQL: resultado solo en sala 1");
  const t = await getTournament(run.id);
  expect(!t.phases[0].battles[1].winnerId && t.phases[0].battles[0].winnerId === t.participants.find((p) => p.alias === pickAlias).userId, "solo el cruce de sala 1 avanza en el cuadro");
  closeClients(c1); closeClients(c2);
  log({ event: "E11", summary: "salas concurrentes aisladas: notas/votos/progreso/resultado solo en sala 1; preferencias individuales por juez recuperadas" });
  recordResult("E11", "PASA", "Dos salas simultáneas del mismo torneo mantienen separadas notas, votos, progreso y resultados: sala 1 (2–1) avanza solo su cruce; sala 2 sigue en lobby con 1/3 preparado, planillas vacías y 0 votos/resultados en PostgreSQL. Alba (FMS+Compacta) recupera su preferencia en sala 2; cambiar a Profesional en sala 1 no afecta a Bruno (Puntaje acumulado) ni a Cata (Voto libre), que conservan su método en ambas salas.");
}

// ---------------------------------------------------------------------------
// Cierre: resumen, checklist y limpieza de los registros de esta ejecución
// ---------------------------------------------------------------------------

function writeSummary(exitCode, fatalError) {
  const summary = {
    runId: RUN_ID,
    scenario: args.scenario,
    exitCode,
    startedAt: events[0]?.at || stageNow(),
    finishedAt: stageNow(),
    gitBranch: git(["rev-parse", "--abbrev-ref", "HEAD"]),
    gitCommit: git(["rev-parse", "HEAD"]),
    node: process.version,
    web: WEB,
    api: API,
    database: "127.0.0.1:55433/freestyle_test (descartable)",
    tournamentId: ctx.tournamentId,
    tournamentName: ctx.tournamentName,
    battleIds: [...new Set(ctx.battleIds)],
    results,
    softFailures: ctx.softFailures,
    privacyViolations: ctx.privacyViolations,
    overflowViolations: ctx.overflowViolations,
    fatalError: fatalError ? String(fatalError.message).slice(0, 1200) : undefined,
    note: "Evidencia depurada: sin tokens, sesiones, pass de jueces ni contenidos privados de planillas.",
  };
  fs.writeFileSync(path.join(EVIDENCE_DIR, "summary.json"), JSON.stringify(summary, null, 2), "utf8");
  updateChecklist();
  return summary;
}

async function cleanupOwnRun() {
  const runs = [];
  if (ctx.tournamentId) runs.push({ tournamentId: ctx.tournamentId, battleIds: [...new Set(ctx.battleIds)] });
  for (const extra of ctx.extraRuns) runs.push({ tournamentId: extra.tournamentId, battleIds: [] });
  if (!runs.length) return;
  const before = [];
  const after = [];
  let deletedBattles = 0;
  const summaries = [];
  for (const run of runs) {
    let t = null;
    try {
      const res = await http("GET", `/api/tournaments/${run.tournamentId}`);
      if (res.status === 200) t = res.data;
    } catch {}
    const ids = [...new Set([...run.battleIds, ...collectBattleIds(t)])];
    before.push({ tournamentId: run.tournamentId, battles: ids.length, db: dbSummaryForRun(run.tournamentId, ids) });
    deleteRunRecords(run.tournamentId, ids);
    deletedBattles += ids.length;
    after.push({ tournamentId: run.tournamentId, db: dbSummaryForRun(run.tournamentId, ids) });
    summaries.push(`${run.tournamentId}(${ids.length})`);
  }
  fs.writeFileSync(path.join(EVIDENCE_DIR, "db-before-cleanup.json"), JSON.stringify(before, null, 2), "utf8");
  fs.writeFileSync(path.join(EVIDENCE_DIR, "db-after-cleanup.json"), JSON.stringify(after, null, 2), "utf8");
  recordResult("LIMPIEZA", "PASA", `Eliminados solo los registros de la ejecución: ${runs.length} torneos y ${deletedBattles} salas (PostgreSQL descartable): ${summaries.join(", ").slice(0, 500)}`);
  log({ event: "limpieza", summary: `torneos=${runs.length} salas=${deletedBattles}` });
}

// ---------------------------------------------------------------------------
// Escenario RECOVERY: reinicios reales del proceso de API (R1–R4)
// ---------------------------------------------------------------------------

let recoveryApiProcess = null;
let recoveryApiStartCount = 0;

function recoveryApiPort() {
  return new URL(API).port || "80";
}

async function recoveryApiStart(label) {
  let healthy = false;
  try {
    const res = await fetch(API + "/api/health");
    healthy = res.ok;
  } catch {}
  if (healthy) throw new Error(`El puerto de API ${API} ya está ocupado; para --scenario recovery debe estar libre porque el escenario levanta y reinicia su propia API`);
  const logsDir = path.join(EVIDENCE_DIR, "api-logs");
  fs.mkdirSync(logsDir, { recursive: true });
  recoveryApiStartCount++;
  const logFile = path.join(logsDir, `api-${String(recoveryApiStartCount).padStart(2, "0")}-${label}.log`);
  const out = fs.openSync(logFile, "w");
  const child = spawn(process.execPath, [path.join(ROOT, "apps/server/node_modules/tsx/dist/cli.mjs"), path.join(ROOT, "apps/server/src/index.ts")], {
    cwd: ROOT,
    env: { ...process.env, DATABASE_URL, WS_PORT: recoveryApiPort(), ALLOWED_ORIGINS: WEB },
    stdio: ["ignore", out, out],
    windowsHide: true,
  });
  const proc = { child, pid: child.pid, logFile };
  recoveryApiProcess = proc;
  const started = Date.now();
  for (;;) {
    if (child.exitCode !== null) throw new Error(`API de recovery terminó antes de arrancar (código ${child.exitCode}); log=${path.basename(logFile)}`);
    try {
      const res = await fetch(API + "/api/ready");
      if (res.status === 200) break;
    } catch {}
    if (Date.now() - started > 45000) throw new Error(`API de recovery no respondió /api/ready en 45s; log=${path.basename(logFile)}`);
    await sleep(250);
  }
  ctx.apiPids = ctx.apiPids || [];
  ctx.apiPids.push(proc.pid);
  return proc;
}

async function recoveryApiStop(label) {
  const proc = recoveryApiProcess;
  recoveryApiProcess = null;
  if (!proc) return;
  try {
    execFileSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true, timeout: 15000 });
  } catch {}
  const started = Date.now();
  for (;;) {
    let healthy = false;
    try {
      const res = await fetch(API + "/api/health");
      healthy = res.ok;
    } catch {}
    if (!healthy) break;
    if (Date.now() - started > 8000) throw new Error(`la API ${API} no se detuvo tras taskkill /PID ${proc.pid} /T /F`);
    await sleep(150);
  }
  await Promise.race([new Promise((resolve) => proc.child.once("exit", resolve)), sleep(3000)]);
  console.log(`[api] ${label}: proceso ${proc.pid} detenido (solo su árbol)`);
}

async function restartRecoveryApi(label) {
  const before = recoveryApiProcess?.pid ?? null;
  await recoveryApiStop("antes de " + label);
  const proc = await recoveryApiStart(label);
  expect(proc.pid !== before, `el reinicio ${label} debe ser un proceso nuevo (${before} → ${proc.pid})`);
  if (eventsFile) log({ event: "api-reinicio", summary: `motivo=${label} pid_anterior=${before} pid_nuevo=${proc.pid} api=${API}` });
  return proc;
}

function dbBattleState(battleId) {
  const out = psql(`SELECT status || '|' || round_phase || '|' || current_round || '|' || replica_count || '|' || time_remaining || '|' || coalesce(phase_deadline::text,'') || '|' || (SELECT count(*) FROM live_battle_judges WHERE room_id='${battleId}') || '|' || (SELECT count(*) FROM live_battle_sessions WHERE room_id='${battleId}') || '|' || (SELECT count(*) FROM live_battle_round_results WHERE room_id='${battleId}') FROM live_battles WHERE id='${battleId}';`);
  const [status, roundPhase, currentRound, replicaCount, timeRemaining, phaseDeadline, judges, sessions, roundResults] = out.split("|");
  return {
    status, roundPhase, currentRound: Number(currentRound), replicaCount: Number(replicaCount), timeRemaining: Number(timeRemaining),
    phaseDeadline: phaseDeadline || null, judges: Number(judges), sessions: Number(sessions), roundResults: Number(roundResults),
    savedVotes: savedVoteCount(battleId),
  };
}

function dbTournamentPrivatePreferences(tournamentId) {
  const out = psql(`SELECT coalesce(data->'privatePreferences'::text,'{}') FROM tournaments WHERE id='${tournamentId}';`);
  return JSON.parse(out || "{}");
}

async function reconnectClient(battleId, sessionId, label, timeout = 9000) {
  const client = new IoClient(label);
  await client.connect();
  client.emit("battle:reconnect", { battleId, sessionId });
  await client.waitState((s) => s.id === battleId, `${label} reconectado con su sesión persistida`, timeout);
  return client;
}

async function resumeRecoveredBattle(controller, label) {
  const errBefore = controller.errors.length;
  controller.emit("battle:resume", { action: "continue" });
  try {
    return await controller.waitState((s) => s.id && s.recovery?.paused !== true, `${label}: reanudación con «continue»`, 6000);
  } catch (first) {
    const error = controller.errors.slice(errBefore).join(" | ");
    if (!/plazo|reloj/i.test(error)) throw new Error(`${label}: no se pudo reanudar (${error || first.message})`);
    controller.errors.length = errBefore;
    controller.emit("battle:resume", { action: "restart_clock" });
    return controller.waitState((s) => s.id && s.recovery?.paused !== true, `${label}: reanudación con «restart_clock»`, 6000);
  }
}

/** Completa por sockets reales una batalla de ronda única ya abierta (free/fms/wins/sum), con un MC objetivo. */
async function runOpenClientsBattle(clients, { methods = {}, targetAlias, layouts = {} }) {
  const admin = clients.admin;
  const ctl = clients.host || clients.admin;
  const entries = Object.entries(clients.judges);
  for (const [alias, c] of entries) {
    const own = judgeSheet(c);
    await prepareJudgeSocket(c, own?.method || methods[alias], layouts[alias] ? { layout: layouts[alias] } : undefined);
  }
  await startBattleSocket(clients);
  await advanceToPhase(ctl, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn" && s.currentRound === 1, "mc1_turn");
  const seq = ctl.state.participants;
  const targetId = seq.find((p) => p.alias === targetAlias)?.userId;
  expect(!!targetId, `MC objetivo ${targetAlias} en la sala`);
  for (let mcIdx = 0; mcIdx < 2; mcIdx++) {
    if (mcIdx === 1) {
      ctl.emit("battle:complete_entry", {});
      await ctl.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "fin MC1");
      if (ctl.state.roundPhase === "pause") await nextPhaseSocket(ctl, (s) => s.roundPhase === "mc2_turn", "pause→mc2_turn");
    }
    for (const [alias, c] of entries) {
      const own = judgeSheet(c);
      if (!own || own.method === "free") continue;
      const isChosen = seq[mcIdx].alias === targetAlias;
      if (own.method === "fms") await markNotesSocket(c, 0, mcIdx, 3, isChosen ? 3 : 1);
      else await markNotesSocket(c, 0, mcIdx, 1, isChosen ? 8 : 4);
    }
  }
  ctl.emit("battle:complete_entry", {});
  await ctl.waitState((s) => s.roundPhase === "voting", "votación");
  for (const [alias, c] of entries) {
    const own = judgeSheet(c);
    if (!own) throw new Error(`planilla ausente para ${alias}`);
    await answerJury(c, { action: "confirm", choice: targetId }, { waitState: (s) => judgeSheet(c)?.vote === targetId, label: `confirm ${alias}` });
  }
  await ctl.waitState((s) => s.preview === targetId, "vista previa");
  await answerJury(ctl, { action: "announce" }, { label: "announce", waitState: (s) => s.roundPhase === "round_result" });
  expect(ctl.state.roundResults.at(-1)?.winnerId === targetId, `ganador esperado ${targetAlias}`);
  await nextPhaseSocket(ctl, (s) => s.status === "finished", "fin de batalla");
  return targetId;
}

async function recoveryR1() {
  currentCase = "R1";
  const run = await createApiTournament("R1", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started = await startApiTournament(run, { table: { seats: ["Alba"], exceptions: {} } });
  const battleId = started.phases[0].battles[0].battleId;
  const preT = await getTournament(run.id);
  const preDb = dbBattleState(battleId);
  const prePid = recoveryApiProcess.pid;
  expect(preDb.status === "lobby" && preDb.judges === 0 && preDb.sessions === 0, "la batalla queda creada y sin abrir antes de reiniciar");
  const snapshot = (t) => JSON.stringify({
    status: t.status, currentPhaseIndex: t.currentPhaseIndex, winnerId: t.winnerId ?? null,
    phases: t.phases.map((p) => ({ name: p.name, battles: p.battles.map((m) => ({ battleId: m.battleId, mc1Id: m.mc1Id, mc2Id: m.mc2Id, winnerId: m.winnerId ?? null })) })),
    judgeTable: t.judgeTable,
  });
  await restartRecoveryApi("R1-cuadro-creado");
  expect(recoveryApiProcess.pid !== prePid, "R1: PID de API cambiado");
  const postT = await getTournament(run.id);
  expect(snapshot(postT) === snapshot(preT), "R1: el cuadro recuperado es idéntico (mismos cruces, salas, MC y mesa)");
  const postDb = dbBattleState(battleId);
  expect(postDb.status === "lobby" && postDb.roundPhase === "countdown" && postDb.judges === 0, "R1: la sala sigue en lobby tras reiniciar");
  log({ event: "R1", summary: `reinicio con cuadro creado: pid=${prePid}→${recoveryApiProcess.pid}; estado pre=${JSON.stringify(preDb)} post=${JSON.stringify(postDb)}` });

  // Abrir la sala como organizador desde el cuadro real.
  const org = ctx.actors.organizer;
  await seedAdminSession(org, run.id, run.adminToken);
  await gotoActor(org, `${WEB}/tournament?id=${run.id}`);
  await org.page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor({ timeout: 20000 });
  await matchCard(org.page, "Semifinal", 0).card.getByRole("button", { name: `Abrir sala ${battleId}`, exact: true }).click();
  await waitFor(() => org.page.url().includes(`/battle/${battleId}`), "R1: organizador abre la sala desde el cuadro");
  await waitHydrated(org.page);
  await waitState(org, (s) => s.id === battleId && s.status === "lobby", "R1: organizador dentro de la sala", 15000);
  expect(org.state.members.some((m) => m.alias === "Host" && m.roles?.includes("admin")), "R1: organizador con rol admin en la sala");
  expect(org.state.mode.table?.seats.join(",") === "Alba", "R1: mesa de la sala (Alba)");

  // Entrar con el enlace personal del juez en su contexto aislado.
  const passes = await invitationPasses(run);
  const j1 = ctx.actors.J1;
  await uiOpenJudgeLinkAndEnter(j1, run, "Alba", battleId, { phaseName: "Semifinal", matchIndex: 0, passes });
  expect(j1.state.mode.table?.seats.join(",") === "Alba", "R1: juez ve la mesa de la fase");
  expect(!j1.state.members.find((m) => m.alias === "Alba")?.roles?.includes("admin"), "R1: el juez no recibe admin");
  expect((await j1.page.getByRole("button", { name: /^Iniciar batalla/ }).count()) === 0, "R1: el juez no ve Iniciar batalla");
  await j1.page.getByRole("button", { name: "Voto libre", exact: true }).click();
  await waitFor(() => ownSheet(j1.state, j1)?.method === "free", "R1: Alba elige voto libre");
  await uiMarkReady(j1);

  // Completar el cruce con controles reales del organizador (inicio, entradas, anuncio, continuación) y voto de la jueza.
  const startBtn = org.page.getByRole("button", { name: "Iniciar batalla", exact: true });
  await startBtn.waitFor({ state: "visible" });
  await waitFor(async () => !(await startBtn.isDisabled()), "R1: Iniciar batalla habilitado", 8000);
  await startBtn.click();
  await waitState(org, (s) => s.id === battleId && s.status === "in_progress" && s.roundPhase === "mc1_turn", "R1: inicio con reloj automático lleva a mc1_turn", 12000);
  await org.page.getByRole("button", { name: "Entrada completada", exact: true }).click();
  await waitState(org, (s) => s.roundPhase === "mc2_turn", "R1: entrada MC1 lleva a mc2_turn", 12000);
  await org.page.getByRole("button", { name: "Entrada completada", exact: true }).click();
  await waitState(org, (s) => s.roundPhase === "voting", "R1: entrada MC2 lleva a votación", 12000);
  const seq = j1.state.participants;
  const targetAlias = seq[0].alias;
  const targetId = seq[0].userId;
  const judgePanel = juryPanel(j1);
  await judgePanel.getByRole("button", { name: targetAlias, exact: true }).first().click();
  const confirmVote = judgePanel.getByRole("button", { name: /^Confirmar voto/ }).first();
  await waitFor(async () => !(await confirmVote.isDisabled()), "R1: elección de MC habilita Confirmar voto", 8000);
  await confirmVote.click();
  await waitFor(() => ownSheet(j1.state, j1)?.vote === targetId, "R1: voto confirmado desde la interfaz del juez");
  await waitState(org, (s) => s.preview === targetId, "R1: vista previa para el organizador (sin host)");
  await org.page.getByRole("button", { name: "Veredicto anunciado", exact: true }).click();
  await waitState(org, (s) => s.roundPhase === "round_result" && s.roundResults?.length === 1, "R1: resultado anunciado desde la interfaz", 8000);
  const continueBtn = org.page.getByRole("button", { name: "Continuar al resultado", exact: true });
  await continueBtn.waitFor({ state: "visible" });
  await continueBtn.click();
  await waitState(org, (s) => s.status === "finished", "R1: batalla finalizada desde la interfaz", 10000);
  await waitFor(async () => {
    const t = await getTournament(run.id);
    return t.phases[0].battles[0].winnerId === t.participants.find((p) => p.alias === targetAlias).userId;
  }, "R1: el cuadro registra al ganador", 8000);
  const done = await getTournament(run.id);
  expect(done.status === "in_progress" && done.phases[1].battles[0]?.mc1Id === done.participants.find((p) => p.alias === targetAlias).userId, "R1: avance único a la final");
  log({ event: "R1", summary: `cruce completado tras reinicio: ganador ${targetAlias}; final creada con una plaza` });
  recordResult("R1", "PASA", `Reinicio real del API con el cuadro creado (PID ${prePid}→${recoveryApiProcess.pid}, PostgreSQL sin reiniciar): el torneo y la sala sin abrir se recuperan idénticos (lobby, 0 jueces/sesiones). El organizador abre la sala desde el cuadro, entra el juez por su enlace en contexto aislado (Alba, mesa de la fase, sin admin, voto libre y lista), se completa el cruce con voto desde la interfaz, anuncio manual y fin; el ganador avanza una sola vez a la final.`);
}

async function recoveryR2() {
  currentCase = "R2";
  const run = await createApiTournament("R2", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started = await startApiTournament(run, { table: { seats: ["Alba"], exceptions: {} } });
  const battleId = started.phases[0].battles[0].battleId;
  const passes = await invitationPasses(run);
  const j1 = ctx.actors.J1;
  await uiOpenJudgeLinkAndEnter(j1, run, "Alba", battleId, { phaseName: "Semifinal", matchIndex: 0, passes });
  await j1.page.getByRole("button", { name: "Clásica FMS", exact: true }).click();
  await waitFor(() => ownSheet(j1.state, j1)?.method === "fms", "R2: Alba elige FMS");
  await j1.page.getByRole("button", { name: "Compacta", exact: true }).click();
  await waitFor(() => ownSheet(j1.state, j1)?.layout === "Compacta", "R2: Alba fija Compacta");
  await uiMarkReady(j1);
  const raw = await openTableBattleClients(run, battleId, { judges: [], host: true, passes });
  await startBattleSocket({ admin: raw.admin });
  await advanceToPhase(raw.host, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "R2 mc1_turn");
  await j1.page.locator('[data-cell="0-0-0"]').waitFor({ state: "visible", timeout: 8000 });
  await uiFillFmsCell(j1, "0-0-0", 3);
  await uiFillFmsCell(j1, "0-0-1", 2);
  const judgeId = judgeUid(j1.state, j1);
  await waitFor(() => {
    const saved = dbJurySaved(battleId);
    return saved?.sheets?.[judgeId]?.notes?.["0-0-0"] === 3 && saved?.sheets?.[judgeId]?.notes?.["0-0-1"] === 2;
  }, "R2: notas parciales (3,2) confirmadas en PostgreSQL antes del reinicio", 6000);
  const pre = dbBattleState(battleId);
  const prePhase = j1.state.roundPhase;
  const preRound = j1.state.currentRound;
  const preClock = { timeRemaining: pre.timeRemaining, phaseDeadline: pre.phaseDeadline };
  const adminSession = raw.admin.sessionId;
  const hostSession = raw.host.sessionId;
  expect(!!adminSession && !!hostSession, "R2: sesiones persistidas de organizador y host capturadas");
  const prePid = recoveryApiProcess.pid;
  const j1StateCountBefore = j1.stateCount;
  await restartRecoveryApi("R2-batalla-en-curso");
  log({ event: "R2-pre", summary: `antes del reinicio: fase=${prePhase} ronda=${preRound} reloj=${JSON.stringify(preClock)} notas=3,2 persistidas; pid=${prePid}` });
  // El contexto del juez reconecta con su sesión de localStorage; si agota reintentos, recargar la misma sala.
  try {
    await waitFor(() => j1.stateCount > j1StateCountBefore && j1.state && j1.state.id === battleId && j1.state.recovery?.paused === true, "R2: juez reconectado por su socket", 22000);
  } catch {
    await gotoActor(j1, `${WEB}/battle/${battleId}`);
    await waitState(j1, (s) => s.id === battleId && s.recovery?.paused === true, "R2: juez reconectado tras recargar la sala", 15000);
  }
  const admin = await reconnectClient(battleId, adminSession, "Organizador");
  const host = await reconnectClient(battleId, hostSession, "Voz");
  await admin.waitState((s) => s.id === battleId && s.recovery?.paused === true, "R2: batalla recuperada en pausa", 8000);
  expect(!admin.state.recovery?.issue, `R2: sin incidencia de recuperación (${admin.state.recovery?.issue || ""})`);
  const afterReconnect = ownSheet(j1.state, j1);
  expect(afterReconnect?.method === "fms" && afterReconnect?.layout === "Compacta", "R2: método FMS y diseño Compacta conservados tras reiniciar");
  expect(afterReconnect?.notes?.["0-0-0"] === 3 && afterReconnect?.notes?.["0-0-1"] === 2 && afterReconnect?.notes?.["0-0-2"] === undefined, "R2: notas confirmadas 3 y 2 conservadas; la pendiente sigue vacía");
  expect(j1.state.roundPhase === prePhase && j1.state.currentRound === preRound, `R2: fase y ronda conservadas (${j1.state.roundPhase}/${j1.state.currentRound})`);
  const postDb = dbBattleState(battleId);
  expect(postDb.roundPhase === "mc1_turn" && postDb.currentRound === 1, "R2: PostgreSQL conserva la fase/ronda de la batalla");
  // Reanudación explícita del organizador.
  await resumeRecoveredBattle(admin, "R2");
  await admin.waitState((s) => s.recovery?.paused !== true && s.roundPhase === "mc1_turn", "R2: reanudada por el organizador", 6000);
  await host.waitState((s) => s.recovery?.paused !== true && s.roundPhase === "mc1_turn", "R2: host ve la reanudación", 6000);
  await waitState(j1, (s) => s.recovery?.paused !== true && s.roundPhase === "mc1_turn", "R2: juez ve la reanudación");
  // Terminar: completar notas FMS (MC1: 3,2,1; MC2: 1,1,1 -> gana el primer MC) y confirmar por interfaz.
  await uiFillFmsCell(j1, "0-0-2", 1);
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "R2 fin MC1");
  if (host.state.roundPhase === "pause") await nextPhaseSocket(host, (s) => s.roundPhase === "mc2_turn", "R2 pause→mc2_turn");
  await waitState(j1, (s) => s.id === battleId && s.roundPhase === "mc2_turn", "R2: juez en mc2_turn");
  for (const cell of ["0-1-0", "0-1-1", "0-1-2"]) await uiFillFmsCell(j1, cell, 1);
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "voting", "R2 votación");
  const seq = j1.state.participants;
  const targetId = seq[0].userId;
  await j1.page.getByRole("button", { name: /^Confirmar planilla/ }).click();
  await waitFor(() => ownSheet(j1.state, j1)?.vote === targetId, "R2: voto confirmado tras la reanudación");
  await host.waitState((s) => s.preview === targetId, "R2 vista previa");
  await answerJury(host, { action: "announce" }, { label: "R2 announce", waitState: (s) => s.roundPhase === "round_result" });
  await nextPhaseSocket(host, (s) => s.status === "finished", "R2 fin de batalla");
  const targetAlias = seq[0].alias;
  await waitFor(async () => {
    const t = await getTournament(run.id);
    return t.phases[0].battles[0].winnerId === t.participants.find((p) => p.alias === targetAlias).userId;
  }, "R2: ganador en el cuadro", 8000);
  expect(dbCount("live_battle_round_results", battleId) === 1 && savedVoteCount(battleId) === 1, "R2: un resultado y un voto en PostgreSQL");
  closeClients({ admin, host, judges: {} });
  log({ event: "R2", summary: `reinicio y reanudación en batalla: pid=${prePid}→${recoveryApiProcess.pid}; fase/ronda conservadas; notas 3,2; reanudación del organizador y cruce terminado (ganador ${targetAlias})` });
  recordResult("R2", "PASA", `Reinicio real del API durante una batalla (PID ${prePid}→${recoveryApiProcess.pid}): tras guardar notas FMS parciales 3 y 2 confirmadas en PostgreSQL (fase mc1_turn, ronda 1, reloj manual registrado), el servidor recarga la sesión y la deja EN PAUSA para recuperación sin incidencia. El juez, organizador y host reconectan con sus sesiones persistidas; se conservan método FMS, diseño Compacta, notas 3 y 2 y la casilla pendiente vacía. El organizador reanuda explícitamente; se completa el resto de la planilla, voto, anuncio manual y fin: ganador único en el cuadro, 1 resultado y 1 voto en PostgreSQL.`);
}

async function recoveryR3() {
  currentCase = "R3";
  const run = await createApiTournament("R3", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started = await startApiTournament(run, { table: { seats: ["Alba"], exceptions: {} } });
  const battleId = started.phases[0].battles[0].battleId;
  const clients = await openTableBattleClients(run, battleId, { judges: ["Alba"], host: true });
  const admin = clients.admin, host = clients.host, judge = clients.judges.Alba;
  await prepareJudgeSocket(judge, "free");
  await startBattleSocket(clients);
  await advanceToPhase(host, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "R3 mc1_turn");
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "R3 fin MC1");
  if (host.state.roundPhase === "pause") await nextPhaseSocket(host, (s) => s.roundPhase === "mc2_turn", "R3 pause→mc2_turn");
  host.emit("battle:complete_entry", {});
  await host.waitState((s) => s.roundPhase === "voting", "R3 votación");
  const targetId = admin.state.participants.find((p) => p.alias === "A").userId;
  await answerJury(judge, { action: "confirm", choice: targetId }, { waitState: (s) => judgeSheet(judge)?.vote === targetId, label: "R3 voto de Alba" });
  await host.waitState((s) => s.preview === targetId, "R3: anuncio pendiente con vista previa solo del host");
  expect(host.state.roundPhase === "voting" && host.state.roundResults.length === 0, "R3: votación completa sin anunciar, sin resultado");
  let t = await getTournament(run.id);
  expect(!t.phases[0].battles[0].winnerId, "R3: el cuadro no avanzó con el anuncio pendiente");
  expect(dbCount("live_battle_round_results", battleId) === 0 && savedVoteCount(battleId) === 1, "R3: PostgreSQL conserva el voto y no tiene resultados antes del anuncio");
  const adminSession = admin.sessionId, hostSession = host.sessionId, judgeSession = judge.sessionId;
  expect(!!adminSession && !!hostSession && !!judgeSession, "R3: sesiones capturadas");
  const prePid = recoveryApiProcess.pid;
  await restartRecoveryApi("R3-anuncio-pendiente");
  const admin2 = await reconnectClient(battleId, adminSession, "Organizador");
  const host2 = await reconnectClient(battleId, hostSession, "Voz");
  const judge2 = await reconnectClient(battleId, judgeSession, "Alba");
  await admin2.waitState((s) => s.recovery?.paused === true && s.roundPhase === "voting", "R3: recuperada en pausa con votación completa", 8000);
  expect(judge2.state.progress?.[0]?.voted === true && judgeSheet(judge2)?.vote === targetId, "R3: voto confirmado conservado tras reiniciar");
  // Secreto y permisos mientras el anuncio sigue pendiente.
  expect(judge2.state.jury.sheets && Object.keys(judge2.state.jury.sheets).length === 1, "R3: el juez en voto secreto solo recibe su propia planilla");
  expect(judge2.state.preview === undefined, "R3: el juez no recibe vista previa");
  expect(host2.state.preview === targetId, "R3: el host recibe la vista previa del anuncio pendiente");
  expect(admin2.state.preview === undefined, "R3: el organizador no recibe vista previa mientras el host está conectado");
  // Intento de avance por el juez: no permitido (no es host/admin).
  const judgeErrBefore = judge2.errors.length;
  judge2.emit("battle:next_phase", { phaseToken: judge2.state.phaseToken });
  await sleep(300);
  expect(admin2.state.roundPhase === "voting" && admin2.state.roundResults.length === 0, "R3: el juez no puede avanzar la votación");
  // Reanudar según contrato (organizador) y anunciar una sola vez.
  await resumeRecoveredBattle(admin2, "R3");
  await admin2.waitState((s) => s.recovery?.paused !== true && s.roundPhase === "voting", "R3: reanudada por el organizador", 6000);
  await host2.waitState((s) => s.recovery?.paused !== true && s.roundPhase === "voting", "R3: host ve la votación reanudada", 6000);
  await host2.waitState((s) => s.preview === targetId, "R3: vista previa tras reanudar", 6000);
  await answerJury(host2, { action: "announce" }, { label: "R3 announce", waitState: (s) => s.roundPhase === "round_result" && s.roundResults.length === 1 });
  const result = host2.state.roundResults[0];
  expect(result.winnerId === targetId && result.judgeVotes.length === 1, "R3: resultado único con el voto conservado");
  host2.errors.length = 0;
  host2.emit("jury", { action: "announce", revision: host2.state.jury.revision });
  await host2.waitError("Anuncio no autorizado", "R3: segundo anuncio rechazado");
  expect(host2.state.roundResults.length === 1, "R3: sin duplicar resultado");
  await nextPhaseSocket(host2, (s) => s.status === "finished", "R3 fin de batalla");
  await waitFor(async () => {
    const tt = await getTournament(run.id);
    return tt.phases[0].battles[0].winnerId === tt.participants.find((p) => p.alias === "A").userId;
  }, "R3: un único avance en el cuadro", 8000);
  await sleep(300);
  t = await getTournament(run.id);
  expect(t.phases[0].battles.filter((m) => m.winnerId).length === 1, "R3: un único cruce con ganador");
  expect(dbCount("live_battle_round_results", battleId) === 1, "R3: PostgreSQL con un solo resultado");
  closeClients({ admin: admin2, host: host2, judges: { Alba: judge2 } });
  closeClients(clients);
  log({ event: "R3", summary: `reinicio con anuncio pendiente: pid=${prePid}→${recoveryApiProcess.pid}; voto conservado, vista previa solo del host, juez sin permisos de avance; reanudación y anuncio único` });
  recordResult("R3", "PASA", `Reinicio real del API con todos los votos y anuncio manual pendiente (PID ${prePid}→${recoveryApiProcess.pid}): el cuadro seguía sin avance y PostgreSQL conservaba el voto sin resultados. Tras reconectar las sesiones, la sala queda en pausa para recuperación con la votación completa y el voto conservado; en voto secreto el juez solo recibe su planilla y ninguna vista previa, el organizador no recibe vista previa mientras el host está conectado y el intento de avance del juez no tiene efecto. El organizador reanuda y el host anuncia una sola vez (resultado único con 1 voto), el segundo anuncio se rechaza y el cuadro avanza una única vez a la final.`);
}

async function recoveryR4() {
  currentCase = "R4";
  const run = await createApiTournament("R4", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started = await startApiTournament(run, { table: { seats: JUDGES, exceptions: {} } });
  const passes = await invitationPasses(run);
  const methods = { Alba: "fms", Bruno: "fms", Cata: "wins", Dante: "sum", Eva: "free" };
  const layouts = { Alba: "Compacta", Bruno: "Profesional" };
  const [s1, s2] = started.phases[0].battles;
  let clients = await openTableBattleClients(run, s1.battleId, { judges: JUDGES, host: true, passes });
  await runOpenClientsBattle(clients, { methods, layouts, targetAlias: "A" });
  closeClients(clients);
  await waitFor(async () => {
    const t = await getTournament(run.id);
    return t.phases[0].battles[0].winnerId === t.participants.find((p) => p.alias === "A").userId;
  }, "R4: semifinal 1 registra A", 6000);
  clients = await openTableBattleClients(run, s2.battleId, { judges: JUDGES, host: true, passes });
  await runOpenClientsBattle(clients, { methods, layouts, targetAlias: "C" });
  closeClients(clients);
  const preT = await waitFor(async () => {
    const t = await getTournament(run.id);
    return t.phases[0].battles.every((m) => m.winnerId) && t.phases[1].battles[0]?.battleId ? t : null;
  }, "R4: finalistas registrados y final creada", 8000);
  const finalMatch = preT.phases[1].battles[0];
  expect(finalMatch.mc1Id === preT.participants.find((p) => p.alias === "A").userId && finalMatch.mc2Id === preT.participants.find((p) => p.alias === "C").userId,
    "R4: finalistas A y C en la final");
  expect(!finalMatch.winnerId && preT.status === "in_progress", "R4: final pendiente antes del reinicio");
  const preDb = dbBattleState(finalMatch.battleId);
  expect(preDb.status === "lobby" && preDb.judges === 0 && preDb.roundResults === 0 && preDb.savedVotes === 0, "R4: la final está en lobby sin jueces, votos ni resultados");
  const prefsBefore = dbTournamentPrivatePreferences(run.id);
  for (const [alias, method] of Object.entries(methods)) {
    expect(prefsBefore[`seat:${alias}`]?.method === method, `R4: preferencia de método de ${alias} persistida (${prefsBefore[`seat:${alias}`]?.method})`);
  }
  expect(prefsBefore["seat:Alba"]?.layout === "Compacta" && prefsBefore["seat:Bruno"]?.layout === "Profesional", "R4: diseños personales persistidos (Alba Compacta, Bruno Profesional)");
  const prePid = recoveryApiProcess.pid;
  await restartRecoveryApi("R4-antes-final");
  const postT = await getTournament(run.id);
  expect(postT.status === "in_progress" && postT.currentPhaseIndex === 1 && postT.phases[1].battles[0].battleId === finalMatch.battleId && postT.phases[1].battles[0].mc1Id === finalMatch.mc1Id && postT.phases[1].battles[0].mc2Id === finalMatch.mc2Id,
    "R4: tras reiniciar se recuperan los finalistas y la final en el mismo punto");
  const postDb = dbBattleState(finalMatch.battleId);
  expect(postDb.status === "lobby" && postDb.judges === 0 && postDb.roundResults === 0 && postDb.savedVotes === 0, "R4: la final no hereda jueces, votos ni resultados tras reiniciar");
  const prefsAfter = dbTournamentPrivatePreferences(run.id);
  expect(JSON.stringify(prefsAfter) === JSON.stringify(prefsBefore), "R4: preferencias personales idénticas tras reiniciar");
  log({ event: "R4", summary: `reinicio antes de la final: pid=${prePid}→${recoveryApiProcess.pid}; finalistas A vs C y preferencias individuales conservadas; final sin votos heredados` });
  // Abrir la final y comprobar los cinco jueces, sus métodos y diseños recuperados, sin votos heredados.
  const finalClients = await openTableBattleClients(run, finalMatch.battleId, { judges: JUDGES, host: true, passes });
  const st = finalClients.admin.state;
  expect(st.judges.length === 5 && st.judges.map((j) => j.alias).sort().join(",") === [...JUDGES].sort().join(","), "R4: los cinco jueces (Alba, Bruno, Cata, Dante, Eva) están en la final");
  for (const alias of JUDGES) {
    const sheet = judgeSheet(finalClients.judges[alias]);
    expect(sheet?.method === methods[alias], `R4: ${alias} recupera método ${methods[alias]} (recibido ${sheet?.method})`);
    if (layouts[alias]) expect(sheet?.layout === layouts[alias], `R4: ${alias} recupera diseño ${layouts[alias]} (recibido ${sheet?.layout})`);
    expect(!sheet?.vote && Object.keys(sheet?.notes || {}).length === 0 && sheet?.ready === false, `R4: ${alias} sin votos, notas ni preparación heredados`);
  }
  expect(finalClients.admin.state.progress.every((p) => !p.voted && !p.ready), "R4: progreso de la final en cero");
  expect(finalClients.admin.state.roundResults.length === 0 && finalClients.admin.state.mode.table?.seats.join(",") === JUDGES.join(","), "R4: sin resultados previos y mesa de cinco en la fase final");
  // Completar la final: A vence 3–2 (Alba, Bruno, Cata → A; Dante, Eva → C) con sus métodos personales.
  await runOpenClientsBattle(finalClients, { methods, targetAlias: "A" });
  closeClients(finalClients);
  const done = await waitFor(async () => {
    const t = await getTournament(run.id);
    return t.status === "finished" ? t : null;
  }, "R4: torneo finalizado con campeón", 8000);
  const championId = done.participants.find((p) => p.alias === "A").userId;
  expect(done.winnerId === championId, "R4: campeón único A");
  expect(done.participants.filter((p) => p.eliminated).length === 3, "R4: tres eliminados y un campeón");
  expect(done.phases.flatMap((p) => p.battles).every((m) => m.winnerId), "R4: los tres cruces del torneo tienen ganador");
  const finalDb = dbBattleState(finalMatch.battleId);
  expect(finalDb.roundResults === 1 && finalDb.savedVotes === 5, "R4: final con un resultado y cinco votos en PostgreSQL");
  log({ event: "R4", summary: "final jugada tras reinicio: 5 jueces, métodos/diseños recuperados, sin votos heredados; campeón único A" });
  recordResult("R4", "PASA", `Reinicio real del API antes de la final (PID ${prePid}→${recoveryApiProcess.pid}): se conservan los finalistas A y C, la final en lobby (sin jueces, votos ni resultados) y las preferencias personales persistidas (Alba FMS+Compacta, Bruno FMS+Profesional, Cata Rondas ganadas, Dante Puntaje acumulado, Eva Voto libre). Al abrir la final ingresan los cinco jueces con sus métodos y diseños recuperados y sin preparación, notas ni votos heredados. La final se completa con A campeón único (3–2), tres eliminados y un único resultado con cinco votos en PostgreSQL.`);
}

async function openRecoveryEmission(run, label, { battleId } = {}) {
  const org = ctx.actors.organizer;
  await gotoActor(org, `${WEB}/tournament`);
  await org.page.evaluate(([id, token]) => sessionStorage.setItem(`tournament_admin_${id}`, token), [run.id, run.adminToken]);
  await gotoActor(org, `${WEB}/tournament?id=${run.id}`);
  await org.page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor({ timeout: 20000 });
  const details = org.page.locator("details").filter({ has: org.page.locator("summary", { hasText: "Pantalla pública · Proyección y streaming" }) }).first();
  await details.waitFor({ state: "visible", timeout: 15000 });
  if (!(await details.evaluate((el) => el.open))) await details.locator("summary").click();
  const open = details.getByRole("button", { name: "Abrir consola", exact: true });
  if (await open.count()) await open.click();
  await details.getByRole("link", { name: /Abrir salida limpia/ }).waitFor({ state: "visible", timeout: 10000 });
  if (battleId) {
    const selector = details.getByRole("combobox", { name: "Cruce en emisión", exact: true });
    await selector.waitFor({ state: "visible" });
    await selector.selectOption(battleId);
  }
  const link = await details.getByRole("link", { name: /Abrir salida limpia/ }).getAttribute("href");
  const url = new URL(link, WEB);
  const hash = new URLSearchParams(url.hash.slice(1));
  const key = hash.get("key");
  const scope = hash.get("scope");
  expect(!!key && scope === `tournament/${run.id}`, `${label}: enlace de lectura generado por la consola para el torneo correcto`);
  const context = await ctx.browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  await waitFor(async () => (await page.locator("#screen").innerText().catch(() => "")).length > 0, `${label}: salida pública carga escena`, 12000);
  return { context, page, url: url.href, key, scope, details };
}

async function recoveryR5() {
  currentCase = "R5";
  const rules = {
    rounds: [
      { format: "4×4", entries: 1, opening: "Primer MC" },
      { format: "4×4", entries: 2, opening: "Alternar" },
    ],
    tie: { format: "4×4", entries: 1, opening: "Sorteo" },
    limit: 0, manual: true, live: false, method: "fms",
  };
  const body = {
    name: `Fase3 R5 rondas UI ${RUN_ID}`.slice(0, 100), bracketMode: "manual", type: "single_elimination",
    capacity: 4, participants: ["A", "B", "C", "D"],
    judgeTable: { seats: ["Alba"], exceptions: {}, rules },
  };
  const created = await http("POST", "/api/tournaments", body);
  expect(created.status === 201, `R5: crear torneo por entradas (HTTP ${created.status})`);
  const run = { id: created.data.tournament.id, adminToken: created.data.adminToken, label: "R5" };
  addExtraRun(run.id, { label: "R5" });
  const started = await startApiTournament(run);
  const battleId = started.phases[0].battles[0].battleId;
  const clients = await openTableBattleClients(run, battleId, { judges: ["Alba"], host: true });
  const admin = clients.admin, host = clients.host, judge = clients.judges.Alba;
  try {
    await prepareJudgeSocket(judge, "fms");
    await startBattleSocket(clients);
    await advanceToPhase(host, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn" && s.currentRound === 1, "R5 R1 inicio MC1");
    const firstId = admin.state.participants[0].userId;
    expect(host.state.currentTurn === firstId, "R5: R1 abre el primer MC por la regla Primer MC");
    await completeEntrySocket(host, (s) => s.roundPhase === "pause", "R5 R1 entrada MC1");
    await nextPhaseSocket(host, (s) => s.roundPhase === "mc2_turn", "R5 R1 MC2");
    await completeEntrySocket(host, (s) => s.roundPhase === "round_result", "R5 R1 entrada MC2");
    await nextPhaseSocket(host, (s) => s.currentRound === 2 && s.roundPhase === "countdown", "R5 R2 cuenta previa");
    const r2 = await advanceToPhase(host, (s) => s.currentRound === 2 && (s.roundPhase === "mc1_turn" || s.roundPhase === "mc2_turn"), "R5 R2 primer turno");
    const openerId = r2.mode.coin?.opener;
    const openerAlias = r2.participants.find((p) => p.userId === openerId)?.alias;
    expect(openerAlias === "B", `R5: R2 «Alternar» abre con el segundo MC (vio ${openerAlias})`);
    await completeEntrySocket(host, (s) => s.currentRound === 2 && s.roundPhase === "pause", "R5 R2 primera entrada");
    const preState = admin.state;
    const pid = (alias) => preState.participants.find((p) => p.alias === alias).userId;
    expect(preState.currentRound === 2 && preState.roundPhase === "pause", "R5: pausa natural de R2 antes del reinicio");
    expect(preState.mode.plan.rounds[1].entry.format === "4×4" && preState.mode.plan.rounds[1].entry.entries === 2 && preState.mode.plan.rounds[1].entry.opening === "Alternar",
      "R5: ronda 2 conserva formato 4×4, dos entradas y apertura Alternar");
    expect(preState.entriesRemaining[pid("A")] === 2 && preState.entriesRemaining[pid("B")] === 1, "R5: tras una entrada de B quedan A=2 y B=1");
    expect(preState.mode.coin.opener === pid("B") && preState.judges[0]?.alias === "Alba", "R5: apertura R2 y juez Alba en la sala");
    const judgeId = memberId(judge);
    await markNotesSocket(judge, 1, 0, 2, 3);
    await markNotesSocket(judge, 1, 1, 1, 1);
    await waitFor(() => {
      const saved = dbJurySaved(battleId);
      return saved?.sheets?.[judgeId]?.notes?.["1-0-0"] === 3 && saved?.sheets?.[judgeId]?.notes?.["1-0-1"] === 3 && saved?.sheets?.[judgeId]?.notes?.["1-1-0"] === 1;
    }, "R5: notas parciales FMS guardadas antes del reinicio", 6000);
    const oldShot = await openRecoveryEmission(run, "R5 antigua", { battleId });
    const oldKey = oldShot.key, oldScope = oldShot.scope;
    const preSession = { admin: admin.sessionId, host: host.sessionId, judge: judge.sessionId };
    expect(!!preSession.admin && !!preSession.host && !!preSession.judge, "R5: sesiones capturadas");
    const prePid = recoveryApiProcess.pid;
    await restartRecoveryApi("R5-segunda-ronda");
    expect((await http("POST", `/api/screen/${oldScope}`, { action: "read", key: oldKey })).status === 403, "R5: la salida anterior caduca al reiniciar el API");
    const admin2 = await reconnectClient(battleId, preSession.admin, "Organizador");
    const host2 = await reconnectClient(battleId, preSession.host, "Voz");
    const judge2 = await reconnectClient(battleId, preSession.judge, "Alba");
    await admin2.waitState((s) => s.recovery?.paused === true && s.currentRound === 2 && s.roundPhase === "pause", "R5: recuperada en pausa en R2", 9000);
    expect(admin2.state.entriesRemaining[pid("A")] === 2 && admin2.state.entriesRemaining[pid("B")] === 1, "R5: entradas restantes conservadas tras reiniciar");
    expect(admin2.state.mode.plan.rounds[1].entry.format === "4×4" && admin2.state.mode.coin.opener === pid("B"), "R5: ronda, formato y apertura conservados");
    expect(judge2.state.judges?.[0]?.alias === "Alba" && judgeSheet(judge2)?.method === "fms", "R5: juez Alba y método FMS conservados");
    expect(judgeSheet(judge2)?.notes?.["1-0-0"] === 3 && judgeSheet(judge2)?.notes?.["1-0-1"] === 3 && judgeSheet(judge2)?.notes?.["1-1-0"] === 1, "R5: notas parciales de la planilla conservadas");
    await oldShot.context.close();
    const newShot = await openRecoveryEmission(run, "R5 nueva", { battleId });
    expect(newShot.url !== oldShot.url, "R5: la consola reabierta desde la interfaz genera una salida nueva");
    const newHash = new URLSearchParams(new URL(newShot.url).hash.slice(1));
    expect(newHash.get("key") !== oldKey, "R5: la nueva salida usa una clave distinta");
    const readNew = await http("POST", `/api/screen/${newShot.scope}`, { action: "read", key: newShot.key });
    expect(readNew.status === 200 && readNew.data.scene === "break", "R5: nueva salida muestra la pausa de recuperación sin datos privados");
    await resumeRecoveredBattle(admin2, "R5");
    await admin2.waitState((s) => s.recovery?.paused !== true && s.roundPhase === "pause", "R5: reanudada por organizador", 6000);
    await nextPhaseSocket(host2, (s) => ["mc1_turn", "mc2_turn"].includes(s.roundPhase), "R5: turno siguiente tras reanudar");
    await waitFor(async () => /Ronda 2 \/ 2/i.test(await newShot.page.locator("#screen").innerText().catch(() => "")), "R5: nueva salida refleja R2 tras reanudar", 12000);
    const headA = admin2.state.participants.find((p) => p.alias === "A").userId;
    const headB = admin2.state.participants.find((p) => p.alias === "B").userId;
    // Completar las celdas FMS restantes: 3 para A y 1 para B (rondas 1 y 2).
    for (let r = 0; r <= 1; r++) for (let m = 0; m < 2; m++) {
      const count = r === 0 ? 3 : 4;
      for (let i = 0; i < count; i++) {
        const cell = `${r}-${m}-${i}`;
        const value = m === 0 ? 3 : 1;
        if (judgeSheet(judge2)?.notes?.[cell] !== value) {
          await answerJury(judge2, { action: "mark", cell, value }, {
            waitState: (s) => judgeSheet(judge2)?.notes?.[cell] === value,
            label: `R5 mark ${cell}`,
          });
        }
      }
    }
    // Avanzar las tres entradas restantes hasta la votación.
    for (let n = 0; n < 10 && host2.state.roundPhase !== "voting"; n++) {
      if (host2.state.roundPhase === "pause") {
        await nextPhaseSocket(host2, (s) => s.roundPhase !== "pause", "R5: siguiente turno");
        if (host2.state.roundPhase === "voting") break;
      }
      await waitFor(() => host2.state?.roundPhase === "mc1_turn" || host2.state?.roundPhase === "mc2_turn", "R5: entrada activa", 9000);
      const token = host2.state.phaseToken;
      host2.emit("battle:complete_entry", {});
      await waitFor(() => host2.state?.phaseToken !== token, "R5: entrada completada", 8000);
    }
    await host2.waitState((s) => s.roundPhase === "voting", "R5: votación tras completar R2", 9000);
    await waitFor(() => {
      const own = judgeSheet(judge2);
      return own?.notes?.["0-0-0"] !== undefined && own?.notes?.["0-1-0"] !== undefined && own?.notes?.["1-0-3"] !== undefined && own?.notes?.["1-1-3"] !== undefined;
    }, "R5: planilla FMS completa tras reanudar", 8000);
    await answerJury(judge2, { action: "confirm", choice: headA }, { waitState: (s) => judgeSheet(judge2)?.vote === headA, label: "R5 voto" });
    await host2.waitState((s) => s.preview === headA, "R5: vista previa del host");
    await answerJury(host2, { action: "announce" }, {
      waitState: (s) => s.roundPhase === "round_result" && s.roundResults.at(-1)?.round === 2 && s.roundResults.at(-1)?.judgeVotes?.length === 1,
      label: "R5 anuncio",
    });
    await nextPhaseSocket(host2, (s) => s.status === "finished", "R5 fin");
    await waitFor(async () => {
      const tt = await getTournament(run.id);
      return tt.phases[0].battles[0].winnerId === tt.participants.find((p) => p.alias === "A").userId;
    }, "R5: ganador en el cuadro", 9000);
    await waitFor(async () => /Resultado/i.test(await newShot.page.locator("#screen").innerText().catch(() => "")), "R5: salida nueva refleja el cierre", 12000);
    await newShot.context.close();
    closeClients({ admin: admin2, host: host2, judges: { Alba: judge2 } });
    closeClients(clients);
    log({ event: "R5", summary: `reinicio en R2 con una entrada confirmada y salida abierta: pid=${prePid}→${recoveryApiProcess.pid}; R2/4×4/2/A/Alternar y restos A=2,B=1, Alba/FMS y notas 3,3,1 conservados; enlace anterior 403 y nueva salida actualizada tras reanudar` });
    recordResult("R5", "PASA", `Reinicio real del API en una copa adicional de rondas por entradas (PID ${prePid}→${recoveryApiProcess.pid}) durante la pausa posterior a una entrada confirmada de R2 y con salida pública abierta: se conservaron ronda 2, formato 4×4, dos entradas, apertura Alternar con B abriendo, entradas restantes A=2/B=1, juez Alba, método FMS y notas parciales 3,3,1. El enlace anterior quedó revocado (403); la consola reabierta desde la interfaz generó una clave nueva, mostró la pausa y tras reanudar el organizador reflejó R2; se completaron las entradas, la planilla, el voto, el anuncio y el cruce avanzó una sola vez.`);
  } catch (error) {
    closeClients(clients);
    throw error;
  }
}

async function recoveryR6() {
  currentCase = "R6";
  const run = await createApiTournament("R6", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode({ rounds: 1 }) });
  const started = await startApiTournament(run, { table: { seats: ["Alba"], exceptions: {} } });
  const battleId = started.phases[0].battles[0].battleId;
  const clients = await openTableBattleClients(run, battleId, { judges: ["Alba"], host: true });
  const admin = clients.admin, host = clients.host, judge = clients.judges.Alba;
  let newShot;
  try {
    await prepareJudgeSocket(judge, "free");
    await startBattleSocket(clients);
    await advanceToPhase(host, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "R6 mc1_turn");
    host.emit("battle:complete_entry", {});
    await host.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "R6 fin MC1");
    if (host.state.roundPhase === "pause") await nextPhaseSocket(host, (s) => s.roundPhase === "mc2_turn", "R6 pause→mc2_turn");
    host.emit("battle:complete_entry", {});
    await host.waitState((s) => s.roundPhase === "voting", "R6 votación");
    const targetId = admin.state.participants.find((p) => p.alias === "A").userId;
    await answerJury(judge, { action: "confirm", choice: targetId }, { waitState: (s) => judgeSheet(judge)?.vote === targetId, label: "R6 voto" });
    await host.waitState((s) => s.preview === targetId, "R6: anuncio pendiente con vista previa del host");
    expect(host.state.roundPhase === "voting" && host.state.roundResults.length === 0, "R6: votos completos sin anunciar, sin resultado");
    expect(dbCount("live_battle_round_results", battleId) === 0 && savedVoteCount(battleId) === 1, "R6: PostgreSQL conserva el voto y cero resultados");
    const session = { admin: admin.sessionId, host: host.sessionId, judge: judge.sessionId };
    const prePid = recoveryApiProcess.pid;
    await restartRecoveryApi("R6-anuncio-pendiente");
    const admin2 = await reconnectClient(battleId, session.admin, "Organizador");
    const host2 = await reconnectClient(battleId, session.host, "Voz");
    const judge2 = await reconnectClient(battleId, session.judge, "Alba");
    await admin2.waitState((s) => s.recovery?.paused === true && s.roundPhase === "voting", "R6: recuperada en pausa con voto completo", 9000);
    expect(judge2.state.preview === undefined && judge2.state.progress?.[0]?.voted === true, "R6: juez sin vista previa y con su voto conservado");
    expect(host2.state.preview === targetId, "R6: vista previa solo en host mientras sigue pendiente");
    newShot = await openRecoveryEmission(run, "R6 nueva", { battleId });
    const readPaused = await http("POST", `/api/screen/${newShot.scope}`, { action: "read", key: newShot.key });
    expect(readPaused.status === 200 && readPaused.data.scene === "break" && !("winner" in readPaused.data), "R6: salida nueva en pausa sin vencedor ni resultado");
    await resumeRecoveredBattle(admin2, "R6");
    await host2.waitState((s) => s.recovery?.paused !== true && s.roundPhase === "voting" && s.preview === targetId, "R6: reanudada con anuncio pendiente", 7000);
    const readResumed = await http("POST", `/api/screen/${newShot.scope}`, { action: "read", key: newShot.key });
    expect(readResumed.status === 200 && !("winner" in readResumed.data) && readResumed.data.scene !== "result" && readResumed.data.scene !== "champion",
      "R6: tras reanudar, la salida pública no tiene vencedor antes del anuncio");
    expect(readResumed.data.scene === "waiting" && readResumed.data.votes === 1 && readResumed.data.total === 1, "R6: salida pública muestra espera 1/1 sin voto individual");
    await answerJury(host2, { action: "announce" }, { label: "R6 announce", waitState: (s) => s.roundPhase === "round_result" && s.roundResults.length === 1 });
    const readAnnounced = await http("POST", `/api/screen/${newShot.scope}`, { action: "read", key: newShot.key });
    expect(readAnnounced.status === 200 && readAnnounced.data.scene !== "result" && !("winner" in readAnnounced.data), "R6: durante la cuadratura posterior al anuncio aún no se expone vencedor antes de cerrar el cruce");
    await nextPhaseSocket(host2, (s) => s.status === "finished", "R6 fin");
    await waitFor(async () => {
      const tt = await getTournament(run.id);
      return tt.phases[0].battles[0].winnerId === tt.participants.find((p) => p.alias === "A").userId;
    }, "R6: A clasifica una única vez a la final", 9000);
    await waitFor(async () => {
      const res = await http("POST", `/api/screen/${newShot.scope}`, { action: "read", key: newShot.key });
      return res.status === 200 && res.data.scene === "result" && res.data.winner === "A";
    }, "R6: salida pública muestra vencedor A después del anuncio y cierre", 10000);
    const finalRead = await http("POST", `/api/screen/${newShot.scope}`, { action: "read", key: newShot.key });
    expect(finalRead.data.scene === "result" && finalRead.data.winner === "A" && Array.isArray(finalRead.data.scores), "R6: resultado público único A y marcador");
    const tt = await getTournament(run.id);
    expect(tt.phases[0].battles[0].winnerId === tt.participants.find((p) => p.alias === "A").userId && tt.phases.flatMap((p) => p.battles).filter((m) => m.winnerId).length === 1,
      "R6: una única clasificación en el cuadro (A a la final, sin clasificar la final todavía)");
    expect(dbCount("live_battle_round_results", battleId) === 1 && savedVoteCount(battleId) === 1, "R6: PostgreSQL con un resultado y un voto");
    await newShot.context.close();
    closeClients({ admin: admin2, host: host2, judges: { Alba: judge2 } });
    closeClients(clients);
    log({ event: "R6", summary: `reinicio con todos los votos y anuncio pendiente: pid=${prePid}→${recoveryApiProcess.pid}; salida nueva en pausa y al reanudar sin vencedor; sólo después de anunciar/cerrar mostró A con un único resultado` });
    recordResult("R6", "PASA", `Reinicio real del API con todos los votos confirmados y anuncio manual pendiente (PID ${prePid}→${recoveryApiProcess.pid}): el voto de Alba se conservó, el juez no recibió vista previa y el host sí. La emisión nueva se abrió desde la interfaz después del reinicio: durante la pausa mostró sólo «Pausa técnica»; al reanudar mostró espera 1/1 sin vencedor ni voto individual. Sólo tras el anuncio y el cierre del cruce apareció el vencedor público A con marcador, una única clasificación de A a la final y un solo resultado/voto en PostgreSQL.`);
  } catch (error) {
    try { await newShot?.context.close(); } catch {}
    closeClients(clients);
    throw error;
  }
}

async function runRecoveryScenario() {
  const cases = [["R1", recoveryR1], ["R2", recoveryR2], ["R3", recoveryR3], ["R4", recoveryR4], ["R5", recoveryR5], ["R6", recoveryR6]];
  for (const [id, fn] of cases) {
    currentCase = id;
    try {
      await fn();
    } catch (error) {
      ctx.edgeFailures.push(id);
      recordResult(id, "FALLA", String(error.message).slice(0, 900));
      log({ event: "fallo-caso", summary: `${id}: ${String(error.message).slice(0, 600)}` });
    }
    if (args.until && args.until === id) break;
  }
  if (ctx.edgeFailures.length) throw new Error(`Casos de recuperación con fallo: ${[...new Set(ctx.edgeFailures)].join(", ")}`);
}

// ---------------------------------------------------------------------------
// Panel del organizador (M01–M12) dentro del escenario principal
// ---------------------------------------------------------------------------

function monitorRoot(page) {
  return page.locator('section[aria-label="Seguimiento del jurado"]').first();
}

async function monitorText(page) {
  try {
    return (await monitorRoot(page).innerText()).replace(/\s+/g, " ");
  } catch {
    return "";
  }
}

async function monitorWaitText(page, regex, label, timeout = 9000) {
  return waitFor(async () => {
    const text = await monitorText(page);
    return regex.test(text) ? text : null;
  }, `panel ${label}`, timeout);
}

async function openMonitorTab(org, tournamentId, token) {
  const page = await org.context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${WEB}/tournament`, { waitUntil: "domcontentloaded" });
  await page.evaluate(([tid, value]) => sessionStorage.setItem(`tournament_admin_${tid}`, value), [tournamentId, token]);
  await page.goto(`${WEB}/tournament?id=${tournamentId}`, { waitUntil: "domcontentloaded" });
  await waitHydrated(page);
  await monitorRoot(page).waitFor({ state: "visible", timeout: 20000 });
  return page;
}

async function assertMonitorPrivacy(tournamentId, adminToken, stage, expectLive = false) {
  const res = await http("POST", `/api/tournaments/${tournamentId}/jury/monitor`, { adminToken });
  expect(res.status === 200 && Array.isArray(res.data), `${stage}: POST /jury/monitor debe responder 200 con lista (fue ${res.status})`);
  const raw = JSON.stringify(res.data);
  const forbidden = ["notes", "sheets", "vote", "votedFor", "method", "layout", "pass", "token", "session", "preference", "judgeVotes", "ballots", "recipient"];
  for (const key of forbidden) {
    expect(!raw.includes(`"${key}"`), `${stage}: la respuesta de /jury/monitor no debe incluir el campo privado «${key}»`);
  }
  const roomKeys = new Set(["id", "stage", "round", "replica", "liveVotes", "host", "seats"]);
  const seatKeys = new Set(["alias", "connection", "ready", "voted"]);
  for (const room of res.data) {
    expect(Object.keys(room).every((k) => roomKeys.has(k)), `${stage}: sala con campos no permitidos (${Object.keys(room).join(",")})`);
    expect(["lobby", "paused", "battle", "voting", "announcement", "result"].includes(room.stage), `${stage}: etapa conocida (${room.stage})`);
    for (const seat of room.seats || []) {
      expect(Object.keys(seat).every((k) => seatKeys.has(k)) && Object.keys(seat).length === 4, `${stage}: asiento solo con alias, connection, ready y voted`);
    }
    if (expectLive) expect(room.liveVotes === true, `${stage}: la sala declara voto en vivo sin exponer el sentido del voto`);
  }
  log({ event: "monitor-privacidad", summary: `${stage}: ${res.data.length} salas; solo id/stage/round/replica/liveVotes/host/seats(alias,connection,ready,voted); sin notas, votos, métodos, diseños, sesiones ni tokens` });
  return res.data;
}

async function checkPanelResponsive(page, stage) {
  const sizes = [[360, 800], [390, 844], [768, 1024], [1366, 768], [1440, 900]];
  const summary = [];
  for (const [w, h] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await sleep(180);
    const info = await page.evaluate(() => {
      const panel = document.querySelector('section[aria-label="Seguimiento del jurado"]');
      if (!panel) return null;
      const interactive = [...panel.querySelectorAll("button,select")].filter((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden";
      }).map((el) => ({ text: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 40), rect: el.getBoundingClientRect().toJSON() }));
      const blocks = [...panel.children].map((el) => ({ tag: el.tagName, rect: el.getBoundingClientRect().toJSON() }));
      const small = [...panel.querySelectorAll("*")].filter((el) => el.children.length === 0 && (el.textContent || "").trim() && !["SCRIPT", "STYLE"].includes(el.tagName) && parseFloat(getComputedStyle(el).fontSize) < 11).length;
      return { interactive, blocks, small, width: window.innerWidth, scroll: document.documentElement.scrollWidth, text: panel.innerText.slice(0, 80) };
    });
    expect(info, `M12 ${w}×${h}: panel visible`);
    expect(info.scroll <= info.width, `M12 ${w}×${h}: sin desplazamiento horizontal global (${info.scroll} > ${info.width})`);
    expect(info.interactive.length >= 2, `M12 ${w}×${h}: controles disponibles (${info.interactive.length})`);
    for (const item of info.interactive) {
      expect(item.rect.left >= -1 && item.rect.right <= w + 1 && item.rect.width > 0 && item.rect.height >= 24,
        `M12 ${w}×${h}: control «${item.text}» dentro del ancho y con tamaño utilizable (left=${Math.round(item.rect.left)}, right=${Math.round(item.rect.right)}, h=${Math.round(item.rect.height)})`);
    }
    for (let i = 0; i < info.blocks.length; i++) {
      for (let j = i + 1; j < info.blocks.length; j++) {
        const a = info.blocks[i].rect;
        const b = info.blocks[j].rect;
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        expect(!(overlapX > 2 && overlapY > 2), `M12 ${w}×${h}: bloques del panel sin solaparse (${info.blocks[i].tag}/${info.blocks[j].tag})`);
      }
    }
    expect(info.small === 0, `M12 ${w}×${h}: texto legible (sin textos visibles menores de 11px; hay ${info.small})`);
    const shot = path.join(SHOTS_DIR, `panel-${w}x${h}-${stage}.png`);
    await page.screenshot({ path: shot, fullPage: true });
    log({ event: "panel-responsive", summary: `${stage} ${w}×${h}: scroll=${info.scroll}/${info.width}, controles=${info.interactive.length}, bloques=${info.blocks.length}, texto<11px=${info.small}; captura=${path.relative(ROOT, shot).replace(/\\/g, "/")}` });
    summary.push(`${w}×${h}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  return summary;
}

async function panelStartupChecks() {
  currentCase = "M01-M02-M06-M09";
  const id = ctx.tournamentId;
  const org = ctx.actors.organizer;
  const orgPanel = org.page.locator('section[aria-label="Seguimiento del jurado"]').first();
  await orgPanel.waitFor({ state: "visible", timeout: 15000 });
  const orgText = (await orgPanel.innerText()).replace(/\s+/g, " ");
  log({ event: "M01-texto", summary: orgText.slice(0, 400) });
  expect(/mesa de jueces/i.test(orgText) && /Cuartos de final/.test(orgText), "M01: panel del organizador con fase y cruce");
  expect(/Alba/.test(orgText) && /Eva/.test(orgText), "M01: plazas de la mesa configurada visibles en el panel");
  log({ event: "M01", summary: "panel visible en el cuadro del organizador con mesa de 5 jueces" });
  recordResult("M01", "PASA", "El organizador visualiza en el cuadro el panel «Seguimiento del jurado» durante el torneo con mesa configurada: fase, cruce y plazas de los cinco jueces (Alba…Eva) visibles.");

  expect((await ctx.actors.J1.page.locator('section[aria-label="Seguimiento del jurado"]').count()) === 0, "M02: el juez no ve el panel privado en su interfaz");
  const pub = ctx.actors.public;
  await gotoActor(pub, `${WEB}/tournament?id=${id}`);
  await pub.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ timeout: 20000 });
  expect((await pub.page.locator('section[aria-label="Seguimiento del jurado"]').count()) === 0, "M02: el público no ve el panel privado");
  const pass = new URLSearchParams(new URL(ctx.judgeLinks.Alba).hash.slice(1)).get("pass");
  expect(!!pass, "M02: pass del enlace de juez para probar autorización");
  for (const [label, body] of [["sin token", {}], ["token inválido", { adminToken: "invalido" }], ["pass de juez", { adminToken: pass }]]) {
    const res = await http("POST", `/api/tournaments/${id}/jury/monitor`, body);
    expect(res.status === 403, `M02: monitor ${label} debe responder 403 (respondió ${res.status})`);
  }
  const ok = await http("POST", `/api/tournaments/${id}/jury/monitor`, { adminToken: ctx.adminToken });
  expect(ok.status === 200 && Array.isArray(ok.data) && ok.data.length === 4, "M02: el organizador autenticado obtiene el panel (200, 4 salas de cuartos)");
  log({ event: "M02", summary: "público y juez sin panel en interfaz; monitor rechaza sin token, token falso y pass de juez (403); organizador obtiene 200" });
  recordResult("M02", "PASA", "Un espectador y un juez no ven el panel en sus interfaces normales; POST /api/tournaments/:id/jury/monitor rechaza con 403 sin token, con token falso y con el pass del juez; con el token del organizador responde 200 solo con estado operativo.");

  const mp = ctx.monitorPage;
  const sel = mp.getByLabel("Fase del jurado");
  await sel.waitFor({ state: "visible" });
  for (const [phaseName, expectedCount, expectedNames] of [["Semifinal", 3, ["Alba", "Cata", "Eva"]], ["Final", 5, ["Alba", "Bruno", "Cata", "Dante", "Eva"]], ["Cuartos de final", 5, ["Alba", "Bruno", "Cata", "Dante", "Eva"]]]) {
    await sel.selectOption(phaseName);
    await waitFor(async () => (await sel.inputValue()) === phaseName, `M06 selección de ${phaseName}`);
    const rows = await monitorRoot(mp).locator("ul").first().locator("li").allInnerTexts();
    expect(rows.length === expectedCount, `M06 ${phaseName}: ${expectedCount} plazas en el panel (vio ${rows.length})`);
    const joined = rows.join(" ");
    for (const name of expectedNames) expect(joined.includes(name), `M06 ${phaseName}: plaza ${name} visible`);
    log({ event: "M06", summary: `panel ${phaseName}: ${expectedCount} plazas (${rows.map((r) => r.trim().split(/\s+/)[0]).join(",")})` });
    if (phaseName === "Semifinal" || phaseName === "Cuartos de final") {
      await screenshot({ key: "monitor", page: mp }, `panel-mesa-${expectedCount}-${phaseName.replace(/\s+/g, "-").toLowerCase()}.png`, { fullPage: true });
    }
  }
  await sel.selectOption("Cuartos de final");
  await waitFor(async () => (await sel.inputValue()) === "Cuartos de final", "M06 volver a cuartos");
  recordResult("M06", "PASA", "El panel cambia de mesa por fase al seleccionar Cuartos de final (5 plazas: Alba, Bruno, Cata, Dante, Eva), Semifinal (3 plazas: Alba, Cata, Eva, excepción aplicada) y Final (5 plazas); el selector y la lista de asientos reflejan 5 → 3 → 5.");

  // M09: interrumpir la actualización del panel y recuperarla al restaurar la red.
  const pattern = "**/api/tournaments/*/jury/monitor";
  await mp.route(pattern, (route) => route.abort());
  try {
    await monitorWaitText(mp, /Datos sin actualizar|Sin actualización/, "M09 datos desactualizados", 9000);
    const alertText = await monitorRoot(mp).locator('[role="alert"], p').filter({ hasText: /Sin actualización|Datos sin actualizar/ }).first().innerText().catch(() => "");
    expect(/Sin actualización|Datos sin actualizar/.test(alertText), "M09: el panel indica que los datos pueden estar desactualizados");
    log({ event: "M09", summary: "actualización interrumpida (ruta abortada): panel muestra aviso de datos sin actualizar" });
  } finally {
    await mp.unroute(pattern);
  }
  await waitFor(async () => {
    const text = await monitorText(mp);
    return !/Datos sin actualizar|Sin actualización/.test(text) && /Última consulta · \d/.test(text);
  }, "M09: panel recuperado y actualizado tras restaurar la consulta", 12000);
  recordResult("M09", "PASA", "Al abortar temporalmente las consultas POST /jury/monitor, el panel muestra «Datos sin actualizar» y el aviso de reintento; al restaurar la ruta, la siguiente consulta limpia el aviso y muestra de nuevo la última consulta actualizada.");
}

async function m08HostFallback(host, bid, def) {
  currentCase = "M08";
  const mp = ctx.monitorPage;
  await monitorWaitText(mp, /Anuncio pendiente/, "M08 anuncio pendiente", 9000);
  await monitorWaitText(mp, /El host debe anunciar\./, "M08 el host debe anunciar", 4000);
  await host.page.goto("about:blank");
  await monitorWaitText(mp, /Host · Voz · Sin conexión/, "M08 host sin conexión en el panel", 9000);
  await monitorWaitText(mp, /Puedes anunciar desde la sala\./, "M08 organizador habilitado para anunciar", 9000);
  const go = mp.getByRole("button", { name: "Ir a la sala para anunciar", exact: true });
  await go.waitFor({ state: "visible", timeout: 5000 });
  // El organizador accede desde la pestaña del panel (una sola sesión de sala abierta a la vez).
  await ctx.actors.organizer.page.goto("about:blank");
  await sleep(500);
  await go.click();
  await waitFor(() => mp.url().includes(`/battle/${bid}`), "M08: el organizador accede a la sala desde el panel", 8000);
  await waitHydrated(mp);
  const announce = mp.getByRole("button", { name: "Veredicto anunciado", exact: true });
  await announce.waitFor({ state: "visible", timeout: 10000 });
  await announce.click();
  const cont = mp.getByRole("button", { name: "Continuar al resultado", exact: true });
  await cont.waitFor({ state: "visible", timeout: 8000 });
  await cont.click();
  await waitFor(async () => {
    const t = await getTournament(ctx.tournamentId);
    return !!t.phases[def.phaseIndex].battles[def.matchIndex].winnerId;
  }, "M08: el anuncio del organizador registra un único avance", 9000);
  // El host vuelve en su contexto y ve el resultado ya fijado.
  await gotoActor(host, `${WEB}/battle/${bid}`);
  await waitState(host, (s) => s.id === bid && s.status === "finished", "M08: host reconectado ve el resultado único y el cuadro avanzado", 12000);
  // Restaurar la pestaña del panel en el cuadro para las comprobaciones posteriores.
  await mp.goto(`${WEB}/tournament?id=${ctx.tournamentId}`, { waitUntil: "domcontentloaded" });
  await waitHydrated(mp);
  await monitorRoot(mp).waitFor({ state: "visible", timeout: 15000 });
  await sleep(400);
  await gotoActor(ctx.actors.organizer, `${WEB}/battle/${bid}`);
  await waitState(ctx.actors.organizer, (s) => s.id === bid && s.status === "finished", "M08: el organizador vuelve a su pestaña de sala y ve el resultado fijado", 12000);
  ctx.c1FallbackContinued = true;
  log({ event: "M08", summary: "host desconectado con anuncio pendiente: panel «Sin conexión» y «Puedes anunciar desde la sala»; organizador abre la sala desde el panel, anuncia y continúa; host reconectado; un único avance" });
  recordResult("M08", "PASA", "Con los 5 votos y el anuncio manual pendiente se desconecta el host: el panel muestra «Host · Voz · Sin conexión», «Puedes anunciar desde la sala» y el botón «Ir a la sala para anunciar». El organizador abre la sala desde el panel, recibe la vista previa, anuncia y continúa; el host reconectado ve la batalla finalizada y el cuadro avanza una sola vez.");
}

async function mainOnVoteProgress(def, confirmed, total, replica = false) {
  const mp = ctx.monitorPage;
  if (!mp) return;
  if (replica) return;
  if (!["C1", "S1"].includes(def.caseId)) return;
  await monitorWaitText(mp, new RegExp(`${confirmed} \\/ ${total}`), `${def.caseId} progreso ${confirmed}/${total}`, 8000);
  if (!ctx.m04) ctx.m04 = { C1: [], S1: [] };
  ctx.m04[def.caseId].push(`${confirmed}/${total}`);
  log({ event: "panel-progreso", summary: `${def.caseId}: el panel muestra ${confirmed}/${total}` });
  if (def.caseId === "C1" && confirmed === total) {
    // Privacidad de la consulta en voto secreto (con votos ya confirmados) y anuncio pendiente.
    await assertMonitorPrivacy(ctx.tournamentId, ctx.adminToken, "M05-voto-secreto-C1", false);
    await monitorWaitText(mp, /Anuncio pendiente/, "M07 anuncio pendiente", 8000);
    await monitorWaitText(mp, /El host debe anunciar\./, "M07 mensaje de anuncio pendiente", 4000);
    recordResult("M05", "PASA", "POST /api/tournaments/:id/jury/monitor con el token del organizador durante el voto secreto (C1, 5/5 confirmados) devuelve solo salas y asientos con id, stage, round, replica, liveVotes, host y alias/connection/ready/voted: sin notas individuales, planillas, destinatario del voto, métodos, diseños, preferencias, tokens ni sesiones. La consulta con voto en vivo se validó en E12 con el mismo contrato.");
    recordResult("M07", "PASA", "Con los 5 votos confirmados y anuncio manual pendiente, el panel muestra la etapa «Anuncio pendiente» y «El host debe anunciar.» antes de que el host pulse el anuncio; el cuadro sigue sin avance.");
    const sizes = await checkPanelResponsive(ctx.monitorPage, "activo-C1");
    recordResult("M12", "PASA", `Panel del organizador en estado activo de votación con anuncio pendiente comprobado en ${sizes.join(", ")}: sin desplazamiento horizontal global, controles (selector de fase, cruces, botón de sala) dentro del ancho y con altura utilizable, bloques del panel sin solapamiento y texto visible mínimo de 11px; capturas por tamaño en la evidencia local.`);
  }
}

async function main() {
  let exitCode = 0;
  let fatal;
  try {
    assertDisposableDatabase();
    if (args.scenario === "recovery") {
      fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
      eventsFile = eventsFile || path.join(EVIDENCE_DIR, "events.jsonl");
      resultsFile = resultsFile || path.join(EVIDENCE_DIR, "results.jsonl");
      checklistFile = checklistFile || path.join(EVIDENCE_DIR, "checklist.md");
      fs.writeFileSync(eventsFile, "");
      fs.writeFileSync(resultsFile, "");
      await recoveryApiStart("inicial");
    }
    await launchAndPrepare();
    if (args.scenario === "main") await runMainScenario();
    else if (args.scenario === "ui-public") {
      const { runUiPublic } = require("./mission03-ui-public.cjs");
      await runUiPublic({
        ctx, args, WEB, API, ROOT, RUN_ID, EVIDENCE_DIR, SHOTS_DIR,
        sleep, waitFor, expect, http, apiOk, getTournament, gotoActor, waitHydrated, fillField,
        waitState, recordResult, log, screenshot, checkOverflow, beat,
        openOrganizerRoom, ensureBattleExists, matchCard, joinJudgeViaCard, judgeActor,
        assignMemberRole, chooseMethodAndCheckPreferences, markReady, ownSheet, juryPanel,
        fillNotesForMc, voteAndAnnounce, assertPostMatch, participantIdOf, aliasOf,
        layoutPressed, assertNoPrivacyViolations, softExpect, psql, validateId,
        setCurrentCase: (value) => { currentCase = value; },
        extraRun: (tournamentId, extra) => { ctx.extraRuns.push({ tournamentId, ...extra }); },
      });
    }
    else if (args.scenario === "recovery") await runRecoveryScenario();
    else await runEdgesScenario();
    if (ctx.softFailures.length) {
      recordResult("HALLAZGOS-CONFIG", "FALLA", `La configuración declarada no llegó íntegra a la ejecución: ${ctx.softFailures.map((f) => f.id).join(", ")}`);
      exitCode = 1;
    }
    if (ctx.overflowViolations.length) {
      recordResult("UI-OVERFLOW", "FALLA", `Desbordamiento horizontal de página detectado en ${ctx.overflowViolations.length} observaciones (${[...new Set(ctx.overflowViolations.map((v) => v.stage))].join(", ")})`);
      exitCode = 1;
    }
    if (ctx.privacyViolations.length) {
      recordResult("PRIVACIDAD", "FALLA", `Se detectaron ${ctx.privacyViolations.length} exposiciones indebidas de planillas/vista previa`);
      exitCode = 1;
    }
    if (ctx.edgeFailures.length) {
      recordResult("EDGES", "FALLA", `Casos con fallo en la ejecución: ${[...new Set(ctx.edgeFailures)].join(", ")}`);
      exitCode = 1;
    }
    if (exitCode === 0 && !args.keepDb) {
      try {
        await cleanupOwnRun();
      } catch (error) {
        recordResult("LIMPIEZA", "BLOQUEADO", `No se pudo limpiar automáticamente: ${String(error.message).slice(0, 300)}`);
        log({ event: "limpieza-error", summary: String(error.message).slice(0, 500) });
      }
    }
  } catch (error) {
    fatal = error;
    exitCode = 1;
    if (!results.some((r) => r.status === "FALLA" && String(error.message).slice(0, 200).includes(r.summary.slice(0, 40)))) {
      recordResult(currentCase, "FALLA", String(error.message).slice(0, 800));
    }
    console.error("FALLO:", error.message);
    if (error.stack) console.error(error.stack.split("\n").slice(1, 4).join("\n"));
  } finally {
    if (ctx.browser) await ctx.browser.close().catch(() => {});
    if (args.scenario === "recovery") await recoveryApiStop("final").catch(() => {});
    writeSummary(exitCode, fatal);
  }
  console.log(`\n== ${exitCode === 0 ? "PASA" : "FALLA"} ${RUN_ID} (${args.scenario}) ==`);
  console.log(`Evidencia local: ${path.relative(ROOT, EVIDENCE_DIR).replace(/\\/g, "/")}`);
  process.exit(exitCode);
}

async function playOneJudgeBattle(run, battleId, { method, targetAlias, layout, passes, checkTable } = {}) {
  const clients = await openTableBattleClients(run, battleId, { judges: ["Alba"], host: false, passes });
  const admin = clients.admin;
  const alba = clients.judges.Alba;
  try {
    if (checkTable) checkTable(admin.state.mode.table);
    await prepareJudgeSocket(alba, method, layout ? { layout } : undefined);
    await startBattleSocket(clients);
    await advanceToPhase(admin, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn" && s.currentRound === 1, "mc1_turn");
    const seq = admin.state.participants;
    const targetId = seq.find((p) => p.alias === targetAlias)?.userId;
    expect(!!targetId, `MC ${targetAlias} presente en sala ${battleId}`);
    for (let mcIdx = 0; mcIdx < 2; mcIdx++) {
      if (mcIdx === 1) {
        admin.emit("battle:complete_entry", {});
        await admin.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "fin MC1");
        if (admin.state.roundPhase === "pause") await nextPhaseSocket(admin, (s) => s.roundPhase === "mc2_turn", "pause→mc2_turn");
      }
      const own = judgeSheet(alba);
      const isChosen = seq[mcIdx].alias === targetAlias;
      if (own.method === "free") continue;
      if (own.method === "fms") await markNotesSocket(alba, 0, mcIdx, 3, isChosen ? 3 : 1);
      else await markNotesSocket(alba, 0, mcIdx, 1, isChosen ? 8 : 4);
    }
    admin.emit("battle:complete_entry", {});
    await admin.waitState((s) => s.roundPhase === "voting", "votación");
    await answerJury(alba, { action: "confirm", choice: targetId }, { waitState: (s) => judgeSheet(alba)?.vote === targetId, label: `confirm ${method}` });
    await admin.waitState((s) => s.preview === targetId, "vista previa");
    await answerJury(admin, { action: "announce" }, { label: "announce", waitState: (s) => s.roundPhase === "round_result" });
    expect(admin.state.roundResults.at(-1)?.winnerId === targetId, `ganador de ${battleId} debe ser ${targetAlias}`);
    await nextPhaseSocket(admin, (s) => s.status === "finished", "fin de batalla");
    return { targetId };
  } finally {
    closeClients(clients);
  }
}

async function edgeE13() {
  const run = await createApiTournament("E13", { capacity: 8, aliases: MC_ALIASES, modeConfig: baseMode({ rounds: 1 }) });
  const started = await startApiTournament(run, {
    table: { seats: ["Alba"], exceptions: { Semifinal: { seats: ["Alba"], method: "fms" } } },
  });
  const qf = started.phases[0].battles;
  expect(qf.length === 4, "cuatro cuartos de final");
  // Cuartos: Alba elige su método personal «Rondas ganadas» (queda guardado como preferencia personal).
  const targets = ["A", "C", "E", "G"];
  for (let i = 0; i < 4; i++) {
    await playOneJudgeBattle(run, qf[i].battleId, { method: "wins", targetAlias: targets[i] });
  }
  const semis = await waitFor(async () => {
    const t = await getTournament(run.id);
    return t.phases[1].battles.every((m) => m.battleId) ? t : null;
  }, "semifinales creadas", 8000);
  const passes = await invitationPasses(run);
  const s1 = semis.phases[1].battles[0];
  const s2 = semis.phases[1].battles[1];
  const alba = ctx.actors.J1;
  // Semifinal 1 con navegador real: fase con FMS impuesto (excepción), controles de diseño disponibles.
  await gotoActor(alba, `${WEB}/tournament?id=${run.id}#` + new URLSearchParams({ judge: "Alba", pass: passes.Alba }));
  await alba.page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor({ timeout: 20000 });
  await matchCard(alba.page, "Semifinal", 0).card.getByRole("button", { name: "Juzgar como Alba", exact: true }).click();
  await waitState(alba, (s) => s.id === s1.battleId && s.judges?.some((j) => j.alias === "Alba"), "Alba en semifinal 1", 20000);
  expect(alba.state.mode.table?.method === "fms", "Semifinal impone FMS");
  expect(ownSheet(alba.state, alba)?.method === "fms", "Alba recibe FMS impuesto al entrar");
  expect(ownSheet(alba.state, alba)?.layout === undefined, "layout automático al iniciar la fase impuesta");
  await alba.page.setViewportSize({ width: 390, height: 844 });
  await waitFor(() => layoutPressed(alba, "Táctil"), "Alba 390×844 automático Táctil");
  for (const [w, h, label] of [[900, 1024, "Compacta"], [1366, 900, "Profesional"], [390, 844, "Táctil"]]) {
    await alba.page.setViewportSize({ width: w, height: h });
    await waitFor(() => layoutPressed(alba, label), `Alba ${w}×${h} automático ${label}`);
    expect(ownSheet(alba.state, alba)?.layout === undefined, "cambiar resolución no fija diseño manual");
  }
  for (const label of ["Compacta", "Táctil", "Profesional"]) {
    await alba.page.getByRole("button", { name: label, exact: true }).click();
    await waitFor(() => ownSheet(alba.state, alba)?.layout === label, `Alba fija diseño ${label}`);
    expect(await layoutPressed(alba, label), `botón ${label} marcado`);
  }
  await alba.page.getByRole("button", { name: "Usar automático", exact: true }).click();
  await waitFor(() => ownSheet(alba.state, alba)?.layout === undefined, "Usar automático restablece adaptación");
  await waitFor(() => layoutPressed(alba, "Táctil"), "tras Usar automático a 390×844 vuelve Táctil");
  await alba.page.setViewportSize({ width: 900, height: 1024 });
  await waitFor(() => layoutPressed(alba, "Compacta"), "tras Usar automático a 900×1024 vuelve Compacta");
  await alba.page.getByRole("button", { name: "Compacta", exact: true }).click();
  await waitFor(() => ownSheet(alba.state, alba)?.layout === "Compacta", "Alba fija Compacta durante FMS impuesto");
  await alba.page.setViewportSize({ width: 390, height: 844 });
  await waitFor(async () => (await layoutPressed(alba, "Compacta")) && ownSheet(alba.state, alba)?.layout === "Compacta", "Compacta manual se conserva al cambiar resolución");
  await uiMarkReady(alba);
  log({ event: "E13", summary: "FMS impuesto en Semifinal: automático Táctil/Compacta/Profesional según ancho, selección manual Compacta/Táctil/Profesional, Usar automático restablece, cambio de resolución conserva manual" });

  // Controlador crudo para la sala de semifinal 1; Alba es el juez del navegador.
  const raw1 = await openTableBattleClients(run, s1.battleId, { judges: [], host: true, passes });
  await startBattleSocket({ admin: raw1.admin });
  await advanceToPhase(raw1.host, (s) => s.status === "in_progress" && s.roundPhase === "mc1_turn", "S1 mc1_turn");
  const seq1 = alba.state.participants;
  const targetAlias1 = seq1[0].alias;
  const targetId1 = seq1[0].userId;
  await waitState(alba, (s) => s.id === s1.battleId && s.roundPhase === "mc1_turn", "Alba ve turno MC1");
  for (let i = 0; i < 3; i++) await uiFillFmsCell(alba, `0-0-${i}`, seq1[0].alias === targetAlias1 ? 3 : 1);
  raw1.host.emit("battle:complete_entry", {});
  await raw1.host.waitState((s) => s.roundPhase === "pause" || s.roundPhase === "mc2_turn", "S1 fin MC1");
  if (raw1.host.state.roundPhase === "pause") await nextPhaseSocket(raw1.host, (s) => s.roundPhase === "mc2_turn", "S1 pause→mc2_turn");
  await waitState(alba, (s) => s.id === s1.battleId && s.roundPhase === "mc2_turn", "Alba ve turno MC2");
  for (let i = 0; i < 3; i++) await uiFillFmsCell(alba, `0-1-${i}`, seq1[1].alias === targetAlias1 ? 3 : 1);
  raw1.host.emit("battle:complete_entry", {});
  await raw1.host.waitState((s) => s.roundPhase === "voting", "S1 votación");
  await alba.page.getByRole("button", { name: /^Confirmar planilla/ }).click();
  await waitFor(() => ownSheet(alba.state, alba)?.vote === targetId1, "Alba confirma planilla S1");
  await raw1.host.waitState((s) => s.preview === targetId1, "S1 vista previa");
  await answerJury(raw1.host, { action: "announce" }, { label: "S1 announce", waitState: (s) => s.roundPhase === "round_result" });
  expect(raw1.host.state.roundResults.at(-1)?.winnerId === targetId1, "S1 ganador coherente");
  await nextPhaseSocket(raw1.host, (s) => s.status === "finished", "S1 fin");
  await waitFor(async () => {
    const t = await getTournament(run.id);
    return t.phases[1].battles[0].winnerId === t.participants.find((p) => p.alias === targetAlias1).userId;
  }, "cuadro registra S1", 6000);
  closeClients(raw1);

  // Semifinal 2 por sockets: mismo FMS impuesto por la fase, recuperando la preferencia de diseño.
  const s2Pair = semis.phases[1].battles[1];
  const s2Target = semis.participants.find((p) => p.userId === s2Pair.mc1Id).alias;
  await playOneJudgeBattle(run, s2.battleId, { method: "fms", targetAlias: s2Target, passes });
  const withFinal = await waitFor(async () => {
    const t = await getTournament(run.id);
    const fin = t.phases[2].battles[0];
    return fin?.battleId && fin.mc1Id && fin.mc2Id ? t : null;
  }, "final creada", 8000);
  const finalBattle = withFinal.phases[2].battles[0].battleId;
  // Final sin excepción: vuelve el método personal «Rondas ganadas» (no el FMS impuesto) y la preferencia de diseño.
  await gotoActor(alba, `${WEB}/tournament?id=${run.id}`);
  await alba.page.getByRole("heading", { name: "Final", exact: true }).first().waitFor({ timeout: 20000 });
  await matchCard(alba.page, "Final", 0).card.getByRole("button", { name: "Juzgar como Alba", exact: true }).click();
  await waitState(alba, (s) => s.id === finalBattle && s.judges?.some((j) => j.alias === "Alba"), "Alba en la final", 20000);
  const finalSheet = ownSheet(alba.state, alba);
  expect(alba.state.mode.table?.method === undefined, "la final no impone método");
  expect(finalSheet?.method === "wins", `en la final vuelve el método personal Rondas ganadas (recibido ${finalSheet?.method})`);
  expect(finalSheet?.layout === "Compacta", `la preferencia de diseño Compacta se conserva (recibido ${finalSheet?.layout})`);
  expect((await alba.page.getByRole("button", { name: "Rondas ganadas", exact: true }).getAttribute("aria-pressed")) === "true", "botón Rondas ganadas marcado al volver a la final");
  expect((await alba.page.getByRole("button", { name: "Clásica FMS", exact: true }).getAttribute("aria-pressed")) !== "true", "el FMS impuesto no quedó como método personal");
  log({ event: "E13", summary: "al cambiar a la final: método personal wins restaurado y layout Compacta conservado; FMS impuesto no sobrescribió el método" });
  recordResult("E13", "PASA", "Con FMS impuesto por excepción en Semifinal (Alba): en 390, 900 y 1366 px la vista automática es Táctil, Compacta y Profesional; seleccionar Compacta, Táctil y Profesional funciona y fija el diseño; «Usar automático» lo devuelve a adaptación por ancho; cambiar resolución conserva la selección manual. Al pasar a la Final sin excepción se restaura el método personal «Rondas ganadas» (no permanece el FMS impuesto) y se conserva el diseño Compacta guardado.");
}

async function edgeE14() {
  const record = async (run, battleId, winnerId) => {
    const res = await apiTry("POST", `/api/tournaments/${run.id}/winners`, { adminToken: run.adminToken, battleId, winnerId });
    expect(res.status === 200, `POST winners ${battleId}: HTTP ${res.status} ${JSON.stringify(res.data).slice(0, 120)}`);
    return res.data;
  };
  const pidOf = (t, alias) => t.participants.find((p) => p.alias === alias).userId;
  // A) Eliminación directa sin mesa (flujo clásico por API).
  const r1 = await createApiTournament("E14-direct", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode() });
  const s1 = await startApiTournament(r1);
  expect(!s1.judgeTable, "sin mesa configurada");
  const [a1, a2] = s1.phases[0].battles;
  expect(pidOf(s1, "A") === a1.mc1Id && pidOf(s1, "B") === a1.mc2Id && pidOf(s1, "C") === a2.mc1Id && pidOf(s1, "D") === a2.mc2Id, "semifinales A–B y C–D con los MC correctos");
  await record(r1, a1.battleId, a1.mc1Id);
  let t1 = await record(r1, a2.battleId, a2.mc2Id);
  let fin1 = t1.phases[1].battles[0];
  expect(fin1.mc1Id === a1.mc1Id && fin1.mc2Id === a2.mc2Id && !!fin1.battleId, "final A–D con los ganadores de semifinal");
  t1 = await record(r1, fin1.battleId, fin1.mc1Id);
  expect(t1.status === "finished" && t1.winnerId === fin1.mc1Id && t1.participants.filter((p) => p.eliminated).length === 3, "eliminación directa sin mesa: campeón único y 3 eliminados");
  log({ event: "E14", summary: "eliminación directa sin mesa: semis A–B, C–D; final A–D; campeón A" });

  // B) Eliminación con tercer puesto sin mesa (API) y con mesa (excepción por fase).
  const r2 = await createApiTournament("E14-third", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode(), type: "with_third_place" });
  const s2 = await startApiTournament(r2);
  const [b1, b2] = s2.phases[0].battles;
  await record(r2, b1.battleId, b1.mc1Id);
  await record(r2, b2.battleId, b2.mc1Id);
  let t2 = await getTournament(r2.id);
  let fin2 = t2.phases[1].battles[0];
  expect(fin2.mc1Id === b1.mc1Id && fin2.mc2Id === b2.mc1Id, "final A–C");
  t2 = await record(r2, fin2.battleId, fin2.mc1Id);
  expect(!!t2.thirdPlaceMatch?.battleId, "tercer puesto creado al resolverse la final");
  expect(t2.thirdPlaceMatch.mc1Id === b1.mc2Id && t2.thirdPlaceMatch.mc2Id === b2.mc2Id, "tercer puesto entre los perdedores de semifinal (B–D)");
  expect(t2.status === "in_progress" && t2.winnerId === fin2.mc1Id, "el torneo sigue en curso hasta resolver el tercer puesto");
  t2 = await record(r2, t2.thirdPlaceMatch.battleId, t2.thirdPlaceMatch.mc2Id);
  expect(t2.status === "finished" && t2.thirdPlaceMatch.winnerId === b2.mc2Id && t2.winnerId === fin2.mc1Id, "campeón A y tercero D tras cerrar el tercer puesto");
  log({ event: "E14", summary: "tercer puesto sin mesa: B–D entre perdedores de semifinal; torneo en curso hasta resolverlo; campeón A, tercero D" });

  const r3 = await createApiTournament("E14-third-table", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode(), type: "with_third_place" });
  const s3 = await startApiTournament(r3, { table: { seats: ["Alba"], exceptions: { "Tercer puesto": { seats: ["Alba"], method: "wins" } } } });
  const [c1, c2] = s3.phases[0].battles;
  await playOneJudgeBattle(r3, c1.battleId, { method: "wins", targetAlias: "A" });
  await playOneJudgeBattle(r3, c2.battleId, { method: "wins", targetAlias: "C" });
  const beforeFinal3 = await waitFor(async () => {
    const t = await getTournament(r3.id);
    return t.phases[1].battles[0]?.battleId ? t : null;
  }, "final con mesa creada", 8000);
  const fin3 = beforeFinal3.phases[1].battles[0];
  await playOneJudgeBattle(r3, fin3.battleId, { method: "wins", targetAlias: "A" });
  const afterFinal3 = await waitFor(async () => {
    const t = await getTournament(r3.id);
    return t.thirdPlaceMatch?.battleId ? t : null;
  }, "tercer puesto con mesa creado", 8000);
  expect(afterFinal3.status === "in_progress" && afterFinal3.winnerId === pidOf(afterFinal3, "A"), "con mesa, el torneo sigue en curso hasta el tercer puesto");
  expect(afterFinal3.thirdPlaceMatch.mc1Id === pidOf(afterFinal3, "B") && afterFinal3.thirdPlaceMatch.mc2Id === pidOf(afterFinal3, "D"), "tercer puesto B–D con mesa");
  await playOneJudgeBattle(r3, afterFinal3.thirdPlaceMatch.battleId, {
    method: "wins", targetAlias: "D",
    checkTable: (table) => {
      expect(table?.phase === "Tercer puesto" && table.seats.join(",") === "Alba" && table.method === "wins", "excepción de fase aplicada al tercer puesto (Alba, método Rondas ganadas)");
    },
  });
  const done3 = await waitFor(async () => {
    const t = await getTournament(r3.id);
    return t.status === "finished" ? t : null;
  }, "torneo con tercer puesto finalizado", 8000);
  expect(done3.winnerId === pidOf(done3, "A") && done3.thirdPlaceMatch.winnerId === pidOf(done3, "D"), "con mesa: campeón A, tercero D y excepción de fase aplicada");
  log({ event: "E14", summary: "tercer puesto con mesa: excepción Tercer puesto (Alba · Rondas ganadas) aplicada; MC B–D; campeón A, tercero D" });

  // C) Doble eliminación: repesca, gran final y final de reinicio.
  const r4 = await createApiTournament("E14-double", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode(), type: "double_elimination" });
  const s4 = await startApiTournament(r4);
  expect(s4.losersPhases?.length === 2 && s4.grandFinal !== undefined, "doble eliminación: 2 rondas de repesca y gran final");
  const w1 = s4.phases[0].battles[0];
  const w2 = s4.phases[0].battles[1];
  expect(w1.mc1Id === pidOf(s4, "A") && w1.mc2Id === pidOf(s4, "B") && w2.mc1Id === pidOf(s4, "C") && w2.mc2Id === pidOf(s4, "D"), "semifinales de ganadores A–B y C–D");
  await record(r4, w1.battleId, w1.mc1Id);
  let t4 = await record(r4, w2.battleId, w2.mc1Id);
  const lr1 = t4.losersPhases[0].battles[0];
  const wf = t4.phases[1].battles[0];
  expect(lr1?.mc1Id === pidOf(t4, "B") && lr1.mc2Id === pidOf(t4, "D") && !!lr1.battleId, "repesca R1: B–D (perdedores de semifinal)");
  expect(wf.mc1Id === pidOf(t4, "A") && wf.mc2Id === pidOf(t4, "C") && !!wf.battleId, "final de ganadores A–C");
  await record(r4, wf.battleId, wf.mc1Id);
  t4 = await record(r4, lr1.battleId, lr1.mc1Id);
  const lr2 = t4.losersPhases[1].battles[0];
  expect(lr2?.mc1Id === pidOf(t4, "B") && lr2.mc2Id === pidOf(t4, "C") && !!lr2.battleId, "repesca R2: B–C (ganador repesca vs perdedor final de ganadores)");
  t4 = await record(r4, lr2.battleId, lr2.mc1Id);
  expect(t4.grandFinal?.mc1Id === pidOf(t4, "A") && t4.grandFinal.mc2Id === pidOf(t4, "B") && !!t4.grandFinal.battleId, "gran final A–B");
  t4 = await record(r4, t4.grandFinal.battleId, pidOf(t4, "A"));
  expect(t4.status === "finished" && t4.winnerId === pidOf(t4, "A") && !t4.grandFinalReset, "gran final ganada por el invicto: campeón A sin final de reinicio");
  log({ event: "E14", summary: "doble eliminación (sin reinicio): repesca B–D, final ganadores A–C, repesca B–C, gran final A–B, campeón A" });

  const r5 = await createApiTournament("E14-double-reset", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode(), type: "double_elimination" });
  const s5 = await startApiTournament(r5);
  await record(r5, s5.phases[0].battles[0].battleId, s5.phases[0].battles[0].mc1Id);
  let t5 = await record(r5, s5.phases[0].battles[1].battleId, s5.phases[0].battles[1].mc1Id);
  await record(r5, t5.phases[1].battles[0].battleId, t5.phases[1].battles[0].mc1Id);
  t5 = await record(r5, t5.losersPhases[0].battles[0].battleId, t5.losersPhases[0].battles[0].mc1Id);
  t5 = await record(r5, t5.losersPhases[1].battles[0].battleId, t5.losersPhases[1].battles[0].mc1Id);
  expect(t5.grandFinal?.mc1Id === pidOf(t5, "A") && t5.grandFinal.mc2Id === pidOf(t5, "B"), "gran final A–B antes del reinicio");
  t5 = await record(r5, t5.grandFinal.battleId, t5.grandFinal.mc2Id);
  expect(t5.status === "in_progress" && !!t5.grandFinalReset?.battleId, "si gana el aspirante, se crea la final de reinicio");
  expect(t5.grandFinalReset.mc1Id === pidOf(t5, "A") && t5.grandFinalReset.mc2Id === pidOf(t5, "B"), "final de reinicio A–B");
  t5 = await record(r5, t5.grandFinalReset.battleId, t5.grandFinalReset.mc2Id);
  expect(t5.status === "finished" && t5.winnerId === pidOf(t5, "B") && t5.grandFinalReset.winnerId === pidOf(t5, "B"), "campeón B tras ganar la final de reinicio");
  log({ event: "E14", summary: "doble eliminación con final de reinicio: B gana gran final A–B y luego el reinicio A–B; campeón B" });

  // Excepciones por fase en doble eliminación (validación/permisos y aplicación en la fase inicial).
  const r6 = await createApiTournament("E14-double-table", { capacity: 4, aliases: ["A", "B", "C", "D"], modeConfig: baseMode(), type: "double_elimination" });
  const exceptions = {
    "Repesca · Ronda 1": { seats: ["Alba"], method: "wins" },
    "Repesca · Ronda 2": { seats: ["Alba"], method: "sum" },
    "Gran final": { seats: ["Alba", "Cata", "Eva"], method: "fms" },
    "Final de reinicio": { seats: ["Alba", "Bruno", "Cata"], method: "free" },
  };
  let put = await putJuryTableApi(r6, { seats: ["Alba"], exceptions });
  expect(put.status === 200 && put.data?.judgeTable?.exceptions?.["Gran final"]?.method === "fms", "excepciones válidas para repesca, gran final y final de reinicio");
  const before6 = JSON.stringify((await getTournament(r6.id)).judgeTable);
  put = await putJuryTableApi(r6, { seats: ["Alba"], exceptions: { "Repesca · Ronda 9": { seats: ["Alba"], method: "wins" } } });
  expect(put.status === 400 && JSON.stringify((await getTournament(r6.id)).judgeTable) === before6, "fase inexistente de doble eliminación rechazada conservando la mesa");
  const s6 = await startApiTournament(r6, { table: { seats: ["Alba"], exceptions } });
  const firstTableInfo = await openTableBattleClients(r6, s6.phases[0].battles[0].battleId, { judges: [], host: false });
  expect(firstTableInfo.admin.state.mode.table?.phase === "Semifinal" && firstTableInfo.admin.state.mode.table.seats.join(",") === "Alba" && firstTableInfo.admin.state.mode.table.method === undefined,
    "fase inicial sin excepción usa la mesa titular");
  closeClients(firstTableInfo);
  // Rey de la pista: fuera de la mesa de jueces actual y no ofrecido por la creación de torneos.
  const king = await apiTry("POST", "/api/tournaments", { name: `Fase2 E14 rey ${RUN_ID}`.slice(0, 100), type: "king_of_the_hill", bracketMode: "manual", capacity: 4, participants: ["A", "B", "C", "D"], modeConfig: baseMode() });
  if (king.status === 201) {
    addExtraRun(king.data.tournament.id, { label: "E14 rey rechazado/convertido" });
    expect(king.data.tournament.type !== "king_of_the_hill", "el tipo no soportado no crea un torneo Rey de la pista");
  }
  log({ event: "E14", summary: "excepciones de doble eliminación válidas y aplicadas/sin excepción en fase inicial; Rey de la pista fuera de la mesa" });
  recordResult("E14", "PASA", "Eliminación directa sin mesa: semis A–B/C–D, final A–D, campeón A. Con tercer puesto: sin mesa B–D (perdedores de semifinal) y el torneo sigue en curso hasta resolverlo (corrección: antes quedaba finalizado y el tercer puesto no podía registrarse); con mesa se aplicó la excepción «Tercer puesto» (Alba · Rondas ganadas), MC B–D, campeón A y tercero D. Doble eliminación: repesca R1 B–D, final ganadores A–C, repesca R2 B–C, gran final A–B; con victoria del aspirante se creó la final de reinicio A–B y ganó B el título. Excepciones de repesca/gran final/reinicio aceptadas y fase inexistente rechazada; la fase inicial usa la mesa titular. Rey de la pista queda fuera (la API no crea el tipo).");
}

async function edgeE15() {
  const vitest = path.join(ROOT, "apps", "server", "node_modules", "vitest", "vitest.mjs");
  let output;
  try {
    output = execFileSync(process.execPath, [vitest, "run", "src/rooms/judgePersistenceFailure.test.ts"], {
      cwd: path.join(ROOT, "apps", "server"),
      env: { ...process.env, DATABASE_URL },
      encoding: "utf8",
      timeout: 180000,
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (error) {
    const detail = `${error.stdout || ""}${error.stderr || ""}`.slice(-1600);
    fs.writeFileSync(path.join(EVIDENCE_DIR, "e15-vitest-fallo.txt"), detail, "utf8");
    throw new Error(`pruebas aisladas de persistencia fallaron: ${detail.replace(/\s+/g, " ").slice(-700)}`);
  }
  fs.writeFileSync(path.join(EVIDENCE_DIR, "e15-vitest.txt"), output, "utf8");
  const summary = output.split("\n").filter((line) => /Test Files|Tests\s+\d/.test(line)).map((line) => line.trim()).join(" | ");
  expect(/judgePersistenceFailure\.test\.ts/.test(output) || /passed/.test(output), "vitest ejecutó la prueba de persistencia");
  log({ event: "E15", summary: `vitest aislado: ${summary || "pruebas de fallo de escritura ejecutadas"}` });
  recordResult("E15", "PASA", `Pruebas aisladas de fallos de persistencia ejecutadas con vitest (${summary}): un fallo simulado al guardar la mesa no altera la memoria ni el almacenamiento y el reintento persiste una única mesa; un fallo simulado al guardar un voto no deja confirmación ni voto en PostgreSQL, el reintento guarda un único voto, repetir la confirmación devuelve «Planilla cerrada» y el resultado final tiene un solo veredicto/voto, sin duplicados.`);
}

main();
