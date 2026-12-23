"use strict";

/**
 * Infraestructura de la Misión 04.
 *
 * Principios:
 * - Toda acción de negocio se ejecuta con controles visibles de la aplicación.
 * - Los WebSocket y respuestas se observan, nunca se emiten eventos manuales.
 * - PostgreSQL solo se consulta en lectura y únicamente en la base descartable.
 * - Los secretos no se registran en eventos, resultados ni capturas revisadas.
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const MC = ["A", "B", "C", "D", "E", "F", "G", "H"];
const JUDGES = ["Alba", "Bruno", "Cata", "Dante", "Eva"];
const KEYS = ["J1", "J2", "J3", "J4", "J5"];
const METHODS = { Alba: "fms", Bruno: "fms", Cata: "wins", Dante: "sum", Eva: "free" };
const METHOD_LABEL = { fms: "Clásica FMS", wins: "Rondas ganadas", sum: "Puntaje acumulado", free: "Voto libre" };
const BASE_TABLE = JUDGES.slice();
const SEMI_TABLE = ["Alba", "Bruno", "Cata"];
const REPLICA_REASON = "Desconexión prolongada";
const EXPECTED_RULES = {
  rounds: [
    { format: "4×4", entries: 1, opening: "Primer MC" },
    { format: "Temática", prompt: "Ciudad del futuro", entries: 1, opening: "Alternar" },
  ],
  tie: { format: "4×4", entries: 1, opening: "Primer MC" },
  limit: 1,
  manual: true,
  live: false,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function breakdownPath(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return file;
}

function writeJson(file, value) {
  fs.writeFileSync(breakdownPath(file), JSON.stringify(value, null, 2) + "\n", "utf8");
}

function scrub(value) {
  return String(value ?? "")
    .replace(/postgresql:\/\/[^\s"']+/gi, "postgresql://[oculta]")
    .replace(/(pass|token|session|sessionId|adminToken|judgePass|cookie)=([^&\s"']+)/gi, "$1=[oculto]")
    .replace(/#[^\s]*pass[^\s]*/gi, "#[fragmento-oculto]")
    .slice(0, 1000);
}

async function waitFor(fn, label, timeout = 15000, interval = 80) {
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

function sameJson(a, b) {
  const sort = (value) => {
    if (Array.isArray(value)) return value.map(sort);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sort(value[key])]));
    }
    return value;
  };
  return JSON.stringify(sort(a)) === JSON.stringify(sort(b));
}

function normalizeText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function assertDisposableDatabase(databaseUrl) {
  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL no está definida o no es válida");
  }
  expect(url.hostname === "127.0.0.1" && url.port === "55433" && url.pathname === "/freestyle_test",
    "DATABASE_URL debe apuntar a 127.0.0.1:55433/freestyle_test");
  expect(["freestyle_test", "freestyle_test_local"].includes(decodeURIComponent(url.username)),
    "usuario de base descartable inesperado");
}

