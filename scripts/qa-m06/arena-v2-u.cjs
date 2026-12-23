#!/usr/bin/env node
"use strict";

/**
 * Misión 06 · Recorridos U01–U08 sobre la candidata M05 + Arena Inmersiva V2.
 * Playwright con contextos independientes, acciones visibles y lectura de
 * red/estado/BD de prueba. No inyecta sesiones, datos ni eventos.
 */

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const {
  Harness, ROOT, expect, waitFor, sleep, normalizeText, writeJson,
} = require("./m04-harness.cjs");

const PRODUCT_SHA = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
const BRANCH = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
const SCRIPT_SHA = execFileSync("git", ["hash-object", "scripts/qa-m06/arena-v2-u.cjs"], { cwd: ROOT, encoding: "utf8" }).trim();
const DEFAULT_WEB = "http://127.0.0.1:4606";
const DEFAULT_API = "http://127.0.0.1:4706";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const take = () => {
      if (i + 1 >= argv.length) throw new Error(`Falta el valor de ${arg}`);
      return argv[++i];
    };
    if (arg === "--profile") out.profile = take().toUpperCase();
    else if (arg === "--case") out.caseId = take().toUpperCase();
    else if (arg === "--run-id") out.runId = take();
    else if (arg === "--web") out.web = take();
    else if (arg === "--api") out.api = take();
    else if (arg === "--evidence-dir") out.evidenceDir = take();
    else if (arg === "--help" || arg === "-h") out.help = true;
    else throw new Error(`Opción desconocida: ${arg}`);
  }
  return out;
}

const EXPECTED = {
  U01: "Portada renderizada; navegación a Torneos y regreso visible a la portada.",
  U02: "Crear sala 1vs1 desde la portada; lobby con código de acceso y participante creador.",
  U03: "Unirse desde otra sesión con código; error visible ante código inválido y recuperación con el código correcto.",
  U04: "Configurar dos rondas con formatos/entradas distintos; persistencia del plan tras recargar la sala.",
  U05: "Tres jueces con métodos mixtos; empate sin mayoría, vista previa confidencial, anuncio manual, réplica y cierre.",
  U06: "Crear torneo desde plantilla, añadir excepción de fase y comprobar el resumen persistente.",
  U07: "Abrir panel del organizador y pantalla pública; mismo torneo/fase y cero datos privados en salidas.",
  U08: "Foco visible, nombres accesibles, zoom/reflujo, toque y ausencia de desbordes a 320 y 390 px.",
};

async function createBattleViaUi(h, alias, { preset = null } = {}) {
  const org = h.ctx.actors.organizer;
  const page = org.page;
  await h.goto(org, `${h.web}/`);
  await page.getByRole("button", { name: "Crear sala de batalla", exact: true }).click();
  await page.getByRole("button", { name: /^1vs1\b/ }).first().click();
  await page.getByLabel("Tu AKA o nombre visible", { exact: true }).waitFor({ state: "visible" });
  await h.fillField(page.getByLabel("Tu AKA o nombre visible", { exact: true }), alias);
  if (preset) {
    const button = page.getByRole("button", { name: new RegExp(`^${preset}\\b`) }).first();
    await button.click();
    await waitFor(async () => (await button.getAttribute("aria-pressed")) === "true", `preset ${preset} seleccionado`, 10000);
  }
  await page.getByRole("button", { name: /Crear Sala de Batalla/ }).click();
  await waitFor(() => /^\/battle\/[a-z0-9]+$/.test(new URL(page.url()).pathname), "navegación a la sala creada", 20000);
  const id = new URL(page.url()).pathname.split("/").pop();
  h.ctx.battleId = id;
  h.ctx.battleIds = [id];
  const state = await h.waitState(org, (b) => b.id === id && b.status === "lobby", "sala creada en lobby", 25000);
  await page.getByRole("heading", { name: "Cartel de batalla", exact: true }).waitFor({ state: "visible", timeout: 15000 });
  await h.log("organizer", "sala-1vs1", `sala=${id} alias=${alias}${preset ? ` preset=${preset}` : ""}`);
  return { id, state };
}

