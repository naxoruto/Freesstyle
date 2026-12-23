#!/usr/bin/env node
"use strict";

/**
 * Misión 05 · Verificación de las correcciones de la Misión 04.
 *
 * Reutiliza la infraestructura de la Misión 04 (mission04-harness.cjs) y sus
 * casos C07/C08/C12/R01/R03 para G3/G4. Este archivo agrega la entrada M05 con
 * las 16 filas por perfil: A1, A2, B1, B2, C1, C2, C3 y C4 para D y M.
 *
 * Uso:
 *   node scripts/mission05-regresiones.cjs --profile D --case A1 --run-id m05-d-a1-001
 *
 * Solo controles visibles, lectura de red/WebSocket y conteos SQL de solo
 * lectura sobre la base descartable 127.0.0.1:55433/freestyle_test.
 */

const fs = require("node:fs");
const path = require("node:path");
const {
  Harness, ROOT, MC, JUDGES, KEYS, METHODS, METHOD_LABEL, BASE_TABLE, SEMI_TABLE,
  EXPECTED_RULES, REPLICA_REASON, sleep, waitFor, expect, sameJson, normalizeText, writeJson,
} = require("./mission04-harness.cjs");
const { actorForJudge, confirmAndWaitContingency } = require("./mission04-contingencias.cjs");

const PRODUCT_SHA = "b794c826258943e8420c02a4f6935aa7bdfc1118";
const PRODUCT_DOC_SHA = "1b6be732b1367a55b9ea83e915b5e29a7def0f78";
const BASE_TABLE_TEXT = BASE_TABLE.join(",");
const SEMI_TABLE_TEXT = SEMI_TABLE.join(",");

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

function matchCardM05(page, phaseName, matchIndex = 0) {
  const section = page.locator("section").filter({
    has: page.getByRole("heading", { name: phaseName, exact: true }),
  }).first();
  if (phaseName === "Gran final" || phaseName === "Final de reinicio") {
    return { section, card: section };
  }
  return {
    section,
    card: section.locator('xpath=./div[contains(@class,"grid")]/div').nth(matchIndex),
  };
}

function findMatch(t, phaseName, matchIndex = 0) {
  if (phaseName === "Tercer puesto") return t.thirdPlaceMatch;
  if (phaseName === "Gran final") return t.grandFinal;
  if (phaseName === "Final de reinicio") return t.grandFinalReset;
  const phase = [...(t.phases || []), ...(t.losersPhases || [])].find((p) => p.name === phaseName);
  return phase?.battles?.[matchIndex];
}

async function matchInfo(h, phaseName, matchIndex = 0) {
  const t = await h.refreshTournament();
  const match = findMatch(t, phaseName, matchIndex);
  expect(!!match, `cruce ${phaseName} #${matchIndex + 1} existente`);
  expect(!!match.battleId && !!match.mc1Id && !!match.mc2Id, `${phaseName} #${matchIndex + 1} tiene sala y ambos MC`);
  const alias = (id) => t.participants.find((p) => p.userId === id)?.alias;
  return {
    phaseName, matchIndex, battleId: match.battleId,
    pair: [alias(match.mc1Id), alias(match.mc2Id)],
    mc1Id: match.mc1Id, mc2Id: match.mc2Id, winnerId: match.winnerId,
  };
}

async function cardButtonCount(page, phaseName, matchIndex, name) {
  const { card } = matchCardM05(page, phaseName, matchIndex);
  return card.getByRole("button", { name, exact: true }).count();
}

async function waitCardButtonCount(page, phaseName, matchIndex, name, expected, timeout = 15000) {
  return waitFor(async () => (await cardButtonCount(page, phaseName, matchIndex, name)) === expected,
    `botón «${name}» en ${phaseName} #${matchIndex + 1} = ${expected}`, timeout);
}

async function createTournamentM05(h, { type = "single_elimination" } = {}) {
  const org = h.ctx.actors.organizer;
  const page = org.page;
  h.ctx.tournamentName = `M05 ${h.profile} ${h.caseId} ${h.runId}`.slice(0, 100);
  await h.goto(org, `${h.web}/`);
  await page.getByRole("button", { name: "Crear sala de batalla", exact: true }).click();
  await page.getByRole("button", { name: /^Torneo\b/ }).click();
  await page.waitForURL((url) => url.pathname === "/tournament", { timeout: 20000 });
  await h.waitHydrated(page);
  await page.getByRole("heading", { name: "Torneos", exact: true }).waitFor();

  await page.getByRole("button", { name: /^Competitivo\b/ }).first().click();
  const random = page.getByLabel(/Emparejamientos aleatorios/);
  if (await random.isChecked()) await random.click();
  expect(!(await random.isChecked()), "orden manual seleccionado");
  const typeButton = type === "single_elimination"
    ? page.getByRole("button", { name: /Eliminación directa/ }).first()
    : type === "with_third_place"
      ? page.getByRole("button", { name: /Con tercer puesto/ }).first()
      : page.getByRole("button", { name: /Con repesca/ }).first();
  await typeButton.click();
  expect((await typeButton.getAttribute("aria-pressed")) === "true", `tipo ${type} seleccionado en la interfaz`);
  await h.fillField(page.getByLabel("Nombre del torneo", { exact: true }), h.ctx.tournamentName);
  await h.fillField(page.getByLabel("Organizador (opcional)", { exact: true }), "Mesa M05");
  await h.fillField(page.getByLabel("Lista de participantes", { exact: true }), MC.join("\n"));
  await page.getByRole("button", { name: "8", exact: true }).click();
  await h.setCheck(page.getByLabel("Personalizar rondas por entradas", { exact: true }), true, "Personalizar rondas por entradas");
  await page.getByRole("combobox", { name: "Rondas", exact: true }).first().selectOption("2");
  await h.setRound(page, "Ronda 1", EXPECTED_RULES.rounds[0]);
  await h.setRound(page, "Ronda 2", EXPECTED_RULES.rounds[1]);
  await page.getByRole("combobox", { name: "Máximo de réplicas", exact: true }).selectOption("1");
  await h.setRound(page, "Réplica · Voto libre", EXPECTED_RULES.tie);
  await page.getByRole("combobox", { name: "Evaluación del jurado", exact: true }).selectOption("");
  await h.setCheck(page.getByLabel("Anuncio manual", { exact: true }), true, "Anuncio manual");
  await h.setCheck(page.getByLabel("Voto en vivo", { exact: true }), false, "Voto en vivo");
  await h.fillField(page.getByLabel("Mesa de jueces", { exact: true }), BASE_TABLE.join("\n"));
  const preview = await h.bodyText(page);
  expect(/Base · 2 entradas por MC/.test(preview), "vista previa muestra 2 entradas por MC");
  expect(/R1 · 4×4 · 1 por MC · Primer MC/.test(preview), "vista previa R1 correcta");
  expect(/R2 · Temática · Ciudad del futuro · 1 por MC · Alternar/.test(preview), "vista previa R2 correcta");
  expect(/Elección individual · Anuncio manual · Secreto/.test(preview), "vista previa jurado secreto/manual");
  await h.shot(org, "01-config-form.png", { fullPage: true });
  await page.getByRole("button", { name: "Crear torneo", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/tournament" && !!url.searchParams.get("id"), { timeout: 20000 });
  await h.waitHydrated(page);
  const id = new URL(page.url()).searchParams.get("id");
  expect(!!id, "torneo creado con id");
  h.ctx.tournamentId = id;
  let tournament = await h.getTournament(id);
  const typeOk = tournament.type === type;
  expect(typeOk, `tipo persistido ${type}`);
  expect(tournament.status === "setup" && tournament.capacity === 8 &&
    tournament.bracketMode === "manual" &&
    tournament.participants.map((p) => p.alias).join(",") === MC.join(",") &&
    tournament.judgeTable?.seats?.join(",") === BASE_TABLE.join(",") &&
    sameJson(tournament.judgeTable?.rules, EXPECTED_RULES),
    `torneo=${id}, 8 MC, reglas por entradas y mesa base persistidas`);
  h.subcheck("configuracion-creada", true,
    `torneo=${id}, tipo=${type}, 8 MC, 2 entradas por MC, voto secreto, anuncio manual, mesa base ${BASE_TABLE_TEXT}`);

  // Excepción de semifinal mediante controles visibles.
  await page.getByRole("button", { name: "Configurar mesa", exact: true }).click();
  await page.getByLabel("Jueces titulares", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("checkbox", { name: "Semifinal", exact: true }).check();
  await h.fillField(page.getByLabel("Jueces · Semifinal", { exact: true }), SEMI_TABLE.join("\n"));
  await page.getByLabel("Método · Semifinal", { exact: true }).selectOption("free");
  await page.getByRole("button", { name: "Guardar mesa", exact: true }).click();
  await page.getByText("Cambios guardados", { exact: true }).waitFor();
  tournament = await waitFor(async () => {
    const t = await h.getTournament(id);
    return t.judgeTable?.exceptions?.Semifinal?.method === "free" &&
      t.judgeTable.exceptions.Semifinal.seats.join(",") === SEMI_TABLE_TEXT ? t : null;
  }, "excepción Semifinal persistida");
  expect(sameJson(tournament.judgeTable.rules, EXPECTED_RULES), "reglas base intactas");
  expect(await page.getByText(`Semifinal · ${SEMI_TABLE.join(", ")} · Voto libre`, { exact: true }).isVisible(),
    "resumen de Semifinal visible");
  await h.shot(org, "02-mesa-configurada.png", { fullPage: true });

  await page.getByRole("button", { name: "Ver invitaciones personales", exact: true }).click();
  for (const alias of BASE_TABLE) {
    const field = page.getByLabel(alias, { exact: true });
    await field.waitFor({ state: "visible" });
    const value = await field.inputValue();
    const url = new URL(value);
    expect(url.origin === h.web && url.pathname === "/tournament" && url.searchParams.get("id") === id &&
      url.hash.startsWith("#judge=") && url.hash.includes("&pass="), `enlace privado de ${alias} bien formado`);
    h.ctx.judgeLinks[alias] = value;
  }
  h.subcheck("enlaces-personales", BASE_TABLE.every((alias) => !!h.ctx.judgeLinks[alias]), "5 enlaces privados en memoria");

  await page.getByRole("button", { name: "Confirmar titulares", exact: true }).click();
  await waitFor(async () => (await h.getTournament(id)).registrationClosed === true, "inscripción cerrada");
  await page.getByRole("button", { name: "Sortear", exact: true }).click();
  await waitFor(async () => {
    const t = await h.getTournament(id);
    return t.drawOrder?.length === 8 && t.drawOrder.join(",") === t.participants.map((p) => p.userId).join(",");
  }, "sorteo guardado");
  for (let i = 0; i < MC.length; i++) {
    let guard = 0;
    for (;;) {
      const t = await h.getTournament(id);
      if (t.participants[i].alias === MC[i]) break;
      h.expectGuard(guard++, 30, `reordenar ${MC[i]}`);
      const target = MC[i];
      const from = t.participants.findIndex((p) => p.alias === target);
      expect(from > i, `${target} debe estar debajo de la posición ${i}`);
      await page.getByRole("button", { name: `Subir a ${target}`, exact: true }).click();
      await waitFor(async () => {
        const fresh = await h.getTournament(id);
        return fresh.participants.findIndex((p) => p.alias === target) === from - 1;
      }, `subir ${target}`);
    }
  }
  const fights = await h.bodyText(page);
  for (const [a, b] of [["A", "B"], ["C", "D"], ["E", "F"], ["G", "H"]]) {
    expect(new RegExp(`(^|\\s)${a}\\s*vs\\s*${b}(\\s|$)`).test(fights), `emparejamiento visible ${a} vs ${b}`);
  }
  await page.getByRole("button", { name: "Iniciar torneo", exact: true }).click();
  await page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ timeout: 30000 });
  await h.waitHydrated(page);
  tournament = await waitFor(async () => {
    const t = await h.getTournament(id);
    return t.status === "in_progress" && t.phases?.[0]?.battles?.length === 4 ? t : null;
  }, "torneo en curso");
  expect(tournament.phases[1].name === "Semifinal" && tournament.phases[2].name === "Final",
    "fases Cuartos, Semifinal y Final");
  if (type === "with_third_place") expect(tournament.thirdPlaceMatch !== undefined, "tercer puesto configurado al iniciar");
  if (type === "double_elimination") {
    expect(Array.isArray(tournament.losersPhases) && tournament.losersPhases.length === 4, "repesca con cuatro rondas para 8 MC");
    expect(tournament.grandFinal !== undefined, "gran final configurada al iniciar");
  }
  h.ctx.matches = tournament.phases.flatMap((phase) => phase.battles.map((m) => ({ ...m })));
  h.ctx.tournament = tournament;
  h.log("organizer", "torneo-iniciado", `torneo=${id} tipo=${type} 8 MC; mesas base y excepción Semifinal; 4 salas de cuartos`);
  await h.shot(org, "03-torneo-en-curso.png", { fullPage: true });
  return tournament;
}

async function mobileStart(h) {
  if (h.profile !== "M") return;
  const org = h.ctx.actors.organizer;
  const alba = h.ctx.actors.J1;
  const diego = h.ctx.actors.standby;
  expect(org.mobile === true && org.isMobile === true && org.hasTouch === true &&
    org.viewport.width === 390 && org.viewport.height === 844, "organizador M 390×844 con isMobile y táctil");
  expect(alba.mobile === true && alba.isMobile === true && alba.hasTouch === true &&
    alba.viewport.width === 360 && alba.viewport.height === 800, "Alba M 360×800 con isMobile y táctil");
  expect(diego.mobile === true && diego.isMobile === true && diego.hasTouch === true &&
    diego.viewport.width === 412 && diego.viewport.height === 915, "Diego M 412×915 con isMobile y táctil");
  await h.auditMobile(org, "gestion-configuracion");
  await h.rotateMobile(org, "gestion-configuracion");
  h.subcheck("emulacion-movil", true,
    "Chrome real con emulación: organizador 390×844, Alba 360×800, Diego 412×915; isMobile y hasTouch activos; auditoría y rotación sin desbordamiento");
}

async function fillAndVoteTarget(h, { table, target, host, org = null, monitorProgress = false, rounds = 2 }) {
  const bid = h.ctx.battleId;
  for (const alias of table) {
    const actor = actorForJudge(h, alias);
    if (actor.state?.id !== bid || actor.state?.roundPhase !== "voting") {
      await h.waitState(actor, (b) => b.id === bid && b.roundPhase === "voting", `${alias}: votación`, 15000);
    }
    if (!h.ownSheet(actor.state, actor)) await h.waitState(actor, (b) => b.id === bid && h.ownSheet(b, actor), `${alias}: planilla`, 10000);
    if (h.ownSheet(actor.state, actor).method !== "free") await h.fillPlanillaForTarget(actor, target, { rounds });
  }
  const targets = Object.fromEntries(table.map((alias) => [alias, target]));
  await h.voteTable({ table, targets, host, org, battleId: bid, monitorProgress });
  return targets;
}

async function waitMatchWinner(h, phaseName, matchIndex, targetAlias, timeout = 20000) {
  const t = await h.waitTournament((current) => {
    const match = findMatch(current, phaseName, matchIndex);
    const pid = current.participants.find((p) => p.alias === targetAlias)?.userId;
    return !!match?.winnerId && match.winnerId === pid;
  }, `${phaseName} #${matchIndex + 1}: ganador ${targetAlias}`, timeout);
  h.log(null, "cuadro-ganador", `${phaseName} #${matchIndex + 1}: ${targetAlias} registrado una vez`);
  return findMatch(t, phaseName, matchIndex);
}

async function playCleanMatch(h, { phaseName = "Cuartos de final", matchIndex = 0, table = BASE_TABLE, target, forcedMethod }) {
  const org = h.ctx.actors.organizer;
  const host = h.ctx.actors.host;
  const match = await matchInfo(h, phaseName, matchIndex);
  expect(match.pair.includes(target), `${target} pertenece a ${match.pair.join("–")}`);
  await h.openRoom(match);
  await h.prepareLobby({
    match, table,
    methods: forcedMethod ? { ...METHODS, ...Object.fromEntries(table.map((alias) => [alias, forcedMethod])) } : METHODS,
    forcedMethod, start: true,
  });
  await h.driveEntriesUi(host, match.battleId, { first: match.pair[0], second: match.pair[1], rounds: 2 });
  await fillAndVoteTarget(h, { table, target, host, monitorProgress: false });
  const result = await h.announceFromHost(host, table, 1);
  expect(result.winnerId === h.participantIdOf(host.state, target), `${phaseName} #${matchIndex + 1}: gana ${target}`);
  await h.continueToResult(host, table);
  await waitMatchWinner(h, phaseName, matchIndex, target);
  await h.returnToPanel(org);
  return { match: await matchInfo(h, phaseName, matchIndex), result };
}

function trackMyRooms(page) {
  const events = [];
  page.on("response", (response) => {
    try {
      if (!response.url().includes("/jury/my-rooms") || response.request().method() !== "POST") return;
      const entry = { at: Date.now(), status: response.status(), ids: null };
      events.push(entry);
      response.json().then((ids) => { entry.ids = Array.isArray(ids) ? ids.slice() : null; }).catch(() => {});
    } catch {}
  });
  return events;
}

async function substituteAlbaInC1(h, { reason = REPLICA_REASON, closeAlba = true } = {}) {
  const org = h.ctx.actors.organizer;
  const host = h.ctx.actors.host;
  const alba = h.ctx.actors.J1;
  const c1 = await matchInfo(h, "Cuartos de final", 0);
  await h.returnToPanel(org);
  await h.selectMonitorMatch(org, "Cuartos de final", 0);
  await h.waitMonitor(org, /Alba En línea/, "Alba en línea antes del cambio");
  if (closeAlba) await h.closeActorPage(alba);
  const offlinePolls = await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === c1.battleId &&
    room.stage === "lobby" &&
    room.seats.find((s) => s.alias === "Alba")?.connection === "offline" &&
    room.seats.find((s) => s.alias === "Alba")?.ready === true),
    "Alba desconectada y aún en la mesa", { count: 2, timeout: 30000 });
  await h.waitMonitor(org, /Alba · Sin conexión/, "Alba sin conexión en el panel");
  const incidentsBefore = h.incidentCount(c1.battleId);
  const confirmText = await confirmAndWaitContingency(h, org, {
    alias: "Alba", next: "Diego", reason, accept: true,
    expectText: /¿Sustituir a Alba por Diego solo en este cruce\? Se revocará el acceso anterior\./,
  });
  expect(confirmText.includes("Se revocará el acceso anterior"), "diálogo de sustitución comprobado");
  const link = await h.readContingencyLink(org);
  const linkUrl = new URL(link);
  const linkHash = new URLSearchParams(linkUrl.hash.slice(1));
  expect(linkUrl.origin === h.web && linkUrl.pathname === "/tournament" &&
    linkUrl.searchParams.get("id") === h.ctx.tournamentId &&
    linkHash.get("room") === c1.battleId && linkHash.get("judge") === "Diego" && !!linkHash.get("pass"),
    "enlace privado nuevo del cruce para Diego");
  const hostState = await h.waitState(host, (b) => b.id === c1.battleId && b.status === "lobby" &&
    b.mode.table?.seats?.join(",") === "Diego,Bruno,Cata,Dante,Eva" && !b.judges.some((j) => j.alias === "Alba"),
    "host ve la mesa sustituta sin Alba", 12000);
  expect(h.incidentCount(c1.battleId) === incidentsBefore + 1, "un único incidente de sustitución");
  return { c1, link, hostState, offlinePolls: offlinePolls.length, incidentsBefore };
}