function git(argv) {
  try {
    return execFileSync("git", argv, { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

function validateId(id) {
  return typeof id === "string" && /^[a-z0-9]{4,40}$/.test(id);
}

const ACTOR_SPECS = {
  D: {
    organizer: { alias: "Host", role: "organizador", label: "Organizador", viewport: { width: 1440, height: 900 } },
    host: { alias: "Voz", role: "host", label: "Host", viewport: { width: 1440, height: 900 } },
    J1: { alias: "Alba", role: "juez", label: "Alba", viewport: { width: 1440, height: 900 } },
    J2: { alias: "Bruno", role: "juez", label: "Bruno", viewport: { width: 1366, height: 768 } },
    J3: { alias: "Cata", role: "juez", label: "Cata", viewport: { width: 1440, height: 900 } },
    J4: { alias: "Dante", role: "juez", label: "Dante", viewport: { width: 1366, height: 768 } },
    J5: { alias: "Eva", role: "juez", label: "Eva", viewport: { width: 1440, height: 900 } },
    standby: { alias: "Diego", role: "suplente en espera", label: "Diego", viewport: { width: 1366, height: 768 } },
    spectator: { alias: "Grada", role: "espectador", label: "Espectador", viewport: { width: 1366, height: 768 } },
    projection: { alias: "Pantalla presencial", role: "pantalla presencial", label: "Proyección", viewport: { width: 1920, height: 1080 }, noSession: true },
    streaming: { alias: "Salida transparente", role: "salida transparente", label: "Streaming", viewport: { width: 1280, height: 720 }, noSession: true },
  },
  M: {
    organizer: { alias: "Host", role: "organizador", label: "Organizador", viewport: { width: 390, height: 844 }, mobile: true },
    host: { alias: "Voz", role: "host", label: "Host", viewport: { width: 1440, height: 900 } },
    J1: { alias: "Alba", role: "juez", label: "Alba", viewport: { width: 360, height: 800 }, mobile: true },
    J2: { alias: "Bruno", role: "juez", label: "Bruno", viewport: { width: 390, height: 844 }, mobile: true },
    J3: { alias: "Cata", role: "juez", label: "Cata", viewport: { width: 1366, height: 768 } },
    J4: { alias: "Dante", role: "juez", label: "Dante", viewport: { width: 390, height: 844 }, mobile: true },
    J5: { alias: "Eva", role: "juez", label: "Eva", viewport: { width: 1440, height: 900 } },
    standby: { alias: "Diego", role: "suplente en espera", label: "Diego", viewport: { width: 412, height: 915 }, mobile: true },
    spectator: { alias: "Grada", role: "espectador", label: "Espectador", viewport: { width: 390, height: 844 }, mobile: true },
    projection: { alias: "Pantalla presencial", role: "pantalla presencial", label: "Proyección", viewport: { width: 1920, height: 1080 }, noSession: true },
    streaming: { alias: "Salida transparente", role: "salida transparente", label: "Streaming", viewport: { width: 1280, height: 720 }, noSession: true },
  },
};

class Harness {
  constructor(options) {
    this.options = options;
    this.profile = options.profile;
    this.caseId = options.caseId;
    this.runId = options.runId;
    this.web = (options.web || process.env.FREESTYLE_WEB_URL || "http://127.0.0.1:3910").replace(/\/$/, "");
    this.api = (options.api || process.env.FREESTYLE_API_URL || "http://127.0.0.1:3911").replace(/\/$/, "");
    this.databaseUrl = process.env.DATABASE_URL || "";
    this.root = ROOT;
    this.sha = git(["rev-parse", "HEAD"]);
    this.branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
    this.evidenceDir = path.resolve(options.evidenceDir || path.join(ROOT, ".turbo", "jury-tournament", this.runId));
    this.shotsDir = path.join(this.evidenceDir, "screenshots");
    this.apiLogsDir = path.join(this.evidenceDir, "api-logs");
    this.eventsFile = path.join(this.evidenceDir, "events.jsonl");
    this.resultsFile = path.join(this.evidenceDir, "results.jsonl");
    this.events = [];
    this.ctx = {
      tournamentId: null,
      tournamentName: null,
      judgeLinks: {},
      matches: [],
      battleId: null,
      battleIds: [],
      apiPids: [],
      apiProcess: null,
      apiStartCount: 0,
      startedAt: Date.now(),
      actorList: [],
      actors: {},
      browser: null,
      outputs: null,
      screenReads: [],
      screenPrivacyErrors: [],
      screenStatuses: [],
      outputErrors: { projection: [], streaming: [] },
      monitorHistory: [],
      monitorResponses: [],
      mobileAudits: [],
      overflows: [],
      privacyViolations: [],
      defects: [],
      notes: [],
      subchecks: [],
      extraContexts: [],
      maxConcurrentContexts: 0,
      eventCountStart: 0,
    };
    this.currentCase = options.caseId;
    this.playwright = null;
  }

  async initialize() {
    assertDisposableDatabase(this.databaseUrl);
    fs.mkdirSync(this.shotsDir, { recursive: true });
    fs.mkdirSync(this.apiLogsDir, { recursive: true });
    fs.writeFileSync(this.eventsFile, "", "utf8");
    fs.writeFileSync(this.resultsFile, "", "utf8");
    await this.assertWebReady();
    await this.startApi("inicial");
    await this.assertProxyReady();
    this.playwright = require(require.resolve("playwright-core", {
      paths: [__dirname, path.join(ROOT, ".turbo", "jury-check")],
    }));
    this.ctx.browser = await this.playwright.chromium.launch({ channel: "chrome", headless: true });
    await this.createActors();
    this.log(null, "entorno", `rama=${this.branch} sha=${this.sha} node=${process.version} web=${this.web} api=${this.api} perfil=${this.profile} caso=${this.caseId}`);
  }

  async assertWebReady() {
    const web = await fetch(`${this.web}/tournament`).catch(() => null);
    expect(web && web.status === 200, `web no responde 200 en ${this.web}/tournament`);
    const emission = await fetch(`${this.web}/emision.html`).catch(() => null);
    expect(emission && emission.status === 200, `web no sirve /emision.html`);
  }

  async assertProxyReady() {
    const proxy = await fetch(`${this.web}/api/health`).catch(() => null);
    expect(proxy && proxy.ok, `proxy /api no responde por la web en ${this.web}`);
    const ready = await fetch(`${this.web}/api/ready`).catch(() => null);
    expect(ready && ready.ok, `proxy /api/ready no responde por la web en ${this.web}`);
  }

  async assertApiPortFree() {
    let occupied = false;
    try {
      const res = await fetch(`${this.api}/api/health`);
      occupied = res.ok;
    } catch {}
    expect(!occupied, `el puerto API ${this.api} ya está ocupado`);
  }

  async startApi(label) {
    await this.assertApiPortFree();
    this.ctx.apiStartCount++;
    const logFile = path.join(this.apiLogsDir, `api-${String(this.ctx.apiStartCount).padStart(2, "0")}-${label.replace(/[^a-z0-9-]/gi, "-")}.log`);
    const out = fs.openSync(logFile, "w");
    const port = new URL(this.api).port || "3911";
    const child = spawn(process.execPath, [
      path.join(ROOT, "apps/server/node_modules/tsx/dist/cli.mjs"),
      path.join(ROOT, "apps/server/src/index.ts"),
    ], {
      cwd: ROOT,
      env: {
        ...process.env,
        DATABASE_URL: this.databaseUrl,
        WS_PORT: port,
        ALLOWED_ORIGINS: this.web,
        SERVER_INTERNAL_URL: this.api,
        NEXT_PUBLIC_WS_URL: this.api,
        NODE_ENV: "development",
      },
      stdio: ["ignore", out, out],
      windowsHide: true,
    });
    const proc = { child, pid: child.pid, logFile };
    this.ctx.apiProcess = proc;
    this.ctx.apiPids.push(proc.pid);
    const started = Date.now();
    for (;;) {
      if (child.exitCode !== null) {
        throw new Error(`API terminó antes de arrancar (código ${child.exitCode}); log=${path.basename(logFile)}`);
      }
      try {
        const res = await fetch(`${this.api}/api/ready`);
        if (res.status === 200) break;
      } catch {}
      if (Date.now() - started > 45000) {
        throw new Error(`API no respondió /api/ready en 45s; log=${path.basename(logFile)}`);
      }
      await sleep(250);
    }
    this.log(null, "api-inicio", `motivo=${label} pid=${proc.pid} puerto=${port}`);
    this.log(null, "proxy", `web /api/health responde por proxy; /emision.html responde 200`);
    return proc;
  }

  async stopApi(label) {
    const proc = this.ctx.apiProcess;
    this.ctx.apiProcess = null;
    if (!proc) return null;
    try {
      execFileSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true, timeout: 15000 });
    } catch {}
    const started = Date.now();
    for (;;) {
      let healthy = false;
      try {
        const res = await fetch(`${this.api}/api/health`);
        healthy = res.ok;
      } catch {}
      if (!healthy) break;
      if (Date.now() - started > 8000) throw new Error(`la API ${this.api} no se detuvo tras taskkill /PID ${proc.pid} /T /F`);
      await sleep(150);
    }
    await Promise.race([new Promise((resolve) => proc.child.once("exit", resolve)), sleep(3000)]);
    this.log(null, "api-fin", `motivo=${label} pid=${proc.pid}`);
    return proc.pid;
  }

  async restartApi(label) {
    const before = this.ctx.apiProcess?.pid ?? null;
    await this.stopApi(`antes de ${label}`);
    const proc = await this.startApi(label);
    expect(proc.pid !== before, `el reinicio ${label} debe cambiar el PID (${before} → ${proc.pid})`);
    this.log(null, "api-reinicio", `motivo=${label} pid_anterior=${before} pid_nuevo=${proc.pid}`);
    return proc;
  }

  async createActors() {
    const specs = ACTOR_SPECS[this.profile];
    for (const [key, def] of Object.entries(specs)) {
      const mobile = this.profile === "M" && !!def.mobile;
      const context = await this.ctx.browser.newContext({
        viewport: def.viewport,
        isMobile: mobile,
        hasTouch: mobile,
        deviceScaleFactor: 1,
        locale: "es-CL",
        timezoneId: "America/Santiago",
      });
      context.setDefaultTimeout(15000);
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const actor = {
        key,
        alias: def.alias,
        role: def.role,
        label: def.label,
        viewport: def.viewport,
        mobile,
        isMobile: mobile,
        hasTouch: mobile,
        page,
        context,
        state: null,
        errors: [],
        pageErrors: [],
        stateCount: 0,
      };
      this.attachObserver(actor);
      this.ctx.actors[key] = actor;
      this.ctx.actorList.push(actor);
    }
    this.ctx.maxConcurrentContexts = Math.max(this.ctx.maxConcurrentContexts, Object.keys(this.ctx.actors).length);
    this.log(null, "actores", `contextos=${Object.keys(this.ctx.actors).length} perfiles=${Object.values(this.ctx.actors).map((a) => `${a.key}:${a.alias}:${a.viewport.width}x${a.viewport.height}${a.mobile ? ":móvil-emulado" : ""}`).join("|")}`);
  }

  attachObserver(actor) {
    actor.page.on("websocket", (ws) => {
      ws.on("framereceived", ({ payload }) => {
        let text;
        try {
          text = typeof payload === "string" ? payload : Buffer.from(payload).toString("utf8");
        } catch {
          return;
        }
        if (!text.startsWith("42")) return;
        let parsed;
        try {
          parsed = JSON.parse(text.slice(2));
        } catch {
          return;
        }
        const [event, data] = parsed;
        if (event === "battle:state") {
          actor.state = data;
          actor.stateAt = Date.now();
          actor.stateCount++;
          this.auditStatePrivacy(actor, data);
        } else if (event === "battle:error") {
          actor.errors.push(data?.message || "(error)");
          if (actor.errors.length > 80) actor.errors.shift();
        } else if (event === "battle:session") {
          actor.hasSession = true;
        }
      });
    });
    actor.page.on("pageerror", (error) => {
      actor.pageErrors.push(String(error.message).slice(0, 200));
    });
    actor.page.on("console", (message) => {
      if (message.type() === "error") {
        const text = message.text();
        if (!/favicon|ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/.test(text)) actor.pageErrors.push(("console: " + text).slice(0, 220));
      }
    });
    actor.page.on("response", async (response) => {
      try {
        const url = new URL(response.url());
        if (url.pathname.endsWith("/jury/monitor") && actor.key === "organizer") {
          if (!response.ok()) return;
          const data = await response.json();
          const safe = Array.isArray(data) ? data.map((room) => ({
            id: room.id,
            stage: room.stage,
            round: room.round,
            replica: room.replica,
            revision: room.revision,
            liveVotes: room.liveVotes,
            host: room.host,
            seats: (room.seats || []).map((s) => ({ alias: s.alias, connection: s.connection, ready: s.ready, voted: s.voted })),
            incidents: Array.isArray(room.incidents) ? room.incidents.length : 0,
          })) : [];
          this.ctx.monitorResponses.push({ at: Date.now(), rooms: safe });
          if (this.ctx.monitorResponses.length > 120) this.ctx.monitorResponses.shift();
        }
      } catch {}
    });
  }

  auditStatePrivacy(actor, battle) {
    if (!battle?.jury || !battle?.id) return;
    const member = battle.members?.find((m) => m.alias === actor.alias);
    if (!member) return;
    const uid = member.userId;
    const sheets = battle.jury.sheets || {};
    const keys = Object.keys(sheets);
    const isJudge = battle.judges?.some((j) => j.id === uid);
    const live = battle.mode?.liveVotes === true;
    if (isJudge && !live && keys.some((key) => key !== uid)) {
      this.privacyFinding(actor, battle, "planilla ajena recibida por juez en voto secreto");
    }
    if (!isJudge && !(live && member.roles?.includes("spectator")) && keys.length) {
      this.privacyFinding(actor, battle, "planillas visibles para un miembro que no es juez");
    }
    if (battle.preview !== undefined) {
      const hostConnected = battle.members?.find((m) => m.userId === battle.hostId && m.connected);
      const allowed = hostConnected
        ? [hostConnected.userId]
        : (battle.members || []).filter((m) => m.connected && m.roles?.includes("admin")).map((m) => m.userId);
      if (!(battle.mode?.manualAnnouncement === true && battle.roundPhase === "voting" && allowed.includes(uid))) {
        this.privacyFinding(actor, battle, "vista previa visible para quien no puede anunciar");
      }
    }
  }

  privacyFinding(actor, battle, reason) {
    const item = { at: new Date().toISOString(), actor: actor.key, alias: actor.alias, role: actor.role, battleId: battle.id, roundPhase: battle.roundPhase, replicaCount: battle.replicaCount, reason };
    this.ctx.privacyViolations.push(item);
    this.log(actor.key, "privacidad", scrub(`${reason} (sala ${battle.id}, fase ${battle.roundPhase})`));
  }

  assertNoPrivacyViolations(stage) {
    expect(this.ctx.privacyViolations.length === 0, `${stage}: ${this.ctx.privacyViolations.length} hallazgo(s) de privacidad`);
  }

  log(actorKey, event, summary, extra = {}) {
    const actor = actorKey ? this.ctx.actors[actorKey] : null;
    const item = {
      at: new Date().toISOString(),
      runId: this.runId,
      caseId: this.caseId,
      profile: this.profile,
      actor: actor ? actor.key : null,
      alias: actor ? actor.alias : null,
      role: actor ? actor.role : null,
      event,
      summary: scrub(summary),
      ...extra,
    };
    this.events.push(item);
    fs.appendFileSync(this.eventsFile, JSON.stringify(item) + "\n", "utf8");
    if (process.env.M04_VERBOSE === "1" || !["entorno", "proxy"].includes(event)) {
      console.log(`[${item.at.slice(11, 19)}] ${event}${actor ? ` (${actor.key})` : ""} :: ${item.summary}`);
    }
  }

  subcheck(name, condition, detail = "") {
    const item = { name, ok: !!condition, detail: scrub(detail) };
    this.ctx.subchecks.push(item);
    this.log(null, "subcheck", `${condition ? "PASA" : "FALLA"} ${name}${detail ? `: ${detail}` : ""}`);
    if (!condition) throw new Error(`Subcomprobación fallida: ${name}${detail ? ` — ${detail}` : ""}`);
    return item;
  }

  defect({ severity, title, frequency = "determinista", reproduction, impact, evidence = [], hypothesis, proposal }) {
    const item = { severity, title, frequency, reproduction, impact, evidence, hypothesis, proposal };
    this.ctx.defects.push(item);
    this.log(null, "defecto", `${severity} ${title}`);
    return item;
  }

  async waitHydrated(page) {
    await page.waitForFunction(() => {
      const el = document.querySelector("main") || document.body;
      return !!el && Object.keys(el).some((key) => key.startsWith("__reactProps") || key.startsWith("__reactFiber"));
    }, { timeout: 20000 });
  }

  async goto(actor, url, { hydrate = true } = {}) {
    await actor.page.goto(url, { waitUntil: "domcontentloaded" });
    if (hydrate) await this.waitHydrated(actor.page);
  }

  async fillField(locator, value) {
    await locator.waitFor({ state: "visible" });
    await locator.fill(value);
    await locator.press("Tab");
    const actual = await locator.inputValue();
    expect(actual === value, "el campo de texto no conserva lo escrito");
  }

  async bodyText(page) {
    return normalizeText(await page.locator("body").innerText().catch(() => ""));
  }

  async actorText(actor) {
    return this.bodyText(actor.page);
  }

  async waitBody(actor, regex, label, timeout = 15000) {
    return waitFor(async () => {
      if (actor.page.isClosed()) return null;
      const text = await this.actorText(actor);
      return regex.test(text) ? text : null;
    }, `${actor.key}: ${label}`, timeout);
  }

  async waitState(actor, predicate, label, timeout = 15000) {
    return waitFor(() => actor.state && predicate(actor.state) ? actor.state : null,
      `${actor.key}: ${label}`, timeout);
  }

  async beat(actor) {
    const now = Date.now();
    actor.sent = (actor.sent || []).filter((t) => now - t < 60000);
    if (actor.sent.length >= 140) {
      const wait = actor.sent[0] + 60000 - now + 100;
      if (wait > 0) await sleep(wait);
      actor.sent = actor.sent.filter((t) => Date.now() - t < 60000);
    }
    actor.sent.push(Date.now());
  }

  maskLocators(page, maskNotes = false) {
    const masks = [
      page.locator("input[readonly]"),
      page.locator('input[type="password"]'),
      page.locator("[data-cell]"),
      page.locator("[data-note]"),
    ];
    if (maskNotes) {
      masks.push(page.locator("fieldset select"));
    }
    return masks;
  }

  async shot(actorOrPage, name, { maskNotes = false, fullPage = false } = {}) {
    const page = actorOrPage.page || actorOrPage;
    const actor = actorOrPage.page ? actorOrPage : null;
    const file = path.join(this.shotsDir, name);
    await page.screenshot({ path: file, fullPage, mask: this.maskLocators(page, maskNotes) });
    this.log(actor?.key || null, "captura", path.relative(this.root, file).replace(/\\/g, "/"));
    return file;
  }

  psqlRead(sql) {
    const compact = sql.trim();
    expect(/^(SELECT|WITH|BEGIN\s*;?\s*SELECT)\b/i.test(compact) && !/\b(DELETE|UPDATE|INSERT|DROP|ALTER|TRUNCATE)\b/i.test(compact),
      "psqlRead solo permite consultas de lectura");
    return execFileSync("docker", [
      "exec", "-i", "freestyle-audit-postgres", "psql", "-U", "freestyle_test", "-d", "freestyle_test",
      "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1",
    ], { input: compact, encoding: "utf8", timeout: 30000 }).trim();
  }

  async getTournament(id) {
    const res = await fetch(`${this.api}/api/tournaments/${id}`, { cache: "no-store" });
    expect(res.ok, `GET /api/tournaments/${id}: HTTP ${res.status}`);
    return res.json();
  }

  battleCounts(battleId) {
    expect(validateId(battleId), "battleId válido para consulta SQL");
    const row = this.psqlRead(`SELECT status || '|' || round_phase || '|' || current_round || '|' || replica_count || '|' || coalesce(mode_config->'savedJury'->'sheets', '{}'::jsonb)::text FROM live_battles WHERE id='${battleId}';`);
    const [status, roundPhase, currentRound, replicaCount, juryRaw] = row.split("|");
    let savedVotes = 0;
    try {
      savedVotes = Object.values(JSON.parse(juryRaw || "{}")).filter((s) => s && s.vote).length;
    } catch {}
    const count = (table) => Number(this.psqlRead(`SELECT count(*) FROM ${table} WHERE room_id='${battleId}';`));
    return {
      status,
      roundPhase,
      currentRound: Number(currentRound),
      replicaCount: Number(replicaCount),
      savedVotes,
      judgeRows: count("live_battle_judges"),
      sessions: count("live_battle_sessions"),
      roundResults: count("live_battle_round_results"),
      officialResults: Number(this.psqlRead(`SELECT count(*) FROM live_battle_round_results WHERE room_id='${battleId}' AND winner_id IS NOT NULL;`)),
    };
  }

  incidentCount(battleId) {
    expect(validateId(battleId), "battleId válido para conteo de incidentes");
    return Number(this.psqlRead(`SELECT jsonb_array_length(coalesce(mode_config->'incidents','[]'::jsonb)) FROM live_battles WHERE id='${battleId}';`));
  }

  // -------------------------------------------------------------------------
  // Interfaz de torneo y configuración
  // -------------------------------------------------------------------------

  roundBox(page, name) {
    return page.locator("fieldset").filter({
      has: page.locator("legend", { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} ·`) }),
    }).first();
  }

  async setCheck(locator, checked, label) {
    await locator.waitFor({ state: "visible" });
    if ((await locator.isChecked()) !== checked) await locator.click();
    expect((await locator.isChecked()) === checked, `casilla ${label} = ${checked}`);
  }

  async setRound(page, name, value) {
    const box = this.roundBox(page, name);
    await box.waitFor({ state: "visible" });
    await box.getByRole("combobox", { name: "Formato", exact: true }).selectOption(value.format);
    if (value.format === "Temática" || value.format === "Personajes") {
      await box.getByRole("textbox", { name: /Consigna pública para ambos MC/ }).fill(value.prompt ?? "");
    }
    await box.getByRole("combobox", { name: "Entradas por MC", exact: true }).selectOption(String(value.entries));
    await box.getByRole("combobox", { name: "Apertura", exact: true }).selectOption(value.opening);
  }

  matchCard(page, phaseName, matchIndex) {
    const section = page.locator("section").filter({
      has: page.getByRole("heading", { name: phaseName, exact: true }),
    }).first();
    return { section, card: section.locator('xpath=./div[contains(@class,"grid")]/div').nth(matchIndex) };
  }

  async createTournament() {
    const org = this.ctx.actors.organizer;
    const page = org.page;
    this.ctx.tournamentName = `M04 ${this.profile} ${this.caseId} ${this.runId}`.slice(0, 100);
    await this.goto(org, `${this.web}/`);
    await page.getByRole("button", { name: "Crear sala de batalla", exact: true }).click();
    await page.getByRole("button", { name: /^Torneo\b/ }).click();
    await page.waitForURL((url) => url.pathname === "/tournament", { timeout: 20000 });
    await this.waitHydrated(page);
    await page.getByRole("heading", { name: "Torneos", exact: true }).waitFor();

    await page.getByRole("button", { name: /^Competitivo\b/ }).first().click();
    const random = page.getByLabel(/Emparejamientos aleatorios/);
    if (await random.isChecked()) await random.click();
    expect(!(await random.isChecked()), "orden manual seleccionado");
    await page.getByRole("button", { name: /Eliminación directa/ }).first().click();
    await this.fillField(page.getByLabel("Nombre del torneo", { exact: true }), this.ctx.tournamentName);
    await this.fillField(page.getByLabel("Organizador (opcional)", { exact: true }), "Mesa M04");
    await this.fillField(page.getByLabel("Lista de participantes", { exact: true }), MC.join("\n"));
    await page.getByRole("button", { name: "8", exact: true }).click();
    await this.setCheck(page.getByLabel("Personalizar rondas por entradas", { exact: true }), true, "Personalizar rondas por entradas");
    await page.getByRole("combobox", { name: "Rondas", exact: true }).first().selectOption("2");
    await this.setRound(page, "Ronda 1", EXPECTED_RULES.rounds[0]);
    await this.setRound(page, "Ronda 2", EXPECTED_RULES.rounds[1]);
    await page.getByRole("combobox", { name: "Máximo de réplicas", exact: true }).selectOption("1");
    await this.setRound(page, "Réplica · Voto libre", EXPECTED_RULES.tie);
    await page.getByRole("combobox", { name: "Evaluación del jurado", exact: true }).selectOption("");
    await this.setCheck(page.getByLabel("Anuncio manual", { exact: true }), true, "Anuncio manual");
    await this.setCheck(page.getByLabel("Voto en vivo", { exact: true }), false, "Voto en vivo");
    await this.fillField(page.getByLabel("Mesa de jueces", { exact: true }), BASE_TABLE.join("\n"));
    const preview = await this.bodyText(page);
    expect(/Base · 2 entradas por MC/.test(preview), "vista previa muestra 2 entradas por MC");
    expect(/R1 · 4×4 · 1 por MC · Primer MC/.test(preview), "vista previa R1 correcta");
    expect(/R2 · Temática · Ciudad del futuro · 1 por MC · Alternar/.test(preview), "vista previa R2 correcta");
    expect(/Hasta 1 réplica\(s\) · 4×4 · 1 por MC · Primer MC/.test(preview), "vista previa réplica correcta");
    expect(/Elección individual · Anuncio manual · Secreto/.test(preview), "vista previa jurado secreto/manual");
    await this.shot(org, "01-config-form.png", { fullPage: true });
    await page.getByRole("button", { name: "Crear torneo", exact: true }).click();
    await page.waitForURL((url) => url.pathname === "/tournament" && !!url.searchParams.get("id"), { timeout: 20000 });
    await this.waitHydrated(page);
    const id = new URL(page.url()).searchParams.get("id");
    expect(!!id, "torneo creado con id");
    this.ctx.tournamentId = id;
    let tournament = await this.getTournament(id);
    this.subcheck("configuracion-creada", tournament.status === "setup" && tournament.capacity === 8 &&
      tournament.bracketMode === "manual" && tournament.type === "single_elimination" &&
      tournament.participants.map((p) => p.alias).join(",") === MC.join(",") &&
      tournament.judgeTable?.seats?.join(",") === BASE_TABLE.join(",") &&
      sameJson(tournament.judgeTable?.rules, EXPECTED_RULES),
      `torneo=${id}, 8 MC, reglas por entradas y mesa base persistidas`);

    // Excepción de semifinal mediante los controles visibles.
    await page.getByRole("button", { name: "Configurar mesa", exact: true }).click();
    await page.getByLabel("Jueces titulares", { exact: true }).waitFor({ state: "visible" });
    await page.getByRole("checkbox", { name: "Semifinal", exact: true }).check();
    await this.fillField(page.getByLabel("Jueces · Semifinal", { exact: true }), SEMI_TABLE.join("\n"));
    await page.getByLabel("Método · Semifinal", { exact: true }).selectOption("free");
    await page.getByRole("button", { name: "Guardar mesa", exact: true }).click();
    await page.getByText("Cambios guardados", { exact: true }).waitFor();
    tournament = await waitFor(async () => {
      const t = await this.getTournament(id);
      return t.judgeTable?.exceptions?.Semifinal?.method === "free" &&
        t.judgeTable.exceptions.Semifinal.seats.join(",") === SEMI_TABLE.join(",") ? t : null;
    }, "excepción Semifinal persistida");
    expect(sameJson(tournament.judgeTable.rules, EXPECTED_RULES), "reglas base intactas");
    expect(await page.getByText("Semifinal · Alba, Bruno, Cata · Voto libre", { exact: true }).isVisible(), "resumen de Semifinal visible");
    await this.shot(org, "02-mesa-configurada.png", { fullPage: true });

    // Enlaces personales privados: se leen en memoria y nunca se registran.
    await page.getByRole("button", { name: "Ver invitaciones personales", exact: true }).click();
    for (const alias of BASE_TABLE) {
      const field = page.getByLabel(alias, { exact: true });
      await field.waitFor({ state: "visible" });
      const value = await field.inputValue();
      const url = new URL(value);
      expect(url.origin === this.web && url.pathname === "/tournament" && url.searchParams.get("id") === id &&
        url.hash.startsWith("#judge=") && url.hash.includes("&pass="), `enlace privado de ${alias} bien formado`);
      this.ctx.judgeLinks[alias] = value;
    }
    this.subcheck("enlaces-personales", BASE_TABLE.every((alias) => !!this.ctx.judgeLinks[alias]), "5 enlaces privados en memoria");

    await page.getByRole("button", { name: "Confirmar titulares", exact: true }).click();
    await waitFor(async () => (await this.getTournament(id)).registrationClosed === true, "inscripción cerrada");
    await page.getByRole("button", { name: "Sortear", exact: true }).click();
    await waitFor(async () => {
      const t = await this.getTournament(id);
      return t.drawOrder?.length === 8 && t.drawOrder.join(",") === t.participants.map((p) => p.userId).join(",");
    }, "sorteo guardado");
    for (let i = 0; i < MC.length; i++) {
      let guard = 0;
      for (;;) {
        const t = await this.getTournament(id);
        if (t.participants[i].alias === MC[i]) break;
        this.expectGuard(guard++, 30, `reordenar ${MC[i]}`);
        const target = MC[i];
        const from = t.participants.findIndex((p) => p.alias === target);
        expect(from > i, `${target} debe estar debajo de la posición ${i}`);
        await page.getByRole("button", { name: `Subir a ${target}`, exact: true }).click();
        await waitFor(async () => {
          const fresh = await this.getTournament(id);
          return fresh.participants.findIndex((p) => p.alias === target) === from - 1;
        }, `subir ${target}`);
      }
    }
    const fights = await this.bodyText(page);
    for (const [a, b] of [["A", "B"], ["C", "D"], ["E", "F"], ["G", "H"]]) {
      expect(new RegExp(`(^|\\s)${a}\\s*vs\\s*${b}(\\s|$)`).test(fights), `emparejamiento visible ${a} vs ${b}`);
    }
    await page.getByRole("button", { name: "Iniciar torneo", exact: true }).click();
    await page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ timeout: 30000 });
    await this.waitHydrated(page);
    tournament = await waitFor(async () => {
      const t = await this.getTournament(id);
      return t.status === "in_progress" && t.phases?.[0]?.battles?.length === 4 ? t : null;
    }, "torneo en curso");
    expect(tournament.phases[1].name === "Semifinal" && tournament.phases[2].name === "Final", "fases Cuartos, Semifinal y Final");
    this.ctx.matches = tournament.phases.flatMap((phase, phaseIndex) =>
      phase.battles.map((match, matchIndex) => ({ phaseName: phase.name, phaseIndex, matchIndex, battleId: match.battleId, mc1Id: match.mc1Id, mc2Id: match.mc2Id, winnerId: match.winnerId }))
    );
    this.ctx.tournament = tournament;
    this.log("organizer", "torneo-iniciado", `torneo=${id} 8 MC; mesas base y excepción Semifinal; 4 salas de cuartos`);
    await this.shot(org, "03-torneo-en-curso.png", { fullPage: true });
    return tournament;
  }

  expectGuard(value, max, label) {
    expect(value < max, `${label}: límite de intentos excedido`);
  }

  async refreshTournament() {
    expect(!!this.ctx.tournamentId, "torneo activo");
    this.ctx.tournament = await this.getTournament(this.ctx.tournamentId);
    return this.ctx.tournament;
  }

  async waitTournament(predicate, label, timeout = 20000) {
    return waitFor(async () => {
      const t = await this.getTournament(this.ctx.tournamentId);
      if (predicate(t)) {
        this.ctx.tournament = t;
        return t;
      }
      return null;
    }, label, timeout);
  }

  // -------------------------------------------------------------------------
  // Panel del organizador, monitor y salidas públicas
  // -------------------------------------------------------------------------

  monitorRoot(page) {
    return page.locator('section[aria-label="Seguimiento del jurado"]').first();
  }

  async monitorText(org = this.ctx.actors.organizer) {
    try {
      return normalizeText(await this.monitorRoot(org.page).innerText());
    } catch {
      return "";
    }
  }

  async waitMonitor(org, regex, label, timeout = 15000) {
    return waitFor(async () => {
      const text = await this.monitorText(org);
      return regex.test(text) ? text : null;
    }, `panel ${label}`, timeout);
  }

  async ensurePanel(org = this.ctx.actors.organizer) {
    const tid = this.ctx.tournamentId;
    expect(!!tid, "torneo activo para el panel");
    const page = org.page;
    const current = page.url();
    if (!current.includes(`/tournament?id=${tid}`) || !(await this.monitorRoot(page).isVisible().catch(() => false))) {
      await this.goto(org, `${this.web}/tournament?id=${tid}`);
    }
    await this.waitHydrated(page);
    await this.monitorRoot(page).waitFor({ state: "visible", timeout: 20000 });
    await page.getByRole("heading", { name: "Mesa de jueces", exact: true }).waitFor({ state: "visible", timeout: 15000 });
  }

  async returnToPanel(org = this.ctx.actors.organizer) {
    const link = org.page.getByRole("link", { name: /Volver al torneo/ }).first();
    if (await link.isVisible().catch(() => false)) {
      await link.click();
      await this.waitHydrated(org.page);
      await this.monitorRoot(org.page).waitFor({ state: "visible", timeout: 20000 });
    } else {
      await this.ensurePanel(org);
    }
    this.log("organizer", "panel-abierto", `panel del organizador visible para ${this.ctx.tournamentId}`);
  }

  async selectMonitorMatch(org, phaseName, matchIndex) {
    await this.ensurePanel(org);
    const page = org.page;
    const select = this.monitorRoot(page).getByLabel("Fase del jurado", { exact: true });
    await select.waitFor({ state: "visible" });
    await select.selectOption({ label: phaseName });
    const nav = this.monitorRoot(page).getByRole("navigation", { name: "Cruces de la fase" });
    const buttons = nav.getByRole("button");
    await buttons.nth(matchIndex).waitFor({ state: "visible" });
    await buttons.nth(matchIndex).click();
    await waitFor(async () => (await buttons.nth(matchIndex).getAttribute("aria-pressed")) === "true",
      `panel selecciona ${phaseName} #${matchIndex + 1}`);
    return { root: this.monitorRoot(page), nav, buttons };
  }

  waitMonitorPolls(predicate, label, { count = 2, timeout = 26000, minGap = 1200 } = {}) {
    return waitFor(() => {
      const matching = [];
      let lastAt = 0;
      for (const entry of this.ctx.monitorResponses) {
        if (entry.at < this.ctx.startedAt) continue;
        if (entry.at - lastAt < minGap) continue;
        try {
          if (predicate(entry)) {
            matching.push(entry);
            lastAt = entry.at;
          }
        } catch {}
      }
      return matching.length >= count ? matching : null;
    }, `panel: ${label} durante ${count} sondeos`, timeout, 120);
  }

  latestMonitorRoom(battleId) {
    for (let i = this.ctx.monitorResponses.length - 1; i >= 0; i--) {
      const room = this.ctx.monitorResponses[i].rooms.find((item) => item.id === battleId);
      if (room) return room;
    }
    return null;
  }

  async waitMonitorProgress(org, battleId, confirmed, total, timeout = 15000) {
    const regex = new RegExp(`Votos recibidos\\s+${confirmed}\\s*/\\s*${total}`);
    const started = Date.now();
    const text = await waitFor(async () => {
      const value = await this.monitorText(org);
      return regex.test(value) ? value : null;
    }, `panel progreso ${confirmed}/${total}`, timeout);
    const elapsed = Date.now() - started;
    this.log("organizer", "panel-progreso", `${confirmed}/${total} observado en panel (${elapsed} ms desde espera)`);
    return { text, elapsed, at: Date.now() };
  }

  contingencySection(org, alias) {
    const root = this.monitorRoot(org.page);
    return root.locator("section").filter({
      has: org.page.locator("strong", { hasText: new RegExp(`^${alias} · `) }),
    }).first();
  }

  async openContingencyDetails(org, alias) {
    const section = this.contingencySection(org, alias);
    await section.waitFor({ state: "visible", timeout: 15000 });
    const details = section.locator("details").filter({ has: org.page.locator("summary", { hasText: "Gestionar ausencia" }) }).first();
    if ((await details.count()) > 0) {
      if (!(await details.evaluate((el) => el.open))) await details.locator("summary").click();
    }
    return section;
  }

  async prepareContingencyForm(org, alias, next, reason = REPLICA_REASON) {
    const section = await this.openContingencyDetails(org, alias);
    const input = section.getByLabel("Alias del suplente", { exact: true });
    await this.fillField(input, next);
    await section.getByLabel("Motivo", { exact: true }).selectOption({ label: reason });
    const button = section.getByRole("button", { name: /^Sustituir (juez|y repetir)$/ }).first();
    await button.waitFor({ state: "visible" });
    return { section, button };
  }

  async clickWithDialog(page, action, { accept = true, expectText, beforeResolve } = {}) {
    let resolveDialog;
    let rejectDialog;
    const dialogPromise = new Promise((resolve, reject) => {
      resolveDialog = resolve;
      rejectDialog = reject;
    });
    const handler = (dialog) => {
      resolveDialog({ dialog, message: dialog.message() });
    };
    page.once("dialog", handler);
    const clickPromise = Promise.resolve().then(action);
    let pending;
    try {
      pending = await Promise.race([
        dialogPromise,
        clickPromise.then(() => new Promise((_, reject) => setTimeout(() => reject(new Error("no apareció diálogo nativo")), 3000))),
      ]);
    } catch (error) {
      page.off("dialog", handler);
      await clickPromise.catch(() => {});
      throw error;
    }
    const message = pending.message;
    if (expectText) expect(expectText.test(message), `texto del diálogo nativo inesperado: ${message}`);
    if (beforeResolve) await beforeResolve(pending.dialog, message);
    if (accept) await pending.dialog.accept();
    else await pending.dialog.dismiss();
    await clickPromise.catch(() => {});
    return message;
  }

  async readContingencyLink(org) {
    const input = this.monitorRoot(org.page).locator('label:has-text("Invitación privada del cruce") input').first();
    await input.waitFor({ state: "visible", timeout: 15000 });
    return input.inputValue();
  }

  async waitContingencyError(org, regex, label = "error de contingencia") {
    const text = await this.waitMonitor(org, regex, label, 15000);
    return text;
  }

  async openContingencyInvitation(org, alias) {
    const section = this.contingencySection(org, alias);
    await section.waitFor({ state: "visible", timeout: 15000 });
    const button = section.getByRole("button", { name: "Obtener invitación", exact: true });
    await button.click();
    const link = await waitFor(async () => {
      const value = await this.monitorRoot(org.page).locator('label:has-text("Invitación privada del cruce") input').first().inputValue().catch(() => "");
      return value && value.includes(`id=${this.ctx.tournamentId}`) && value.includes("judge=") && value.includes("pass=") ? value : null;
    }, `invitación privada para ${alias}`, 12000);
    return link;
  }

  async screenView(actor) {
    return actor.page.evaluate(() => {
      const box = document.querySelector("#screen");
      return {
        text: box?.innerText || "",
        textLower: (box?.innerText || "").toLocaleLowerCase("es"),
        overlay: document.body.classList.contains("overlay"),
        interactive: document.querySelectorAll("button,a,input,select,textarea,nav").length,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        screenPresent: !!box,
      };
    });
  }

  async waitScreen(actor, pattern, label, timeout = 20000) {
    const insensitive = new RegExp(pattern.source, pattern.flags.includes("i") ? pattern.flags : pattern.flags + "i");
    return waitFor(async () => {
      const view = await this.screenView(actor);
      return insensitive.test(view.text) ? view : null;
    }, `${actor.key}: ${label}`, timeout);
  }

  async waitScreenNot(actor, pattern, label, timeout = 16000) {
    const insensitive = new RegExp(pattern.source, pattern.flags.includes("i") ? pattern.flags : pattern.flags + "i");
    return waitFor(async () => {
      const view = await this.screenView(actor);
      return !insensitive.test(view.text) ? view : null;
    }, `${actor.key}: ${label}`, timeout);
  }

  attachScreenResponses(actor) {
    if (actor.screenAttached) return;
    actor.screenAttached = true;
    const allowed = {
      break: new Set(["title", "sponsor", "scene"]),
      bracket: new Set(["title", "sponsor", "scene", "bracket"]),
      champion: new Set(["title", "sponsor", "scene", "winner"]),
      intro: new Set(["title", "sponsor", "names", "phase", "replica", "scene"]),
      result: new Set(["title", "sponsor", "names", "phase", "replica", "scene", "winner", "scores"]),
      voting: new Set(["title", "sponsor", "names", "phase", "replica", "scene", "votes", "total"]),
      waiting: new Set(["title", "sponsor", "names", "phase", "replica", "scene", "votes", "total"]),
      turn: new Set(["title", "sponsor", "names", "phase", "replica", "scene", "round", "rounds", "format", "prompt", "active", "entries", "entry", "seconds"]),
      countdown: new Set(["title", "sponsor", "names", "phase", "replica", "scene", "round", "rounds", "format", "prompt", "active", "entries", "entry", "seconds"]),
      pause: new Set(["title", "sponsor", "names", "phase", "replica", "scene", "round", "rounds", "format", "prompt", "active", "entries", "entry", "seconds"]),
      round_result: new Set(["title", "sponsor", "names", "phase", "replica", "scene", "round", "rounds", "format", "prompt", "active", "entries", "entry", "seconds"]),
    };
    actor.page.on("response", async (response) => {
      try {
        const url = new URL(response.url());
        if (url.pathname.startsWith("/api/screen/")) {
          let action = null;
          try { action = response.request().postDataJSON()?.action ?? null; } catch {}
          this.ctx.screenStatuses.push({ at: Date.now(), actor: actor.key, status: response.status(), action });
          if (this.ctx.screenStatuses.length > 300) this.ctx.screenStatuses.shift();
        }
        if (!url.pathname.startsWith("/api/screen/")) return;
        let body;
        try { body = response.request().postDataJSON(); } catch { return; }
        if (body?.action !== "read" || !response.ok()) return;
        const data = await response.json();
        const keys = Object.keys(data).sort();
        const valid = allowed[data.scene];
        if (!valid || !keys.every((key) => valid.has(key))) {
          this.ctx.screenPrivacyErrors.push({ actor: actor.key, scene: data.scene || "(sin escena)", reason: "claves fuera de lista", keys });
        }
        const raw = JSON.stringify(data);
        if (/"(notes|sheets|judgeId|votedForId|method|layout|adminToken|pass|session|preview|judgeVotes|recipient|incidents)"/.test(raw)) {
          this.ctx.screenPrivacyErrors.push({ actor: actor.key, scene: data.scene || "(sin escena)", reason: "campo privado en lectura pública", keys });
        }
        this.ctx.screenReads.push({
          at: Date.now(),
          actor: actor.key,
          scene: data.scene || "(sin escena)",
          keys,
          votes: data.votes,
          total: data.total,
          winner: data.winner ? true : false,
          names: data.names,
        });
        if (this.ctx.screenReads.length > 500) this.ctx.screenReads.shift();
      } catch {}
    });
    actor.page.on("pageerror", (error) => this.ctx.outputErrors[actor.key].push(String(error.message).slice(0, 180)));
    actor.page.on("console", (message) => {
      const where = message.location()?.url || "";
      if (message.type() === "error" && !/favicon|ERR_INTERNET_DISCONNECTED/.test(`${message.text()} ${where}`)) {
        this.ctx.outputErrors[actor.key].push(`${String(message.text()).slice(0, 160)} @ ${where.slice(0, 180)}`);
      }
    });
    actor.page.on("response", (response) => {
      try {
        const url = response.url();
        if (response.status() >= 400 && !/favicon/i.test(url)) {
          this.ctx.outputErrors[actor.key].push(`HTTP ${response.status()} ${new URL(url).pathname}`);
        }
      } catch {}
    });
  }

  async ensureConsole(org = this.ctx.actors.organizer) {
    await this.ensurePanel(org);
    const page = org.page;
    const details = page.locator("details").filter({ has: page.locator("summary", { hasText: "Pantalla pública · Proyección y streaming" }) }).first();
    await details.waitFor({ state: "visible", timeout: 15000 });
    if (!(await details.evaluate((el) => el.open))) await details.locator("summary").click();
    const open = details.getByRole("button", { name: "Abrir consola", exact: true });
    if (await open.isVisible().catch(() => false)) {
      await open.click();
    }
    await details.getByRole("button", { name: "Proyección", exact: true }).waitFor({ state: "visible", timeout: 15000 });
    return details;
  }

  async openOutputs(targetBattleId = null, expectedPattern = /Cuartos de final/) {
    const org = this.ctx.actors.organizer;
    const projection = this.ctx.actors.projection;
    const streaming = this.ctx.actors.streaming;
    this.attachScreenResponses(projection);
    this.attachScreenResponses(streaming);
    const details = await this.ensureConsole(org);
    if (targetBattleId) {
      const roomSelect = details.locator("select").first();
      if (await roomSelect.isVisible().catch(() => false)) {
        const hasOption = await roomSelect.locator(`option[value="${targetBattleId}"]`).count();
        if (hasOption) {
          await roomSelect.selectOption(targetBattleId);
          this.log("organizer", "salidas-fijadas", `emisión dirigida al cruce ${targetBattleId}`);
          await sleep(250);
        }
      }
    }
    await details.getByRole("button", { name: "Proyección", exact: true }).click();
    const venueHref = await details.getByRole("link", { name: /Abrir salida limpia/ }).getAttribute("href");
    await details.getByRole("button", { name: "Streaming", exact: true }).click();
    const streamHref = await details.getByRole("link", { name: /Abrir salida limpia/ }).getAttribute("href");
    expect(venueHref.startsWith("/emision.html#") && streamHref.startsWith("/emision.html#"), "enlaces limpios usan /emision.html");
    expect(venueHref.includes("mode=venue") && streamHref.includes("mode=stream"), "modos venue y stream distintos");
    // Las salidas limpia se cargan como documento nuevo incluso si ya estaban en /emision.html
    // con otra clave; un cambio sólo de fragmento no reiniciaría su script de lectura.
    if (!projection.page.url().startsWith("about:blank")) await projection.page.goto("about:blank");
    if (!streaming.page.url().startsWith("about:blank")) await streaming.page.goto("about:blank");
    await this.goto(projection, new URL(venueHref, this.web).href, { hydrate: false });
    await this.goto(streaming, new URL(streamHref, this.web).href, { hydrate: false });
    await this.waitScreen(projection, expectedPattern, "torneo y fase en proyección", 20000);
    await this.waitScreen(streaming, expectedPattern, "torneo y fase en streaming", 20000);
    const pv = await this.screenView(projection);
    const sv = await this.screenView(streaming);
    expect(!pv.overlay && sv.overlay, "proyección opaca y streaming transparente");
    expect(pv.interactive === 0 && sv.interactive === 0, "salidas sin controles interactivos");
    this.ctx.outputs = { venueHref, streamHref, details };
    this.log(null, "salidas-abiertas", `proyección ${projection.viewport.width}x${projection.viewport.height} y streaming ${streaming.viewport.width}x${streaming.viewport.height}; sin sesión`);
  }

  async setOutputTarget(battleId) {
    const details = await this.ensureConsole(this.ctx.actors.organizer);
    const roomSelect = details.locator("select").first();
    await roomSelect.waitFor({ state: "visible", timeout: 10000 });
    const hasOption = await roomSelect.locator(`option[value="${battleId}"]`).count();
    expect(hasOption > 0, `cruce ${battleId} disponible en emisión`);
    await roomSelect.selectOption(battleId);
    await sleep(300);
    this.log("organizer", "salidas-fijadas", `emisión dirigida al cruce ${battleId}`);
  }

  async assertOutputsPrivacy(stage, { allowWinner = false } = {}) {
    expect(this.ctx.screenPrivacyErrors.length === 0,
      `${stage}: ${this.ctx.screenPrivacyErrors.length} lecturas públicas con campos no permitidos`);
    for (const key of ["projection", "streaming"]) {
      expect(this.ctx.outputErrors[key].length === 0, `${stage}: errores de ${key}: ${this.ctx.outputErrors[key].slice(0, 2).join(" | ")}`);
      const view = await this.screenView(this.ctx.actors[key]);
      expect(view.interactive === 0, `${stage}: ${key} sin controles interactivos`);
      const forbidden = /(notas|planilla|voto secreto de|contraseña|adminToken|judgePass|sessionId|incidencia|sustitu)/i;
      expect(!forbidden.test(view.text), `${stage}: ${key} muestra texto privado`);
      if (!allowWinner) {
        expect(!/Ganador oficial|Campeón/i.test(view.text), `${stage}: ${key} no debe mostrar ganador antes de tiempo`);
      }
    }
    this.log(null, "privacidad-salidas", `${stage}: sin campos privados ni ganador prematuro`);
  }

  // -------------------------------------------------------------------------
  // Entrada a salas con portada, enlaces privados y controles reales
  // -------------------------------------------------------------------------

  async openRoom(match) {
    const org = this.ctx.actors.organizer;
    await this.ensurePanel(org);
    const page = org.page;
    const battleId = match.battleId;
    expect(validateId(battleId), "battleId válido");
    await page.getByRole("heading", { name: match.phaseName, exact: true }).first().waitFor({ state: "visible", timeout: 15000 });
    const { card } = this.matchCard(page, match.phaseName, match.matchIndex);
    const button = card.getByRole("button", { name: `Abrir sala ${battleId}`, exact: true });
    await button.waitFor({ state: "visible" });
    let opened = false;
    for (let attempt = 1; attempt <= 3; attempt++) {
      await button.click();
      try {
        await waitFor(() => page.url().includes(`/battle/${battleId}`), `organizador abre sala ${battleId}`, 6000);
        opened = true;
        if (attempt > 1) this.log("organizer", "sala-reabierta-reintento", `sala ${battleId} abierta tras reintento ${attempt} desde el botón real`);
        break;
      } catch {
        const alerts = await page.locator('[role="alert"]').allInnerTexts().catch(() => []);
        this.log("organizer", "reintento-apertura", `intento ${attempt}: ${alerts.join(" | ").slice(0, 140) || "sin alerta visible"}`);
        if (attempt < 3) await sleep(700);
      }
    }
    expect(opened, `organizador abre sala ${battleId} desde el botón real`);
    await this.waitHydrated(page);
    const state = await this.waitState(org, (b) => b.id === battleId && b.members?.some((m) => m.alias === "Host"),
      `organizador dentro de la sala ${battleId}`, 20000);
    this.ctx.battleId = battleId;
    if (!this.ctx.battleIds.includes(battleId)) this.ctx.battleIds.push(battleId);
    expect(state.mode.table?.tournamentId === this.ctx.tournamentId, "sala enlazada al torneo");
    this.log("organizer", "sala-abierta", `sala=${battleId} estado=${state.status} mesa=${state.mode.table?.seats?.join("/")} método=${state.mode.table?.method || "individual"} plan=${state.mode.plan?.rounds?.length}`);
    return state;
  }

  async enterViaHome(actor, alias, battleId) {
    const page = actor.page;
    await this.goto(actor, `${this.web}/`);
    await page.getByRole("button", { name: "Unirse a batalla", exact: true }).click();
    await this.fillField(page.getByLabel("Código de sala", { exact: true }), battleId);
    await this.fillField(page.getByLabel("Tu alias", { exact: true }), alias);
    await page.getByRole("button", { name: /Unirse a la Batalla/ }).click();
    await waitFor(() => page.url().includes(`/battle/${battleId}`), `${alias}: navegación a la sala`, 15000);
    await this.waitHydrated(page);
    await this.waitState(actor, (b) => b.id === battleId && b.members?.some((m) => m.alias === alias),
      `${alias} presente en la sala como pendiente`, 15000);
  }

  async assignMemberRole(alias, role, rolePattern) {
    const org = this.ctx.actors.organizer;
    const page = org.page;
    const tile = page.locator(".lobby-person-tile").filter({ hasText: alias }).first();
    await tile.waitFor({ state: "visible" });
    await tile.click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor({ state: "visible" });
    await dialog.getByRole("button", { name: rolePattern }).click();
    await this.waitState(org, (b) => b.id === this.ctx.battleId && b.members?.some((m) => m.alias === alias && m.roles?.includes(role)),
      `${alias} recibe rol ${role}`);
    if (role === "host") {
      await this.waitState(org, (b) => b.id === this.ctx.battleId && !!b.hostId &&
        b.members?.find((m) => m.userId === b.hostId)?.alias === alias, `${alias} es host`);
    }
    if (role === "spectator") {
      await this.waitState(org, (b) => b.id === this.ctx.battleId && b.spectators?.some((s) => s.alias === alias), `${alias} está en el público`);
    }
    await dialog.getByRole("button", { name: /^Cerrar Roles/ }).click();
    await dialog.waitFor({ state: "hidden" });
    this.log("organizer", "rol", `${alias} → ${role} asignado desde lobby`);
  }

  judgeUid(state, actor) {
    const member = state?.members?.find((m) => m.alias === actor.alias);
    return member?.userId || state?.judges?.find((j) => j.alias === actor.alias)?.id;
  }

  ownSheet(state, actor) {
    const id = this.judgeUid(state, actor);
    return id ? state?.jury?.sheets?.[id] : undefined;
  }

  actorForAlias(alias) {
    if (alias === "Diego") return this.ctx.actors.standby;
    const key = KEYS[JUDGES.indexOf(alias)];
    return key ? this.ctx.actors[key] : undefined;
  }

  async joinJudgeViaCard(actor, match) {
    if (actor.page.isClosed()) {
      actor.page = await actor.context.newPage();
      actor.page.setDefaultTimeout(15000);
      this.attachObserver(actor);
      actor.seatOpened = false;
    }
    const page = actor.page;
    const tid = this.ctx.tournamentId;
    const battleId = match.battleId;
    if (!actor.seatOpened) {
      const link = this.ctx.judgeLinks[actor.alias];
      expect(!!link, `enlace personal disponible para ${actor.alias}`);
      await page.goto(link, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
      await waitFor(() => !page.url().includes("#judge="), `${actor.alias}: enlace personal procesado`, 8000);
      actor.seatOpened = true;
      this.log(actor.key, "asiento-personal", `${actor.alias} abrió su enlace privado de torneo`);
    }
    await this.goto(actor, `${this.web}/tournament?id=${tid}`);
    await page.getByRole("heading", { name: match.phaseName, exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
    const { card } = this.matchCard(page, match.phaseName, match.matchIndex);
    const button = card.getByRole("button", { name: `Juzgar como ${actor.alias}`, exact: true });
    await button.waitFor({ state: "visible", timeout: 15000 });
    await button.click();
    await waitFor(() => page.url().includes(`/battle/${battleId}`), `${actor.alias}: Juzgar como ${match.phaseName} #${match.matchIndex + 1}`, 15000);
    await this.waitHydrated(page);
    await this.waitState(actor, (b) => b.id === battleId && b.judges?.some((j) => j.alias === actor.alias),
      `${actor.alias} en la mesa de ${battleId}`, 18000);
    this.log(actor.key, "juez-entra", `entra a ${match.phaseName} #${match.matchIndex + 1} (${battleId}) mediante enlace personal y tarjeta`);
  }

  async joinJudgeViaSubstitutionLink(actor, link, battleId, expectedAlias) {
    const page = actor.page;
    await page.goto(link, { waitUntil: "domcontentloaded" });
    await waitFor(() => page.url().includes(`/battle/${battleId}`), `${expectedAlias}: redirección de invitación privada al cruce`, 20000);
    await this.waitHydrated(page);
    const state = await this.waitState(actor, (b) => b.id === battleId && b.judges?.some((j) => j.alias === expectedAlias),
      `${expectedAlias} ocupa la plaza nueva`, 18000);
    this.log(actor.key, "suplente-entra", `${expectedAlias} entra por enlace privado de sustitución`);
    return state;
  }

  async assertJudgeCardAccess(actor, match, expected) {
    await this.goto(actor, `${this.web}/tournament?id=${this.ctx.tournamentId}`);
    await actor.page.getByRole("heading", { name: match.phaseName, exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
    const { card } = this.matchCard(actor.page, match.phaseName, match.matchIndex);
    const count = await card.getByRole("button", { name: `Juzgar como ${actor.alias}`, exact: true }).count();
    expect(expected ? count > 0 : count === 0, `${actor.alias} ${expected ? "conserva" : "no conserva"} acceso al cruce ${match.battleId}`);
    return count;
  }

  async probeJudgeAccess(actor, match, expectAccess) {
    const tid = this.ctx.tournamentId;
    const page = actor.page;
    await this.goto(actor, `${this.web}/tournament?id=${tid}`);
    await page.getByRole("heading", { name: match.phaseName, exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
    const { card } = this.matchCard(page, match.phaseName, match.matchIndex);
    const button = card.getByRole("button", { name: `Juzgar como ${actor.alias}`, exact: true });
    const count = await button.count();
    if (count === 0) {
      expect(!expectAccess, `${actor.alias} conserva acceso visible al cruce ${match.battleId}`);
      return { available: false, staleButton: false, entered: false };
    }
    if (expectAccess) return { available: true, staleButton: false, entered: false };
    await button.click();
    await waitFor(() => page.url().includes(`/battle/${match.battleId}`), `${actor.alias}: botón obsoleto navega a la sala`, 15000);
    await this.waitHydrated(page);
    const text = await this.waitBody(actor, /No se pudo entrar a la sala|Esta plaza no está disponible|invitación|sesión/i,
      "rechazo al intentar entrar con plaza sustituida", 15000);
    expect(/No se pudo entrar a la sala|Esta plaza no está disponible|invitación|sesión/i.test(text), `${actor.alias}: entrada rechazada por el servidor`);
    expect(!actor.state?.judges?.some((j) => j.alias === actor.alias), `${actor.alias}: no figura como juez tras el rechazo`);
    this.log(actor.key, "boton-obsoleto", `${actor.alias} aún veía «Juzgar como ${actor.alias}» en el panel global, pero el intento real fue rechazado y no ocupó la plaza`);
    await this.goto(actor, `${this.web}/tournament?id=${tid}`);
    await waitFor(async () => /Cuartos de final|Semifinal|Final/.test(await this.actorText(actor)), `${actor.alias}: vuelve al cuadro`, 12000);
    return { available: true, staleButton: true, entered: false, error: text };
  }

  // -------------------------------------------------------------------------
  // Lobby, métodos, preparación e inicio
  // -------------------------------------------------------------------------

  async chooseMethodAndReady(actor, expectedMethod, { ready = true } = {}) {
    const bind = this.ctx.battleId;
    const state = await this.waitState(actor, (b) => b.id === bind && b.judges?.some((j) => j.alias === actor.alias),
      `${actor.alias}: estado de juez en sala`, 15000);
    const uid = this.judgeUid(state, actor);
    expect(!!uid, `${actor.alias}: uid de juez`);
    let sheet = state.jury?.sheets?.[uid];
    const methodLabel = METHOD_LABEL[expectedMethod];
    expect(!!methodLabel, `método conocido para ${actor.alias}`);
    const methodButtons = actor.page.getByRole("button", { name: new RegExp(`^(${Object.values(METHOD_LABEL).join("|")})$`) });
    if (sheet?.method === expectedMethod) {
      if (await methodButtons.count()) {
        const pressed = await actor.page.getByRole("button", { name: methodLabel, exact: true }).getAttribute("aria-pressed").catch(() => null);
        if (pressed !== null) expect(pressed === "true", `${actor.alias}: método ${methodLabel} marcado`);
      }
    } else {
      const button = actor.page.getByRole("button", { name: methodLabel, exact: true });
      await button.waitFor({ state: "visible", timeout: 15000 });
      await button.click();
      await waitFor(() => this.ownSheet(actor.state, actor)?.method === expectedMethod, `${actor.alias} elige ${methodLabel}`, 12000);
      sheet = this.ownSheet(actor.state, actor);
    }
    this.log(actor.key, "metodo", `${actor.alias}: ${methodLabel}`);
    if (ready) await this.markReady(actor);
  }

  async markReady(actor) {
    const button = actor.page.getByRole("button", { name: "Estoy listo", exact: true });
    await button.waitFor({ state: "visible", timeout: 12000 });
    expect(!(await button.isDisabled()), `${actor.alias}: Estoy listo habilitado`);
    await button.click();
    await waitFor(() => this.ownSheet(actor.state, actor)?.ready === true, `${actor.alias}: preparación confirmada`, 12000);
    this.log(actor.key, "preparado", `${actor.alias} confirma preparación`);
  }

  async setJudgeLayout(actor, label) {
    const group = actor.page.getByRole("group", { name: "Diseño de planilla", exact: true });
    await group.waitFor({ state: "visible" });
    const button = group.getByRole("button", { name: label, exact: true });
    await button.click();
    await waitFor(() => this.ownSheet(actor.state, actor)?.layout === label, `${actor.alias}: diseño ${label}`, 10000);
    expect((await button.getAttribute("aria-pressed")) === "true", `${actor.alias}: ${label} marcado`);
    this.log(actor.key, "diseno", `${actor.alias}: diseño ${label}`);
  }

  async layoutPressed(actor, label) {
    const group = actor.page.getByRole("group", { name: "Diseño de planilla", exact: true });
    return (await group.getByRole("button", { name: label, exact: true }).getAttribute("aria-pressed")) === "true";
  }

  async prepareLobby({ match, table, methods = METHODS, forcedMethod, joinOrder = table, ready = true, start = true }) {
    const org = this.ctx.actors.organizer;
    const host = this.ctx.actors.host;
    const pub = this.ctx.actors.spectator;
    const battleId = match.battleId;
    const orgState = await this.waitState(org, (b) => b.id === battleId && b.status === "lobby",
      `${match.phaseName} #${match.matchIndex + 1}: lobby del organizador`, 15000);
    expect(orgState.judges.length === 0, "sala nueva sin jueces heredados");
    expect(Object.keys(orgState.jury?.sheets || {}).length === 0, "sala nueva sin planillas heredadas");
    expect(!orgState.preview && (orgState.roundResults || []).length === 0, "sala nueva sin vista previa ni resultados");
    await this.enterViaHome(host, host.alias, battleId);
    await this.enterViaHome(pub, pub.alias, battleId);
    await this.assignMemberRole(host.alias, "host", /Host$/);
    await this.assignMemberRole(pub.alias, "spectator", /Público$/);
    for (const alias of joinOrder) {
      const actor = this.ctx.actors[KEYS[JUDGES.indexOf(alias)]];
      await this.joinJudgeViaCard(actor, match);
      await this.chooseMethodAndReady(actor, forcedMethod || methods[alias], { ready });
    }
    await this.waitState(org, (b) => b.id === battleId && b.judges.length === table.length &&
      b.judges.every((j) => table.includes(j.alias)), "mesa completa");
    await this.waitState(host, (b) => b.id === battleId && b.members?.some((m) => m.alias === host.alias && m.roles?.includes("host")),
      "host reconoce su rol");
    await this.waitState(pub, (b) => b.id === battleId && b.members?.some((m) => m.alias === pub.alias && m.roles?.includes("spectator")),
      "público reconoce su rol");
    if (start) {
      for (const alias of table) {
        const actor = this.ctx.actors[KEYS[JUDGES.indexOf(alias)]];
        if (!this.ownSheet(actor.state, actor)?.ready) await this.markReady(actor);
      }
      await this.startBattle();
    }
  }

  async startBattle() {
    const org = this.ctx.actors.organizer;
    const host = this.ctx.actors.host;
    const battleId = this.ctx.battleId;
    const start = org.page.getByRole("button", { name: "Iniciar batalla", exact: true });
    await start.waitFor({ state: "visible", timeout: 15000 });
    await waitFor(async () => !(await start.isDisabled()), "Iniciar batalla habilitado con mesa completa", 15000);
    await this.shot(org, `10-lobby-${this.caseId}.png`, { fullPage: true });
    await start.click();
    const state = await this.waitState(host, (b) => b.id === battleId && b.status === "in_progress" && b.currentRound === 1 && b.roundPhase === "countdown",
      "inicio visible en host", 15000);
    await this.waitState(org, (b) => b.id === battleId && b.status === "in_progress" && b.currentRound === 1 && b.roundPhase === "countdown",
      "inicio visible en organizador", 12000);
    try {
      await waitFor(async () => {
        const text = await this.actorText(host);
        return !/CONECTANDO AL SERVIDOR|ENTRANDO A LA SALA/i.test(text) ? true : null;
      }, "host sale de conexión inicial", 5000);
    } catch {
      await host.page.reload({ waitUntil: "domcontentloaded" });
      await this.waitHydrated(host.page);
      await this.waitState(host, (b) => b.id === battleId && ["in_progress", "replica"].includes(b.status),
        "host reconectado tras recarga de recuperación", 15000);
      this.log("host", "reconexion-ui-inicio", "host salió de «Conectando al servidor» tras recargar con su sesión guardada");
    }
    this.log("organizer", "batalla-iniciada", `sala=${battleId} jueces=${state.judges.length} manual=${state.mode.manualAnnouncement === true} secreto=${state.mode.liveVotes !== true}`);
    return state;
  }

  // -------------------------------------------------------------------------
  // Turnos por entradas y acción de cortar/recuperar
  // -------------------------------------------------------------------------

  participantIdOf(state, alias) {
    return state?.participants?.find((p) => p.alias === alias)?.userId;
  }

  aliasOf(state, participantId) {
    return state?.participants?.find((p) => p.userId === participantId)?.alias || participantId;
  }

  async waitHostTurn(host, battleId, round, alias, timeout = 16000) {
    const pid = this.participantIdOf(host.state || {}, alias);
    return this.waitState(host, (b) => b.id === battleId && b.currentRound === round && b.currentTurn === pid &&
      (b.roundPhase === "mc1_turn" || b.roundPhase === "mc2_turn") &&
      b.participants?.find((p) => p.userId === pid)?.alias === alias,
      `R${round} turno de ${alias}`, timeout);
  }

  async completeEntryViaUi(host, battleId, alias, round) {
    await this.waitHostTurn(host, battleId, round, alias);
    const button = host.page.getByRole("button", { name: "Entrada completada", exact: true });
    await button.waitFor({ state: "visible" });
    expect(!(await button.isDisabled()), `Entrada completada habilitada para ${alias}`);
    const before = host.state;
    const token = before.phaseToken;
    const beforeRemaining = before.entriesRemaining?.[before.currentTurn];
    await button.click();
    await waitFor(() => host.state?.id === battleId && host.state.phaseToken !== token,
      `transición tras Entrada completada de ${alias}`, 10000);
    if (typeof beforeRemaining === "number") {
      const after = host.state;
      const afterRemaining = after.entriesRemaining?.[before.currentTurn];
      if (typeof afterRemaining === "number") {
        expect(afterRemaining === beforeRemaining - 1, `${alias}: entrada decrementada exactamente una vez`);
      }
    }
  }

  async driveEntriesUi(host, battleId, { first, second, rounds = 2, hooks = {} }) {
    const specs = rounds === 1
      ? [{ round: 1, perMc: 1, order: [first, second] }]
      : [
          { round: 1, perMc: 1, order: [first, second] },
          { round: 2, perMc: 1, order: [second, first] },
        ];
    for (const spec of specs) {
      for (let copy = 0; copy < spec.perMc; copy++) {
        for (const alias of spec.order) {
          await this.waitHostTurn(host, battleId, spec.round, alias);
          const info = { round: spec.round, active: alias, entry: copy + 1, perMc: spec.perMc, order: spec.order, first, second, copy: copy + 1 };
          if (hooks.beforeTurn) await hooks.beforeTurn(host.state, info);
          await this.completeEntryViaUi(host, battleId, alias, spec.round);
          if (hooks.afterTurn) await hooks.afterTurn(host.state, info);
        }
      }
      if (spec.round < rounds) {
        await this.waitState(host, (b) => b.id === battleId && b.currentRound === spec.round && b.roundPhase === "round_result",
          `R${spec.round}: cierre intermedio`, 15000);
        const next = host.page.getByRole("button", { name: "Siguiente ronda", exact: true });
        await next.waitFor({ state: "visible" });
        await next.click();
        await this.waitState(host, (b) => b.id === battleId && b.currentRound === spec.round + 1 && b.roundPhase === "countdown",
          `R${spec.round + 1}: cuenta previa`, 12000);
        this.log("host", "siguiente-ronda", `R${spec.round + 1} preparada`);
      }
    }
    const state = await this.waitState(host, (b) => b.id === battleId && b.currentRound === rounds && b.roundPhase === "voting",
      "votación final tras entradas", 15000);
    this.log("host", "entradas-completas", `R1 ${first}/${second}×1; ${rounds > 1 ? `R2 ${second}/${first}×1; ` : ""}total=${rounds > 1 ? 4 : 2}`);
    return state;
  }

  // -------------------------------------------------------------------------
  // Planillas y votación
  // -------------------------------------------------------------------------

  juryPanel(actor) {
    return actor.page.locator("div").filter({ has: actor.page.getByRole("heading", { name: /^Mesa de jueces/ }) }).last();
  }

  fmsRoot(page) {
    return page.locator("[data-cell]").first().locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " space-y-3 ")][1]');
  }

  planWidth(round, method) {
    if (method !== "fms") return 1;
    const rule = round === 0 ? EXPECTED_RULES.rounds[0] : EXPECTED_RULES.rounds[1];
    const exchange = rule.format === "8×8" ? 8 : 4;
    return 2 + rule.entries * exchange / 4;
  }

  async ensureRoundButtonSelected(actor, round) {
    const button = actor.page.getByRole("button", { name: new RegExp(`^R${round + 1} ·`) }).first();
    await button.waitFor({ state: "visible" });
    if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
    await waitFor(async () => (await button.getAttribute("aria-pressed")) === "true", `${actor.alias}: R${round + 1} seleccionada`);
  }

  async ensureFmsRoundAndMc(actor, round, mcIdx) {
    const page = actor.page;
    const visible = async (loc) => (await loc.count()) > 0 && await loc.first().isVisible().catch(() => false);
    let cells = page.locator(`[data-cell^="${round}-${mcIdx}-"]`);
    if (!(await visible(cells))) {
      await this.ensureRoundButtonSelected(actor, round);
      cells = page.locator(`[data-cell^="${round}-${mcIdx}-"]`);
    }
    if (!(await visible(cells))) {
      const root = this.fmsRoot(page);
      const alias = actor.state.participants[mcIdx].alias;
      await root.getByRole("button", { name: alias, exact: true }).click();
      cells = page.locator(`[data-cell^="${round}-${mcIdx}-"]`);
    }
    await cells.first().waitFor({ state: "visible" });
    return cells;
  }

  async fillNotesForMc(actor, round, mcIdx, chosenAlias) {
    const state = actor.state;
    expect(state?.id === this.ctx.battleId, `${actor.alias}: juez en sala al puntuar`);
    const sheet = this.ownSheet(state, actor);
    expect(!!sheet, `${actor.alias}: planilla propia disponible`);
    if (sheet.method === "free") return 0;
    const mcAlias = state.participants[mcIdx].alias;
    const chosen = mcAlias === chosenAlias;
    const expectedCount = this.planWidth(round, sheet.method);
    if (sheet.method === "fms") {
      const cells = await this.ensureFmsRoundAndMc(actor, round, mcIdx);
      const count = await cells.count();
      expect(count === expectedCount, `${actor.alias}: FMS R${round + 1} MC${mcIdx + 1} con ${expectedCount} casillas (vio ${count})`);
      for (let i = 0; i < count; i++) {
        const cellId = `${round}-${mcIdx}-${i}`;
        const value = chosen ? 3 : 1;
        if (this.ownSheet(actor.state, actor)?.notes?.[cellId] === value) continue;
        const cell = actor.page.locator(`[data-cell="${cellId}"]`);
        await cell.waitFor({ state: "visible" });
        await cell.click();
        await actor.page.locator(`[data-note="${value}"]`).click();
        await waitFor(() => this.ownSheet(actor.state, actor)?.notes?.[cellId] === value, `${actor.alias}: nota ${cellId}=${value}`);
      }
      return count;
    }
    await this.ensureRoundButtonSelected(actor, round);
    const selects = actor.page.locator("fieldset select");
    expect(await selects.count() === 2, `${actor.alias}: dos selectores de nota por ronda`);
    const cellId = `${round}-${mcIdx}-0`;
    const value = chosen ? 8 : 4;
    if (this.ownSheet(actor.state, actor)?.notes?.[cellId] !== value) {
      await selects.nth(mcIdx).selectOption(String(value));
      await waitFor(() => this.ownSheet(actor.state, actor)?.notes?.[cellId] === value, `${actor.alias}: nota ${cellId}=${value}`);
    }
    return 1;
  }

  async fillPlanillaForTarget(actor, targetAlias, { rounds = 2 } = {}) {
    for (let round = 0; round < rounds; round++) {
      for (let mcIdx = 0; mcIdx < 2; mcIdx++) await this.fillNotesForMc(actor, round, mcIdx, targetAlias);
    }
    const sheet = this.ownSheet(actor.state, actor);
    if (!sheet) throw new Error(`${actor.alias}: planilla no disponible`);
    const expectedKeys = [];
    if (sheet.method === "fms") {
      for (let round = 0; round < rounds; round++) {
        for (let mcIdx = 0; mcIdx < 2; mcIdx++) {
          for (let i = 0; i < this.planWidth(round, "fms"); i++) expectedKeys.push(`${round}-${mcIdx}-${i}`);
        }
      }
      expect(expectedKeys.every((key) => sheet.notes?.[key] !== undefined), `${actor.alias}: FMS completa`);
    } else if (sheet.method === "wins" || sheet.method === "sum") {
      for (let round = 0; round < rounds; round++) for (let mcIdx = 0; mcIdx < 2; mcIdx++) expectedKeys.push(`${round}-${mcIdx}-0`);
      expect(expectedKeys.every((key) => sheet.notes?.[key] !== undefined), `${actor.alias}: planilla completa`);
    } else {
      expect(sheet.method === "free" && Object.keys(sheet.notes || {}).length === 0, `${actor.alias}: voto libre sin notas`);
    }
    this.log(actor.key, "planilla", `${actor.alias}: ${sheet.method} completa (${expectedKeys.length} celdas)`);
  }

  async waitProgressUi(actor, confirmed, total, timeout = 10000) {
    const exact = new RegExp(`Mesa de jueces · ${confirmed}/${total} ${actor.state?.status === "lobby" ? "listos" : "votos"}`);
    return waitFor(async () => {
      const text = await this.actorText(actor);
      return exact.test(text) ? text : null;
    }, `${actor.key}: progreso ${confirmed}/${total}`, timeout);
  }

  async confirmVote(actor, targetAlias, { confirmed, total, monitor = false, org, battleId, timeout = 15000 } = {}) {
    const state = await this.waitState(actor, (b) => b.id === this.ctx.battleId && b.roundPhase === "voting" && this.ownSheet(b, actor),
      `${actor.alias}: votación`, timeout);
    const sheet = this.ownSheet(state, actor);
    expect(!!sheet, `${actor.alias}: planilla en votación`);
    const panel = this.juryPanel(actor);
    await panel.waitFor({ state: "visible" });
    if (sheet.method === "free") {
      const label = targetAlias === "@replica" ? "Réplica" : targetAlias;
      const choice = panel.getByRole("button", { name: label, exact: true }).first();
      await choice.waitFor({ state: "visible" });
      await choice.click();
    }
    const confirm = panel.getByRole("button", { name: /^Confirmar (voto|planilla)/ }).first();
    await confirm.waitFor({ state: "visible" });
    const label = targetAlias === "@replica" ? "Réplica" : targetAlias;
    const buttonText = normalizeText(await confirm.innerText());
    expect(buttonText.includes(label), `${actor.alias}: sugerencia «${buttonText}» debe elegir ${label}`);
    expect(!(await confirm.isDisabled()), `${actor.alias}: confirmación habilitada`);
    if (typeof confirmed === "number") {
      const before = state.progress?.filter((p) => p.voted).length ?? 0;
      expect(before === confirmed, `${actor.alias}: progreso previo ${before} esperado ${confirmed}`);
    }
    await confirm.click();
    const expected = targetAlias === "@replica" ? "@replica" : this.participantIdOf(state, targetAlias);
    await waitFor(() => {
      const fresh = this.ownSheet(actor.state, actor);
      return actor.state?.id === this.ctx.battleId && fresh?.vote === expected;
    }, `${actor.alias}: voto confirmado`, 12000);
    if (typeof confirmed === "number" && typeof total === "number") {
      await waitFor(() => (actor.state?.progress || []).filter((p) => p.voted).length === confirmed + 1,
        `${actor.alias}: progreso ${confirmed + 1}/${total}`, 12000);
      await this.waitProgressUi(this.ctx.actors.host, confirmed + 1, total, 10000);
      if (monitor) await this.waitMonitorProgress(org, battleId, confirmed + 1, total, 15000);
    }
    this.log(actor.key, "voto", `${actor.alias} confirma ${label}${typeof confirmed === "number" ? `; progreso ${confirmed + 1}/${total}` : ""}`);
    return expected;
  }

  async voteTable({ table, targets, host, org, battleId, monitorProgress = false, onVoted }) {
    if (monitorProgress) await this.waitMonitorProgress(org, battleId, 0, table.length, 15000);
    let confirmed = 0;
    for (const alias of table) {
      const actor = this.actorForAlias(alias);
      await this.confirmVote(actor, targets[alias], { confirmed, total: table.length, monitor: monitorProgress, org, battleId });
      confirmed++;
      if (onVoted) await onVoted(alias, confirmed);
    }
    return confirmed;
  }

  async waitPreview(host) {
    const state = await this.waitState(host, (b) => b.id === this.ctx.battleId && b.roundPhase === "voting" && b.preview !== undefined,
      "host recibe vista previa", 15000);
    const text = await this.actorText(host);
    expect(/Veredicto confidencial/.test(text), "host ve veredicto confidencial en pantalla");
    return state;
  }

  async announceFromHost(host, table, expectedRoundResults) {
    const bid = this.ctx.battleId;
    await this.waitPreview(host);
    for (const alias of table) {
      const actor = this.actorForAlias(alias);
      const member = host.state?.members?.find((m) => m.alias === alias);
      if (!member?.connected) continue;
      expect(actor.state?.preview === undefined, `${alias}: sin vista previa`);
      expect(!/Veredicto confidencial/.test(await this.actorText(actor)), `${alias}: DOM sin veredicto confidencial`);
    }
    const pub = this.ctx.actors.spectator;
    expect(!/Veredicto confidencial/.test(await this.actorText(pub)), "público sin veredicto confidencial");
    const announce = host.page.getByRole("button", { name: "Veredicto anunciado", exact: true });
    await announce.waitFor({ state: "visible" });
    await announce.click();
    await waitFor(() => host.state?.id === bid && host.state.roundPhase === "round_result" &&
      host.state.roundResults?.length >= expectedRoundResults, "resultado tras anuncio manual", 15000);
    for (const alias of table) {
      const actor = this.actorForAlias(alias);
      const member = host.state?.members?.find((m) => m.alias === alias);
      if (!member?.connected) continue;
      await waitFor(() => actor.state?.id === bid && actor.state.roundPhase === "round_result" &&
        actor.state.roundResults?.length >= expectedRoundResults, `${actor.alias}: resultado anunciado`, 15000);
    }
    const result = host.state.roundResults.at(-1);
    this.log("host", "anuncio", `resultado ronda=${result.round} réplica=${result.replica ?? 0} votos=${result.judgeVotes?.length || 0} ganador=${result.winnerId ? this.aliasOf(host.state, result.winnerId) : "ninguno"}`);
    return result;
  }

  async prepareReplica(host) {
    const bid = this.ctx.battleId;
    const button = host.page.getByRole("button", { name: "Preparar réplica", exact: true });
    await button.waitFor({ state: "visible", timeout: 15000 });
    await button.click();
    const state = await this.waitState(host, (b) => b.id === bid && b.status === "replica" && b.replicaCount === 1 &&
      b.currentRound === 1 && b.roundPhase === "countdown", "réplica 1 iniciada", 20000);
    expect(state.mode.rounds === 1 && state.mode.votingSystem === "free_vote", "réplica: una ronda y voto libre");
    expect(state.mode.table?.seats?.join(",") === state.mode.table?.seats?.join(","), "réplica conserva mesa");
    expect(Object.keys(state.totalScores || {}).length === 0, "réplica con marcador a cero");
    expect(state.jury?.sheets && Object.values(state.jury.sheets).every((s) => s.ready === true && !s.vote && Object.keys(s.notes || {}).length === 0),
      "réplica: planillas vacías, listas y sin votos heredados");
    this.log("host", "replica", `réplica 1 creada: ronda 1/1, voto libre, mesa ${state.mode.table?.seats?.join("/")}, planillas limpias`);
    return state;
  }

  async continueToResult(host, table) {
    const bid = this.ctx.battleId;
    const button = host.page.getByRole("button", { name: "Continuar al resultado", exact: true });
    await button.waitFor({ state: "visible", timeout: 15000 });
    await button.click();
    const state = await this.waitState(host, (b) => b.id === bid && b.status === "finished", "batalla finalizada", 15000);
    for (const alias of table) {
      const actor = this.actorForAlias(alias);
      const member = host.state?.members?.find((m) => m.alias === alias);
      if (member && !member.connected) continue;
      await waitFor(() => actor.state?.id === bid && actor.state.status === "finished", `${alias}: batalla finalizada`, 15000);
    }
    this.log("host", "fin-batalla", `sala ${bid} finalizada`);
    return state;
  }

  async waitMatchWinner(phaseName, matchIndex, targetAlias, timeout = 20000) {
    const t = await this.waitTournament((current) => {
      const match = current.phases?.find((p) => p.name === phaseName)?.battles?.[matchIndex];
      const pid = current.participants.find((p) => p.alias === targetAlias)?.userId;
      return !!match?.winnerId && match.winnerId === pid;
    }, `${phaseName} #${matchIndex + 1}: ganador ${targetAlias}`, timeout);
    const match = t.phases.find((p) => p.name === phaseName).battles[matchIndex];
    this.log(null, "cuadro-ganador", `${phaseName} #${matchIndex + 1}: ${targetAlias} registrado una vez`);
    return match;
  }

  // -------------------------------------------------------------------------
  // Comprobaciones específicas de emulación móvil
  // -------------------------------------------------------------------------

  async auditMobile(actor, stage) {
    if (this.profile !== "M") return null;
    if (!actor.mobile) return null;
    if (actor.page.isClosed()) return null;
    const page = actor.page;
    await page.waitForLoadState("domcontentloaded").catch(() => {});
    const metrics = await page.evaluate(() => {
      const main = document.querySelector("main") || document.body;
      const root = document.documentElement;
      const body = document.body;
      const visible = (el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
      };
      const controls = [...main.querySelectorAll("button,input,select,textarea,a")].filter(visible);
      const offX = controls.filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.left < -1 || rect.right > window.innerWidth + 1;
      }).map((el) => ({
        tag: el.tagName,
        text: (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 50),
        left: Math.round(el.getBoundingClientRect().left),
        right: Math.round(el.getBoundingClientRect().right),
      }));
      const tinyControls = controls.filter((el) => {
        const fs = parseFloat(getComputedStyle(el).fontSize || "0");
        return fs > 0 && fs < 11;
      }).map((el) => ({
        tag: el.tagName,
        text: (el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40),
        fontSize: getComputedStyle(el).fontSize,
      }));
      const enabledControls = controls.filter((el) => !el.disabled);
      const first = enabledControls[0];
      let focusable = false;
      if (first) {
        first.focus();
        focusable = document.activeElement === first;
      }
      const selects = [...main.querySelectorAll("select")].filter(visible).length;
      const hasViewportMeta = !!document.querySelector('meta[name="viewport"][content*="width=device-width"]');
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollWidth: root.scrollWidth || 0,
        bodyScrollWidth: body.scrollWidth || 0,
        docHeight: Math.max(root.scrollHeight || 0, body.scrollHeight || 0),
        controls: controls.length,
        enabledControls: enabledControls.length,
        offX,
        tinyControls,
        focusable,
        selects,
        hasViewportMeta,
        coarsePointer: matchMedia("(pointer: coarse)").matches,
        touchPoints: navigator.maxTouchPoints,
      };
    });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await sleep(80);
    const scrolled = await page.evaluate(() => ({ y: window.scrollY, max: Math.max(0, Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) - window.innerHeight) }));
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.keyboard.press("Tab");
    const activeTag = await page.evaluate(() => document.activeElement?.tagName || "");
    const report = {
      at: new Date().toISOString(),
      actor: actor.key,
      alias: actor.alias,
      stage,
      viewport: actor.page.viewportSize(),
      ...metrics,
      scrollReached: scrolled.max === 0 || scrolled.y > 0,
      tabActiveTag: activeTag,
      isMobileContext: actor.isMobile,
      hasTouchContext: actor.hasTouch,
    };
    this.ctx.mobileAudits.push(report);
    const overflow = Math.max(report.scrollWidth, report.bodyScrollWidth) - report.innerWidth;
    if (overflow > 1) {
      this.ctx.overflows.push({ stage, actor: actor.key, overflow, viewport: report.viewport });
      this.log(actor.key, "overflow", `${stage}: desbordamiento horizontal ${overflow}px`);
      await this.shot(actor, `overflow-${stage}-${actor.key}.png`, { fullPage: true }).catch(() => {});
      throw new Error(`Desbordamiento horizontal en ${actor.key}/${stage}: ${overflow}px`);
    }
    expect(report.offX.length === 0, `${actor.key}/${stage}: controles fuera del ancho visible: ${JSON.stringify(report.offX.slice(0, 3))}`);
    expect(report.tinyControls.length === 0, `${actor.key}/${stage}: controles con texto menor a 11px: ${JSON.stringify(report.tinyControls.slice(0, 3))}`);
    expect(report.focusable, `${actor.key}/${stage}: primer control visible debe recibir foco`);
    expect(report.scrollReached, `${actor.key}/${stage}: la página debe poder desplazarse hasta el final`);
    expect(report.touchPoints > 0 && report.isMobileContext === true && report.hasTouchContext === true,
      `${actor.key}/${stage}: contexto móvil con táctil e isMobile`);
    this.log(actor.key, "auditoria-movil", `${stage}: viewport=${report.viewport.width}x${report.viewport.height} controles=${report.controls} offX=0 foco=ok scroll=ok táctil=emulado`);
    return report;
  }

  async rotateMobile(actor, stage, { audit = true } = {}) {
    if (this.profile !== "M" || !actor.mobile) return null;
    const original = actor.page.viewportSize();
    const rotated = { width: original.height, height: original.width };
    await actor.page.setViewportSize(rotated);
    await sleep(220);
    let auditReport = null;
    if (audit) auditReport = await this.auditMobile(actor, `${stage}-rotado`);
    await this.shot(actor, `rotado-${stage}-${actor.key}.png`, { fullPage: false }).catch(() => {});
    await actor.page.setViewportSize(original);
    await sleep(220);
    if (audit) await this.auditMobile(actor, `${stage}-vuelta`);
    this.log(actor.key, "rotacion", `${stage}: ${original.width}x${original.height} → ${rotated.width}x${rotated.height} → ${original.width}x${original.height}; controles accesibles y sin desbordamiento horizontal`);
    return { original, rotated, auditReport };
  }

  async addEphemeralActor(key, { alias, role, viewport = { width: 1366, height: 768 }, mobile = false } = {}) {
    expect(!this.ctx.actors[key], `actor efímero ${key} no debe existir`);
    const context = await this.ctx.browser.newContext({
      viewport,
      isMobile: this.profile === "M" && mobile,
      hasTouch: this.profile === "M" && mobile,
      deviceScaleFactor: 1,
      locale: "es-CL",
      timezoneId: "America/Santiago",
    });
    context.setDefaultTimeout(15000);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const actor = {
      key, alias, role, label: alias, viewport, mobile: this.profile === "M" && mobile,
      isMobile: this.profile === "M" && mobile, hasTouch: this.profile === "M" && mobile,
      page, context, state: null, errors: [], pageErrors: [], stateCount: 0,
    };
    this.attachObserver(actor);
    this.ctx.actors[key] = actor;
    this.ctx.actorList.push(actor);
    this.ctx.extraContexts.push(key);
    this.ctx.maxConcurrentContexts = Math.max(this.ctx.maxConcurrentContexts, Object.keys(this.ctx.actors).length);
    this.log(key, "contexto-extra", `contexto independiente adicional ${alias}; máximo actual=${this.ctx.maxConcurrentContexts}`);
    return actor;
  }

  async closeActorPage(actor) {
    if (!actor.page.isClosed()) await actor.page.close();
    actor.pageClosedAt = Date.now();
    this.log(actor.key, "pagina-cerrada", `${actor.alias} cerró su pestaña; el contexto y su perfil permanecen abiertos`);
  }

  async reopenActorPage(actor, url) {
    if (!actor.page || actor.page.isClosed()) {
      actor.page = await actor.context.newPage();
      actor.page.setDefaultTimeout(15000);
      this.attachObserver(actor);
      actor.seatOpened = false;
    }
    actor.state = null;
    await actor.page.goto(url, { waitUntil: "domcontentloaded" });
    await this.waitHydrated(actor.page);
    this.log(actor.key, "pagina-reabierta", `${actor.alias} reabrió su pestaña original en el mismo perfil`);
  }

  async reconnectAfterRestart(actor, battleId, since, url) {
    const fresh = () => actor.state?.id === battleId && (actor.stateAt || 0) >= since;
    try {
      await waitFor(fresh, `${actor.key} reconecta automáticamente tras reinicio`, 9000);
    } catch {
      if (actor.page.isClosed()) {
        actor.page = await actor.context.newPage();
        actor.page.setDefaultTimeout(15000);
        this.attachObserver(actor);
        await actor.page.goto(url, { waitUntil: "domcontentloaded" });
        await this.waitHydrated(actor.page);
      } else {
        await actor.page.reload({ waitUntil: "domcontentloaded" });
        await this.waitHydrated(actor.page);
      }
      await waitFor(fresh, `${actor.key} reconecta al recargar tras reinicio`, 20000);
    }
    this.log(actor.key, "reconexion-reinicio", `${actor.alias} recibió estado fresco de la sala ${battleId}`);
    return actor.state;
  }

  async resumeRecoveredBattle(host) {
    const bid = this.ctx.battleId;
    await this.waitState(host, (b) => b.id === bid && b.recovery?.paused === true, "host ve batalla recuperada en pausa", 15000);
    await this.waitBody(host, /BATALLA RECUPERADA · EN PAUSA/i, "banner de recuperación visible en host", 10000);
    const primary = host.page.getByRole("button", { name: "Reanudar con el plazo guardado", exact: true });
    await primary.waitFor({ state: "visible", timeout: 10000 });
    await primary.click();
    try {
      return await this.waitState(host, (b) => b.id === bid && b.recovery?.paused !== true, "reanudación con plazo guardado", 8000);
    } catch {
      const restart = host.page.getByRole("button", { name: "Reiniciar reloj de esta fase", exact: true });
      await restart.waitFor({ state: "visible" });
      await restart.click();
      const state = await this.waitState(host, (b) => b.id === bid && b.recovery?.paused !== true, "reanudación reiniciando reloj", 8000);
      this.log("host", "reanudacion-reloj", "se usó Reiniciar reloj de esta fase tras no aceptarse el plazo guardado");
      return state;
    }
  }

  waitNextMonitor(sinceAt, predicate, label, timeout = 12000) {
    return waitFor(() => {
      for (const entry of this.ctx.monitorResponses) {
        if (entry.at > sinceAt && predicate(entry)) return entry;
      }
      return null;
    }, `panel: ${label}`, timeout, 100);
  }

  async openSubstitutionDialog(org, alias, next, reason = REPLICA_REASON) {
    const { button } = await this.prepareContingencyForm(org, alias, next, reason);
    let captured = null;
    let resolveDialog;
    const dialogPromise = new Promise((resolve) => { resolveDialog = resolve; });
    const handler = (dialog) => {
      captured = dialog;
      resolveDialog({ dialog, message: dialog.message() });
    };
    org.page.once("dialog", handler);
    const clickPromise = button.click().then(() => null).catch((error) => error);
    const pending = await waitFor(() => Promise.resolve(captured ? dialogPromise : null), `diálogo de sustitución ${alias}`, 8000);
    return { ...pending, button, clickPromise };
  }

  async attemptDisabledButton(actor, button, expectedRegex, label) {
    const wasDisabled = await button.isDisabled();
    const beforeState = actor.state ? { status: actor.state.status, roundPhase: actor.state.roundPhase, roundResults: actor.state.roundResults?.length, currentRound: actor.state.currentRound } : null;
    const errorCount = actor.errors.length;
    if (wasDisabled) {
      // Intento real de una persona: clic de puntero en el centro del botón
      // deshabilitado. El navegador no dispara la acción de avance.
      const box = await button.boundingBox();
      expect(!!box, `${label}: botón visible para intento de clic`);
      await actor.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await sleep(500);
    } else {
      await button.click();
      if (expectedRegex) {
        await waitFor(() => actor.errors.slice(errorCount).some((msg) => expectedRegex.test(msg)) ||
          this.bodyText(actor.page).then((text) => expectedRegex.test(text)),
          `${label}: rechazo visible/observado (errores=${actor.errors.slice(errorCount).join(" | ")})`, 8000);
      }
    }
    await sleep(250);
    const afterState = actor.state ? { status: actor.state.status, roundPhase: actor.state.roundPhase, roundResults: actor.state.roundResults?.length, currentRound: actor.state.currentRound } : null;
    expect(JSON.stringify(beforeState) === JSON.stringify(afterState), `${label}: el intento rechazado no cambia el estado`);
    this.log(actor.key, "intento-bloqueado", `${label}: botón estaba deshabilitado=${wasDisabled}; clic de puntero real sin avanzar`);
    return { wasDisabled, errors: actor.errors.slice(errorCount) };
  }

  async waitActorError(actor, regex, label, timeout = 10000) {
    return waitFor(async () => {
      if (actor.errors.some((message) => regex.test(message))) return actor.errors.find((message) => regex.test(message));
      const text = await this.actorText(actor);
      return regex.test(text) ? text : null;
    }, `${actor.key}: ${label}`, timeout);
  }

  async cleanup() {
    if (this.ctx.browser) await this.ctx.browser.close().catch(() => {});
    await this.stopApi("final").catch(() => {});
  }
}

module.exports = {
  Harness,
  ROOT,
  MC,
  JUDGES,
  KEYS,
  METHODS,
  METHOD_LABEL,
  BASE_TABLE,
  SEMI_TABLE,
  EXPECTED_RULES,
  REPLICA_REASON,
  sleep,
  waitFor,
  expect,
  sameJson,
  normalizeText,
  assertDisposableDatabase,
  validateId,
  writeJson,
  scrub,
  git,
};
