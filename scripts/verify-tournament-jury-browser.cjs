#!/usr/bin/env node
"use strict";

/**
 * Simulación reproducible del jurado de torneos Freestyle Arena.
 *
 * Uso (implementado):
 *   node scripts/verify-tournament-jury-browser.cjs --scenario main
 * Pendientes (opciones reservadas, terminan en error explícito):
 *   --scenario recovery   (R1–R4, reinicios reales de la API)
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
  console.log("Uso: node scripts/verify-tournament-jury-browser.cjs --scenario main|recovery|edges [--run-id id] [--evidence-dir ruta] [--until caso] [--keep-db]");
  process.exit(0);
}
if (!["main", "recovery", "edges"].includes(args.scenario)) {
  console.error("Escenario inválido. Usa main, recovery o edges.");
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
  if (def.forcedMethod) expect(s.mode.table?.method === "free", "Semifinal impone voto libre");
  else expect(s.mode.table?.method === undefined, `${def.caseId}: sin método impuesto`);
  expect(s.mode.manualAnnouncement === true && s.mode.liveVotes !== true, "anuncio manual y voto secreto efectivos en la sala");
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
    expect(count === 3 || count === 8, `${actor.alias}: cantidad de casillas FMS inesperada (${count})`);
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

async function confirmVoteAndCheckProgress(def, replica, votes, confirmed) {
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
        const hasResult = s.roundResults.some((r) => r.round === (replica ? 1 : 3) && (r.replica ?? 0) === (replica ? 1 : 0));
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
  }
  return confirmed;
}

async function voteAndAnnounce(def, { replica = false } = {}) {
  const bid = ctx.battleId;
  const host = ctx.actors.host;
  const table = def.table;
  const votes = replica ? def.replica.votes : def.votes;
  const roundNum = replica ? 1 : 3;
  const replicaNo = replica ? 1 : 0;
  const targetAlias = replica ? def.replica.target : def.target;
  const confirmed = await confirmVoteAndCheckProgress(def, replica, votes, 0);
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

  const announce = host.page.getByRole("button", { name: "Veredicto anunciado", exact: true });
  await announce.waitFor({ state: "visible" });
  await announce.click();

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
  expect(!m.winnerId, "anunciar no debe avanzar el cuadro todavía (el host debe continuar/siguiente)");
  log({
    event: "anuncio", actor: "host",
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
      expect(sf[0].mc1Id === pid("A") && sf[0].mc2Id === pid("D") && !!sf[0].battleId, "C2: S1 queda A vs D con sala");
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
    await hostAdvanceTo(host, (b) => b.id === bid && b.status === "replica" && b.roundPhase === "voting" && b.currentRound === 1,
      "C3 réplica → votación");
    accel.push("replica:countdown→voting");
    await voteAndAnnounce(def, { replica: true });
  }
  const cont = host.page.getByRole("button", { name: "Continuar al resultado", exact: true });
  await cont.waitFor({ state: "visible" });
  await cont.click();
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

async function runRecoveryScenario() {
  throw new Error("PENDIENTE: escenario recovery (R1–R4) no implementado; ver docs/producto/INFORME-JURADO-TORNEOS.md");
}

async function runEdgesScenario() {
  throw new Error("PENDIENTE: escenario edges (E01–E15) no implementado; ver docs/producto/INFORME-JURADO-TORNEOS.md");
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

function cleanupOwnRun() {
  if (!ctx.tournamentId) return;
  const before = dbSummaryForRun(ctx.tournamentId, [...new Set(ctx.battleIds)]);
  fs.writeFileSync(path.join(EVIDENCE_DIR, "db-before-cleanup.json"), JSON.stringify(before, null, 2), "utf8");
  deleteRunRecords(ctx.tournamentId, [...new Set(ctx.battleIds)]);
  const after = dbSummaryForRun(ctx.tournamentId, [...new Set(ctx.battleIds)]);
  fs.writeFileSync(path.join(EVIDENCE_DIR, "db-after-cleanup.json"), JSON.stringify(after, null, 2), "utf8");
  recordResult("LIMPIEZA", "PASA", `Eliminados solo los registros de la ejecución: torneo ${ctx.tournamentId} y ${new Set(ctx.battleIds).size} salas de esta ejecución (PostgreSQL descartable)`);
  log({ event: "limpieza", summary: `torneo=${ctx.tournamentId} salas=${[...new Set(ctx.battleIds)].join(",")}` });
}

async function main() {
  let exitCode = 0;
  let fatal;
  try {
    assertDisposableDatabase();
    await launchAndPrepare();
    if (args.scenario === "main") await runMainScenario();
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
    if (exitCode === 0 && !args.keepDb) {
      try {
        cleanupOwnRun();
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
    writeSummary(exitCode, fatal);
  }
  console.log(`\n== ${exitCode === 0 ? "PASA" : "FALLA"} ${RUN_ID} (${args.scenario}) ==`);
  console.log(`Evidencia local: ${path.relative(ROOT, EVIDENCE_DIR).replace(/\\/g, "/")}`);
  process.exitCode = exitCode;
}

main();