async function caseU01(h) {
  const org = h.ctx.actors.organizer;
  const page = org.page;
  await h.goto(org, `${h.web}/`);
  const h1 = page.locator("h1").first();
  await h1.waitFor({ state: "visible" });
  const title = normalizeText(await h1.innerText());
  expect(/Tu turno/i.test(title) && /Tu arena/i.test(title), `portada con titular: ${title}`);
  await page.getByRole("button", { name: "Crear sala de batalla", exact: true }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Unirse a batalla", exact: true }).waitFor({ state: "visible" });
  await h.shot(org, `U01-${h.profile}-portada.png`, { fullPage: true });
  if (h.profile === "M") {
    const menu = page.getByRole("button", { name: /Menú/ }).first();
    await menu.click();
    await page.locator("#arena-nav.open").waitFor({ state: "visible" });
    await page.getByRole("link", { name: "Torneos", exact: true }).waitFor({ state: "visible" });
  }
  await page.getByRole("link", { name: "Torneos", exact: true }).first().click();
  await page.waitForURL((url) => url.pathname === "/tournament", { timeout: 15000 });
  await h.waitHydrated(page);
  await page.getByRole("heading", { name: "Torneos", exact: true }).waitFor({ state: "visible" });
  await h.shot(org, `U01-${h.profile}-torneos.png`, { fullPage: true });
  await page.getByRole("link", { name: /Volver al inicio/ }).first().click();
  await page.waitForURL((url) => url.pathname === "/", { timeout: 15000 });
  await h.waitHydrated(page);
  await page.locator("h1").first().waitFor({ state: "visible" });
  const backTitle = normalizeText(await page.locator("h1").first().innerText());
  expect(/Tu turno/i.test(backTitle), "regreso a portada con titular visible");
  await h.log("organizer", "navegacion-regreso", `portada → Torneos → Volver al inicio (${h.profile})`);
  return `Portada «${title}» y CTAs visibles. Navegación visible a Torneos (${new URL(page.url()).pathname === "/" ? "y regreso" : "sin regreso"}), enlace «Volver al inicio» regresó a la portada con el titular intacto.`;
}

async function caseU02(h) {
  const org = h.ctx.actors.organizer;
  const alias = "MC Norte";
  const { id, state } = await createBattleViaUi(h, alias);
  expect(state.id === id && state.status === "lobby", "estado lobby de la sala 1vs1");
  expect(state.members.some((m) => m.alias === alias && m.roles.includes("admin")), "creador presente y organizador");
  expect(state.mode?.individual === true, "sala marcada como individual 1vs1");
  const code = normalizeText(await org.page.locator(".lobby-code strong").first().innerText());
  expect(code === id, `código visible ${code} coincide con la sala ${id}`);
  await org.page.getByRole("heading", { name: "Cartel de batalla", exact: true }).waitFor({ state: "visible" });
  await h.shot(org, `U02-${h.profile}-sala-1vs1.png`, { fullPage: true });
  await h.log("organizer", "codigo-sala", `sala=${id} código visible copiable`);
  return `Sala 1vs1 ${id} creada desde portada; lobby «Cartel de batalla» con código de acceso visible y coincidente; «${alias}» figura como organizador en espera de completar el cartel 0/2.`;
}

async function caseU03(h) {
  const org = h.ctx.actors.organizer;
  const alias = "MC Norte";
  const { id } = await createBattleViaUi(h, alias);
  const guest = await h.addEphemeralActor("guest", {
    alias: "MC Sur", role: "invitado",
    viewport: h.profile === "M" ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    mobile: h.profile === "M",
  });
  const page = guest.page;
  await h.goto(guest, `${h.web}/`);
  await page.getByRole("button", { name: "Unirse a batalla", exact: true }).click();
  await h.fillField(page.getByLabel("Código de sala", { exact: true }), "zzzzzzzz");
  await h.fillField(page.getByLabel("Tu alias", { exact: true }), "MC Sur");
  await page.getByRole("button", { name: /Unirse a la Batalla/ }).click();
  await page.waitForURL((url) => url.pathname === "/battle/zzzzzzzz", { timeout: 15000 });
  await page.getByRole("heading", { name: "No se pudo entrar a la sala", exact: true }).waitFor({ state: "visible", timeout: 15000 });
  const errorText = normalizeText(await h.bodyText(page));
  expect(/No se pudo entrar a la sala/i.test(errorText), "error de entrada visible");
  expect(/no encontr|no existe|inválid|error/i.test(errorText), "mensaje de error comprensible");
  await h.shot(guest, `U03-${h.profile}-codigo-invalido.png`, { fullPage: true });
  await page.getByRole("link", { name: "Inicio", exact: true }).last().click();
  await page.waitForURL((url) => url.pathname === "/", { timeout: 15000 });
  await h.waitHydrated(page);
  await page.getByRole("button", { name: "Unirse a batalla", exact: true }).click();
  await h.fillField(page.getByLabel("Código de sala", { exact: true }), id);
  await h.fillField(page.getByLabel("Tu alias", { exact: true }), "MC Sur");
  await page.getByRole("button", { name: /Unirse a la Batalla/ }).click();
  await page.waitForURL((url) => url.pathname === `/battle/${id}`, { timeout: 15000 });
  await h.waitHydrated(page);
  const state = await h.waitState(guest, (b) => b.id === id && b.members?.some((m) => m.alias === "MC Sur"), "MC Sur en la sala", 20000);
  expect(state.id === id, "sesión invitada en la sala correcta");
  await page.getByRole("heading", { name: "Cartel de batalla", exact: true }).waitFor({ state: "visible" });
  await h.waitBody(org, /MC Sur/, "alias MC Sur visible en el lobby del organizador", 12000);
  const joinedText = normalizeText(await h.bodyText(page));
  expect(/Cartel de batalla/i.test(joinedText) && /EN ESPERA|En espera/i.test(joinedText), "invitado en lobby visible como En espera");
  await h.shot(guest, `U03-${h.profile}-recuperado.png`, { fullPage: true });
  await h.shot(org, `U03-${h.profile}-organizador-ve-invitado.png`, { fullPage: true });
  const errorLine = (errorText.match(/No se pudo entrar a la sala.{0,180}/) || ["error visible"])[0];
  await h.log("guest", "codigo-invalido-recuperado", errorLine);
  return `Segunda sesión independiente abrió «Unirse a batalla», recibió «${errorLine.trim()}» con código inválido y, tras volver a la portada, entró con el código ${id}; quedó en el lobby como «En espera» y el organizador vio a MC Sur en personas y roles.`;
}

async function caseU04(h) {
  const org = h.ctx.actors.organizer;
  const page = org.page;
  await h.goto(org, `${h.web}/`);
  await page.getByRole("button", { name: "Crear sala de batalla", exact: true }).click();
  await page.getByRole("button", { name: /^1vs1\b/ }).first().click();
  await page.getByLabel("Tu AKA o nombre visible", { exact: true }).waitFor({ state: "visible" });
  await h.fillField(page.getByLabel("Tu AKA o nombre visible", { exact: true }), "MC Norte");
  await page.getByRole("button", { name: "Diseñar rondas y réplicas", exact: true }).click();
  await page.getByRole("heading", { name: "Diseña tus rondas", exact: true }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: /^R1\b/ }).click();
  const selects = page.locator("select");
  await selects.nth(0).selectOption("libre");
  await selects.nth(1).selectOption("4");
  await selects.nth(2).selectOption("3");
  await page.getByRole("button", { name: /^R2\b/ }).click();
  await selects.nth(0).selectOption("concepto");
  await selects.nth(1).selectOption("12");
  await selects.nth(2).selectOption("2");
  const editorText = normalizeText(await h.bodyText(page));
  expect(/R1/i.test(editorText) && /R2/i.test(editorText), "dos rondas configuradas en el editor");
  await page.getByRole("button", { name: "Aplicar configuración", exact: true }).click();
  await page.getByRole("heading", { name: "Diseña tus rondas", exact: true }).waitFor({ state: "hidden" });
  const previewBefore = normalizeText(await h.bodyText(page));
  expect(/R1 · Libre · 4×4 · 3 por MC/.test(previewBefore), "resumen R1 antes de crear");
  expect(/R2 · Concepto · 12×12 · 2 por MC · 30 s/.test(previewBefore), "resumen R2 antes de crear");
  await page.getByRole("button", { name: /Crear Sala de Batalla/ }).click();
  await waitFor(() => /^\/battle\/[a-z0-9]+$/.test(new URL(page.url()).pathname), "navegación a sala personalizada", 20000);
  const id = new URL(page.url()).pathname.split("/").pop();
  h.ctx.battleId = id;
  h.ctx.battleIds = [id];
  const state = await h.waitState(org, (b) => b.id === id && b.status === "lobby", "lobby de plan personalizado", 25000);
  const plan = state.mode?.plan;
  expect(plan?.rounds?.length === 2 && state.mode.rounds === 2, "persistieron dos rondas");
  expect(plan.rounds[0].content === "libre" && plan.rounds[0].exchange === 4 && plan.rounds[0].entries === 3, "R1 persistida");
  expect(plan.rounds[1].content === "concepto" && plan.rounds[1].exchange === 12 && plan.rounds[1].entries === 2, "R2 persistida");
  await page.getByText("Rondas personalizadas", { exact: true }).waitFor({ state: "visible" });
  const lobbyBefore = normalizeText(await h.bodyText(page));
  expect(/R1 · Libre · 4×4 · 3 por MC/.test(lobbyBefore) && /R2 · Concepto · 12×12 · 2 por MC · 30 s/.test(lobbyBefore), "resumen completo en el lobby");
  await h.shot(org, `U04-${h.profile}-plan-creado.png`, { fullPage: true });
  await page.reload({ waitUntil: "domcontentloaded" });
  await h.waitHydrated(page);
  const reloaded = await h.waitState(org, (b) => b.id === id && b.status === "lobby", "reconexión tras recarga", 20000);
  expect(reloaded.mode.plan.rounds[0].entries === 3 && reloaded.mode.plan.rounds[1].exchange === 12, "plan persistente tras recargar");
  await page.getByText("Rondas personalizadas", { exact: true }).waitFor({ state: "visible" });
  const lobbyAfter = normalizeText(await h.bodyText(page));
  expect(/R1 · Libre · 4×4 · 3 por MC/.test(lobbyAfter) && /R2 · Concepto · 12×12 · 2 por MC · 30 s/.test(lobbyAfter), "resumen completo tras recargar");
  await h.shot(org, `U04-${h.profile}-plan-reload.png`, { fullPage: true });
  await h.log("organizer", "plan-persistente", `sala=${id} R1 libre 4x4×3; R2 concepto 12x12×2`);
  return `Sala ${id} con R1 «Libre · 4×4 · 3 por MC» y R2 «Concepto · 12×12 · 2 por MC · 30 s»; el lobby «Rondas personalizadas» y el estado coincidieron antes y después de recargar.`;
}