async function reconnectEveryoneAfterRestart(h, { bid, restartAt, alba }) {
  const host = h.ctx.actors.host;
  const spectator = h.ctx.actors.spectator;
  await h.reconnectAfterRestart(host, bid, restartAt, `${h.web}/battle/${bid}`);
  for (const alias of ["Bruno", "Cata", "Dante", "Eva"]) {
    const actor = actorForJudge(h, alias);
    const state = await h.reconnectAfterRestart(actor, bid, restartAt, `${h.web}/battle/${bid}`);
    const sheet = h.ownSheet(state, actor);
    expect(state.status === "lobby" && sheet?.method === METHODS[alias] && sheet.ready === true &&
      Object.keys(sheet.notes || {}).length === 0 && !sheet.vote,
      `${alias}: método y preparación persisten; planilla limpia`);
  }
  await h.reconnectAfterRestart(spectator, bid, restartAt, `${h.web}/battle/${bid}`);
  await h.reopenActorPage(alba, h.ctx.judgeLinks.Alba);
  await alba.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
  await waitFor(() => !alba.page.url().includes("#judge="), "Alba: enlace personal procesado", 8000);
}

async function assertAlbaHasNoC1Button(h, alba, c1, c2) {
  await waitCardButtonCount(alba.page, "Cuartos de final", 0, "Juzgar como Alba", 0, 20000);
  await waitCardButtonCount(alba.page, "Cuartos de final", 1, "Juzgar como Alba", 1, 20000);
  const c1Count = await cardButtonCount(alba.page, "Cuartos de final", 0, "Juzgar como Alba");
  const c2Count = await cardButtonCount(alba.page, "Cuartos de final", 1, "Juzgar como Alba");
  expect(c1Count === 0 && c2Count === 1,
    `Alba: C1 sin «Juzgar como Alba» (${c1Count}) y C2 con acceso (${c2Count})`);
  return { c1Count, c2Count };
}

async function finishTournamentToChampion(h, { firstSemiTarget = "A", secondSemiTarget = "E", finalTarget = "A" } = {}) {
  const org = h.ctx.actors.organizer;
  // Semifinales con mesa especial de tres y voto libre.
  await playCleanMatch(h, { phaseName: "Semifinal", matchIndex: 0, table: SEMI_TABLE, forcedMethod: "free", target: firstSemiTarget });
  let t = await h.refreshTournament();
  const final0 = t.phases[2].battles[0];
  const pidFirst = t.participants.find((p) => p.alias === firstSemiTarget).userId;
  expect(final0.mc1Id === pidFirst && !final0.mc2Id && !final0.battleId,
    "tras la primera semifinal solo hay un finalista y la final aún no tiene sala");
  // Recarga y verificación de ganador persistente y avance único.
  await h.goto(org, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
  await h.waitHydrated(org.page);
  await org.page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
  t = await h.refreshTournament();
  const semi0 = t.phases[1].battles[0];
  expect(semi0.winnerId === pidFirst, "ganador de la semifinal 0 persiste tras recargar");
  const finalAfterReload = t.phases[2].battles[0];
  const occurrences = [finalAfterReload.mc1Id, finalAfterReload.mc2Id].filter((id) => id === pidFirst).length;
  expect(occurrences === 1, `avance único de ${firstSemiTarget} a la final tras recargar (${occurrences})`);
  expect(!finalAfterReload.battleId, "la final sigue sin sala con una sola semifinal cerrada");
  await h.shot(org, "40-recta-final-tras-recarga.png", { fullPage: true });

  await playCleanMatch(h, { phaseName: "Semifinal", matchIndex: 1, table: SEMI_TABLE, forcedMethod: "free", target: secondSemiTarget });
  await waitFor(async () => {
    const cur = await h.getTournament(h.ctx.tournamentId);
    return !!cur.phases[2].battles[0].battleId && !!cur.phases[2].battles[0].mc1Id && !!cur.phases[2].battles[0].mc2Id;
  }, "final habilitada con ambos finalistas", 20000);

  // La final vuelve a la mesa de titulares.
  const finalMatch = await matchInfo(h, "Final", 0);
  await h.openRoom(finalMatch);
  const finalLobby = await h.waitState(org, (b) => b.id === finalMatch.battleId && b.status === "lobby",
    "final en lobby", 15000);
  const finalSeats = finalLobby.mode.table?.seats?.join(",");
  expect(finalSeats === BASE_TABLE_TEXT, `la final usa la mesa de titulares (${finalSeats})`);
  h.subcheck("final-titulares", true, `mesa de la final: ${finalSeats}`);
  await h.prepareLobby({ match: finalMatch, table: BASE_TABLE, methods: METHODS, start: true });
  await h.driveEntriesUi(h.ctx.actors.host, finalMatch.battleId,
    { first: finalMatch.pair[0], second: finalMatch.pair[1], rounds: 2 });
  await fillAndVoteTarget(h, { table: BASE_TABLE, target: finalTarget, host: h.ctx.actors.host, monitorProgress: false });
  const finalResult = await h.announceFromHost(h.ctx.actors.host, BASE_TABLE, 1);
  expect(finalResult.winnerId === h.participantIdOf(h.ctx.actors.host.state, finalTarget),
    `la final la gana ${finalTarget}`);
  await h.continueToResult(h.ctx.actors.host, BASE_TABLE);
  await waitMatchWinner(h, "Final", 0, finalTarget);
  await h.returnToPanel(org);
  t = await h.refreshTournament();
  const championPid = t.participants.find((p) => p.alias === finalTarget).userId;
  expect(t.status === "finished" && t.winnerId === championPid, `campeón único ${finalTarget}`);
  const finals = t.phases[2].battles.filter((m) => m.winnerId === championPid).length;
  expect(finals === 1, "un único registro de campeón en la final");
  return { champion: finalTarget, finalSeats, finalBattleId: finalMatch.battleId };
}

async function countTournamentBattles(h) {
  return Number(h.psqlRead(`SELECT count(*) FROM live_battles WHERE mode_config->'table'->>'tournamentId'='${h.ctx.tournamentId}';`));
}

const CASES = {
  A1: {
    precondicion: "Torneo de 8 MC con mesa base de cinco; C1 en preparación con los cinco jueces listos; Alba con su vista del torneo ya abierta.",
    pasos: "Sustituir a Alba por Diego en C1 desde el panel; en la vista ya abierta de Alba recuperar foco y esperar el refresco; reabrir su enlace personal y esperar dos ciclos de actualización de my-rooms; comprobar tarjetas de C1 y C2.",
    esperado: "Solo en C1 falta «Juzgar como Alba»; C2 (y los demás cruces propios) sigue disponible; la vista ya abierta se actualiza al recuperar foco sin recargar.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const alba = h.ctx.actors.J1;
      await createTournamentM05(h);
      await mobileStart(h);
      const c1 = await matchInfo(h, "Cuartos de final", 0);
      const c2 = await matchInfo(h, "Cuartos de final", 1);
      await h.openRoom(c1);
      await h.prepareLobby({ match: c1, table: BASE_TABLE, methods: METHODS, start: false });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.waitMonitor(org, /Alba En línea/, "Alba en línea antes de salir de la sala");
      // Vista ya abierta de Alba (sin recargarla después de la sustitución).
      await h.goto(alba, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await alba.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
      const refreshEvents = trackMyRooms(alba.page);
      await waitFor(() => refreshEvents.some((e) => e.ids?.includes(c1.battleId)),
        "my-rooms inicial de Alba incluye C1", 15000);
      await waitCardButtonCount(alba.page, "Cuartos de final", 0, "Juzgar como Alba", 1);
      await waitCardButtonCount(alba.page, "Cuartos de final", 1, "Juzgar como Alba", 1);
      await h.shot(alba, "05-alba-vista-abierta-antes.png", { fullPage: true });

      const offlinePolls = await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === c1.battleId &&
        room.stage === "lobby" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" &&
        room.seats.find((s) => s.alias === "Alba")?.ready === true),
        "Alba desconectada de la sala y aún en la mesa", { count: 2, timeout: 30000 });
      await h.waitMonitor(org, /Alba · Sin conexión/, "Alba sin conexión en el panel");
      const confirmText = await confirmAndWaitContingency(h, org, {
        alias: "Alba", next: "Diego", reason: REPLICA_REASON, accept: true,
        expectText: /¿Sustituir a Alba por Diego solo en este cruce\? Se revocará el acceso anterior\./,
      });
      expect(confirmText.includes("Se revocará el acceso anterior"), "diálogo de sustitución comprobado");
      const link = await h.readContingencyLink(org);
      expect(new URL(link).hash.includes("judge=Diego"), "enlace nuevo para Diego emitido");
      await h.waitState(h.ctx.actors.host, (b) => b.id === c1.battleId && b.status === "lobby" &&
        b.mode.table?.seats?.join(",") === "Diego,Bruno,Cata,Dante,Eva" && !b.judges.some((j) => j.alias === "Alba"),
        "host ve mesa sustituta", 12000);

      // Foco en la vista ya abierta: debe provocar una nueva consulta de plazas.
      const focusAt = Date.now();
      const helper = await alba.context.newPage();
      await helper.goto("about:blank");
      await helper.bringToFront();
      await alba.page.bringToFront();
      let focusPath = "bringToFront";
      try {
        await waitFor(() => refreshEvents.some((e) => e.at >= focusAt),
          "my-rooms tras recuperar foco (bringToFront)", 2500);
      } catch {
        focusPath = "focus-event";
        await alba.page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await waitFor(() => refreshEvents.some((e) => e.at >= focusAt),
          "my-rooms tras recuperar foco (evento focus)", 2500);
      }
      const focusEntry = refreshEvents.find((e) => e.at >= focusAt);
      await waitFor(() => focusEntry.ids && !focusEntry.ids.includes(c1.battleId) && focusEntry.ids.includes(c2.battleId),
        "my-rooms tras foco excluye C1 e incluye C2", 5000);
      await waitCardButtonCount(alba.page, "Cuartos de final", 0, "Juzgar como Alba", 0, 5000);
      await waitCardButtonCount(alba.page, "Cuartos de final", 1, "Juzgar como Alba", 1, 5000);
      await helper.close();
      h.subcheck("vista-abierta-foco", true,
        `la vista abierta de Alba consultó my-rooms ${focusEntry.at - focusAt} ms después de recuperar foco (${focusPath}); C1 quedó sin botón y C2 lo mantuvo`);
      await h.shot(alba, "06-alba-vista-abierta-tras-foco.png", { fullPage: true });

      // Reabrir el enlace personal y esperar dos ciclos de actualización.
      // Se cierra la pestaña ya abierta para que el enlace se cargue como documento nuevo.
      await h.closeActorPage(alba);
      const reopenAt = Date.now();
      await h.reopenActorPage(alba, h.ctx.judgeLinks.Alba);
      const reopenedEvents = trackMyRooms(alba.page);
      await alba.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
      await waitFor(() => !alba.page.url().includes("#judge="), "Alba: enlace personal procesado", 8000);
      await waitFor(() => reopenedEvents.filter((e) => e.at >= reopenAt && e.status === 200).length >= 2,
        "dos ciclos de my-rooms tras reabrir el enlace personal", 18000);
      const cycles = reopenedEvents.filter((e) => e.at >= reopenAt && e.status === 200);
      const last = cycles.at(-1);
      expect(last.ids && !last.ids.includes(c1.battleId) && last.ids.includes(c2.battleId),
        "my-rooms tras dos ciclos: C1 fuera, C2 dentro");
      const access = await assertAlbaHasNoC1Button(h, alba, c1, c2);
      const c3Count = await cardButtonCount(alba.page, "Cuartos de final", 2, "Juzgar como Alba");
      const c4Count = await cardButtonCount(alba.page, "Cuartos de final", 3, "Juzgar como Alba");
      expect(c3Count === 1 && c4Count === 1, "Alba conserva acceso a los otros dos cuartos");
      await h.shot(alba, "07-alba-enlace-personal-tras-dos-ciclos.png", { fullPage: true });
      h.assertNoPrivacyViolations("A1");
      return {
        observado: `Sustitución de Alba por Diego confirmada en C1 con el enlace nuevo emitido; el host vio la mesa Diego/Bruno/Cata/Dante/Eva sin Alba. La vista del torneo que Alba ya tenía abierta se actualizó al recuperar foco (${focusPath}, ${focusEntry.at - focusAt} ms): my-rooms excluyó C1 e incluyó C2 y el botón «Juzgar como Alba» desapareció solo de C1. Al reabrir su enlace personal y esperar dos ciclos de my-rooms (${cycles.length} respuestas 200), C1 quedó con ${access.c1Count} botones y C2 con ${access.c2Count}; C3 y C4 también conservaron acceso. ${offlinePolls.length} sondeos del panel registraron a Alba sin conexión y aún en la mesa antes de la sustitución.`,
        subchecks: [
          { name: "vista-abierta-foco", ok: true },
          { name: "dos-ciclos-my-rooms", ok: true },
          { name: "solo-C1-sin-acceso", ok: true },
        ],
      };
    },
  },

  A2: {
    precondicion: "Torneo de 8 MC; C1 en preparación con los cinco jueces listos; Alba se sustituye por Diego en C1; el público y las dos salidas están abiertos.",
    pasos: "Diego entra desde la invitación del cruce, elige método y confirma preparación; se comprueba una sola plaza; Alba intenta recuperar su sesión anterior en C1 y debe fallar; se juega el torneo completo hasta la final con mesa de titulares y se revisa la privacidad del público.",
    esperado: "Diego ocupa una sola plaza y confirma su método; la sesión anterior de Alba no recupera C1; la final vuelve a Alba/Bruno/Cata/Dante/Eva; el público no recibe notas, votos ni enlaces privados; un único resultado por cruce y un único campeón.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const alba = h.ctx.actors.J1;
      const diego = h.ctx.actors.standby;
      const pub = h.ctx.actors.spectator;
      await createTournamentM05(h);
      await mobileStart(h);
      const c1 = await matchInfo(h, "Cuartos de final", 0);
      await h.openRoom(c1);
      await h.prepareLobby({ match: c1, table: BASE_TABLE, methods: METHODS, start: false });
      const { link } = await substituteAlbaInC1(h, { reason: "Desconexión prolongada" });
      await h.openOutputs(c1.battleId);
      await h.openRoom(c1);
      await h.joinJudgeViaSubstitutionLink(diego, link, c1.battleId, "Diego");
      const diegoState = await h.waitState(diego, (b) => b.id === c1.battleId && b.judges?.filter((j) => j.alias === "Diego").length === 1,
        "Diego único en la mesa", 12000);
      expect(!h.ownSheet(diegoState, diego), "Diego entra limpio, sin planilla heredada");
      await h.chooseMethodAndReady(diego, "sum", { ready: true });
      expect(h.ownSheet(diego.state, diego)?.method === "sum" && h.ownSheet(diego.state, diego)?.ready === true,
        "Diego confirma Puntaje acumulado y preparación");
      const judgeRows = h.psqlRead(`SELECT count(*) || '|' || count(distinct alias) || '|' || count(*) FILTER (WHERE alias='Diego') FROM live_battle_judges WHERE room_id='${c1.battleId}';`).split("|").map(Number);
      expect(judgeRows[0] === 5 && judgeRows[1] === 5 && judgeRows[2] === 1,
        `PostgreSQL: cinco asientos únicos y un solo Diego (${judgeRows.join("/")})`);
      const hostAfterDiego = await h.waitState(h.ctx.actors.host, (b) => b.id === c1.battleId && b.judges.length === 5 &&
        b.judges.filter((j) => j.alias === "Diego").length === 1 && !b.judges.some((j) => j.alias === "Alba"),
        "host confirma cinco jueces con un solo Diego", 10000);
      expect(hostAfterDiego.mode.table.seats.join(",") === "Diego,Bruno,Cata,Dante,Eva", "mesa C1 Diego/Bruno/Cata/Dante/Eva");
      if (h.profile === "M") {
        await h.auditMobile(diego, "suplente-movil");
        await h.rotateMobile(diego, "suplente-movil");
        await h.rotateMobile(org, "gestion-sustitucion");
      }

      // Intento de recuperar la sesión anterior de Alba en C1.
      await h.reopenActorPage(alba, h.ctx.judgeLinks.Alba);
      await alba.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
      await waitFor(() => !alba.page.url().includes("#judge="), "Alba: enlace personal procesado", 8000);
      await assertAlbaHasNoC1Button(h, alba, c1, await matchInfo(h, "Cuartos de final", 1));
      await h.goto(alba, `${h.web}/battle/${c1.battleId}`);
      await h.waitHydrated(alba.page);
      // La sesión revocada falla; según el tiempo de respuesta del servidor la UI puede
      // mostrar el rechazo explícito o el aviso de tiempo agotado. En ambos casos queda
      // en la pantalla «No se pudo entrar a la sala» y no obtiene plaza ni sesión.
      await alba.page.getByRole("heading", { name: "No se pudo entrar a la sala", exact: true })
        .waitFor({ state: "visible", timeout: 30000 });
      const rejectText = normalizeText(await alba.page.getByRole("alert").first().innerText());
      expect(/no respondió a tiempo|Esta plaza no está disponible|Sesión no encontrada|invitación/i.test(rejectText),
        `mensaje de rechazo inesperado al recuperar la sesión anterior: ${rejectText}`);
      expect(!alba.state?.judges?.some((j) => j.alias === "Alba") && !alba.state?.members?.some((m) => m.alias === "Alba" && m.connected),
        "Alba no recupera plaza ni sesión en C1");
      const hostAfterAttempt = await h.waitState(h.ctx.actors.host, (b) => b.id === c1.battleId && b.judges.length === 5 &&
        b.judges.filter((j) => j.alias === "Diego").length === 1 && !b.judges.some((j) => j.alias === "Alba"),
        "la mesa sigue con Diego tras el intento de Alba", 8000);
      expect(hostAfterAttempt.mode.table.seats.join(",") === "Diego,Bruno,Cata,Dante,Eva", "mesa intacta tras el intento fallido de Alba");
      expect(!hostAfterAttempt.members?.some((m) => m.alias === "Alba" && m.connected),
        "Alba no queda conectada como miembro tras el intento fallido");
      h.subcheck("alba-no-recupera-C1", true,
        `Alba sin botón en C1 y, al navegar a la sala con su sesión anterior, rechazo visible: «${normalizeText(rejectText).slice(0, 140)}»`);

      // Cierre de C1 con Diego.
      await h.openRoom(c1);
      await h.startBattle();
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.driveEntriesUi(h.ctx.actors.host, c1.battleId, { first: c1.pair[0], second: c1.pair[1], rounds: 2 });
      await fillAndVoteTarget(h, { table: ["Diego", "Bruno", "Cata", "Dante", "Eva"], target: "A", host: h.ctx.actors.host, monitorProgress: false });
      await h.assertOutputsPrivacy("A2 C1 antes de anunciar", { allowWinner: false });
      const pubTextBefore = await h.actorText(pub);
      expect(!/Juzgar como|Invitación privada|Voto confirmado y conservado|Registro de incidencias/.test(pubTextBefore),
        "el público no ve enlaces privados ni controles del jurado");
      const pubLinks = await pub.page.locator('a[href*="judge="], a[href*="pass="], input[value*="judge="]').count();
      expect(pubLinks === 0, "el público no recibe enlaces privados en su DOM");
      expect(!pub.state?.preview && (!pub.state?.jury?.sheets || Object.keys(pub.state.jury.sheets).length === 0),
        "el público no recibe notas ni vista previa por WebSocket");
      const c1Result = await h.announceFromHost(h.ctx.actors.host, ["Diego", "Bruno", "Cata", "Dante", "Eva"], 1);
      expect(c1Result.judgeVotes.length === 5 && c1Result.winnerId === h.participantIdOf(h.ctx.actors.host.state, "A"),
        "C1: A gana con cinco votos y Diego en la mesa");
      await h.assertOutputsPrivacy("A2 C1 anunciada", { allowWinner: true });
      await h.continueToResult(h.ctx.actors.host, ["Diego", "Bruno", "Cata", "Dante", "Eva"]);
      await waitMatchWinner(h, "Cuartos de final", 0, "A");
      await h.returnToPanel(org);
      const c1Counts = h.battleCounts(c1.battleId);
      expect(c1Counts.savedVotes === 5 && c1Counts.officialResults === 1, "C1: cinco votos y un resultado oficial");
      h.subcheck("publico-sin-privados", true,
        "público y salidas sin notas, votos, vista previa, enlaces privados ni controles; C1 con 5 votos y 1 resultado oficial");

      // Resto de cuartos con la mesa base de cinco.
      await playCleanMatch(h, { matchIndex: 1, target: "D" });
      await playCleanMatch(h, { matchIndex: 2, target: "E" });
      await playCleanMatch(h, { matchIndex: 3, target: "G" });
      await h.waitTournament((t) => t.currentPhaseIndex === 1 && !!t.phases[1]?.battles?.[0]?.battleId && !!t.phases[1]?.battles?.[1]?.battleId,
        "cuartos completos y dos semifinales activas");
      const semi0 = await matchInfo(h, "Semifinal", 0);
      expect(semi0.pair.join("–") === "A–D", "semifinal 0 A–D");
      const semi1 = await matchInfo(h, "Semifinal", 1);
      expect(semi1.pair.join("–") === "E–G", "semifinal 1 E–G");
      // Semifinal 0: Alba vuelve a la mesa de tres titulares.
      await h.openRoom(semi0);
      const semiLobby = await h.waitState(org, (b) => b.id === semi0.battleId && b.status === "lobby", "semifinal 0 en lobby", 12000);
      expect(semiLobby.mode.table.seats.join(",") === SEMI_TABLE_TEXT, "semifinal usa Alba/Bruno/Cata");
      await h.prepareLobby({ match: semi0, table: SEMI_TABLE, forcedMethod: "free", start: true });
      await h.driveEntriesUi(h.ctx.actors.host, semi0.battleId, { first: semi0.pair[0], second: semi0.pair[1], rounds: 2 });
      await fillAndVoteTarget(h, { table: SEMI_TABLE, target: "A", host: h.ctx.actors.host, monitorProgress: false });
      const semi0Result = await h.announceFromHost(h.ctx.actors.host, SEMI_TABLE, 1);
      expect(semi0Result.winnerId === h.participantIdOf(h.ctx.actors.host.state, "A") && semi0Result.judgeVotes.length === 3,
        "semifinal 0: A gana con tres votos");
      await h.continueToResult(h.ctx.actors.host, SEMI_TABLE);
      await waitMatchWinner(h, "Semifinal", 0, "A");
      await h.returnToPanel(org);

      await playCleanMatch(h, { phaseName: "Semifinal", matchIndex: 1, table: SEMI_TABLE, forcedMethod: "free", target: "E" });
      await waitFor(async () => {
        const cur = await h.getTournament(h.ctx.tournamentId);
        return !!cur.phases[2].battles[0].battleId && !!cur.phases[2].battles[0].mc1Id && !!cur.phases[2].battles[0].mc2Id;
      }, "final creada con A y E", 20000);
      const finalMatch = await matchInfo(h, "Final", 0);
      expect(finalMatch.pair.join("–") === "A–E", "final A–E");
      await h.openRoom(finalMatch);
      const finalLobby = await h.waitState(org, (b) => b.id === finalMatch.battleId && b.status === "lobby", "final en lobby", 12000);
      const finalSeats = finalLobby.mode.table.seats.join(",");
      expect(finalSeats === BASE_TABLE_TEXT, `la final vuelve a los titulares (${finalSeats})`);
      await h.prepareLobby({ match: finalMatch, table: BASE_TABLE, methods: METHODS, start: true });
      await h.driveEntriesUi(h.ctx.actors.host, finalMatch.battleId, { first: finalMatch.pair[0], second: finalMatch.pair[1], rounds: 2 });
      await fillAndVoteTarget(h, { table: BASE_TABLE, target: "A", host: h.ctx.actors.host, monitorProgress: false });
      const finalResult = await h.announceFromHost(h.ctx.actors.host, BASE_TABLE, 1);
      expect(finalResult.winnerId === h.participantIdOf(h.ctx.actors.host.state, "A") && finalResult.judgeVotes.length === 5,
        "final: A campeón con cinco votos");
      await h.continueToResult(h.ctx.actors.host, BASE_TABLE);
      await waitMatchWinner(h, "Final", 0, "A");
      await h.returnToPanel(org);
      const t = await h.refreshTournament();
      const pidA = t.participants.find((p) => p.alias === "A").userId;
      expect(t.status === "finished" && t.winnerId === pidA, "torneo finalizado con campeón único A");
      const totalBattles = await countTournamentBattles(h);
      expect(totalBattles === 7, `siete salas para el torneo (${totalBattles})`);
      const officialCounts = [];
      for (const m of [...t.phases[0].battles, ...t.phases[1].battles, ...t.phases[2].battles]) {
        const c = h.battleCounts(m.battleId);
        officialCounts.push(c.officialResults);
        expect(c.officialResults === 1, `resultado oficial único en ${m.battleId}`);
      }
      expect(officialCounts.every((n) => n === 1), "un resultado oficial por cruce");
      h.subcheck("final-titulares", true, `final con mesa ${finalSeats}; campeón A; 7 salas y un resultado oficial por cruce`);
      h.assertNoPrivacyViolations("A2");
      return {
        observado: `Diego entró desde la invitación del cruce, eligió Puntaje acumulado y confirmó preparación: cinco asientos únicos en PostgreSQL y un solo Diego. Alba, desde su enlace personal, ya no tenía botón «Juzgar como Alba» en C1; al navegar a la sala con su sesión anterior el rechazo visible fue «${normalizeText(rejectText).slice(0, 140)}» y la mesa siguió Diego/Bruno/Cata/Dante/Eva. El público no vio notas, votos, vista previa, controles ni enlaces privados (0 hallazgos de privacidad, 0 enlaces privados en su DOM, 0 planillas en su WebSocket). C1 se cerró con Diego y A ganó 5–0. Tras el resto de cuartos, las semifinales usaron Alba/Bruno/Cata (voto libre) y la final volvió a la mesa de titulares ${finalSeats}; A fue campeón único. Siete salas, un resultado oficial por cruce.`,
      };
    },
  },

  B1: {
    precondicion: "C1 en preparación con cinco jueces; Alba se sustituye por Diego y se reinicia la API propia conservando PostgreSQL; Diego aún no entró.",
    pasos: "Confirmar sustitución, registrar PID anterior, reiniciar la API, recargar el panel original, reconectar roles con sus sesiones, entrar Diego con su enlace y pulsar «Abrir sala» del monitor del panel; verificar respuesta 200, rol admin efectivo y estado inicial; iniciar y cerrar desde cero.",
    esperado: "PID nuevo; mesa sustituta e historial persisten; «Abrir sala» del panel responde 200 y deja al organizador como admin efectivo en lobby desde ronda 0; sin URL directa ni historial; el cruce se juega desde cero con cinco votos y un resultado oficial.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const alba = h.ctx.actors.J1;
      const diego = h.ctx.actors.standby;
      await createTournamentM05(h);
      await mobileStart(h);
      const c1 = await matchInfo(h, "Cuartos de final", 0);
      const c2 = await matchInfo(h, "Cuartos de final", 1);
      await h.openRoom(c1);
      const adminBefore = org.state.members.find((m) => m.roles?.includes("admin"));
      expect(!!adminBefore, "administrador titular identificado antes del reinicio");
      const orgAdminId = adminBefore.userId;
      await h.prepareLobby({ match: c1, table: BASE_TABLE, methods: METHODS, start: false });
      const { link, hostState } = await substituteAlbaInC1(h, { reason: "Desconexión prolongada" });
      expect(hostState.judges.length === 4 && hostState.judges.every((j) => j.alias !== "Alba"), "cuatro jueces presentes y Diego aún sin entrar");
      const incidentsBeforeRestart = h.incidentCount(c1.battleId);
      const oldPid = h.ctx.apiProcess.pid;
      const restartAt = Date.now();
      await h.restartApi("B1-sustitucion-sin-suplente");
      const newPid = h.ctx.apiProcess.pid;
      expect(newPid !== oldPid, `PID nuevo tras reinicio (${oldPid} → ${newPid})`);

      await h.goto(org, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await h.waitHydrated(org.page);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.waitMonitor(org, /Diego · Sin entrar/, "panel muestra a Diego en la mesa persistida");
      await h.waitMonitor(org, /Organización · Alba → Diego · Desconexión prolongada · Sustitución previa al inicio\./,
        "historial persistido de sustitución previa");
      expect(h.incidentCount(c1.battleId) === incidentsBeforeRestart, "un único incidente de sustitución tras reinicio");
      await reconnectEveryoneAfterRestart(h, { bid: c1.battleId, restartAt, alba });
      const hostRecovered = await h.waitState(h.ctx.actors.host, (b) => b.id === c1.battleId && b.status === "lobby" &&
        b.mode.table.seats.join(",") === "Diego,Bruno,Cata,Dante,Eva" && b.judges.length === 4 &&
        !b.judges.some((j) => j.alias === "Alba"), "host recupera lobby con mesa sustituta", 15000);
      expect(hostRecovered.mode.table.seats.join(",") === "Diego,Bruno,Cata,Dante,Eva", "mesa sustituta tras reinicio");
      await assertAlbaHasNoC1Button(h, alba, c1, c2);
      await h.joinJudgeViaSubstitutionLink(diego, link, c1.battleId, "Diego");
      const diegoState = await h.waitState(diego, (b) => b.id === c1.battleId && b.judges.filter((j) => j.alias === "Diego").length === 1,
        "Diego ocupa una sola plaza tras reinicio", 12000);
      expect(!h.ownSheet(diegoState, diego), "Diego entra limpio tras reinicio");
      await h.chooseMethodAndReady(diego, "fms", { ready: true });
      await h.waitState(h.ctx.actors.host, (b) => b.id === c1.battleId && b.status === "lobby" && b.judges.length === 5 &&
        b.mode.table.seats.join(",") === "Diego,Bruno,Cata,Dante,Eva", "sala completa para abrir desde el panel", 15000);

      // Abrir sala desde el botón del monitor del panel original (sin URL directa ni historial).
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      const monitor = h.monitorRoot(org.page);
      const monitorOpen = monitor.getByRole("button", { name: "Abrir sala", exact: true });
      await monitorOpen.waitFor({ state: "visible", timeout: 10000 });
      expect(!(await monitorOpen.isDisabled()), "Abrir sala del monitor habilitado");
      const accessPromise = org.page.waitForResponse((response) =>
        response.url().includes(`/api/tournaments/${h.ctx.tournamentId}/battles/${c1.battleId}/access`) &&
        response.request().method() === "POST", { timeout: 15000 });
      await monitorOpen.click();
      const accessResponse = await accessPromise;
      expect(accessResponse.status() === 200, `Abrir sala del panel respondió HTTP ${accessResponse.status()}`);
      const accessBody = await accessResponse.json();
      expect(typeof accessBody?.adminToken === "string" && accessBody.adminToken.length > 0, "respuesta de acceso con adminToken utilizable");
      await waitFor(() => org.page.url().includes(`/battle/${c1.battleId}`), "organizador entra a la sala desde el panel", 15000);
      await h.waitHydrated(org.page);
      h.ctx.battleId = c1.battleId;
      if (!h.ctx.battleIds.includes(c1.battleId)) h.ctx.battleIds.push(c1.battleId);
      const orgState = await h.waitState(org, (b) => b.id === c1.battleId &&
        b.members?.some((m) => m.userId === orgAdminId && m.roles?.includes("admin")),
        "organizador dentro de la sala", 20000);
      const orgMember = orgState.members.find((m) => m.userId === orgAdminId);
      expect(orgMember?.roles?.includes("admin"), "organizador con rol admin efectivo");
      expect(orgState.status === "lobby" && orgState.currentRound === 0 && orgState.roundPhase === "countdown" &&
        (orgState.roundResults || []).length === 0 && Object.keys(orgState.totalScores || {}).length === 0 &&
        !orgState.preview && orgState.replicaCount === 0, "sala restaurada arranca desde cero");
      expect(orgState.progress?.every((p) => !p.voted) && orgState.judges.length === 5 &&
        orgState.mode.table.seats.join(",") === "Diego,Bruno,Cata,Dante,Eva", "cinco jueces listos y sin votos previos");
      h.subcheck("abrir-sala-monitor-200-admin", true,
        `HTTP ${accessResponse.status()}; Host con rol admin; lobby ronda 0, sin resultados ni votos; PID ${oldPid} → ${newPid}`);
      await h.shot(org, "30-B1-sala-reabierta-desde-panel.png", { fullPage: true });

      await h.startBattle();
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.driveEntriesUi(h.ctx.actors.host, c1.battleId, { first: c1.pair[0], second: c1.pair[1], rounds: 2 });
      await fillAndVoteTarget(h, { table: ["Diego", "Bruno", "Cata", "Dante", "Eva"], target: "A", host: h.ctx.actors.host, monitorProgress: false });
      const result = await h.announceFromHost(h.ctx.actors.host, ["Diego", "Bruno", "Cata", "Dante", "Eva"], 1);
      expect(result.judgeVotes.length === 5 && result.winnerId === h.participantIdOf(h.ctx.actors.host.state, "A"), "A gana con cinco votos");
      await h.continueToResult(h.ctx.actors.host, ["Diego", "Bruno", "Cata", "Dante", "Eva"]);
      await waitMatchWinner(h, "Cuartos de final", 0, "A");
      const counts = h.battleCounts(c1.battleId);
      expect(counts.savedVotes === 5 && counts.officialResults === 1, "PostgreSQL: cinco votos y un resultado oficial");
      h.log(null, "b1-pids", `pid_anterior=${oldPid} pid_nuevo=${newPid}; counts=${JSON.stringify(counts)}`);
      h.assertNoPrivacyViolations("B1");
      return {
        observado: `Sustitución Alba→Diego confirmada en preparación y API reiniciada de verdad (PID ${oldPid} → ${newPid}) conservando PostgreSQL. El panel recargado mostró a Diego sin entrar y el historial fechado de la sustitución; host, Bruno, Cata, Dante, Eva y espectador reconectaron con sus sesiones (métodos y preparación intactos, planillas limpias) y Diego entró con su enlace nuevo y FMS. Al pulsar «Abrir sala» del monitor del panel, la petición de acceso respondió HTTP 200, el organizador entró a la sala con rol admin efectivo y estado lobby en ronda 0, sin resultados, votos ni vista previa. Se inició desde cero, se jugaron las dos rondas, A ganó con cinco votos y quedaron ${counts.savedVotes} votos y ${counts.officialResults} resultado oficial. No se usó URL directa, historial ni reingreso manual.`,
      };
    },
  },

  B2: {
    precondicion: "C1 en preparación con cinco jueces; Alba se sustituye por Diego y se reinicia la API propia; Diego entra con su enlace y la sala está completa.",
    pasos: "Abrir la sala desde la tarjeta del cuadro tras el reinicio; comprobar respuesta 200 y admin efectivo; intentar con una segunda identidad sin sesión de administrador de sala desplazar al titular; comprobar que un organizador de otro torneo no recibe acceso; cerrar el cruce y verificar un único resultado.",
    esperado: "La tarjeta del cuadro reabre la sala con admin efectivo; una segunda identidad sin token de sala no desplaza al administrador titular; otro organizador no obtiene acceso; al terminar hay un único resultado oficial.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const alba = h.ctx.actors.J1;
      const diego = h.ctx.actors.standby;
      await createTournamentM05(h);
      await mobileStart(h);
      const c1 = await matchInfo(h, "Cuartos de final", 0);
      const c2 = await matchInfo(h, "Cuartos de final", 1);
      await h.openRoom(c1);
      const adminBefore = org.state.members.find((m) => m.roles?.includes("admin"));
      expect(!!adminBefore, "administrador titular identificado antes del reinicio");
      const orgAdminId = adminBefore.userId;
      await h.prepareLobby({ match: c1, table: BASE_TABLE, methods: METHODS, start: false });
      const { link } = await substituteAlbaInC1(h, { reason: "Desconexión prolongada" });
      const oldPid = h.ctx.apiProcess.pid;
      const restartAt = Date.now();
      await h.restartApi("B2-reinicio-tarjeta-cuadro");
      const newPid = h.ctx.apiProcess.pid;
      expect(newPid !== oldPid, `PID nuevo tras reinicio (${oldPid} → ${newPid})`);
      await h.goto(org, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await h.waitHydrated(org.page);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.waitMonitor(org, /Diego · Sin entrar/, "panel muestra a Diego en la mesa persistida");
      await reconnectEveryoneAfterRestart(h, { bid: c1.battleId, restartAt, alba });
      await assertAlbaHasNoC1Button(h, alba, c1, c2);
      await h.joinJudgeViaSubstitutionLink(diego, link, c1.battleId, "Diego");
      await h.waitState(diego, (b) => b.id === c1.battleId && b.judges.filter((j) => j.alias === "Diego").length === 1,
        "Diego en mesa tras reinicio", 12000);
      await h.chooseMethodAndReady(diego, "sum", { ready: true });
      await h.waitState(h.ctx.actors.host, (b) => b.id === c1.battleId && b.status === "lobby" && b.judges.length === 5 &&
        b.mode.table.seats.join(",") === "Diego,Bruno,Cata,Dante,Eva", "sala completa para la tarjeta del cuadro", 15000);

      // Abrir desde la tarjeta del cuadro (no desde el monitor).
      await h.ensurePanel(org);
      const { card } = h.matchCard(org.page, "Cuartos de final", 0);
      const cardOpen = card.getByRole("button", { name: `Abrir sala ${c1.battleId}`, exact: true });
      await cardOpen.waitFor({ state: "visible", timeout: 12000 });
      const accessPromise = org.page.waitForResponse((response) =>
        response.url().includes(`/api/tournaments/${h.ctx.tournamentId}/battles/${c1.battleId}/access`) &&
        response.request().method() === "POST", { timeout: 15000 });
      await cardOpen.click();
      const accessResponse = await accessPromise;
      expect(accessResponse.status() === 200, `Abrir sala de la tarjeta respondió HTTP ${accessResponse.status()}`);
      const accessBody = await accessResponse.json();
      expect(typeof accessBody?.adminToken === "string" && accessBody.adminToken.length > 0, "tarjeta entrega adminToken utilizable");
      await waitFor(() => org.page.url().includes(`/battle/${c1.battleId}`), "organizador entra desde la tarjeta del cuadro", 15000);
      await h.waitHydrated(org.page);
      h.ctx.battleId = c1.battleId;
      if (!h.ctx.battleIds.includes(c1.battleId)) h.ctx.battleIds.push(c1.battleId);
      const orgState = await h.waitState(org, (b) => b.id === c1.battleId &&
        b.members?.some((m) => m.userId === orgAdminId && m.roles?.includes("admin")),
        "organizador en la sala desde la tarjeta", 20000);
      const orgMember = orgState.members.find((m) => m.userId === orgAdminId);
      expect(orgMember?.roles?.includes("admin"), "organizador con admin efectivo desde la tarjeta");
      expect(orgState.status === "lobby" && orgState.currentRound === 0 && (orgState.roundResults || []).length === 0 &&
        Object.keys(orgState.totalScores || {}).length === 0 && !orgState.preview, "sala arranca desde cero tras la tarjeta");
      h.subcheck("abrir-sala-tarjeta-200-admin", true,
        `HTTP ${accessResponse.status()}; Host admin; lobby ronda 0 sin resultados; PID ${oldPid} → ${newPid}`);
      await h.shot(org, "30-B2-sala-reabierta-desde-tarjeta.png", { fullPage: true });

      // Segunda identidad sin sesión de administrador de sala: no debe desplazar al titular.
      const intruder = await h.addEphemeralActor("intruder", { alias: "Host", role: "segunda identidad sin sesión de sala", viewport: { width: 1366, height: 768 } });
      await h.goto(intruder, `${h.web}/`);
      await intruder.page.getByRole("button", { name: "Unirse a batalla", exact: true }).click();
      await h.fillField(intruder.page.getByLabel("Código de sala", { exact: true }), c1.battleId);
      await h.fillField(intruder.page.getByLabel("Tu alias", { exact: true }), "Host");
      await intruder.page.getByRole("button", { name: /Unirse a la Batalla/ }).click();
      await waitFor(() => intruder.page.url().includes(`/battle/${c1.battleId}`), "segunda identidad entra a la sala sin token", 15000);
      await h.waitHydrated(intruder.page);
      await waitFor(() => intruder.state?.id === c1.battleId, "segunda identidad recibe estado de la sala", 15000);
      const intruderMember = intruder.state.members.find((m) => m.alias === "Host" && m.userId !== orgMember.userId);
      expect(!intruderMember || !intruderMember.roles?.includes("admin"), "la segunda identidad no obtiene rol admin");
      expect(intruder.state.members.find((m) => m.userId === orgMember.userId)?.roles?.includes("admin"),
        "el administrador titular conserva su rol admin");
      const orgAfterIntruder = await h.waitState(org, (b) => b.id === c1.battleId &&
        b.members.some((m) => m.userId === orgMember.userId && m.roles?.includes("admin")),
        "titular sigue siendo admin tras la segunda identidad", 8000);
      const admins = orgAfterIntruder.members.filter((m) => m.roles?.includes("admin"));
      expect(admins.length === 1 && admins[0].userId === orgMember.userId, "un único administrador titular en la sala");
      h.subcheck("segunda-identidad-no-desplaza", true,
        "un contexto limpio sin battle_admin entró sin rol admin; el Host titular siguió como único administrador");
      await h.shot(org, "31-B2-titular-sigue-admin.png", { fullPage: true });

      // Organizador de otro torneo: sin acceso al torneo ni a la sala.
      const otherOrg = await h.addEphemeralActor("otherOrg", { alias: "Organizador Ajeno", role: "organizador de otro torneo", viewport: { width: 1366, height: 768 } });
      await h.goto(otherOrg, `${h.web}/`);
      await otherOrg.page.getByRole("button", { name: "Crear sala de batalla", exact: true }).click();
      await otherOrg.page.getByRole("button", { name: /^Torneo\b/ }).click();
      await otherOrg.page.waitForURL((url) => url.pathname === "/tournament", { timeout: 15000 });
      await h.waitHydrated(otherOrg.page);
      await h.fillField(otherOrg.page.getByLabel("Nombre del torneo", { exact: true }), `M05 ajeno ${h.runId}`.slice(0, 100));
      await otherOrg.page.getByRole("button", { name: "Crear torneo", exact: true }).click();
      await otherOrg.page.waitForURL((url) => url.pathname === "/tournament" && !!url.searchParams.get("id"), { timeout: 15000 });
      await h.waitHydrated(otherOrg.page);
      const foreignId = new URL(otherOrg.page.url()).searchParams.get("id");
      expect(!!foreignId && foreignId !== h.ctx.tournamentId, "segundo organizador con torneo propio");
      await h.goto(otherOrg, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await otherOrg.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ state: "visible", timeout: 15000 });
      const foreignText = await h.actorText(otherOrg);
      expect(!/Seguimiento del jurado|Gestionar ausencia|Sustituir juez|Registro de incidencias/.test(foreignText),
        "organizador ajeno sin controles privados del torneo objetivo");
      expect(await otherOrg.page.locator('section[aria-label="Seguimiento del jurado"]').count() === 0, "sin monitor del torneo objetivo");
      expect(await otherOrg.page.getByRole("button", { name: /^Abrir sala / }).count() === 0, "sin apertura de salas del torneo objetivo");
      await h.goto(otherOrg, `${h.web}/battle/${c1.battleId}`);
      await h.waitHydrated(otherOrg.page);
      await waitFor(() => otherOrg.state?.id === c1.battleId, "organizador ajeno recibe estado como miembro sin rol", 15000);
      const foreignMember = otherOrg.state.members.find((m) => m.alias === "Organizador Ajeno");
      expect(!foreignMember?.roles?.includes("admin"), "organizador ajeno sin rol admin en la sala");
      const stillAdmin = await h.waitState(org, (b) => b.id === c1.battleId &&
        b.members.filter((m) => m.roles?.includes("admin")).length === 1 &&
        b.members.some((m) => m.userId === orgMember.userId && m.roles?.includes("admin")),
        "organizador ajeno no altera la administración de la sala", 8000);
      expect(stillAdmin.members.filter((m) => m.roles?.includes("admin")).length === 1, "un solo admin tras el organizador ajeno");
      h.subcheck("organizador-ajeno-sin-acceso", true,
        "otro torneo real: sin monitor, sin Abrir sala, sin admin en la sala; el Host titular sigue como único admin");

      // Cierre del cruce con el organizador titular ya dentro.
      await h.startBattle();
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.driveEntriesUi(h.ctx.actors.host, c1.battleId, { first: c1.pair[0], second: c1.pair[1], rounds: 2 });
      await fillAndVoteTarget(h, { table: ["Diego", "Bruno", "Cata", "Dante", "Eva"], target: "A", host: h.ctx.actors.host, monitorProgress: false });
      const result = await h.announceFromHost(h.ctx.actors.host, ["Diego", "Bruno", "Cata", "Dante", "Eva"], 1);
      expect(result.judgeVotes.length === 5 && result.winnerId === h.participantIdOf(h.ctx.actors.host.state, "A"), "A gana con cinco votos");
      await h.continueToResult(h.ctx.actors.host, ["Diego", "Bruno", "Cata", "Dante", "Eva"]);
      await waitMatchWinner(h, "Cuartos de final", 0, "A");
      const counts = h.battleCounts(c1.battleId);
      expect(counts.savedVotes === 5 && counts.officialResults === 1, "PostgreSQL: cinco votos y un único resultado oficial");
      h.log(null, "b2-pids", `pid_anterior=${oldPid} pid_nuevo=${newPid}; counts=${JSON.stringify(counts)}`);
      h.assertNoPrivacyViolations("B2");
      return {
        observado: `Tras sustituir Alba por Diego y reiniciar la API (PID ${oldPid} → ${newPid}), la tarjeta del cuadro reabrió C1: la petición de acceso respondió HTTP 200, el organizador quedó como admin efectivo y la sala arrancó en lobby ronda 0 sin resultados ni votos. Una segunda identidad limpia que entró como «Host» sin battle_admin no obtuvo rol admin y el Host titular siguió como único administrador. Un organizador real de otro torneo no vio monitor ni botones «Abrir sala» del torneo objetivo, entró a la sala solo como miembro sin rol y no alteró la administración. Diego/Bruno/Cata/Dante/Eva jugaron el cruce desde cero: A ganó con cinco votos; PostgreSQL dejó ${counts.savedVotes} votos y ${counts.officialResults} resultado oficial.`,
      };
    },
  },

  C1: {
    precondicion: "Torneo de 8 MC recién iniciado, con los cuatro cuartos operativos.",
    pasos: "Resolver solo los dos primeros cuartos; comprobar en el cuadro y en el monitor que la semifinal muestra ambos MC sin sala, sin botón de apertura ni de juicio y sin ganador; abrir un cuarto restante; recargar y repetir la comprobación.",
    esperado: "La semifinal muestra sus dos MC pero no existe sala ni control para abrirla, juzgarla o declarar ganador; los otros dos cuartos siguen operativos; tras recargar persiste el bloqueo de la fase futura.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      await createTournamentM05(h);
      await mobileStart(h);
      await playCleanMatch(h, { matchIndex: 0, target: "A" });
      await playCleanMatch(h, { matchIndex: 1, target: "D" });
      let t = await h.refreshTournament();
      const pidA = t.participants.find((p) => p.alias === "A").userId;
      const pidD = t.participants.find((p) => p.alias === "D").userId;
      expect(t.currentPhaseIndex === 0, "la fase activa sigue siendo Cuartos de final");
      const semi = t.phases[1].battles[0];
      expect(semi.mc1Id === pidA && semi.mc2Id === pidD, "semifinal muestra los dos MC clasificados (A y D)");
      expect(!semi.battleId && !semi.winnerId, "semifinal sin sala y sin ganador");
      expect(!t.phases[1].battles[1].battleId && !t.phases[1].battles[1].mc1Id && !t.phases[1].battles[1].mc2Id,
        "la otra semifinal sigue por definir");
      expect(!!t.phases[0].battles[2].battleId && !t.phases[0].battles[2].winnerId &&
        !!t.phases[0].battles[3].battleId && !t.phases[0].battles[3].winnerId, "los otros dos cuartos siguen pendientes y con sala");
      let battlesInDb = await countTournamentBattles(h);
      expect(battlesInDb === 4, `solo existen las cuatro salas de cuartos (${battlesInDb})`);

      const checkBracketAndMonitor = async (stage) => {
        const page = org.page;
        await page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
        const semiSection = matchCardM05(page, "Semifinal", 0).section;
        const semiText = normalizeText(await semiSection.innerText());
        expect(/\bA\b/.test(semiText) && /\bD\b/.test(semiText) && /VS/i.test(semiText), `${stage}: semifinal muestra A vs D`);
        expect(/Completa la fase anterior para abrir este cruce\./.test(semiText), `${stage}: aviso de fase anterior en la semifinal`);
        expect(await semiSection.getByRole("button", { name: /^Abrir sala/ }).count() === 0, `${stage}: semifinal sin botón Abrir sala`);
        expect(await semiSection.getByRole("button", { name: /^Juzgar como/ }).count() === 0, `${stage}: semifinal sin botón Juzgar como`);
        expect(await cardButtonCount(page, "Cuartos de final", 2, `Abrir sala ${t.phases[0].battles[2].battleId}`) === 1,
          `${stage}: cuarto 3 sigue con Abrir sala`);
        expect(await cardButtonCount(page, "Cuartos de final", 3, `Abrir sala ${t.phases[0].battles[3].battleId}`) === 1,
          `${stage}: cuarto 4 sigue con Abrir sala`);
        await h.selectMonitorMatch(org, "Semifinal", 0);
        const monitor = normalizeText(await h.monitorRoot(page).innerText());
        expect(/Próxima fase/.test(monitor), `${stage}: monitor marca la semifinal como Próxima fase`);
        expect(/Completa la fase anterior para abrir este cruce\./.test(monitor), `${stage}: monitor muestra el aviso de fase`);
        expect(await h.monitorRoot(page).getByRole("button", { name: "Abrir sala", exact: true }).count() === 0,
          `${stage}: monitor no ofrece Abrir sala para la semifinal`);
        expect(!/Ganador oficial/.test(monitor), `${stage}: monitor no declara ganador de semifinal`);
        await h.shot(org, `20-C1-${stage}-monitor-semifinal-bloqueada.png`, { fullPage: true });
        return { semiText, monitor };
      };
      await checkBracketAndMonitor("inicial");

      // Los otros dos cuartos siguen operativos: abrir el tercero desde su tarjeta y volver.
      const q3 = await matchInfo(h, "Cuartos de final", 2);
      await h.openRoom(q3);
      const q3State = await h.waitState(org, (b) => b.id === q3.battleId && b.status === "lobby", "cuarto 3 abre en lobby", 15000);
      expect(q3State.judges.length === 0 && (q3State.roundResults || []).length === 0, "cuarto 3 operativo y limpio");
      await h.returnToPanel(org);
      h.subcheck("otros-cuartos-operativos", true, `cuarto 3 abrió en lobby (${q3.battleId}); cuarto 4 conserva su botón Abrir sala`);

      // Recarga del panel y nueva comprobación de cuadro y monitor.
      await h.goto(org, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await h.waitHydrated(org.page);
      await org.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
      t = await h.refreshTournament();
      expect(!t.phases[1].battles[0].battleId && t.phases[1].battles[0].mc1Id === pidA && t.phases[1].battles[0].mc2Id === pidD,
        "tras recargar: semifinal con A y D sin sala");
      await checkBracketAndMonitor("tras-recarga");
      battlesInDb = await countTournamentBattles(h);
      expect(battlesInDb === 4, `tras recargar solo hay cuatro salas (${battlesInDb})`);
      const tAfter = await h.refreshTournament();
      expect(!tAfter.phases[1].battles[0].winnerId && !tAfter.phases[1].battles[0].battleId, "la semifinal sigue sin ganador ni sala tras recargar");
      h.subcheck("semifinal-sin-sala-sin-ganador", true,
        "dos MC visibles, «Próxima fase», aviso de fase anterior, sin Abrir sala/Juzgar como y sin sala en PostgreSQL, antes y después de recargar");
      h.assertNoPrivacyViolations("C1");
      return {
        observado: `Tras resolver solo los cuartos 1 y 2 (A y D), la semifinal mostró ambos MC (A vs D) pero sin sala: la tarjeta y el monitor decían «Completa la fase anterior para abrir este cruce.» y «Próxima fase», sin botón «Abrir sala» ni «Juzgar como» y sin ganador. PostgreSQL solo tenía las cuatro salas de cuartos. Los cuartos 3 y 4 conservaron su botón «Abrir sala»; el cuarto 3 abrió en lobby limpio. Tras recargar el panel, la semifinal siguió con A–D visible, sin sala ni ganador, y el bloqueo de fase se mantuvo.`,
      };
    },
  },

  C2: {
    precondicion: "Torneo de 8 MC con tres cuartos cerrados y el cuarto restante operativo.",
    pasos: "Cerrar el cuarto restante; comprobar que se habilitan ambas semifinales; jugar la primera, anunciar, recargar y verificar ganador persistente y avance único; terminar semifinal 2 y final hasta campeón sin duplicados.",
    esperado: "Al cerrar el cuarto cuarto se crean ambas semifinales; la primera se juega, se anuncia y persiste tras recargar con avance único a la final; el torneo termina con campeón único, siete salas y un resultado oficial por cruce.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      await createTournamentM05(h);
      await mobileStart(h);
      await playCleanMatch(h, { matchIndex: 0, target: "A" });
      await playCleanMatch(h, { matchIndex: 1, target: "D" });
      await playCleanMatch(h, { matchIndex: 2, target: "E" });
      let t = await h.refreshTournament();
      expect(t.currentPhaseIndex === 0 && !!t.phases[1].battles[0].mc1Id && !!t.phases[1].battles[0].mc2Id && !t.phases[1].battles[0].battleId,
        "con tres cuartos cerrados la semifinal 0 muestra A–D pero aún no tiene sala");
      expect(!!t.phases[0].battles[3].battleId && !t.phases[0].battles[3].winnerId, "el cuarto restante sigue operativo");
      const q4 = await matchInfo(h, "Cuartos de final", 3);
      await h.openRoom(q4);
      await h.prepareLobby({ match: q4, table: BASE_TABLE, methods: METHODS, start: true });
      await h.driveEntriesUi(h.ctx.actors.host, q4.battleId, { first: q4.pair[0], second: q4.pair[1], rounds: 2 });
      await fillAndVoteTarget(h, { table: BASE_TABLE, target: "G", host: h.ctx.actors.host, monitorProgress: false });
      const q4Result = await h.announceFromHost(h.ctx.actors.host, BASE_TABLE, 1);
      expect(q4Result.winnerId === h.participantIdOf(h.ctx.actors.host.state, "G"), "G gana el cuarto restante");
      await h.continueToResult(h.ctx.actors.host, BASE_TABLE);
      await waitMatchWinner(h, "Cuartos de final", 3, "G");
      await h.returnToPanel(org);
      t = await h.waitTournament((cur) => cur.currentPhaseIndex === 1 && !!cur.phases[1].battles[0].battleId && !!cur.phases[1].battles[1].battleId &&
        !!cur.phases[1].battles[1].mc1Id && !!cur.phases[1].battles[1].mc2Id, "ambas semifinales habilitadas", 20000);
      const semi0 = await matchInfo(h, "Semifinal", 0);
      const semi1 = await matchInfo(h, "Semifinal", 1);
      expect(semi0.pair.join("–") === "A–D" && semi1.pair.join("–") === "E–G", "semifinales A–D y E–G");
      expect(await cardButtonCount(org.page, "Semifinal", 0, `Abrir sala ${semi0.battleId}`) === 1 &&
        await cardButtonCount(org.page, "Semifinal", 1, `Abrir sala ${semi1.battleId}`) === 1,
        "ambas semifinales ofrecen Abrir sala en el cuadro");
      h.subcheck("ambas-semis-habilitadas", true, `salas ${semi0.battleId} y ${semi1.battleId} creadas al cerrar el cuarto cuarto`);
      await h.shot(org, "20-C2-ambas-semifinales.png", { fullPage: true });

      await playCleanMatch(h, { phaseName: "Semifinal", matchIndex: 0, table: SEMI_TABLE, forcedMethod: "free", target: "A" });
      t = await h.refreshTournament();
      const pidA = t.participants.find((p) => p.alias === "A").userId;
      expect(t.phases[1].battles[0].winnerId === pidA, "A gana la primera semifinal");
      const finalBeforeReload = t.phases[2].battles[0];
      expect(finalBeforeReload.mc1Id === pidA && !finalBeforeReload.mc2Id && !finalBeforeReload.battleId,
        "final con A en una sola plaza y aún sin sala");
      const semi0Counts = h.battleCounts(semi0.battleId);
      expect(semi0Counts.savedVotes === 3 && semi0Counts.officialResults === 1, "semifinal 0: tres votos y un resultado oficial");
      // Recarga: ganador persistente y avance único.
      await h.goto(org, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await h.waitHydrated(org.page);
      await org.page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
      t = await h.refreshTournament();
      expect(t.phases[1].battles[0].winnerId === pidA, "ganador de semifinal 0 persiste tras recargar");
      const finalReload = t.phases[2].battles[0];
      const occurrences = [finalReload.mc1Id, finalReload.mc2Id].filter((id) => id === pidA).length;
      expect(occurrences === 1, `A aparece una sola vez en la final tras recargar (${occurrences})`);
      expect(!finalReload.battleId, "la final sigue sin sala con la segunda semifinal pendiente");
      const semi0Section = matchCardM05(org.page, "Semifinal", 0).section;
      expect(/Ganador registrado/i.test(await semi0Section.innerText()), "cuadro muestra Ganador registrado en semifinal 0 tras recargar");
      await h.shot(org, "21-C2-tras-recarga-ganador-persistente.png", { fullPage: true });
      h.subcheck("ganador-persistente-avance-unico", true,
        "semifinal 0: A ganó 3 votos/1 resultado; tras recargar sigue el ganador y A ocupa una sola plaza de la final");

      await playCleanMatch(h, { phaseName: "Semifinal", matchIndex: 1, table: SEMI_TABLE, forcedMethod: "free", target: "E" });
      await waitFor(async () => {
        const cur = await h.getTournament(h.ctx.tournamentId);
        return !!cur.phases[2].battles[0].battleId && !!cur.phases[2].battles[0].mc1Id && !!cur.phases[2].battles[0].mc2Id;
      }, "final habilitada con A y E", 20000);
      const finalMatch = await matchInfo(h, "Final", 0);
      expect(finalMatch.pair.join("–") === "A–E", "final A–E");
      await h.openRoom(finalMatch);
      const outcome = await finishFinalFromLobby(h, finalMatch, "A");
      t = await h.refreshTournament();
      const pidFinalA = t.participants.find((p) => p.alias === "A").userId;
      expect(t.status === "finished" && t.winnerId === pidFinalA, "campeón único A y torneo finalizado");
      const totalBattles = await countTournamentBattles(h);
      expect(totalBattles === 7, `siete salas en el torneo (${totalBattles})`);
      const official = [];
      for (const phase of t.phases) {
        for (const m of phase.battles) {
          const c = h.battleCounts(m.battleId);
          official.push(c.officialResults);
          expect(c.officialResults === 1, `resultado oficial único en ${m.battleId}`);
        }
      }
      expect(official.length === 7 && official.every((n) => n === 1), "un resultado oficial por cada uno de los siete cruces");
      h.assertNoPrivacyViolations("C2");
      return {
        observado: `Con tres cuartos cerrados la semifinal A–D aún no tenía sala; al cerrar el cuarto restante (G ganó) se habilitaron ambas semifinales (A–D y E–G). La primera semifinal se jugó con Alba/Bruno/Cata y voto libre: A ganó, se anunció y PostgreSQL dejó 3 votos y 1 resultado oficial. Tras recargar el panel, A seguía como ganador, ocupaba una sola plaza de la final y la final aún no tenía sala. Se jugó la segunda semifinal (E) y la final A–E con la mesa de titulares: A fue campeón único. Siete salas, un resultado oficial por cruce, sin duplicados.`,
      };
    },
  },

  C3: {
    precondicion: "Torneo de 8 MC con tercer puesto configurado y mesa base de cinco; semifinal con Alba/Bruno/Cata en voto libre.",
    pasos: "Jugar cuartos y semifinales; cerrar la final y comprobar que el tercer puesto queda habilitado con los perdedores de semifinales; jugarlo, anunciarlo y recargar para verificar que ambos resultados persisten.",
    esperado: "El cierre de la final no impide jugar el tercer puesto; ambos resultados (campeón y tercero) sobreviven a la recarga y el torneo queda finalizado.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      await createTournamentM05(h, { type: "with_third_place" });
      await mobileStart(h);
      await playCleanMatch(h, { matchIndex: 0, target: "A" });
      await playCleanMatch(h, { matchIndex: 1, target: "D" });
      await playCleanMatch(h, { matchIndex: 2, target: "E" });
      await playCleanMatch(h, { matchIndex: 3, target: "G" });
      await h.waitTournament((t) => t.currentPhaseIndex === 1 && !!t.phases[1]?.battles?.[0]?.battleId && !!t.phases[1]?.battles?.[1]?.battleId,
        "cuartos completos y semifinales activas");
      await playCleanMatch(h, { phaseName: "Semifinal", matchIndex: 0, table: SEMI_TABLE, forcedMethod: "free", target: "A" });
      await playCleanMatch(h, { phaseName: "Semifinal", matchIndex: 1, table: SEMI_TABLE, forcedMethod: "free", target: "E" });
      await waitFor(async () => {
        const cur = await h.getTournament(h.ctx.tournamentId);
        return !!cur.phases[2].battles[0].battleId && !!cur.phases[2].battles[0].mc1Id && !!cur.phases[2].battles[0].mc2Id;
      }, "final habilitada", 20000);
      let t = await h.refreshTournament();
      expect(!t.thirdPlaceMatch?.battleId, "antes de cerrar la final el tercer puesto aún no tiene sala");
      await playCleanMatch(h, { phaseName: "Final", matchIndex: 0, target: "A" });
      t = await h.refreshTournament();
      const pidA = t.participants.find((p) => p.alias === "A").userId;
      expect(t.winnerId === pidA, "A campeón tras cerrar la final");
      expect(t.status === "in_progress", "el torneo sigue en curso mientras falta el tercer puesto");
      const tp = t.thirdPlaceMatch;
      expect(!!tp?.battleId && !!tp.mc1Id && !!tp.mc2Id, "el tercer puesto se creó al cerrar la final");
      const tpPair = [t.participants.find((p) => p.userId === tp.mc1Id)?.alias, t.participants.find((p) => p.userId === tp.mc2Id)?.alias];
      expect(tpPair.includes("D") && tpPair.includes("G"), `tercer puesto con los perdedores de semifinales (${tpPair.join("–")})`);
      expect(!tp.winnerId, "tercer puesto sin ganador todavía");
      const tpSection = matchCardM05(org.page, "Tercer puesto", 0).section;
      await tpSection.waitFor({ state: "visible", timeout: 15000 });
      const tpOpen = tpSection.getByRole("button", { name: `Abrir sala ${tp.battleId}`, exact: true });
      await tpOpen.waitFor({ state: "visible", timeout: 10000 });
      expect(!/Completa la fase anterior/.test(await tpSection.innerText()), "el tercer puesto no aparece bloqueado por fase");
      await h.shot(org, "20-C3-tercer-puesto-habilitado-tras-final.png", { fullPage: true });
      await h.selectMonitorMatch(org, "Tercer puesto", 0);
      const tpMonitorText = normalizeText(await h.monitorRoot(org.page).innerText());
      expect(/Tercer puesto/i.test(tpMonitorText) || /D/.test(tpMonitorText) && /G/.test(tpMonitorText), "monitor muestra el tercer puesto");
      expect(await h.monitorRoot(org.page).getByRole("button", { name: "Abrir sala", exact: true }).count() === 1,
        "monitor ofrece Abrir sala para el tercer puesto");
      h.subcheck("tercer-puesto-habilitado-tras-final", true,
        `tras cerrar la final el torneo siguió en curso y el tercer puesto ${tp.battleId} quedó con ${tpPair.join("–")} y Abrir sala disponible`);
      await h.shot(org, "21-C3-monitor-tercer-puesto.png", { fullPage: true });

      const tpMatch = { phaseName: "Tercer puesto", matchIndex: 0, battleId: tp.battleId, pair: tpPair, mc1Id: tp.mc1Id, mc2Id: tp.mc2Id };
      await h.openRoom(tpMatch);
      const tpLobby = await h.waitState(org, (b) => b.id === tp.battleId && b.status === "lobby", "tercer puesto en lobby", 15000);
      expect(tpLobby.mode.table?.seats?.join(",") === BASE_TABLE_TEXT, "tercer puesto con mesa base de titulares");
      await h.prepareLobby({ match: tpMatch, table: BASE_TABLE, methods: METHODS, start: true });
      await h.driveEntriesUi(h.ctx.actors.host, tp.battleId, { first: tpPair[0], second: tpPair[1], rounds: 2 });
      const tpTarget = "D";
      expect(tpPair.includes(tpTarget), "D disputa el tercer puesto");
      await fillAndVoteTarget(h, { table: BASE_TABLE, target: tpTarget, host: h.ctx.actors.host, monitorProgress: false });
      const tpResult = await h.announceFromHost(h.ctx.actors.host, BASE_TABLE, 1);
      expect(tpResult.winnerId === h.participantIdOf(h.ctx.actors.host.state, tpTarget) && tpResult.judgeVotes.length === 5,
        "D gana el tercer puesto con cinco votos");
      await h.continueToResult(h.ctx.actors.host, BASE_TABLE);
      await waitMatchWinner(h, "Tercer puesto", 0, tpTarget);
      await h.returnToPanel(org);
      t = await h.refreshTournament();
      const pidD = t.participants.find((p) => p.alias === "D").userId;
      expect(t.thirdPlaceMatch.winnerId === pidD && t.winnerId === pidA && t.status === "finished",
        "campeón A y tercero D persistidos; torneo finalizado");
      const tpCounts = h.battleCounts(tp.battleId);
      expect(tpCounts.officialResults === 1 && tpCounts.savedVotes === 5, "tercer puesto: un resultado oficial y cinco votos");

      // Recarga y persistencia de ambos resultados.
      await h.goto(org, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await h.waitHydrated(org.page);
      await org.page.getByRole("heading", { name: "Tercer puesto", exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
      t = await h.refreshTournament();
      expect(t.winnerId === pidA && t.thirdPlaceMatch.winnerId === pidD && t.status === "finished",
        "tras recargar persisten campeón A y tercero D");
      const finalSection = matchCardM05(org.page, "Final", 0).section;
      const tpSectionAfter = matchCardM05(org.page, "Tercer puesto", 0).section;
      expect(/Ganador registrado/i.test(await finalSection.innerText()), "final muestra Ganador registrado tras recargar");
      expect(/Ganador registrado/i.test(await tpSectionAfter.innerText()), "tercer puesto muestra Ganador registrado tras recargar");
      const pageTextAfter = await h.actorText(org);
      expect(/Campeón del torneo/i.test(pageTextAfter) && /\bA\b/.test(pageTextAfter), "pantalla muestra campeón del torneo A tras recargar");
      await h.shot(org, "22-C3-ambos-resultados-tras-recarga.png", { fullPage: true });
      h.subcheck("ambos-resultados-persisten", true,
        "tras recargar: campeón A, tercero D, ambas tarjetas con «Ganador registrado», torneo finalizado");
      h.assertNoPrivacyViolations("C3");
      return {
        observado: `Con el tercer puesto configurado se jugaron cuartos, semifinales y final: A fue campeón y el torneo permaneció en curso porque el tercer puesto aún no tenía ganador. Al cerrar la final se habilitó el tercer puesto ${tp.battleId} con los perdedores de semifinales (${tpPair.join("–")}), sin aviso de fase bloqueada y con «Abrir sala» en tarjeta y monitor. D ganó el tercer puesto 5–0 con la mesa base; quedó un resultado oficial y cinco votos. Tras recargar, persistieron el campeón A y el tercero D, ambas tarjetas mostraron «Ganador registrado» y el torneo figuró finalizado.`,
      };
    },
  },

  C4: {
    precondicion: "Torneo de 8 MC con repesca (doble eliminación), mesa base de cinco, semifinal con Alba/Bruno/Cata en voto libre y anuncio manual.",
    pasos: "Jugar cuartos y comprobar que la repesca Ronda 1 queda habilitada; recorrer el cuadro completo: repesca R1–R4, final de ganadores, gran final con victoria del campeón de repesca y final de reinicio; verificar en cuadro y monitor que la restricción de fases no bloquea esos cruces habilitados.",
    esperado: "Los cruces habilitados de repesca, gran final y final de reinicio se pueden abrir y jugar con controles visibles; la repesca y la gran final no quedan bloqueadas por la restricción de fases; al final hay un único campeón y un resultado oficial por cruce.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      await createTournamentM05(h, { type: "double_elimination" });
      await mobileStart(h);
      // Cuartos de ganadores.
      await playCleanMatch(h, { matchIndex: 0, target: "A" });
      await playCleanMatch(h, { matchIndex: 1, target: "D" });
      await playCleanMatch(h, { matchIndex: 2, target: "E" });
      await playCleanMatch(h, { matchIndex: 3, target: "G" });
      let t = await h.waitTournament((cur) => !!cur.losersPhases?.[0]?.battles?.[0]?.battleId && !!cur.losersPhases?.[0]?.battles?.[1]?.battleId &&
        !!cur.phases[1]?.battles?.[0]?.battleId && !!cur.phases[1]?.battles?.[1]?.battleId,
        "repesca R1 y semifinales de ganadores creadas", 20000);
      expect(t.losersPhases.length === 4, "cuatro rondas de repesca");
      const lr1 = await matchInfo(h, "Repesca · Ronda 1", 0);
      const lr1b = await matchInfo(h, "Repesca · Ronda 1", 1);
      expect(lr1.pair.join("–") === "B–C" && lr1b.pair.join("–") === "F–H", `repesca R1: ${lr1.pair.join("–")} y ${lr1b.pair.join("–")}`);
      // La repesca habilitada no debe estar bloqueada.
      const lr1Section = matchCardM05(org.page, "Repesca · Ronda 1", 0).section;
      await lr1Section.waitFor({ state: "visible", timeout: 15000 });
      expect(!/Completa la fase anterior/.test(await lr1Section.innerText()), "repesca R1 #1 sin aviso de fase bloqueada");
      expect(await cardButtonCount(org.page, "Repesca · Ronda 1", 0, `Abrir sala ${lr1.battleId}`) === 1, "repesca R1 #1 con Abrir sala en el cuadro");
      await h.selectMonitorMatch(org, "Repesca · Ronda 1", 0);
      const lr1Monitor = normalizeText(await h.monitorRoot(org.page).innerText());
      expect(!/Completa la fase anterior/.test(lr1Monitor), "monitor no bloquea la repesca R1 #1");
      expect(await h.monitorRoot(org.page).getByRole("button", { name: "Abrir sala", exact: true }).count() === 1,
        "monitor ofrece Abrir sala para repesca R1 #1");
      h.subcheck("repesca-habilitada", true, `repesca R1 con salas ${lr1.battleId} y ${lr1b.battleId}; tarjeta y monitor ofrecen Abrir sala sin aviso de fase`);
      await h.shot(org, "20-C4-repesca-r1-habilitada.png", { fullPage: true });

      // Recorrido completo.
      await playCleanMatch(h, { phaseName: "Repesca · Ronda 1", matchIndex: 0, target: "B" });
      await playCleanMatch(h, { phaseName: "Semifinal", matchIndex: 0, table: SEMI_TABLE, forcedMethod: "free", target: "A" });
      await playCleanMatch(h, { phaseName: "Semifinal", matchIndex: 1, table: SEMI_TABLE, forcedMethod: "free", target: "E" });
      await playCleanMatch(h, { phaseName: "Repesca · Ronda 1", matchIndex: 1, target: "F" });
      await h.waitTournament((cur) => !!cur.losersPhases[1]?.battles?.[0]?.battleId && !!cur.losersPhases[1]?.battles?.[1]?.battleId,
        "repesca Ronda 2 creada", 20000);
      const lr2a = await matchInfo(h, "Repesca · Ronda 2", 0);
      const lr2b = await matchInfo(h, "Repesca · Ronda 2", 1);
      expect(lr2a.pair.join("–") === "B–D" && lr2b.pair.join("–") === "F–G", `repesca R2: ${lr2a.pair.join("–")} y ${lr2b.pair.join("–")}`);
      await playCleanMatch(h, { phaseName: "Repesca · Ronda 2", matchIndex: 0, target: "D" });
      await playCleanMatch(h, { phaseName: "Repesca · Ronda 2", matchIndex: 1, target: "G" });
      await h.waitTournament((cur) => !!cur.losersPhases[2]?.battles?.[0]?.battleId, "repesca Ronda 3 creada", 20000);
      const lr3 = await matchInfo(h, "Repesca · Ronda 3", 0);
      expect(lr3.pair.join("–") === "D–G", `repesca R3: ${lr3.pair.join("–")}`);
      await playCleanMatch(h, { phaseName: "Final", matchIndex: 0, target: "A" });
      await playCleanMatch(h, { phaseName: "Repesca · Ronda 3", matchIndex: 0, target: "D" });
      await h.waitTournament((cur) => !!cur.losersPhases[3]?.battles?.[0]?.battleId, "repesca Ronda 4 creada", 20000);
      const lr4 = await matchInfo(h, "Repesca · Ronda 4", 0);
      expect(lr4.pair.join("–") === "D–E", `repesca R4: ${lr4.pair.join("–")}`);
      await playCleanMatch(h, { phaseName: "Repesca · Ronda 4", matchIndex: 0, target: "E" });
      t = await h.waitTournament((cur) => !!cur.grandFinal?.battleId && !!cur.grandFinal?.mc1Id && !!cur.grandFinal?.mc2Id,
        "gran final creada", 20000);
      const gf = await matchInfo(h, "Gran final", 0);
      expect(gf.pair.join("–") === "A–E", `gran final: ${gf.pair.join("–")}`);
      const gfSection = matchCardM05(org.page, "Gran final", 0).section;
      await gfSection.waitFor({ state: "visible", timeout: 15000 });
      expect(!/Completa la fase anterior/.test(await gfSection.innerText()), "gran final sin aviso de fase bloqueada");
      expect(await cardButtonCount(org.page, "Gran final", 0, `Abrir sala ${gf.battleId}`) === 1, "gran final con Abrir sala en el cuadro");
      await h.selectMonitorMatch(org, "Gran final", 0);
      expect(!/Completa la fase anterior/.test(normalizeText(await h.monitorRoot(org.page).innerText())), "monitor no bloquea la gran final");
      expect(await h.monitorRoot(org.page).getByRole("button", { name: "Abrir sala", exact: true }).count() === 1,
        "monitor ofrece Abrir sala para la gran final");
      h.subcheck("gran-final-habilitada", true, `gran final ${gf.battleId} con ${gf.pair.join("–")}; tarjeta y monitor ofrecen Abrir sala`);
      await h.shot(org, "21-C4-gran-final-habilitada.png", { fullPage: true });

      await playCleanMatch(h, { phaseName: "Gran final", matchIndex: 0, target: "E" });
      t = await h.waitTournament((cur) => !!cur.grandFinalReset?.battleId && !!cur.grandFinalReset?.mc1Id && !!cur.grandFinalReset?.mc2Id,
        "final de reinicio creada tras ganar el campeón de repesca", 20000);
      expect(t.status === "in_progress", "el torneo sigue en curso tras la gran final que gana repesca");
      const reset = await matchInfo(h, "Final de reinicio", 0);
      expect(reset.pair.join("–") === "A–E", `final de reinicio: ${reset.pair.join("–")}`);
      const resetSection = matchCardM05(org.page, "Final de reinicio", 0).section;
      await resetSection.waitFor({ state: "visible", timeout: 15000 });
      expect(!/Completa la fase anterior/.test(await resetSection.innerText()), "final de reinicio sin aviso de fase bloqueada");
      expect(await cardButtonCount(org.page, "Final de reinicio", 0, `Abrir sala ${reset.battleId}`) === 1, "final de reinicio con Abrir sala en el cuadro");
      await h.selectMonitorMatch(org, "Final de reinicio", 0);
      expect(!/Completa la fase anterior/.test(normalizeText(await h.monitorRoot(org.page).innerText())), "monitor no bloquea la final de reinicio");
      expect(await h.monitorRoot(org.page).getByRole("button", { name: "Abrir sala", exact: true }).count() === 1,
        "monitor ofrece Abrir sala para la final de reinicio");
      h.subcheck("final-reinicio-habilitada", true, `final de reinicio ${reset.battleId} con ${reset.pair.join("–")}; tarjeta y monitor ofrecen Abrir sala`);
      await h.shot(org, "22-C4-final-reinicio-habilitada.png", { fullPage: true });

      await playCleanMatch(h, { phaseName: "Final de reinicio", matchIndex: 0, target: "A" });
      t = await h.refreshTournament();
      const pidA = t.participants.find((p) => p.alias === "A").userId;
      expect(t.status === "finished" && t.winnerId === pidA, "campeón único A tras la final de reinicio");
      expect(t.grandFinalReset.winnerId === pidA, "final de reinicio registrada con A");
      expect(t.grandFinal.winnerId === t.participants.find((p) => p.alias === "E").userId, "gran final registrada con E");
      const totalBattles = await countTournamentBattles(h);
      expect(totalBattles === 15, `quince salas de doble eliminación (${totalBattles})`);
      const officialCounts = [];
      for (const phase of t.phases) for (const m of phase.battles) officialCounts.push(h.battleCounts(m.battleId).officialResults);
      for (const phase of t.losersPhases) for (const m of phase.battles) officialCounts.push(h.battleCounts(m.battleId).officialResults);
      officialCounts.push(h.battleCounts(t.grandFinal.battleId).officialResults, h.battleCounts(t.grandFinalReset.battleId).officialResults);
      expect(officialCounts.length === 15 && officialCounts.every((n) => n === 1), "un resultado oficial por cada uno de los quince cruces");
      h.subcheck("doble-eliminacion-completa", true,
        `15 salas, un resultado oficial por cruce; campeón único A; repesca R1–R4, gran final y final de reinicio jugadas sin bloqueo de fase`);
      h.assertNoPrivacyViolations("C4");
      return {
        observado: `Con repesca de 8 MC, tras los cuartos se crearon las dos salas de Repesca · Ronda 1 (B–C y F–H): tarjeta y monitor ofrecieron «Abrir sala» sin aviso de fase. Se recorrió el cuadro completo con controles visibles: repesca R1–R4, final de ganadores (A), gran final (A–E, ganada por E) y final de reinicio (A–E, ganada por A). En cada cruce habilitado de repesca, gran final y final de reinicio, la tarjeta y el monitor ofrecieron «Abrir sala» y no mostraron «Completa la fase anterior». Al final: 15 salas, un resultado oficial por cruce y campeón único A.`,
      };
    },
  },
};