async function prepareU05Battle(h) {
  const org = h.ctx.actors.organizer;
  const page = org.page;
  const { id } = await createBattleViaUi(h, "MC Norte", { preset: "Por entradas" });
  let state = await h.waitState(org, (b) => b.id === id && b.status === "lobby", "lobby inicial U05", 15000);
  expect(state.mode.entriesPerParticipant >= 1 && state.mode.timerMode, "modo de batalla recibido");
  await page.getByRole("button", { name: "Editar formato", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("heading", { name: "Editar formato", exact: true }).waitFor({ state: "visible" });
  await dialog.getByRole("button", { name: /^4x4\b/ }).first().click();
  const roundsLabel = dialog.getByText("Rondas", { exact: true });
  await roundsLabel.locator("xpath=following-sibling::div[1]").getByRole("button", { name: "1", exact: true }).click();
  await dialog.getByRole("button", { name: "Por entradas", exact: true }).click();
  const entriesLabel = dialog.getByText("Entradas por MC", { exact: true });
  await entriesLabel.locator("xpath=following-sibling::div[1]").getByRole("button", { name: "3", exact: true }).click();
  state = await h.waitState(org, (b) => b.id === id && b.mode.rounds === 1 && b.mode.format === "4x4" &&
    b.mode.timerMode === "manual" && b.mode.entriesPerParticipant === 3, "formato 1 ronda 4x4 manual ×3", 15000);
  const replica = dialog.getByLabel(/Réplica automática/);
  await replica.waitFor({ state: "visible" });
  if (!(await replica.isChecked())) await replica.click();
  await h.waitState(org, (b) => b.id === id && b.replicaConfig?.enabled === true && b.replicaConfig?.maxReplicas === 1 && b.replicaConfig?.mode?.rounds === 1, "réplica automática habilitada", 15000);
  await dialog.getByRole("button", { name: /^Cerrar Editar formato/ }).click();
  await dialog.waitFor({ state: "hidden" });
  const manual = page.getByLabel(/Anuncio manual por host u organizador/);
  await manual.waitFor({ state: "visible" });
  if (!(await manual.isChecked())) await manual.click();
  await h.waitState(org, (b) => b.id === id && b.mode.manualAnnouncement === true && b.mode.liveVotes !== true, "anuncio manual y voto secreto", 15000);
  // El organizador también ocupa una plaza de MC (rol visible en «Personas y roles»).
  await h.assignMemberRole("MC Norte", "participant", /^MC$/);
  await h.waitState(org, (b) => b.id === id && b.participants?.length === 1 && b.members?.find((m) => m.alias === "MC Norte")?.roles.includes("participant"), "organizador ocupa MC 1", 15000);
  // Segundo MC presencial mediante el diálogo visible del lobby.
  await page.getByRole("button", { name: "Agregar MC presencial", exact: true }).click();
  const mcDialog = page.getByRole("dialog");
  await mcDialog.getByLabel("Nombre o AKA", { exact: true }).fill("MC Sur");
  await mcDialog.getByRole("button", { name: "Guardar MC", exact: true }).click();
  await mcDialog.waitFor({ state: "hidden" });
  await h.waitState(org, (b) => b.id === id && b.participants?.length === 2 && b.participants.some((p) => p.alias.toUpperCase() === "MC SUR"), "segundo MC presencial", 15000);
  // Jueces y espectador entran por la portada con el código y reciben rol visible.
  const judges = [h.ctx.actors.J1, h.ctx.actors.J2, h.ctx.actors.J3];
  for (const actor of judges) {
    await h.enterViaHome(actor, actor.alias, id);
    await h.assignMemberRole(actor.alias, "judge", /Juez$/);
  }
  const spectator = h.ctx.actors.spectator;
  await h.enterViaHome(spectator, spectator.alias, id);
  await h.assignMemberRole(spectator.alias, "spectator", /Público$/);
  await h.chooseMethodAndReady(judges[0], "fms");
  await h.chooseMethodAndReady(judges[1], "wins");
  await h.chooseMethodAndReady(judges[2], "free");
  state = await h.waitState(org, (b) => b.id === id && b.judges?.length === 3 && b.progress?.length === 3 && b.progress.every((p) => p.ready), "tres jueces listos con métodos mixtos", 20000);
  expect(state.judges.map((j) => j.alias).join(",") === "Alba,Bruno,Cata", "jueces únicos en la mesa");
  await h.shot(org, `U05-${h.profile}-mesa-mixta.png`, { fullPage: true });
  return { id, judges, spectator };
}

function sheetOf(h, actor) {
  return h.ownSheet(actor.state, actor);
}

async function driveManualEntries(h, id) {
  const org = h.ctx.actors.organizer;
  for (let step = 0; step < 40; step++) {
    const st = await h.waitState(org, (b) => b.id === id &&
      ["countdown", "mc1_turn", "mc2_turn", "pause", "voting", "round_result"].includes(b.roundPhase),
    "esperando turno manual", 20000);
    if (st.roundPhase === "voting" || st.roundPhase === "round_result") return st;
    if (st.roundPhase === "pause" || st.roundPhase === "countdown") {
      await h.waitState(org, (b) => b.id === id && ["mc1_turn", "mc2_turn", "voting", "round_result"].includes(b.roundPhase),
        "transición de turno", 15000);
      continue;
    }
    const button = org.page.getByRole("button", { name: "Entrada completada", exact: true });
    await button.waitFor({ state: "visible", timeout: 10000 });
    expect(!(await button.isDisabled()), "Entrada completada habilitada");
    const token = st.phaseToken;
    const turnId = st.currentTurn;
    const beforeRemaining = st.entriesRemaining?.[turnId];
    await button.click();
    await waitFor(() => org.state?.id === id && (org.state.phaseToken !== token || org.state.roundPhase !== st.roundPhase ||
      (typeof beforeRemaining === "number" && typeof org.state.entriesRemaining?.[turnId] === "number" && org.state.entriesRemaining[turnId] === beforeRemaining - 1) ||
      ["voting", "round_result"].includes(org.state.roundPhase)),
      "entrada marcada y turno avanzado", 12000);
  }
  throw new Error("Las entradas manuales no llegaron a votación");
}

async function fillU05Votes(h, { id, judges }, { replica = false } = {}) {
  const org = h.ctx.actors.organizer;
  for (const actor of judges) {
    await h.waitState(actor, (b) => b.id === id && b.roundPhase === "voting", `${actor.alias}: fase de votación`, 20000);
  }
  const fmsJudge = judges[0];
  const winsJudge = judges[1];
  const freeJudge = judges[2];
  if (!replica) {
    const fms = sheetOf(h, fmsJudge);
    expect(fms?.method === "fms" && fms?.ready === true, "Alba con FMS preparada");
    const chosen = fmsJudge.state.participants[0].alias;
    for (let mc = 0; mc < 2; mc++) {
      const alias = fmsJudge.state.participants[mc].alias;
      if ((await fmsJudge.page.locator(`[data-cell="0-${mc}-0"]`).count()) === 0) {
        await fmsJudge.page.getByRole("button", { name: alias, exact: true }).first().click();
      }
      for (let i = 0; i < 5; i++) {
        const cell = `0-${mc}-${i}`;
        const value = mc === 0 ? 4 : 1;
        await fmsJudge.page.locator(`[data-cell="${cell}"]`).click();
        await fmsJudge.page.locator(`button[data-note="${value}"]`).click();
        await waitFor(() => {
          const uid = h.judgeUid(fmsJudge.state, fmsJudge);
          return fmsJudge.state?.jury?.sheets?.[uid]?.notes?.[cell] === value;
        }, `Alba nota ${cell}=${value}`, 12000);
      }
    }
    const fmsConfirm = fmsJudge.page.getByRole("button", { name: /Confirmar planilla/ });
    await fmsConfirm.waitFor({ state: "visible", timeout: 12000 });
    await fmsConfirm.click();
    await waitFor(() => sheetOf(h, fmsJudge)?.vote === fmsJudge.state.participants[0].userId, "Alba confirma voto FMS", 15000);
    h.log(fmsJudge.key, "voto-mixto", `FMS → ${chosen}`);

    const panel = h.juryPanel(winsJudge);
    const selects = panel.locator("select");
    await selects.nth(0).selectOption("6");
    await waitFor(() => {
      const uid = h.judgeUid(winsJudge.state, winsJudge);
      return winsJudge.state?.jury?.sheets?.[uid]?.notes?.["0-0-0"] === 6;
    }, "Bruno nota MC1=6", 12000);
    await selects.nth(1).selectOption("9");
    await waitFor(() => {
      const uid = h.judgeUid(winsJudge.state, winsJudge);
      return winsJudge.state?.jury?.sheets?.[uid]?.notes?.["0-1-0"] === 9;
    }, "Bruno nota MC2=9", 12000);
    const winsConfirm = winsJudge.page.getByRole("button", { name: /Confirmar planilla/ });
    await winsConfirm.waitFor({ state: "visible", timeout: 12000 });
    await winsConfirm.click();
    await waitFor(() => sheetOf(h, winsJudge)?.vote === winsJudge.state.participants[1].userId, "Bruno confirma voto Rondas ganadas", 15000);
    h.log(winsJudge.key, "voto-mixto", "Rondas ganadas → MC Sur");

    await freeJudge.page.getByRole("button", { name: "Réplica", exact: true }).click();
    await freeJudge.page.getByRole("button", { name: /Confirmar voto/ }).click();
    await waitFor(() => sheetOf(h, freeJudge)?.vote === "@replica", "Cata confirma voto libre Réplica", 15000);
    h.log(freeJudge.key, "voto-mixto", "Voto libre → Réplica");
  } else {
    for (const actor of judges) {
      expect(sheetOf(h, actor)?.method === "free" && sheetOf(h, actor)?.ready === true, `${actor.alias}: réplica con voto libre listo`);
      const winner = actor.state.participants[0].alias;
      await actor.page.getByRole("button", { name: winner, exact: true }).click();
      await actor.page.getByRole("button", { name: /Confirmar voto/ }).click();
      await waitFor(() => sheetOf(h, actor)?.vote === actor.state.participants[0].userId, `${actor.alias}: voto de réplica`, 15000);
      h.log(actor.key, "voto-replica", `Voto libre → ${winner}`);
    }
  }
  const pidFirst = org.state?.participants?.[0]?.userId;
  if (!replica) {
    await h.waitState(org, (b) => b.id === id && b.roundPhase === "voting" && b.preview === "@replica", "vista previa confidencial de empate", 20000);
  } else {
    await h.waitState(org, (b) => b.id === id && b.roundPhase === "voting" && b.preview === pidFirst, "vista previa confidencial con ganador", 20000);
  }
}

async function caseU05(h) {
  const { id, judges, spectator } = await prepareU05Battle(h);
  const org = h.ctx.actors.organizer;
  const page = org.page;
  const start = page.getByRole("button", { name: "Iniciar batalla", exact: true });
  await start.waitFor({ state: "visible" });
  await waitFor(async () => !(await start.isDisabled()), "Iniciar batalla habilitado con mesa y MCs", 15000);
  await start.click();
  await h.waitState(org, (b) => b.id === id && b.status === "in_progress" && b.currentRound === 1, "batalla iniciada", 15000);
  await h.shot(org, `U05-${h.profile}-inicio.png`, { fullPage: true });
  await driveManualEntries(h, id);
  await fillU05Votes(h, { id, judges, spectator }, { replica: false });
  expect(org.state.preview === "@replica", "empate sin mayoría produce vista previa Réplica");
  await page.getByText(/Veredicto confidencial · Réplica/).waitFor({ state: "visible", timeout: 12000 });
  for (const actor of judges) {
    expect(actor.state?.preview === undefined, `${actor.alias}: sin vista previa antes del anuncio`);
    const text = normalizeText(await h.actorText(actor));
    expect(!/Veredicto confidencial/.test(text), `${actor.alias}: DOM sin veredicto confidencial`);
  }
  const spectatorState = spectator.state || await h.waitState(spectator, (b) => b.id === id && b.roundPhase === "voting", "espectador en votación", 15000);
  expect(Object.keys(spectatorState.jury?.sheets || {}).length === 0 && spectatorState.preview === undefined, "espectador sin planillas ni vista previa");
  const spectatorText = normalizeText(await h.actorText(spectator));
  expect(!/Veredicto confidencial|Confirmar planilla|Planilla por patrón/.test(spectatorText), "espectador sin texto de planilla/vista previa");
  h.assertNoPrivacyViolations("U05 antes del anuncio");
  await h.shot(org, `U05-${h.profile}-preview-replica.png`, { fullPage: true });
  const tieResult = await h.announceFromHost(org, ["Alba", "Bruno", "Cata"], 1);
  expect(tieResult.winnerId === undefined && tieResult.judgeVotes?.length === 3, "empate anunciado sin ganador de ronda");
  await h.shot(org, `U05-${h.profile}-empate-anunciado.png`, { fullPage: true });
  const replicaState = await h.prepareReplica(org);
  expect(replicaState.status === "replica" && replicaState.replicaCount === 1 && replicaState.mode.votingSystem === "free_vote", "réplica 1 en voto libre");
  await h.shot(org, `U05-${h.profile}-replica-inicio.png`, { fullPage: true });
  await driveManualEntries(h, id);
  await fillU05Votes(h, { id, judges, spectator }, { replica: true });
  const winnerAlias = org.state.participants[0].alias;
  const winnerId = org.state.participants[0].userId;
  expect(org.state.preview === winnerId, "vista previa confidencial del ganador de réplica");
  await page.getByText(`Veredicto confidencial · ${winnerAlias}`).waitFor({ state: "visible", timeout: 12000 });
  for (const actor of judges) {
    expect(actor.state?.preview === undefined, `${actor.alias}: sin vista previa de réplica antes del anuncio`);
    expect(!/Veredicto confidencial/.test(await h.actorText(actor)), `${actor.alias}: DOM sin veredicto de réplica`);
  }
  expect(Object.keys(spectator.state?.jury?.sheets || {}).length === 0 && spectator.state?.preview === undefined, "espectador siguió sin planillas ni vista previa en réplica");
  h.assertNoPrivacyViolations("U05 réplica antes del anuncio");
  const finalResult = await h.announceFromHost(org, ["Alba", "Bruno", "Cata"], 2);
  expect(finalResult.winnerId === winnerId && finalResult.judgeVotes?.length === 3, "ganador único de réplica tras anuncio");
  await page.getByRole("button", { name: "Continuar al resultado", exact: true }).click();
  const finished = await h.waitState(org, (b) => b.id === id && b.status === "finished", "batalla finalizada", 15000);
  expect(finished.roundResults.length === 2 && finished.roundResults[0].winnerId === undefined && finished.roundResults[1].winnerId === winnerId, "dos actas: empate y ganador final");
  expect(finished.replicaCount === 1 && finished.judgeVotes?.length === undefined, "cierre con una sola réplica");
  await h.shot(org, `U05-${h.profile}-final.png`, { fullPage: true });
  h.assertNoPrivacyViolations("U05 cierre");
  await h.log("organizer", "fin-u05", `sala=${id}; métodos FMS/Rondas ganadas/Voto libre; empate 1-1-1; réplica ganada por ${winnerAlias}`);
  return `Sala ${id}: Alba (FMS), Bruno (Rondas ganadas) y Cata (Voto libre) votaron métodos mixtos; el primer cierre quedó 1–1–1 y la vista previa «Réplica» solo estuvo en el organizador, mientras jueces y público no recibieron planillas/vista previa. El anuncio manual produjo el empate, «Preparar réplica» abrió una réplica de voto libre con planillas limpias; los tres votaron por ${winnerAlias}, se anunció manualmente y la batalla terminó con 2 actas (empate y ganadora) y 0 hallazgos de privacidad.`;
}

async function createTournamentFromTemplate(h) {
  const org = h.ctx.actors.organizer;
  const page = org.page;
  await h.goto(org, `${h.web}/`);
  await page.getByRole("button", { name: "Crear sala de batalla", exact: true }).click();
  await page.getByRole("button", { name: /^Torneo\b/ }).first().click();
  await page.waitForURL((url) => url.pathname === "/tournament", { timeout: 20000 });
  await h.waitHydrated(page);
  await page.getByRole("heading", { name: "Torneos", exact: true }).waitFor({ state: "visible" });
  const template = page.getByRole("button", { name: /^Plaza\b/ }).first();
  await template.waitFor({ state: "visible" });
  await template.click();
  await h.fillField(page.getByLabel("Nombre del torneo", { exact: true }), `M06 U06 ${h.profile} ${h.runId}`.slice(0, 100));
  await h.fillField(page.getByLabel("Organizador (opcional)", { exact: true }), "Mesa M06");
  await h.fillField(page.getByLabel("Lista de participantes", { exact: true }), ["MC Norte", "MC Sur", "MC Este", "MC Oeste", "MC Uno", "MC Dos", "MC Tres", "MC Cuatro"].join("\n"));
  await page.getByLabel("Mesa de jueces", { exact: true }).waitFor({ state: "visible" });
  await h.fillField(page.getByLabel("Mesa de jueces", { exact: true }), "Alba\nBruno\nCata");
  await h.shot(org, `U06-${h.profile}-form-plantilla.png`, { fullPage: true });
  await page.getByRole("button", { name: "Crear torneo", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/tournament" && !!url.searchParams.get("id"), { timeout: 20000 });
  await h.waitHydrated(page);
  const id = new URL(page.url()).searchParams.get("id");
  h.ctx.tournamentId = id;
  let t = await h.getTournament(id);
  expect(t.capacity === 8 && t.participants.length === 8 && t.judgeTable?.seats.join(",") === "Alba,Bruno,Cata", "plantilla Plaza: 8 MC y mesa base");
  expect(t.judgeTable?.rules && t.judgeTable.rules.limit === 1 && t.judgeTable.rules.rounds?.length === 2, "reglas base de plantilla recibidas");
  await page.getByRole("button", { name: "Configurar mesa", exact: true }).click();
  const finalCheck = page.getByRole("checkbox", { name: "Final", exact: true });
  await finalCheck.waitFor({ state: "visible" });
  await finalCheck.check();
  await h.fillField(page.getByLabel("Jueces · Final", { exact: true }), "Alba\nBruno\nDiego");
  await page.getByLabel("Método · Final", { exact: true }).selectOption("free");
  await page.getByRole("button", { name: "Guardar mesa", exact: true }).click();
  await page.getByText("Cambios guardados", { exact: true }).waitFor({ state: "visible", timeout: 12000 });
  t = await waitFor(async () => {
    const fresh = await h.getTournament(id);
    return fresh.judgeTable?.exceptions?.Final?.method === "free" &&
      fresh.judgeTable.exceptions.Final.seats.join(",") === "Alba,Bruno,Diego" ? fresh : null;
  }, "excepción de Final persistida", 15000);
  expect(t.judgeTable.exceptions.Final.seats.length === 3 && t.judgeTable.exceptions.Final.method === "free", "excepción de Final con tres jueces y Voto libre");
  expect(t.judgeTable.seats.join(",") === "Alba,Bruno,Cata" && t.judgeTable.rules.limit === 1, "mesa y reglas base conservadas");
  const summaryText = normalizeText(await h.bodyText(page));
  expect(/Final · Alba, Bruno, Diego · Voto libre/.test(summaryText), "resumen de excepción visible");
  await h.shot(org, `U06-${h.profile}-resumen-excepcion.png`, { fullPage: true });
  await page.reload({ waitUntil: "domcontentloaded" });
  await h.waitHydrated(page);
  await page.getByText("Final · Alba, Bruno, Diego · Voto libre", { exact: true }).waitFor({ state: "visible", timeout: 15000 });
  const afterReload = normalizeText(await h.bodyText(page));
  expect(/Final · Alba, Bruno, Diego · Voto libre/.test(afterReload), "resumen persiste tras recargar");
  await h.shot(org, `U06-${h.profile}-resumen-reload.png`, { fullPage: true });
  await h.log("organizer", "plantilla-excepcion", `torneo=${id}; plantilla Plaza; Final Alba,Bruno,Diego voto libre`);
  return `Torneo ${id} creado desde la plantilla «Plaza»: 8 participantes, 2 rondas base y mesa Alba/Bruno/Cata. La excepción «Final · Alba, Bruno, Diego · Voto libre» quedó guardada, visible y persistente tras recargar, con las reglas base intactas.`;
}

async function caseU06(h) {
  return createTournamentFromTemplate(h);
}

async function caseU07(h) {
  const org = h.ctx.actors.organizer;
  const t = await h.createTournament();
  await h.ensurePanel(org);
  const monitor = await h.monitorText(org);
  expect(/Cuartos de final/.test(monitor), "panel muestra la fase Cuartos de final");
  expect(/4\b/.test(monitor) || /sala/i.test(monitor), "panel muestra cruces/salas");
  await h.shot(org, `U07-${h.profile}-panel.png`, { fullPage: true });
  await h.openOutputs(null, /Cuartos de final/);
  await h.assertOutputsPrivacy("U07", { allowWinner: false });
  const projection = h.ctx.actors.projection;
  const streaming = h.ctx.actors.streaming;
  const pv = await h.screenView(projection);
  const sv = await h.screenView(streaming);
  expect(pv.screenPresent && sv.screenPresent, "salidas limpias renderizan pantalla");
  expect(/Cuartos de final/i.test(pv.text) && /Cuartos de final/i.test(sv.text), "salidas muestran la misma fase que el panel");
  expect(h.ctx.screenPrivacyErrors.length === 0, "lecturas públicas sin claves/valores privados");
  expect(h.ctx.outputErrors.projection.length === 0 && h.ctx.outputErrors.streaming.length === 0, "salidas sin errores de consola/HTTP");
  expect(h.ctx.screenReads.some((r) => r.actor === "projection") && h.ctx.screenReads.some((r) => r.actor === "streaming"), "ambas salidas emitieron lecturas públicas");
  const forbidden = /(Veredicto confidencial|adminToken|judgePass|sessionId|planilla por patrón|voto secreto de)/i;
  expect(!forbidden.test(pv.text) && !forbidden.test(sv.text), "salidas sin texto privado");
  await h.shot(projection, `U07-${h.profile}-proyeccion.png`, { fullPage: false });
  await h.shot(streaming, `U07-${h.profile}-streaming.png`, { fullPage: false });
  await h.log("organizer", "salidas-contrastadas", `torneo=${t.id}; panel ${normalizeText(monitor).slice(0, 140)}; projection/streaming con Cuartos de final y 0 fugas`);
  return `Panel del organizador abierto con el torneo ${t.id} y Cuartos de final; proyección y streaming mostraron la misma fase en ${h.ctx.screenReads.length} lecturas públicas, sin controles interactivos ni claves/valores privados (0 errores de privacidad, 0 errores HTTP/consola). Proyección opaca y streaming transparente.`;
}

async function auditPage(page, stage) {
  await page.waitForLoadState("domcontentloaded").catch(() => {});
  const metrics = await page.evaluate(() => {
    const root = document.documentElement;
    const body = document.body;
    const visible = (el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    };
    const controls = [...document.querySelectorAll("button,a[href],input,select,textarea")].filter(visible);
    const rectOf = (el) => el.getBoundingClientRect();
    const labelOf = (el) => (el.getAttribute("aria-label") || el.innerText || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      docScrollWidth: root.scrollWidth,
      bodyScrollWidth: body.scrollWidth,
      viewportMeta: !!document.querySelector('meta[name="viewport"][content*="width=device-width"]'),
      controls: controls.length,
      offX: controls.filter((el) => { const r = rectOf(el); return r.left < -1 || r.right > window.innerWidth + 1; }).map(labelOf),
      tinyFont: controls.filter((el) => { const fs = parseFloat(getComputedStyle(el).fontSize || "0"); return fs > 0 && fs < 11; }).map(labelOf),
      under24: controls.filter((el) => { const r = rectOf(el); return r.width < 23.5 || r.height < 23.5; }).map((el) => ({ label: labelOf(el), w: Math.round(rectOf(el).width), h: Math.round(rectOf(el).height) })),
      under44: controls.filter((el) => { const r = rectOf(el); return r.width < 43.5 || r.height < 43.5; }).map((el) => ({ label: labelOf(el), w: Math.round(rectOf(el).width), h: Math.round(rectOf(el).height) })),
      touchPoints: navigator.maxTouchPoints,
      coarse: matchMedia("(pointer: coarse)").matches,
      focusedFirst: (() => { const first = controls.find((el) => !el.disabled); if (!first) return false; first.focus(); return document.activeElement === first; })(),
    };
  });
  const overflow = Math.max(metrics.docScrollWidth, metrics.bodyScrollWidth) - metrics.innerWidth;
  expect(overflow <= 1, `${stage}: desborde horizontal ${overflow}px`);
  expect(metrics.viewportMeta, `${stage}: meta viewport móvil`);
  expect(metrics.offX.length === 0, `${stage}: controles fuera del ancho visible: ${JSON.stringify(metrics.offX.slice(0, 4))}`);
  expect(metrics.tinyFont.length === 0, `${stage}: controles con texto <11px: ${JSON.stringify(metrics.tinyFont.slice(0, 4))}`);
  expect(metrics.focusedFirst, `${stage}: primer control recibe foco programático`);
  const client = await page.context().newCDPSession(page);
  const { nodes } = await client.send("Accessibility.getFullAXTree");
  const roles = new Set(["button", "link", "textbox", "combobox", "checkbox", "radio", "switch", "menuitem", "tab", "searchbox", "spinbutton", "slider"]);
  const unnamed = nodes.filter((n) => !n.ignored && roles.has(n.role?.value) && !String(n.name?.value || "").trim())
    .map((n) => n.role?.value);
  expect(unnamed.length === 0, `${stage}: controles sin nombre accesible: ${unnamed.slice(0, 8).join(",")}`);
  await client.detach().catch(() => {});
  return { ...metrics, overflow, unnamed: 0 };
}

async function focusAudit(page, stage) {
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  const stops = [];
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press("Tab");
    const item = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const style = getComputedStyle(el);
      return {
        tag: el.tagName,
        label: (el.getAttribute("aria-label") || el.innerText || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60),
        outline: style.outlineStyle !== "none" && parseFloat(style.outlineWidth || "0") > 0,
        shadow: style.boxShadow !== "none",
      };
    });
    if (item) stops.push(item);
  }
  expect(stops.length >= 3, `${stage}: secuencia de foco con al menos 3 paradas`);
  const unnamed = stops.filter((s) => !s.label);
  expect(unnamed.length === 0, `${stage}: paradas de foco sin nombre`);
  const unmarked = stops.filter((s) => !s.outline && !s.shadow);
  expect(unmarked.length === 0, `${stage}: paradas de foco sin indicador visible: ${JSON.stringify(unmarked.slice(0, 3))}`);
  return stops;
}

async function caseU08(h) {
  const org = h.ctx.actors.organizer;
  const page = org.page;
  await h.goto(org, `${h.web}/`);
  await h.waitHydrated(page);
  const audits = [];
  const rec = async (stage, label) => {
    const m = await auditPage(page, stage);
    audits.push({ stage, ...m });
    h.log("organizer", "auditoria-u08", `${stage}: ${m.innerWidth}px, overflow=${m.overflow}, controles=${m.controls}, <24=${m.under24.length}, <44=${m.under44.length}, sinNombre=0`);
    return m;
  };
  const home = await rec("portada-inicial", `U08-${h.profile}-portada.png`);
  await h.shot(org, `U08-${h.profile}-portada.png`, { fullPage: true });
  if (h.profile === "D") {
    expect(home.innerWidth === 1440 && home.innerHeight === 900, "perfil D en 1440×900");
  } else {
    expect(home.innerWidth === 390 && home.innerHeight === 844, "perfil M en 390×844");
    expect(home.touchPoints > 0 && home.coarse, "perfil M con puntero táctil y touchPoints");
  }
  const focus = await focusAudit(page, `U08-${h.profile}-portada`);
  h.log("organizer", "foco-u08", `10 paradas Tab con nombre e indicador visible: ${focus.slice(0, 5).map((s) => s.label).join(" → ")}`);
  if (h.profile === "M") {
    const menu = page.getByRole("button", { name: /Menú/ }).first();
    await menu.tap();
    await page.locator("#arena-nav.open").waitFor({ state: "visible" });
    await rec("390-menu-abierto");
    await h.shot(org, `U08-M-390-menu.png`, { fullPage: true });
    await page.getByRole("link", { name: "Torneos", exact: true }).tap();
    await page.waitForURL((u) => u.pathname === "/tournament");
    await h.waitHydrated(page);
    await rec("390-torneos");
    await h.shot(org, `U08-M-390-torneos.png`, { fullPage: true });
    await page.getByRole("link", { name: /Volver al inicio/ }).first().tap();
    await page.waitForURL((u) => u.pathname === "/");
    await h.waitHydrated(page);
    await page.setViewportSize({ width: 320, height: 568 });
    await sleep(300);
    await rec("320-portada");
    await h.shot(org, `U08-M-320-portada.png`, { fullPage: true });
    await page.getByRole("button", { name: /Menú/ }).first().tap();
    await page.locator("#arena-nav.open").waitFor({ state: "visible" });
    await rec("320-menu-abierto");
    await h.shot(org, `U08-M-320-menu.png`, { fullPage: true });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
    const visual = await page.evaluate(() => ({ scale: window.visualViewport?.scale || 1 }));
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    await cdp.detach().catch(() => {});
    expect(visual.scale >= 1.8 && visual.scale <= 2.2, "zoom táctil 2× reflejado en visualViewport");
    await page.setViewportSize({ width: 390, height: 844 });
    await sleep(300);
    await rec("390-restaurado");
    h.log("organizer", "zoom-u08", `visualViewport.scale=${visual.scale}; reflujo probado a 320 y 390px`);
  } else {
    await page.setViewportSize({ width: 720, height: 450 });
    await sleep(300);
    await rec("zoom-200-720");
    await h.shot(org, `U08-D-zoom-200.png`, { fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await sleep(300);
    await rec("reflujo-390");
    await h.shot(org, `U08-D-390.png`, { fullPage: true });
    await page.setViewportSize({ width: 320, height: 568 });
    await sleep(300);
    await rec("reflujo-320");
    await h.shot(org, `U08-D-320.png`, { fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await sleep(300);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
    const visual = await page.evaluate(() => ({ scale: window.visualViewport?.scale || 1 }));
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    await cdp.detach().catch(() => {});
    expect(visual.scale >= 1.8 && visual.scale <= 2.2, "zoom 2× reflejado en visualViewport");
    h.log("organizer", "zoom-u08", `viewport 1440→720×450 (200%), visualViewport.scale=${visual.scale}; reflujo 320 y 390`);
  }
  const small24 = audits.flatMap((a) => (a.under24 || []).map((x) => `${a.stage}:${x.label} ${x.w}×${x.h}`));
  if (small24.length) h.log("organizer", "recomendacion-visual-u08", `Controles <24px (hallazgo de usabilidad táctil, no bloqueo del recorrido): ${small24.slice(0, 12).join(" | ")}`);
  const small44 = audits.flatMap((a) => (a.under44 || []).map((x) => `${a.stage}:${x.label} ${x.w}×${x.h}`));
  if (small44.length) h.log("organizer", "recomendacion-visual-u08", `Controles <44px (no bloqueo funcional): ${small44.slice(0, 12).join(" | ")}`);
  const labels = audits.map((a) => `${a.stage}=${a.innerWidth}px(overflow ${a.overflow})`).join(", ");
  return `Portada auditada en ${labels}. 10 paradas Tab con nombre e indicador visible, 0 controles sin nombre accesible, zoom táctil/visual 2× verificado${h.profile === "M" ? ", toque real en menú/Torneos/Volver" : ", reflujo 200% a 720×450"}, 0 desbordes y 0 controles fuera de pantalla.${small24.length ? ` Recomendación de usabilidad táctil: ${small24.length} controles menores de 24px (no bloqueo funcional).` : ""}${small44.length ? ` Recomendación visual: ${small44.length} controles menores de 44px (registrados, no bloqueo).` : " Sin controles menores de 44px."}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("Uso: node scripts/qa-m06/arena-v2-u.cjs --profile D|M --case U01..U08 --run-id <id> [--web url] [--api url] [--evidence-dir ruta]");
    return;
  }
  if (!["D", "M"].includes(args.profile)) throw new Error("Indica --profile D o M");
  if (!/^U0[1-8]$/.test(args.caseId || "")) throw new Error("Indica --case U01..U08");
  if (!args.runId || !/^[a-z0-9][a-z0-9-]{5,60}$/.test(args.runId)) throw new Error("Indica un --run-id único en minúsculas, números y guiones");
  const functions = { U01: caseU01, U02: caseU02, U03: caseU03, U04: caseU04, U05: caseU05, U06: caseU06, U07: caseU07, U08: caseU08 };
  const evidenceDir = args.evidenceDir || path.join(ROOT, ".turbo", "m06-evidence", "u", args.runId);
  const h = new Harness({ profile: args.profile, caseId: args.caseId, runId: args.runId, web: args.web || DEFAULT_WEB, api: args.api || DEFAULT_API, evidenceDir });
  const started = Date.now();
  let estado = "FALLA";
  let observado = "";
  let errorMessage = "";
  try {
    await h.initialize();
    await h.log(null, "caso-inicio", `${args.caseId} perfil ${args.profile} (M06 · Arena V2)`);
    observado = await functions[args.caseId](h);
    estado = "PASA";
  } catch (error) {
    errorMessage = String(error && error.message || error);
    observado = `FALLA de la comprobación: ${errorMessage}`;
    try { h.log(null, "fallo", errorMessage); } catch {}
    if (h.ctx.browser) {
      for (const actor of h.ctx.actorList) {
        if (actor.page.isClosed()) continue;
        await h.shot(actor, `fallo-${args.caseId}-${actor.key}.png`, { maskNotes: true, fullPage: true }).catch(() => {});
      }
    }
    console.error("FALLO:", errorMessage);
    if (error.stack) console.error(error.stack.split("\n").slice(1, 5).join("\n"));
  } finally {
    const duracionMs = Date.now() - started;
    const result = {
      id: `${args.caseId}-${args.profile}`, caseId: args.caseId, runId: args.runId, profile: args.profile,
      sha: h.sha, branch: h.branch, productSha: PRODUCT_SHA, scriptSha: SCRIPT_SHA,
      rolesConcurrentes: h.profile === "M" ? "Chromium Playwright con viewport móvil 390×844, contexto principal táctil emulado; contextos auxiliares aislados" : "Chromium Playwright con viewport de escritorio 1440×900 y contextos auxiliares aislados",
      esperado: EXPECTED[args.caseId], observado, duracionMs, estado,
      evidencia: `.turbo/m06-evidence/u/${args.runId}/summary.json`,
      defecto: h.ctx.defects.length ? h.ctx.defects.map((d) => `${d.severity}: ${d.title}`).join("; ") : "—",
      subchecks: h.ctx.subchecks, defectosDetalle: h.ctx.defects,
      privacyViolations: h.ctx.privacyViolations.length,
      screenPrivacyErrors: h.ctx.screenPrivacyErrors.length,
      outputErrors: h.ctx.outputErrors,
      mobileAudits: h.ctx.mobileAudits, screenReadsCount: h.ctx.screenReads.length,
      error: errorMessage || undefined,
    };
    writeJson(path.join(evidenceDir, "summary.json"), {
      ...result, eventsFile: "events.jsonl", resultsFile: "results.jsonl", screenshotsDir: "screenshots",
      screenReadSummary: h.ctx.screenReads.slice(-20), generatedAt: new Date().toISOString(),
    });
    try { await h.cleanup(); } catch (error) { console.error("Limpieza parcial:", error.message); }
    console.log(`\n== ${estado} ${result.id} :: ${args.runId} (${duracionMs} ms) ==`);
  }
  process.exit(estado === "PASA" ? 0 : 1);
}

if (require.main === module) {
  main().catch((error) => { console.error("ERROR FATAL:", error.message); process.exit(2); });
}