// Variante de cierre de la final para C2: la final ya tiene lobby abierto por el runner.
async function finishFinalFromLobby(h, finalMatch, finalTarget) {
  const org = h.ctx.actors.organizer;
  const host = h.ctx.actors.host;
  const lobby = await h.waitState(org, (b) => b.id === finalMatch.battleId && b.status === "lobby", "final en lobby", 15000);
  expect(lobby.mode.table?.seats?.join(",") === BASE_TABLE_TEXT, "la final usa la mesa de titulares");
  await h.prepareLobby({ match: finalMatch, table: BASE_TABLE, methods: METHODS, start: true });
  await h.driveEntriesUi(host, finalMatch.battleId, { first: finalMatch.pair[0], second: finalMatch.pair[1], rounds: 2 });
  await fillAndVoteTarget(h, { table: BASE_TABLE, target: finalTarget, host, monitorProgress: false });
  const result = await h.announceFromHost(host, BASE_TABLE, 1);
  expect(result.winnerId === h.participantIdOf(host.state, finalTarget), `la final la gana ${finalTarget}`);
  await h.continueToResult(host, BASE_TABLE);
  await waitMatchWinner(h, "Final", 0, finalTarget);
  await h.returnToPanel(org);
  return { winner: finalTarget, finalSeats: lobby.mode.table.seats.join(",") };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("Uso: node scripts/mission05-regresiones.cjs --profile D|M --case A1|A2|B1|B2|C1|C2|C3|C4 --run-id <id> [--web url] [--api url] [--evidence-dir ruta]");
    process.exit(0);
  }
  if (!["D", "M"].includes(args.profile)) throw new Error("Indica --profile D o M");
  if (!/^(A1|A2|B1|B2|C1|C2|C3|C4)$/.test(args.caseId || "")) throw new Error("Indica --case A1|A2|B1|B2|C1|C2|C3|C4");
  if (!args.runId || !/^[a-z0-9][a-z0-9-]{5,60}$/.test(args.runId)) throw new Error("Indica un --run-id único en minúsculas, números y guiones");
  const spec = CASES[args.caseId];
  if (!spec) throw new Error(`Caso ${args.caseId} no implementado`);

  const h = new Harness(args);
  h.matchCard = (page, phaseName, matchIndex) => matchCardM05(page, phaseName, matchIndex);
  const started = Date.now();
  let estado = "FALLA";
  let observado = "";
  let errorMessage = "";
  let result;
  try {
    await h.initialize();
    await h.log(null, "caso-inicio", `${args.caseId} perfil ${args.profile} (M05)`);
    const output = await spec.run(h);
    observado = output.observado;
    estado = "PASA";
  } catch (error) {
    errorMessage = String(error.message || error);
    observado = `FALLA de la comprobación: ${errorMessage}`;
    h.log(null, "fallo", errorMessage);
    if (h.ctx.browser) {
      for (const actor of h.ctx.actorList) {
        if (actor.page.isClosed()) continue;
        await h.shot(actor, `fallo-${args.caseId}-${actor.key}.png`, { maskNotes: true, fullPage: true }).catch(() => {});
      }
    }
    console.error("FALLO:", error.message);
    if (error.stack) console.error(error.stack.split("\n").slice(1, 5).join("\n"));
  } finally {
    const duracionMs = Date.now() - started;
    result = {
      id: `${args.caseId}-${args.profile}`,
      caseId: args.caseId,
      sha: h.sha,
      branch: h.branch,
      productSha: PRODUCT_SHA,
      productDocSha: PRODUCT_DOC_SHA,
      runId: h.runId,
      profile: args.profile,
      rolesConcurrentes: "11 roles/contextos: organizador, host, Alba, Bruno, Cata, Dante, Eva, Diego en espera, espectador, proyección y streaming",
      maxContextosSimultaneos: h.ctx.maxConcurrentContexts,
      contextosExtra: h.ctx.extraContexts,
      dispositivos: Object.values(h.ctx.actors).map((a) => ({
        key: a.key, alias: a.alias, role: a.role, viewport: a.viewport,
        emulacionMovil: a.mobile === true, tactilEmulado: a.mobile === true,
      })),
      precondicion: spec.precondicion,
      pasos: spec.pasos,
      esperado: spec.esperado,
      observado,
      duracionMs,
      estado,
      evidencia: `.turbo/jury-tournament/${h.runId}/summary.json`,
      defecto: h.ctx.defects.length ? h.ctx.defects.map((d) => `${d.severity}: ${d.title}`).join("; ") : "—",
      subchecks: h.ctx.subchecks,
      defectosDetalle: h.ctx.defects,
      mobileAudits: h.ctx.mobileAudits,
      screenReadsCount: h.ctx.screenReads.length,
      screenPrivacyErrors: h.ctx.screenPrivacyErrors,
      outputErrors: h.ctx.outputErrors,
      privacyViolations: h.ctx.privacyViolations,
      apiPids: h.ctx.apiPids,
      tournamentId: h.ctx.tournamentId,
      battleIds: h.ctx.battleIds,
      error: errorMessage || undefined,
    };
    fs.appendFileSync(h.resultsFile, JSON.stringify(result) + "\n", "utf8");
    writeJson(path.join(h.evidenceDir, "summary.json"), {
      ...result,
      eventsFile: "events.jsonl",
      resultsFile: "results.jsonl",
      screenshotsDir: "screenshots",
      screenReadSummary: h.ctx.screenReads.slice(-30),
      monitorSummary: h.ctx.monitorResponses.slice(-20),
      generatedAt: new Date().toISOString(),
    });
    try {
      await h.cleanup();
    } catch (error) {
      console.error("Limpieza parcial:", error.message);
    }
    console.log(`\n== ${estado} ${result.id} :: ${h.runId} (${duracionMs} ms) ==`);
    console.log(`Evidencia cruda: ${path.relative(ROOT, h.evidenceDir).replace(/\\/g, "/")}`);
  }
  process.exit(estado === "PASA" ? 0 : 1);
}

if (require.main === module) {
  main().catch((error) => {
    console.error("ERROR FATAL:", error.message);
    process.exit(2);
  });
}

module.exports = { CASES, matchCardM05, matchInfo, findMatch, createTournamentM05, playCleanMatch, waitMatchWinner };
