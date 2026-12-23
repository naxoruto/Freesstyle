#!/usr/bin/env node
"use strict";

/**
 * Misión 04 · Validación multisesión de contingencias del jurado.
 *
 * Uso:
 *   node scripts/mission04-contingencias.cjs --profile D --case C01 --run-id m04-d-c01-001
 *
 * Perfiles: D (escritorio) y M (emulación móvil).
 * Casos: C01–C16 y R01–R04 (R solo con perfil M).
 */

const fs = require("node:fs");
const path = require("node:path");
const {
  Harness, ROOT, MC, JUDGES, KEYS, METHODS, METHOD_LABEL, BASE_TABLE, SEMI_TABLE,
  EXPECTED_RULES, REPLICA_REASON, sleep, waitFor, expect, sameJson, normalizeText,
  writeJson,
} = require("./mission04-harness.cjs");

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
    else if (arg === "--keep-db") out.keepDb = true;
    else if (arg === "--help" || arg === "-h") out.help = true;
    else throw new Error(`Opción desconocida: ${arg}`);
  }
  return out;
}

function actorForJudge(h, alias) {
  if (alias === "Diego") return h.ctx.actors.standby;
  const key = KEYS[JUDGES.indexOf(alias)];
  expect(!!key, `juez conocido: ${alias}`);
  return h.ctx.actors[key];
}

async function confirmAndWaitContingency(h, org, { alias, next, reason = REPLICA_REASON, accept = true, expectText, delay }) {
  const { button } = await h.prepareContingencyForm(org, alias, next, reason);
  const message = await h.clickWithDialog(org.page, () => button.click(), {
    accept,
    expectText,
    beforeResolve: delay,
  });
  return message;
}

async function matchInfo(h, phaseName, matchIndex) {
  const t = await h.refreshTournament();
  const phaseIndex = t.phases.findIndex((phase) => phase.name === phaseName);
  expect(phaseIndex >= 0, `fase ${phaseName} existente`);
  const match = t.phases[phaseIndex].battles[matchIndex];
  expect(!!match?.battleId && !!match.mc1Id && !!match.mc2Id, `${phaseName} #${matchIndex + 1} tiene sala y ambos MC`);
  const alias = (id) => t.participants.find((p) => p.userId === id)?.alias;
  return {
    phaseName, phaseIndex, matchIndex, battleId: match.battleId,
    pair: [alias(match.mc1Id), alias(match.mc2Id)],
    mc1Id: match.mc1Id, mc2Id: match.mc2Id, winnerId: match.winnerId,
  };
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

async function playCleanMatch(h, { phaseName = "Cuartos de final", matchIndex = 0, table = BASE_TABLE, target, methods = METHODS, forcedMethod }) {
  const org = h.ctx.actors.organizer;
  const host = h.ctx.actors.host;
  const match = await matchInfo(h, phaseName, matchIndex);
  expect(match.pair.includes(target), `${target} pertenece a ${match.pair.join("–")}`);
  await h.openRoom(match);
  await h.prepareLobby({ match, table, methods: forcedMethod ? { ...methods, ...Object.fromEntries(table.map((alias) => [alias, forcedMethod])) } : methods, forcedMethod, start: true });
  await h.driveEntriesUi(host, match.battleId, { first: match.pair[0], second: match.pair[1], rounds: 2 });
  await fillAndVoteTarget(h, { table, target, host, monitorProgress: false });
  const result = await h.announceFromHost(host, table, 1);
  expect(result.winnerId === h.participantIdOf(host.state, target), `${phaseName} #${matchIndex + 1}: gana ${target}`);
  await h.continueToResult(host, table);
  await h.waitMatchWinner(phaseName, matchIndex, target);
  await h.returnToPanel(org);
  return { match: await matchInfo(h, phaseName, matchIndex), result };
}

async function reachSemifinal(h, { q0Target = "A", q1Target = "D", q2Target = "E", q3Target = "G" } = {}) {
  await h.createTournament();
  const q0 = h.ctx.matches[0].battleId;
  if (h.profile === "M") {
    const org = h.ctx.actors.organizer;
    await h.auditMobile(org, "gestion-configuracion");
    await h.rotateMobile(org, "gestion-configuracion");
  }
  await h.openOutputs(q0);
  await playCleanMatch(h, { matchIndex: 0, target: q0Target });
  await playCleanMatch(h, { matchIndex: 1, target: q1Target });
  await playCleanMatch(h, { matchIndex: 2, target: q2Target });
  await playCleanMatch(h, { matchIndex: 3, target: q3Target });
  const t = await h.waitTournament((current) => current.currentPhaseIndex === 1 &&
    current.phases[1]?.battles?.[0]?.battleId && current.phases[1].battles[0].mc1Id && current.phases[1].battles[0].mc2Id,
    "Fase de cuartos completa y Semifinal activa", 20000);
  const match = await matchInfo(h, "Semifinal", 0);
  return { match, tournament: t };
}

async function completeFreeMatch(h, { host, table, target, org, monitorProgress = false }) {
  await h.driveEntriesUi(host, h.ctx.battleId, {
    first: h.aliasOf(host.state, h.participantIdOf(host.state, host.state.participants[0].alias)),
    second: host.state.participants[1].alias,
    rounds: 2,
  });
  return fillAndVoteTarget(h, { table, target, host, org, monitorProgress });
}

const CASES = {
  C01: {
    precondicion: "Torneo de 8 MC configurado desde la interfaz con reglas por entradas, mesa base de cinco métodos mixtos, voto secreto, anuncio manual y una réplica.",
    pasos: "Abrir el primer cruce de cuartos, entrar con host, público y cinco jueces, preparar y iniciar; recorrer las dos rondas por entradas, completar planillas, confirmar 0/5→5/5, anunciar manualmente y continuar.",
    esperado: "Métodos mixtos y planillas operativos; progreso 0/5 a 5/5 en mesa y panel; anuncio manual por host; una sola clasificación de A y un único resultado persistido.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      await h.createTournament();
      const bid = h.ctx.matches[0].battleId;
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(bid);
      const match = { phaseName: "Cuartos de final", phaseIndex: 0, matchIndex: 0, battleId: bid };
      await h.openRoom(match);
      await h.prepareLobby({ match, table: BASE_TABLE, methods: METHODS, start: false });
      if (h.profile === "M") {
        await h.auditMobile(org, "lobby-gestion");
        await h.rotateMobile(org, "lobby-gestion");
        await h.auditMobile(alba, "lobby-planilla");
        await h.rotateMobile(alba, "preparacion");
        await waitFor(() => h.layoutPressed(alba, "Táctil"), "Alba recupera diseño automático Táctil", 5000);
      }
      await h.startBattle();
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.driveEntriesUi(host, bid, { first: "A", second: "B", rounds: 2 });

      const votes = { Alba: "A", Bruno: "A", Cata: "A", Dante: "B", Eva: "B" };
      for (const alias of BASE_TABLE) {
        const actor = actorForJudge(h, alias);
        if (actor.state?.roundPhase !== "voting") {
          await h.waitState(actor, (b) => b.id === bid && b.roundPhase === "voting", `${alias}: votación`, 15000);
        }
        if (METHODS[alias] !== "free") await h.fillPlanillaForTarget(actor, votes[alias], { rounds: 2 });
      }
      h.subcheck("metodos-mixtos", alba.state.jury.sheets[h.judgeUid(alba.state, alba)].method === "fms" &&
        h.ownSheet(h.ctx.actors.J2.state, h.ctx.actors.J2).method === "fms" &&
        h.ownSheet(h.ctx.actors.J3.state, h.ctx.actors.J3).method === "wins" &&
        h.ownSheet(h.ctx.actors.J4.state, h.ctx.actors.J4).method === "sum" &&
        h.ownSheet(h.ctx.actors.J5.state, h.ctx.actors.J5).method === "free",
        "FMS×2, Rondas ganadas, Puntaje acumulado y Voto libre");
      await h.shot(alba, "11-planilla-fms-llena.png", { maskNotes: true, fullPage: true });
      if (h.profile === "M") {
        const before = JSON.stringify(h.ownSheet(alba.state, alba)?.notes);
        await h.rotateMobile(alba, "votacion-planilla");
        expect(JSON.stringify(h.ownSheet(alba.state, alba)?.notes) === before, "rotar durante la votación conserva las notas de Alba");
        await h.auditMobile(org, "panel-monitor");
      }

      await h.waitMonitorProgress(org, bid, 0, 5, 15000);
      const seen = ["0/5"];
      await h.voteTable({
        table: BASE_TABLE, targets: votes, host, org, battleId: bid, monitorProgress: true,
        onVoted: (alias, confirmed) => seen.push(`${confirmed}/5`),
      });
      expect(seen.join(",") === "0/5,1/5,2/5,3/5,4/5,5/5", "progreso observado 0/5 a 5/5");
      await h.shot(org, "12-panel-5-de-5.png", { fullPage: true });
      await h.assertOutputsPrivacy("C01 antes del anuncio");
      const beforeAnnounce = await h.getTournament(h.ctx.tournamentId);
      expect(!beforeAnnounce.phases[0].battles[0].winnerId, "el cuadro no tiene ganador antes del anuncio");

      const result = await h.announceFromHost(host, BASE_TABLE, 1);
      const pidA = h.participantIdOf(host.state, "A");
      expect(result.winnerId === pidA, "A gana la votación 3–2");
      expect(result.judgeVotes.length === 5, "5 votos en el resultado");
      expect(Object.values(result.scores).reduce((a, b) => a + b, 0) === 5, "marcador total 5");
      await h.shot(host, "13-resultado-anunciado.png", { fullPage: true });
      await h.assertOutputsPrivacy("C01 anuncio");
      await h.continueToResult(host, BASE_TABLE);
      await h.waitMatchWinner("Cuartos de final", 0, "A");
      const t = await h.refreshTournament();
      const sf = t.phases[1].battles[0];
      const tournamentPidA = t.participants.find((p) => p.alias === "A").userId;
      const occurrences = [sf.mc1Id, sf.mc2Id].filter((id) => id === tournamentPidA).length;
      expect(occurrences === 1, "A ocupa una sola plaza en Semifinal");
      const counts = h.battleCounts(bid);
      expect(counts.officialResults === 1 && counts.savedVotes === 5, `PostgreSQL: un resultado oficial y cinco votos (${JSON.stringify(counts)})`);
      h.subcheck("clasificacion-unica", true, "A avanza una sola vez; 1 fila de resultado y 5 votos confirmados en PostgreSQL");
      await h.shot(org, "14-panel-tras-clasificacion.png", { fullPage: true });
      if (h.profile === "M") await h.auditMobile(org, "panel-equipo-clasificado");
      return {
        observado: `Cruce A–B jugado íntegramente con controles visibles: dos rondas por entradas (R1 4×4 Primer MC; R2 Temática “Ciudad del futuro” Alternar), cinco planillas mixtas (2 FMS, Rondas ganadas, Puntaje acumulado, Voto libre), progreso del panel ${seen.join(" → ")}, anuncio manual del host con A 3–2, una sola clasificación de A y ${counts.officialResults} resultado oficial / ${counts.savedVotes} votos en PostgreSQL.`,
        subchecks: seen.map((value) => ({ name: `progreso-${value}`, ok: true })),
      };
    },
  },
  C02: {
    precondicion: "Sala de cuartos en preparación con mesa base de cinco; un juez no ha entrado y otro juez ya se preparó.",
    pasos: "Entrar host, público y cuatro jueces; preparar a los presentes; abrir el panel, obtener invitación de la plaza sin entrar, desconectar al juez preparado y observar dos sondeos; volver a la sala e intentar iniciar.",
    esperado: "Panel distingue sin entrar de sin conexión; entrega invitación privada para la plaza libre; inicio bloqueado con la mesa incompleta aun intentando avanzar.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const pub = h.ctx.actors.spectator;
      const alba = h.ctx.actors.J1;
      await h.createTournament();
      const bid = h.ctx.matches[0].battleId;
      const match = await matchInfo(h, "Cuartos de final", 0);
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(bid);
      await h.openRoom(match);
      await h.enterViaHome(host, host.alias, bid);
      await h.enterViaHome(pub, pub.alias, bid);
      await h.assignMemberRole(host.alias, "host", /Host$/);
      await h.assignMemberRole(pub.alias, "spectator", /Público$/);
      for (const alias of ["Alba", "Bruno", "Cata", "Dante"]) {
        const actor = actorForJudge(h, alias);
        await h.joinJudgeViaCard(actor, match);
        await h.chooseMethodAndReady(actor, METHODS[alias], { ready: true });
      }
      await h.waitState(host, (b) => b.id === bid &&
        ["Alba", "Bruno", "Cata", "Dante"].every((alias) => b.progress?.some((p) => p.id === h.judgeUid(b, actorForJudge(h, alias)) && p.ready)),
        "cuatro jueces preparados antes de ausencia", 12000);
      h.subcheck("cuatro-jueces-preparados", true, "Alba, Bruno, Cata y Dante quedaron listos; Eva aún no entró");
      if (h.profile === "M") await h.auditMobile(alba, "preparacion-antes-de-corte");
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.waitMonitor(org, /Eva · Sin entrar/, "Eva sin entrar en el panel");
      await h.waitMonitor(org, /Alba En línea/, "Alba en línea antes del corte");
      const monitorBefore = await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === bid &&
        room.stage === "lobby" &&
        room.seats.find((s) => s.alias === "Eva")?.connection === "absent" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "online" &&
        room.seats.find((s) => s.alias === "Alba")?.ready === true),
        "Eva sin entrar y Alba en línea lista", { count: 2, timeout: 26000 });
      const invitation = await h.openContingencyInvitation(org, "Eva");
      const inviteUrl = new URL(invitation);
      const inviteHash = new URLSearchParams(inviteUrl.hash.slice(1));
      h.subcheck("invitacion-privada-plaza-libre", inviteUrl.pathname === "/tournament" &&
        inviteUrl.searchParams.get("id") === h.ctx.tournamentId &&
        inviteHash.get("room") === bid && inviteHash.get("judge") === "Eva" && !!inviteHash.get("pass"),
        "enlace privado de Eva para este cruce, leído en memoria");
      await h.closeActorPage(alba);
      const offlinePolls = await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === bid &&
        room.stage === "lobby" &&
        room.seats.find((s) => s.alias === "Eva")?.connection === "absent" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" &&
        room.seats.find((s) => s.alias === "Alba")?.ready === true &&
        ["Bruno", "Cata", "Dante"].every((alias) => room.seats.find((s) => s.alias === alias)?.connection === "online") &&
        room.host?.connected === true),
        "sin entrar vs sin conexión y solo Alba pierde conexión", { count: 2, timeout: 30000 });
      await h.waitMonitor(org, /Alba · Sin conexión/, "Alba sin conexión en el panel");
      const roomAfterOffline = h.latestMonitorRoom(bid);
      h.subcheck("ausencia-diferenciada", roomAfterOffline.seats.find((s) => s.alias === "Eva").connection === "absent" &&
        roomAfterOffline.seats.find((s) => s.alias === "Alba").connection === "offline" &&
        roomAfterOffline.seats.find((s) => s.alias === "Alba").ready === true,
        `Eva=absent, Alba=offline y ready=true; sondeos=${offlinePolls.length}`);
      await h.shot(org, "20-panel-plaza-sin-entrar-y-juez-offline.png", { fullPage: true });
      await h.openRoom(match);
      const start = org.page.getByRole("button", { name: "Iniciar batalla", exact: true });
      await start.waitFor({ state: "visible" });
      expect(await start.isDisabled(), "Iniciar batalla deshabilitado con la mesa incompleta");
      await h.attemptDisabledButton(org, start, /Faltan jueces de la mesa del torneo|Faltan jueces por confirmar/, "C02 inicio con mesa incompleta");
      const orgState = await h.waitState(org, (b) => b.id === bid && b.status === "lobby", "sala sigue en lobby tras intento", 5000);
      expect(orgState.judges.length === 4 && orgState.mode.table.seats.join(",") === BASE_TABLE.join(","), "mesa sigue incompleta y sin sustitución automática");
      h.subcheck("inicio-bloqueado-mesa-incompleta", true, "botón deshabilitado, dos sondeos del panel y clic de puntero real sobre el botón sin iniciar");
      if (h.profile === "M") await h.auditMobile(org, "lobby-bloqueado-movil");
      await h.shot(org, "21-intento-inicio-bloqueado.png", { fullPage: true });
      return {
        observado: `El panel mostró a Eva como «Sin entrar» (plaza libre) y a Alba como «Sin conexión» tras haber estado «En línea» y preparada; se obtuvo una invitación privada válida para Eva (enlace no registrado). La desconexión afectó solo a Alba y se sostuvo ${offlinePolls.length} sondeos. Al intentar iniciar con cuatro jueces presentes, el botón estaba deshabilitado: un clic de puntero real sobre él no cambió el estado y la sala permaneció en lobby con la mesa base de cinco sin sustitución automática.`,
      };
    },
  },
  C03: {
    precondicion: "Cruce de cuartos con cinco jueces, Alba con FMS, diseño propio Compacta y preparación confirmada.",
    pasos: "Desconectar y recuperar la sesión original de Alba en preparación; iniciar, ingresar notas propias, volver a desconectar en batalla y recuperar la misma sesión; completar y clasificar.",
    esperado: "Identidad única, método FMS, diseño Compacta, preparación y notas propias se conservan en ambas recuperaciones; el registro privado muestra pérdida y recuperación; A clasifica una vez.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      await h.createTournament();
      const bid = h.ctx.matches[0].battleId;
      const match = await matchInfo(h, "Cuartos de final", 0);
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: BASE_TABLE, methods: METHODS, start: false });
      await h.setJudgeLayout(alba, "Compacta");
      const prepBefore = h.ownSheet(alba.state, alba);
      expect(prepBefore.method === "fms" && prepBefore.layout === "Compacta" && prepBefore.ready === true, "Alba preparada con FMS y Compacta");
      if (h.profile === "M") await h.auditMobile(alba, "preparacion-con-diseno-propio");
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.waitMonitor(org, /Alba En línea/, "Alba en línea en preparación");
      const uid = h.judgeUid(alba.state, alba);
      await h.closeActorPage(alba);
      const prepLoss = await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === bid &&
        room.stage === "lobby" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" &&
        room.seats.find((s) => s.alias === "Alba")?.ready === true),
        "pérdida de Alba en preparación", { count: 2, timeout: 30000 });
      await h.waitMonitor(org, /Alba · Sin conexión/, "Alba sin conexión en preparación");
      await h.reopenActorPage(alba, `${h.web}/battle/${bid}`);
      await h.waitState(alba, (b) => b.id === bid && b.judges?.some((j) => j.alias === "Alba") && b.members?.some((m) => m.alias === "Alba" && m.connected),
        "Alba recuperada en preparación", 20000);
      const prepAfter = h.ownSheet(alba.state, alba);
      expect(prepAfter.method === "fms" && prepAfter.layout === "Compacta" && prepAfter.ready === true, "método, diseño y preparación propios se conservan");
      expect(alba.state.members.filter((m) => m.alias === "Alba").length === 1 && alba.state.judges.filter((j) => j.alias === "Alba").length === 1, "identidad única de Alba en preparación");
      const prepRecoveredText = await h.waitMonitor(org, /Alba recuperó su plaza/, "Alba recuperó su plaza en preparación");
      expect(/Alba perdió la conexión/.test(prepRecoveredText), "registro de pérdida y recuperación en preparación");
      await h.shot(org, "20-recuperado-preparacion-panel.png", { fullPage: true });
      if (h.profile === "M") {
        await h.rotateMobile(alba, "recuperacion-preparacion");
        const afterRotate = h.ownSheet(alba.state, alba);
        expect(afterRotate.method === "fms" && afterRotate.layout === "Compacta" && afterRotate.ready === true, "rotación de recuperación conserva método, diseño y preparación");
      }
      await h.openRoom(match);
      await h.startBattle();
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.driveEntriesUi(host, bid, { first: "A", second: "B", rounds: 2 });
      await h.fillNotesForMc(alba, 0, 0, "A");
      await h.fillNotesForMc(alba, 0, 1, "A");
      const notesBefore = JSON.stringify(h.ownSheet(alba.state, alba).notes);
      expect(Object.keys(h.ownSheet(alba.state, alba).notes).length === 6, "Alba ingresó seis notas propias de R1 antes del corte");
      await h.closeActorPage(alba);
      const battleLoss = await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === bid &&
        room.stage === "voting" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" &&
        room.seats.find((s) => s.alias === "Alba")?.voted === false),
        "pérdida de Alba en batalla", { count: 2, timeout: 30000 });
      await h.waitMonitor(org, /Alba · Sin conexión/, "Alba sin conexión en batalla");
      await h.shot(org, "21-batalla-alba-sin-conexion.png", { fullPage: true });
      await h.reopenActorPage(alba, `${h.web}/battle/${bid}`);
      await h.waitState(alba, (b) => b.id === bid && b.roundPhase === "voting" &&
        b.judges?.some((j) => j.alias === "Alba") && b.members?.some((m) => m.alias === "Alba" && m.connected),
        "Alba recuperada en batalla", 20000);
      const sheetAfter = h.ownSheet(alba.state, alba);
      expect(JSON.stringify(sheetAfter.notes) === notesBefore, "notas propias de Alba se conservan tras recuperar la sesión");
      expect(sheetAfter.method === "fms" && sheetAfter.layout === "Compacta" && sheetAfter.ready === true && !sheetAfter.vote, "método, diseño, preparación y ausencia de voto se conservan en batalla");
      expect(alba.state.members.filter((m) => m.alias === "Alba").length === 1 && alba.state.judges.filter((j) => j.alias === "Alba").length === 1, "identidad única de Alba en batalla");
      const battleRecoveredText = await h.waitMonitor(org, /Alba recuperó su plaza/, "Alba recuperó su plaza en batalla");
      expect(/Alba perdió la conexión/.test(battleRecoveredText), "registro de pérdida y recuperación en batalla");
      await h.shot(alba, "22-planilla-recuperada.png", { maskNotes: true, fullPage: true });
      if (h.profile === "M") {
        await h.rotateMobile(alba, "recuperacion-batalla");
        expect(JSON.stringify(h.ownSheet(alba.state, alba).notes) === notesBefore, "rotación durante recuperación conserva notas");
      }
      for (const alias of BASE_TABLE) {
        const actor = actorForJudge(h, alias);
        if (alias === "Alba") {
          for (let mc = 0; mc < 2; mc++) await h.fillNotesForMc(alba, 1, mc, "A");
        } else if (METHODS[alias] !== "free") {
          await h.fillPlanillaForTarget(actor, "A", { rounds: 2 });
        }
      }
      await h.voteTable({ table: BASE_TABLE, targets: Object.fromEntries(BASE_TABLE.map((a) => [a, "A"])), host, org, battleId: bid, monitorProgress: false });
      const result = await h.announceFromHost(host, BASE_TABLE, 1);
      expect(result.winnerId === h.participantIdOf(host.state, "A") && result.judgeVotes.length === 5, "A gana con cinco votos tras las dos recuperaciones");
      await h.continueToResult(host, BASE_TABLE);
      await h.waitMatchWinner("Cuartos de final", 0, "A");
      h.subcheck("recuperacion-completa", true, `preparación y batalla recuperadas con identidad única; ${prepLoss.length}+${battleLoss.length} sondeos; A clasificó`);
      return {
        observado: `Alba recuperó su sesión original en preparación y luego en batalla, sin reemplazo y con identidad única. Conservó método FMS, diseño manual Compacta, preparación y sus seis notas de R1; el panel registró «perdió la conexión» y «recuperó su plaza» en ambos puntos${h.profile === "M" ? ", también tras rotar el contexto móvil" : ""}. La votación terminó 5–0 para A y el cruce se cerró una vez.`,
      };
    },
  },
  C04: {
    precondicion: "Cruce de cuartos en preparación con los cinco jueces preparados; Alba se desconecta antes de iniciar y Diego espera en un contexto limpio.",
    pasos: "Intentar sustituir a Alba y cancelar; comprobar inalterabilidad; repetir con motivo y confirmar; copiar el enlace nuevo, entrar como Diego y confirmar método; abrir el enlace anterior de Alba en el cruce afectado y en otro propio.",
    esperado: "Cancelar no cambia nada; la sustitución confirmada conserva preparación de los demás, entrega enlace privado, permite entrar a Diego y quita a Alba solo el acceso al cruce afectado.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      const diego = h.ctx.actors.standby;
      const bruno = h.ctx.actors.J2;
      await h.createTournament();
      const bid = h.ctx.matches[0].battleId;
      const match = await matchInfo(h, "Cuartos de final", 0);
      const otherMatch = await matchInfo(h, "Cuartos de final", 1);
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: BASE_TABLE, methods: METHODS, start: false });
      await h.setJudgeLayout(bruno, "Profesional");
      const prepBefore = {};
      for (const alias of ["Bruno", "Cata", "Dante", "Eva"]) {
        const actor = actorForJudge(h, alias);
        const s = h.ownSheet(actor.state, actor);
        prepBefore[alias] = { method: s.method, layout: s.layout, ready: s.ready };
        expect(s.ready === true, `${alias} preparado antes de la sustitución`);
      }
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.waitMonitor(org, /Alba En línea/, "Alba en línea antes del cambio");
      await h.closeActorPage(alba);
      await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === bid && room.stage === "lobby" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" && room.seats.find((s) => s.alias === "Alba")?.ready === true),
        "Alba desconectada y aún en mesa", { count: 2, timeout: 30000 });
      const revisionBefore = host.state.jury.revision;
      const incidentsBefore = h.latestMonitorRoom(bid)?.incidents ?? 0;
      await h.shot(org, "20-panel-antes-de-cancelar.png", { fullPage: true });
      const cancelSince = Date.now();
      const cancelText = await confirmAndWaitContingency(h, org, {
        alias: "Alba", next: "Diego", reason: "Retiro del juez", accept: false,
        expectText: /¿Sustituir a Alba por Diego solo en este cruce\? Se revocará el acceso anterior\./,
      });
      expect(cancelText.includes("Se revocará el acceso anterior"), "diálogo de cancelación comprobado antes de cancelar");
      const cancelPoll = await h.waitNextMonitor(cancelSince, (entry) => entry.rooms.some((room) => room.id === bid &&
        room.seats.find((s) => s.alias === "Alba") && !room.seats.some((s) => s.alias === "Diego") && room.seats.find((s) => s.alias === "Alba")?.ready === true),
        "panel mantiene a Alba tras cancelar", 15000);
      await sleep(4500);
      const stillCancelled = h.latestMonitorRoom(bid);
      expect(stillCancelled.seats.find((s) => s.alias === "Alba")?.ready === true && !stillCancelled.seats.some((s) => s.alias === "Diego"), "cancelar no cambió la mesa");
      expect(host.state.jury.revision === revisionBefore, "cancelar conserva la revisión del jurado");
      expect((stillCancelled.incidents ?? 0) === incidentsBefore, "cancelar no registró sustitución");
      expect(await org.page.locator('label:has-text("Invitación privada del cruce") input').count() === 0, "cancelar no generó enlace");
      h.subcheck("cancelar-sin-cambios", true, "cancelar dejó mesa, revisión, preparación, incidentes y ausencia de enlace intactos");

      const sinceConfirm = Date.now();
      const confirmText = await confirmAndWaitContingency(h, org, {
        alias: "Alba", next: "Diego", reason: "Retiro del juez", accept: true,
        expectText: /¿Sustituir a Alba por Diego solo en este cruce\? Se revocará el acceso anterior\./,
      });
      expect(confirmText.includes("Se revocará el acceso anterior"), "diálogo de confirmación comprobado");
      const link = await h.readContingencyLink(org);
      const linkUrl = new URL(link);
      const linkHash = new URLSearchParams(linkUrl.hash.slice(1));
      expect(linkUrl.origin === h.web && linkUrl.pathname === "/tournament" && linkUrl.searchParams.get("id") === h.ctx.tournamentId &&
        linkHash.get("room") === bid && linkHash.get("judge") === "Diego" && !!linkHash.get("pass"), "enlace privado nuevo del cruce para Diego");
      const hostAfter = await h.waitState(host, (b) => b.id === bid && b.status === "lobby" &&
        b.mode.table?.seats?.join(",") === "Diego,Bruno,Cata,Dante,Eva" && !b.judges.some((j) => j.alias === "Alba"),
        "host ve mesa nueva sin Alba", 12000);
      for (const alias of ["Bruno", "Cata", "Dante", "Eva"]) {
        const actor = actorForJudge(h, alias);
        const state = await h.waitState(actor, (b) => b.id === bid && b.status === "lobby" &&
          b.mode.table?.seats?.join(",") === "Diego,Bruno,Cata,Dante,Eva", `${alias} ve mesa nueva`, 10000);
        const sheet = h.ownSheet(state, actor);
        expect(sheet?.ready === true && sheet.method === prepBefore[alias].method && sheet.layout === prepBefore[alias].layout,
          `${alias}: preparación, método y diseño se conservan tras sustituir a Alba`);
      }
      const confirmPoll = await h.waitNextMonitor(sinceConfirm, (entry) => entry.rooms.some((room) => room.id === bid &&
        room.seats.map((s) => s.alias).join(",") === "Diego,Bruno,Cata,Dante,Eva"), "panel muestra mesa Diego/Bruno/Cata/Dante/Eva", 15000);
      expect(confirmPoll.rooms.find((room) => room.id === bid).incidents === incidentsBefore + 1, "un único registro de sustitución");
      await h.openRoom(match);
      await h.joinJudgeViaSubstitutionLink(diego, link, bid, "Diego");
      const diegoState = await h.waitState(diego, (b) => b.id === bid && b.judges?.filter((j) => j.alias === "Diego").length === 1, "Diego único en mesa", 10000);
      expect(!h.ownSheet(diegoState, diego), "Diego entra limpio, sin planilla privada heredada");
      await h.chooseMethodAndReady(diego, "sum", { ready: true });
      expect(h.ownSheet(diego.state, diego)?.method === "sum" && h.ownSheet(diego.state, diego)?.ready === true, "Diego confirma su método y preparación");
      if (h.profile === "M") {
        await h.auditMobile(diego, "suplente-movil");
        await h.rotateMobile(diego, "suplente-movil");
        await h.rotateMobile(org, "gestion-sustitucion");
      }
      await h.shot(org, "21-mesa-sustituida.png", { fullPage: true });
      await h.reopenActorPage(alba, h.ctx.judgeLinks.Alba);
      await alba.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
      const albaProbe = await h.probeJudgeAccess(alba, match, false);
      if (albaProbe.staleButton) {
        h.defect({
          severity: "P2",
          title: "El panel global del torneo mantiene «Juzgar como Alba» en el cruce ya sustituido",
          frequency: "determinista",
          reproduction: "Sustituir a un juez en un cuarto de final desde el panel de contingencia y abrir de nuevo su enlace personal de torneo; la tarjeta del cuarto afectado conserva el botón «Juzgar como Alba». Al pulsarlo la sala rechaza la entrada y no la añade a la mesa.",
          impact: "Control obsoleto que confunde al juez reemplazado y produce un error de entrada; el servidor sí aplica la revocación y no concede acceso.",
          evidence: ["20-panel-antes-de-cancelar.png", "21-mesa-sustituida.png", "results.jsonl"],
          hypothesis: "La vista global calcula plazas con tournament.judgeTable y no consulta la mesa específica de la sala, que es la que modificó replaceAbsent.",
          proposal: "Exponer en el torneo la mesa efectiva del cruce o consultar el estado de la sala para ocultar el botón cuando la plaza ya no coincide; añadir regresión UI de la tarjeta.",
        });
      }
      await h.assertJudgeCardAccess(alba, otherMatch, true);
      await alba.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ state: "visible", timeout: 15000 });
      h.subcheck("acceso-anterior-solo-cruce-afectado", true, "Alba sin «Juzgar como Alba» en el cruce sustituido y con acceso en el siguiente cuarto");
      return {
        observado: `«Cancelar» en el diálogo nativo dejó intactos mesa, revisión, preparación, incidentes y ausencia de enlace. La confirmación con motivo «Retiro del juez» cambió solo la plaza de Alba por Diego, generó un enlace privado nuevo y mantuvo a Bruno, Cata, Dante y Eva listos con sus métodos (Bruno conservó diseño Profesional). Diego entró en su contexto limpio, sin planilla heredada, eligió Puntaje acumulado y confirmó preparación. Al reabrir el enlace personal original, Alba conservaba un botón obsoleto «Juzgar como Alba» en la tarjeta global del cuarto afectado, pero el intento real fue rechazado por la sala y no la añadió a la mesa; en el otro cuarto de final conservó un acceso visible. Se registró D-M04-01 (P2) por el control obsoleto; la revocación efectiva del cruce se cumplió.`,
      };
    },
  },
  C05: {
    precondicion: "Cruce de cuartos iniciado con las dos rondas por entradas, host conectado y Alba en la mesa FMS.",
    pasos: "Cortar la red de Alba durante la primera entrada, observar estado/reloj/turno y panel; hacer avanzar la entrada con el host; devolver la red, recuperar la sesión sin reemplazo y completar el cruce.",
    esperado: "La desconexión no duplica entradas ni votos; el turno y contador avanzan coherentemente; el regreso usa la misma sesión; se documenta si hay pausa deportiva o solo de emisión.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      await h.createTournament();
      const bid = h.ctx.matches[0].battleId;
      const match = await matchInfo(h, "Cuartos de final", 0);
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: BASE_TABLE, methods: METHODS, start: true });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.waitHostTurn(host, bid, 1, "A");
      const pidA = h.participantIdOf(host.state, "A");
      const before = host.state;
      expect(before.entriesRemaining[pidA] === 1 && before.roundPhase === "mc1_turn" && !!before.currentTurn, "R1 con Alba en turno y una entrada restante de A");
      const screenBefore = await h.screenView(h.ctx.actors.projection);
      await alba.context.setOffline(true);
      const cutAt = Date.now();
      await h.waitState(host, (b) => b.id === bid && b.members?.some((m) => m.alias === "Alba" && m.connected === false),
        "host detecta a Alba sin conexión", 25000);
      const cutPolls = await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === bid &&
        room.stage === "battle" && room.seats.find((s) => s.alias === "Alba")?.connection === "offline"),
        "panel en batalla con Alba sin conexión y sin pausa", { count: 2, timeout: 30000 });
      expect(host.state.currentRound === 1 && host.state.currentTurn === pidA && host.state.roundPhase === "mc1_turn" &&
        host.state.entriesRemaining[pidA] === 1, "el turno y la entrada de A permanecen estables durante el corte");
      expect(!host.state.recovery?.paused, "la batalla no entra en pausa de recuperación");
      await h.waitMonitor(org, /Alba · Sin conexión/, "Alba sin conexión durante el turno");
      const screenCut = await h.screenView(h.ctx.actors.projection);
      expect(!/Pausa técnica/i.test(screenCut.text), "la salida automática no muestra pausa técnica");
      await h.shot(org, "20-corte-red-panel.png", { fullPage: true });
      await h.shot(h.ctx.actors.projection, "21-corte-red-emision.png");
      h.log(null, "observacion-reloj", `Plan por entradas, timerMode manual: no hay reloj por turno; antes del corte la emisión mostraba «${normalizeText(screenBefore.text).slice(0, 120)}» y durante el corte mantiene turno/contador sin pausa deportiva automática`);

      await h.completeEntryViaUi(host, bid, "A", 1);
      await h.waitState(host, (b) => b.id === bid && b.entriesRemaining?.[pidA] === 0, "entrada de A descontada exactamente una vez", 8000);
      await h.waitHostTurn(host, bid, 1, "B");
      expect(host.state.entriesRemaining[pidA] === 0 && host.state.entriesRemaining[h.participantIdOf(host.state, "B")] === 1,
        "tras completar A: contador de A en 0 y turno siguiente B, sin duplicar");
      await alba.context.setOffline(false);
      const reconnectStarted = Date.now();
      await waitFor(() => host.state?.id === bid && host.state.members?.some((m) => m.alias === "Alba" && m.connected === true),
        "host detecta a Alba de nuevo en línea", 25000);
      await h.waitState(alba, (b) => b.id === bid && ["mc1_turn", "mc2_turn"].includes(b.roundPhase) && b.members?.some((m) => m.alias === "Alba" && m.connected),
        "Alba retoma la batalla con su sesión", 15000);
      const reconnectMs = Date.now() - reconnectStarted;
      const recoverPoll = await h.waitMonitorPolls((entry) => entry.at >= reconnectStarted && entry.rooms.some((room) => room.id === bid &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "online"), "panel ve a Alba recuperada", { count: 2, timeout: 20000 });
      const recoverText = await h.waitMonitor(org, /Alba recuperó su plaza/, "registro de recuperación de Alba");
      expect(/Alba perdió la conexión/.test(recoverText), "registro de pérdida conservado");
      expect(alba.state.members.filter((m) => m.alias === "Alba").length === 1 && alba.state.judges.filter((j) => j.alias === "Alba").length === 1, "identidad única de Alba tras volver");
      if (h.profile === "M") {
        await h.auditMobile(alba, "recuperacion-red");
        await h.rotateMobile(alba, "recuperacion-red");
      }
      await h.shot(org, "22-recuperacion-red-panel.png", { fullPage: true });

      const completedSequence = ["A"];
      await h.completeEntryViaUi(host, bid, "B", 1);
      completedSequence.push("B");
      await h.waitState(host, (b) => b.id === bid && b.roundPhase === "round_result" && b.currentRound === 1, "cierre R1", 15000);
      const next = host.page.getByRole("button", { name: "Siguiente ronda", exact: true });
      await next.waitFor({ state: "visible" });
      await next.click();
      await h.waitState(host, (b) => b.id === bid && b.currentRound === 2 && b.roundPhase === "countdown", "R2 preparada", 12000);
      for (const alias of ["B", "A"]) {
        await h.completeEntryViaUi(host, bid, alias, 2);
        completedSequence.push(alias);
      }
      await h.waitState(host, (b) => b.id === bid && b.currentRound === 2 && b.roundPhase === "voting", "votación final", 15000);
      expect(completedSequence.join(",") === "A,B,B,A", "secuencia de entradas A,B,B,A sin duplicados");
      expect(host.state.entriesRemaining[h.participantIdOf(host.state, "A")] === 0 && host.state.entriesRemaining[h.participantIdOf(host.state, "B")] === 0,
        "inventario de entradas agotado exactamente");
      const targets = { Alba: "A", Bruno: "A", Cata: "A", Dante: "B", Eva: "B" };
      for (const alias of BASE_TABLE) {
        const actor = actorForJudge(h, alias);
        await h.waitState(actor, (b) => b.id === bid && b.roundPhase === "voting", `${alias}: votación`, 15000);
        if (METHODS[alias] !== "free") await h.fillPlanillaForTarget(actor, targets[alias], { rounds: 2 });
      }
      await h.voteTable({ table: BASE_TABLE, targets, host, org, battleId: bid, monitorProgress: false });
      const result = await h.announceFromHost(host, BASE_TABLE, 1);
      expect(result.judgeVotes.length === 5 && Object.values(result.scores).reduce((a, b) => a + b, 0) === 5 && result.winnerId === h.participantIdOf(host.state, "A"),
        "votos y marcador coherentes: cinco votos, A gana 3–2");
      await h.continueToResult(host, BASE_TABLE);
      await h.waitMatchWinner("Cuartos de final", 0, "A");
      expect(reconnectMs < 25000 && recoverPoll.length >= 2, "regreso observado por host y panel");
      return {
        observado: `Alba perdió la red durante el turno de A en R1: host y panel lo detectaron en ${cutPolls.length} sondeos, sin pausa deportiva automática (estado sin recovery; la emisión no mostró «Pausa técnica»). Como el plan es por entradas no existe reloj de turno: se mantuvieron turno, contador de entradas restantes (1→0 al completar A) y estado. El host completó A con Alba offline y la partida pasó a B; al devolver la red, la misma sesión de Alba volvió en ${reconnectMs} ms con identidad única y registro de pérdida/recuperación. El cruce siguió A,B,B,A sin entradas ni votos duplicados y A ganó 3–2.`,
      };
    },
  },
  C06: {
    precondicion: "Torneo de 8 MC con cuartos resueltos para A y D; semifinal creada con mesa especial Alba, Bruno y Cata obligados a voto libre.",
    pasos: "Iniciar la semifinal, completar sus entradas y votar con Bruno por A y Cata por D; desconectar a Alba antes de votar, sostener 2/3, reconectar su sesión original, confirmar su voto y anunciar una vez.",
    esperado: "Con 2/3 no hay ganador, vista previa ni avance; la mesa sigue de tres; Alba recupera su plaza y voto, el host anuncia una vez y A gana 2–1.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      const bruno = actorForJudge(h, "Bruno");
      const cata = actorForJudge(h, "Cata");
      const { match } = await reachSemifinal(h, { q0Target: "A", q1Target: "D" });
      const bid = match.battleId;
      expect(match.pair.join("–") === "A–D", "semifinal A–D");
      await h.setOutputTarget(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: SEMI_TABLE, forcedMethod: "free", joinOrder: ["Bruno", "Cata", "Alba"], start: true });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Semifinal", 0);
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 2 });
      await h.closeActorPage(alba);
      const lossPolls = await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === bid &&
        room.stage === "voting" && room.seats.length === 3 &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" &&
        room.seats.find((s) => s.alias === "Alba")?.voted === false &&
        room.seats.filter((s) => s.voted).length === 0),
        "semifinal 0/3 con Alba sin conexión", { count: 2, timeout: 30000 });
      await h.waitState(host, (b) => b.id === bid && b.members?.some((m) => m.alias === "Alba" && !m.connected) && b.judges.length === 3, "host ve ausencia de Alba y mesa de tres");
      const revision = host.state.jury.revision;
      await h.confirmVote(bruno, "A", { confirmed: 0, total: 3, monitor: true, org, battleId: bid });
      const sinceTwo = Date.now();
      await h.confirmVote(cata, "D", { confirmed: 1, total: 3, monitor: true, org, battleId: bid });
      const blocked = await h.waitMonitorPolls((entry) => entry.at >= sinceTwo && entry.rooms.some((room) => room.id === bid &&
        room.stage === "voting" && room.seats.length === 3 && room.seats.filter((s) => s.voted).length === 2 &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" && room.seats.find((s) => s.alias === "Alba")?.voted === false &&
        room.seats.find((s) => s.alias === "Bruno")?.voted === true && room.seats.find((s) => s.alias === "Cata")?.voted === true),
        "2/3 sostenido sin ganador", { count: 2, timeout: 26000 });
      const stable = await h.waitState(host, (b) => b.id === bid && b.roundPhase === "voting" && b.preview === undefined &&
        !(b.roundResults || []).some((r) => !!r.winnerId) && b.progress.filter((p) => p.voted).length === 2 &&
        b.judges.length === 3 && b.jury.revision === revision, "2/3 sin vista previa ni reducción de mesa");
      expect(stable.mode.manualAnnouncement === true, "anuncio manual");
      const tMid = await h.refreshTournament();
      expect(!tMid.phases[1].battles[0].winnerId, "el cuadro no registra ganador con 2/3");
      expect(await host.page.getByRole("button", { name: "Veredicto anunciado", exact: true }).count() === 0, "no hay control de anuncio con 2/3");
      await h.assertOutputsPrivacy("C06 2/3", { allowWinner: false });
      await h.shot(org, "20-C06-2-de-3-organizador.png", { fullPage: true });
      await h.shot(bruno, "21-C06-2-de-3-juez.png", { fullPage: true });
      await h.shot(h.ctx.actors.spectator, "22-C06-2-de-3-publico.png", { fullPage: true });

      await h.reopenActorPage(alba, `${h.web}/battle/${bid}`);
      await h.waitState(alba, (b) => b.id === bid && b.judges.some((j) => j.alias === "Alba") &&
        b.members.some((m) => m.alias === "Alba" && m.connected), "Alba vuelve a la semifinal", 20000);
      const recoveredSheet = h.ownSheet(alba.state, alba);
      expect(recoveredSheet?.method === "free" && recoveredSheet.ready === true && !recoveredSheet.vote, "Alba conserva plaza libre y sin voto");
      expect(alba.state.progress.filter((p) => p.voted).length === 2, "host y recuperada ven 2/3 antes del tercer voto");
      if (h.profile === "M") await h.rotateMobile(alba, "recuperacion-semiespacio");
      await h.confirmVote(alba, "A", { confirmed: 2, total: 3, monitor: true, org, battleId: bid });
      const preview = await h.waitPreview(host);
      expect(preview.preview === h.participantIdOf(host.state, "A"), "host recibe vista previa de A");
      const result = await h.announceFromHost(host, SEMI_TABLE, 1);
      expect(result.judgeVotes.length === 3 && result.winnerId === h.participantIdOf(host.state, "A"), "A gana 2–1 con tres votos");
      expect(result.scores[h.participantIdOf(host.state, "A")] === 2 && result.scores[h.participantIdOf(host.state, "D")] === 1, "marcador A2–D1");
      await h.assertOutputsPrivacy("C06 anuncio", { allowWinner: true });
      await h.continueToResult(host, SEMI_TABLE);
      await h.waitMatchWinner("Semifinal", 0, "A");
      const counts = h.battleCounts(bid);
      expect(counts.officialResults === 1 && counts.savedVotes === 3, `PostgreSQL: resultado oficial único y 3 votos (${JSON.stringify(counts)})`);
      const tt = await h.refreshTournament();
      expect(tt.phases[2].battles[0].mc1Id === tt.participants.find((p) => p.alias === "A").userId, "A ocupa una sola plaza en la final");
      h.subcheck("2de3-bloqueado-y-reanudado", blocked.length >= 2 && lossPolls.length >= 2, "dos sondeos con 2/3 y dos con ausencia; sin ganador ni anuncio disponible");
      return {
        observado: `En semifinal A–D con mesa de tres y voto libre, Alba se desconectó antes de votar; Bruno confirmó A y Cata D. El panel sostuvo 2/3 durante ${blocked.length} sondeos, sin vista previa, sin anuncio disponible, sin ganador en cuadro ni en salidas y sin reducir la mesa. Alba recuperó su sesión original con planilla libre y sin voto; confirmó A, el host recibió la vista previa y anunció una vez. Resultado A 2–D 1 con tres votos; PostgreSQL dejó un resultado oficial y tres votos, y A avanzó una sola vez a la final.`,
      };
    },
  },
  C07: {
    precondicion: "Semifinal A–D con Alba, Bruno y Cata en voto libre; dos votos confirmados (Bruno A, Cata D) y Alba ausente antes de votar.",
    pasos: "Solicitar sustitución con repetición y cancelarla; verificar votos y planillas; repetir confirmando motivo; comprobar lobby limpio, enlace nuevo y suplente sin datos heredados; iniciar desde cero y cerrar el nuevo intento.",
    esperado: "Cancelar no altera votos ni planillas; confirmar devuelve a preparación con 0/3, ronda inicial, sin resultado, notas, marcador ni temporizador anterior; Diego entra limpio y la nueva semifinal puede jugarse.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      const diego = h.ctx.actors.standby;
      const bruno = actorForJudge(h, "Bruno");
      const cata = actorForJudge(h, "Cata");
      const { match } = await reachSemifinal(h, { q0Target: "A", q1Target: "D" });
      const bid = match.battleId;
      await h.setOutputTarget(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: SEMI_TABLE, forcedMethod: "free", joinOrder: ["Bruno", "Cata", "Alba"], start: true });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Semifinal", 0);
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 2 });
      await h.closeActorPage(alba);
      await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === bid && room.stage === "voting" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" &&
        room.seats.find((s) => s.alias === "Alba")?.voted === false),
        "Alba ausente antes de los dos votos", { count: 2, timeout: 30000 });
      await h.confirmVote(bruno, "A", { confirmed: 0, total: 3, monitor: true, org, battleId: bid });
      await h.confirmVote(cata, "D", { confirmed: 1, total: 3, monitor: true, org, battleId: bid });
      await h.waitMonitorProgress(org, bid, 2, 3, 15000);
      const revision = host.state.jury.revision;
      const stateBefore = {
        roundPhase: host.state.roundPhase,
        progress: host.state.progress,
        results: host.state.roundResults.length,
        bruno: h.ownSheet(bruno.state, bruno),
        cata: h.ownSheet(cata.state, cata),
      };
      const cancelText = await confirmAndWaitContingency(h, org, {
        alias: "Alba", next: "Diego", reason: "Fallo del dispositivo", accept: false,
        expectText: /¿Sustituir a Alba por Diego solo en este cruce\? Se anularán todos los votos y planillas del intento\. La batalla volverá al inicio\./,
      });
      expect(cancelText.includes("Se anularán todos los votos y planillas del intento"), "diálogo de repetición comprobado antes de cancelar");
      await sleep(4500);
      expect(host.state.jury.revision === revision && host.state.roundPhase === "voting" &&
        host.state.progress.filter((p) => p.voted).length === 2 && !(host.state.roundResults || []).some((r) => !!r.winnerId), "cancelar conserva estado 2/3");
      expect(JSON.stringify(h.ownSheet(bruno.state, bruno)) === JSON.stringify(stateBefore.bruno) &&
        JSON.stringify(h.ownSheet(cata.state, cata)) === JSON.stringify(stateBefore.cata), "cancelar conserva planillas y votos de Bruno y Cata");
      expect(await org.page.locator('label:has-text("Invitación privada del cruce") input').count() === 0, "cancelar no genera enlace");
      h.subcheck("cancelar-repeticion-sin-cambios", true, "mismos votos, planillas, revisión, fase 2/3 y ausencia de enlace tras cancelar");

      const sinceConfirm = Date.now();
      const confirmText = await confirmAndWaitContingency(h, org, {
        alias: "Alba", next: "Diego", reason: "Fallo del dispositivo", accept: true,
        expectText: /¿Sustituir a Alba por Diego solo en este cruce\? Se anularán todos los votos y planillas del intento\. La batalla volverá al inicio\./,
      });
      expect(confirmText.includes("La batalla volverá al inicio"), "confirmación de repetición con texto completo");
      const link = await h.readContingencyLink(org);
      const linkUrl = new URL(link);
      const linkHash = new URLSearchParams(linkUrl.hash.slice(1));
      expect(linkHash.get("room") === bid && linkHash.get("judge") === "Diego" && !!linkHash.get("pass"), "enlace privado de Diego para el intento nuevo");
      const reset = await h.waitState(host, (b) => b.id === bid && b.status === "lobby" && b.currentRound === 0 &&
        b.roundPhase === "countdown" && b.replicaCount === 0 && (b.roundResults || []).length === 0 &&
        Object.keys(b.totalScores || {}).length === 0 && b.mode.table?.seats?.join(",") === "Diego,Bruno,Cata" &&
        b.jury?.revision !== revision, "sala vuelve a preparación limpia", 15000);
      expect(reset.timeRemaining === 0 && !reset.phaseDeadline, "sin temporizador anterior");
      expect(reset.progress.every((p) => !p.ready && !p.voted), "progreso 0/3 y votos limpios");
      for (const alias of ["Bruno", "Cata"]) {
        const actor = actorForJudge(h, alias);
        await h.waitState(actor, (b) => b.id === bid && b.status === "lobby" && b.currentRound === 0, `${alias}: lobby tras repetición`, 10000);
        const sheet = h.ownSheet(actor.state, actor);
        expect(sheet?.ready === false && !sheet.vote && Object.keys(sheet.notes || {}).length === 0 && sheet.method === "free",
          `${alias}: planilla vacía y sin voto tras repetición`);
      }
      const resetPoll = await h.waitNextMonitor(sinceConfirm, (entry) => entry.rooms.some((room) => room.id === bid &&
        room.stage === "lobby" && room.seats.map((s) => s.alias).join(",") === "Diego,Bruno,Cata" &&
        room.seats.every((s) => !s.voted && !s.ready)), "panel muestra 0/3 y mesa nueva", 15000);
      await h.shot(org, "20-C07-reinicio-limpio-organizador.png", { fullPage: true });
      await h.shot(bruno, "21-C07-reinicio-limpio-juez.png", { fullPage: true });
      await h.shot(h.ctx.actors.spectator, "22-C07-reinicio-limpio-publico.png", { fullPage: true });
      await h.openRoom(match);
      await h.joinJudgeViaSubstitutionLink(diego, link, bid, "Diego");
      const diegoState = await h.waitState(diego, (b) => b.id === bid && b.judges.filter((j) => j.alias === "Diego").length === 1, "Diego en mesa nueva", 10000);
      const diegoSheet = h.ownSheet(diegoState, diego);
      expect(diegoSheet && diegoSheet.method === "free" && diegoSheet.ready === false && !diegoSheet.vote &&
        Object.keys(diegoSheet.notes || {}).length === 0 && diegoSheet.layout === undefined, "Diego no hereda voto, notas ni diseño");
      if (h.profile === "M") {
        await h.rotateMobile(diego, "recuperacion-suplente");
        await h.rotateMobile(org, "gestion-repeticion");
      }
      for (const alias of ["Bruno", "Cata", "Diego"]) {
        const actor = actorForJudge(h, alias);
        if (!h.ownSheet(actor.state, actor)?.ready) await h.markReady(actor);
      }
      await h.waitState(org, (b) => b.id === bid && b.status === "lobby" && b.progress.length === 3 && b.progress.every((p) => p.ready), "tres jueces listos para el intento nuevo", 12000);
      await h.startBattle();
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Semifinal", 0);
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 2 });
      await fillAndVoteTarget(h, { table: ["Bruno", "Cata", "Diego"], target: "A", host, monitorProgress: false });
      const result = await h.announceFromHost(host, ["Bruno", "Cata", "Diego"], 1);
      expect(result.judgeVotes.length === 3 && result.winnerId === h.participantIdOf(host.state, "A"), "nuevo intento: A gana con tres votos");
      await h.continueToResult(host, ["Bruno", "Cata", "Diego"]);
      await h.waitMatchWinner("Semifinal", 0, "A");
      return {
        observado: `Cancelar la repetición dejó intactos revisión, estado 2/3, votos y planillas de Bruno y Cata. Confirmar «Fallo del dispositivo» generó el enlace privado de Diego y devolvió la sala a preparación: 0/3, ronda 0, sin resultados, notas, votos, marcador, réplica ni temporizador anterior. Bruno y Cata quedaron con planillas libres vacías y sin preparación; Diego entró sin notas, voto ni diseño heredados. Los tres confirmaron preparación y el nuevo intento se jugó completo con A ganador 3–0.`,
      };
    },
  },
  C08: {
    precondicion: "Semifinal con mesa de tres y voto libre; se repite la prueba en la segunda semifinal del mismo torneo.",
    pasos: "Confirmar Bruno (A), confirmar Alba (D), desconectar a Alba votante y comprobar voto conservado, sustitución bloqueada y anuncio con ausente; cerrar. Resolver los otros cuartos, jugar la segunda semifinal y desconectar a Alba como último votante tras 3/3 antes del anuncio.",
    esperado: "Un voto confirmado se conserva aunque el juez se desconecte y bloquea la sustitución; el host anuncia con ese juez ausente y el resultado es único. El último votante desconectado tras 3/3 tampoco impide anunciar ni duplica el resultado.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      const bruno = actorForJudge(h, "Bruno");
      const cata = actorForJudge(h, "Cata");
      await h.createTournament();
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(h.ctx.matches[0].battleId);
      await playCleanMatch(h, { matchIndex: 0, target: "A" });
      await playCleanMatch(h, { matchIndex: 1, target: "D" });
      await playCleanMatch(h, { matchIndex: 2, target: "E" });
      await playCleanMatch(h, { matchIndex: 3, target: "G" });
      await h.waitTournament((t) => t.currentPhaseIndex === 1 && !!t.phases[1]?.battles?.[0]?.battleId && !!t.phases[1]?.battles?.[1]?.battleId,
        "cuartos completos y dos semifinales activas");
      const semi1 = await matchInfo(h, "Semifinal", 0);
      const bid1 = semi1.battleId;
      await h.setOutputTarget(bid1);
      await h.openRoom(semi1);
      await h.prepareLobby({ match: semi1, table: SEMI_TABLE, forcedMethod: "free", joinOrder: ["Bruno", "Alba", "Cata"], start: true });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Semifinal", 0);
      await h.driveEntriesUi(host, bid1, { first: semi1.pair[0], second: semi1.pair[1], rounds: 2 });
      await h.confirmVote(bruno, "A", { confirmed: 0, total: 3, monitor: true, org, battleId: bid1 });
      await h.confirmVote(alba, "D", { confirmed: 1, total: 3, monitor: true, org, battleId: bid1 });
      await h.closeActorPage(alba);
      const partALossSince = Date.now();
      const partALoss = await h.waitMonitorPolls((entry) => entry.at >= partALossSince && entry.rooms.some((room) => room.id === bid1 &&
        room.stage === "voting" && room.seats.find((s) => s.alias === "Alba")?.connection === "offline" &&
        room.seats.find((s) => s.alias === "Alba")?.voted === true && room.seats.filter((s) => s.voted).length === 2),
        "voto confirmado de Alba conservado sin conexión", { count: 2, timeout: 26000 });
      expect(host.state.progress.filter((p) => p.voted).length === 2 && host.state.progress.some((p) => p.id === h.judgeUid(host.state, alba) && p.voted),
        "host mantiene el voto de Alba y 2/3");
      const albaSection = h.contingencySection(org, "Alba");
      await albaSection.waitFor({ state: "visible" });
      const sectionText = normalizeText(await albaSection.innerText());
      expect(/Voto confirmado y conservado/.test(sectionText), "panel informa voto confirmado y conservado");
      expect(await albaSection.locator("details").filter({ has: org.page.locator("summary", { hasText: "Gestionar ausencia" }) }).count() === 0,
        "sin formulario de sustitución para voto confirmado");
      expect(await albaSection.getByRole("button", { name: /Sustituir/ }).count() === 0, "sin botón de sustitución para voto confirmado");
      await h.assertOutputsPrivacy("C08 parte A con juez votante ausente", { allowWinner: false });
      await h.confirmVote(cata, "D", { confirmed: 2, total: 3, monitor: true, org, battleId: bid1 });
      await h.waitPreview(host);
      await h.shot(org, "20-C08-parteA-organizador.png", { fullPage: true });
      await h.shot(bruno, "21-C08-parteA-juez.png", { fullPage: true });
      await h.shot(h.ctx.actors.spectator, "22-C08-parteA-publico.png", { fullPage: true });
      const resultA = await h.announceFromHost(host, SEMI_TABLE, 1);
      expect(resultA.judgeVotes.length === 3 && resultA.winnerId === h.participantIdOf(host.state, "D"), "D gana 2–1 con el voto de Alba conservado");
      const countsA = h.battleCounts(bid1);
      expect(countsA.savedVotes === 3 && countsA.officialResults === 1, "parte A: tres votos guardados y un resultado oficial");
      await h.continueToResult(host, SEMI_TABLE);
      await h.waitMatchWinner("Semifinal", 0, "D");
      await h.returnToPanel(org);
      const t2 = await h.waitTournament((t) => !!t.phases[1].battles[1]?.battleId, "segunda semifinal creada");
      const semi2 = await matchInfo(h, "Semifinal", 1);
      const bid2 = semi2.battleId;
      expect(semi2.pair.join("–") === "E–G", "segunda semifinal E–G");
      await h.setOutputTarget(bid2);
      await h.openRoom(semi2);
      await h.prepareLobby({ match: semi2, table: SEMI_TABLE, forcedMethod: "free", joinOrder: ["Bruno", "Cata", "Alba"], start: true });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Semifinal", 1);
      await h.driveEntriesUi(host, bid2, { first: semi2.pair[0], second: semi2.pair[1], rounds: 2 });
      await h.confirmVote(bruno, "E", { confirmed: 0, total: 3, monitor: true, org, battleId: bid2 });
      await h.confirmVote(cata, "E", { confirmed: 1, total: 3, monitor: true, org, battleId: bid2 });
      const sinceLast = Date.now();
      await h.confirmVote(alba, "G", { confirmed: 2, total: 3, monitor: true, org, battleId: bid2 });
      await h.closeActorPage(alba);
      const partBLoss = await h.waitMonitorPolls((entry) => entry.at >= sinceLast && entry.rooms.some((room) => room.id === bid2 &&
        room.stage === "announcement" && room.seats.length === 3 && room.seats.every((s) => s.voted) &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline"),
        "3/3 completo y último votante sin conexión antes del anuncio", { count: 2, timeout: 26000 });
      const previewState = await h.waitState(host, (b) => b.id === bid2 && b.roundPhase === "voting" &&
        b.progress.every((p) => p.voted) && b.preview === h.participantIdOf(b, "E"), "vista previa E con último votante ausente", 12000);
      expect((await h.refreshTournament()).phases[1].battles[1].winnerId === undefined, "sin ganador oficial antes del anuncio");
      await h.assertOutputsPrivacy("C08 parte B 3/3 antes de anunciar", { allowWinner: false });
      await h.shot(org, "23-C08-parteB-organizador.png", { fullPage: true });
      await h.shot(bruno, "24-C08-parteB-juez.png", { fullPage: true });
      await h.shot(h.ctx.actors.spectator, "25-C08-parteB-publico.png", { fullPage: true });
      const resultB = await h.announceFromHost(host, SEMI_TABLE, 1);
      expect(resultB.judgeVotes.length === 3 && resultB.winnerId === h.participantIdOf(host.state, "E") &&
        resultB.scores[h.participantIdOf(host.state, "E")] === 2, "E gana 2–1 con último votante ya ausente");
      await h.continueToResult(host, SEMI_TABLE);
      await h.waitMatchWinner("Semifinal", 1, "E");
      const countsB = h.battleCounts(bid2);
      expect(countsB.savedVotes === 3 && countsB.officialResults === 1, "parte B: tres votos guardados y un resultado oficial");
      h.subcheck("voto-confirmado-conservado-y-sustitucion-bloqueada", partALoss.length >= 2 && previewState.preview !== undefined,
        "parte A y parte B con sondeos y ausencia del votante");
      if (h.profile === "M") await h.rotateMobile(org, "gestion-cierre-semifinales");
      return {
        observado: `Parte A: Alba confirmó D y se desconectó con Cata aún sin votar; el panel conservó su voto (2/3 durante ${partALoss.length} sondeos), mostró «Voto confirmado y conservado» y no ofreció «Gestionar ausencia» ni botón de sustitución. Cata completó 3/3, el host anunció con Alba ausente y D ganó 2–1; quedaron 3 votos y 1 resultado oficial. Parte B (semifinal E–G): Alba fue la última votante, se desconectó inmediatamente tras 3/3 y antes del anuncio; el panel mostró ${partBLoss.length} sondeos en estado «Anuncio pendiente» con los tres votos y Alba offline, sin ganador público ni en cuadro. El host mantuvo la vista previa de E, anunció una vez y E ganó 2–1; 3 votos y 1 resultado oficial.`,
      };
    },
  },
  C09: {
    precondicion: "Cuarto de final con mesa base de cinco, voto secreto, dos rondas por entradas; Alba y Bruno usan FMS.",
    pasos: "Completar R1 y entrar en R2; ingresar notas FMS durante la segunda ronda; desconectar a Alba y confirmar sustitución con repetición; entrar como Diego, preparar todo y repetir el cruce completo desde R1.",
    esperado: "La sustitución en R2 anula el intento y vuelve al inicio con reglas originales y planillas limpias; la nueva corrida conserva ambos MC, apertura R1 A/B y R2 B/A, dos entradas por MC, métodos y confirmación de los cinco, con A clasificado.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      const bruno = actorForJudge(h, "Bruno");
      const diego = h.ctx.actors.standby;
      await h.createTournament();
      const bid = h.ctx.matches[0].battleId;
      const match = await matchInfo(h, "Cuartos de final", 0);
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: BASE_TABLE, methods: METHODS, start: true });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);

      await h.waitHostTurn(host, bid, 1, "A");
      await h.completeEntryViaUi(host, bid, "A", 1);
      await h.waitHostTurn(host, bid, 1, "B");
      await h.completeEntryViaUi(host, bid, "B", 1);
      await h.waitState(host, (b) => b.id === bid && b.currentRound === 1 && b.roundPhase === "round_result", "cierre de R1", 15000);
      const next = host.page.getByRole("button", { name: "Siguiente ronda", exact: true });
      await next.waitFor({ state: "visible" });
      await next.click();
      await h.waitState(host, (b) => b.id === bid && b.currentRound === 2 && b.roundPhase === "countdown", "R2 iniciada", 10000);
      await h.waitHostTurn(host, bid, 2, "B");
      expect(host.state.mode.plan.rounds[1].entry.prompt === "Ciudad del futuro" &&
        host.state.mode.plan.rounds[1].entry.opening === "Alternar", "R2 Temática con apertura alternada");
      await h.fillNotesForMc(alba, 1, 0, "A");
      await h.fillNotesForMc(alba, 1, 1, "A");
      await h.fillNotesForMc(bruno, 1, 0, "A");
      expect(Object.keys(h.ownSheet(alba.state, alba).notes).filter((k) => k.startsWith("1-")).length === 6,
        "Alba ya ingresó seis notas FMS de R2");
      expect(Object.keys(h.ownSheet(bruno.state, bruno).notes).filter((k) => k.startsWith("1-")).length === 3,
        "Bruno ya ingresó tres notas FMS de R2");
      await h.shot(alba, "20-C09-FMS-R2-ingresado.png", { maskNotes: true, fullPage: true });
      const sinceCut = Date.now();
      await h.closeActorPage(alba);
      const duringCut = await h.waitMonitorPolls((entry) => entry.at >= sinceCut && entry.rooms.some((room) => room.id === bid &&
        room.stage === "battle" && room.round === 2 && room.seats.find((s) => s.alias === "Alba")?.connection === "offline" &&
        room.seats.find((s) => s.alias === "Alba")?.voted === false),
        "R2 en curso con Alba sin conexión", { count: 2, timeout: 30000 });
      const sinceReset = Date.now();
      const confirmText = await confirmAndWaitContingency(h, org, {
        alias: "Alba", next: "Diego", reason: "Retiro del juez", accept: true,
        expectText: /¿Sustituir a Alba por Diego solo en este cruce\? Se anularán todos los votos y planillas del intento\. La batalla volverá al inicio\./,
      });
      expect(confirmText.includes("todas las notas") || confirmText.includes("planillas del intento"), "confirmación de repetición comprobada");
      const link = await h.readContingencyLink(org);
      const linkHash = new URLSearchParams(new URL(link).hash.slice(1));
      expect(linkHash.get("room") === bid && linkHash.get("judge") === "Diego" && !!linkHash.get("pass"), "enlace nuevo para Diego");
      const reset = await h.waitState(host, (b) => b.id === bid && b.status === "lobby" && b.currentRound === 0 &&
        b.roundPhase === "countdown" && b.replicaCount === 0 && (b.roundResults || []).length === 0 &&
        Object.keys(b.totalScores || {}).length === 0 && b.mode.table?.seats?.join(",") === "Diego,Bruno,Cata,Dante,Eva" &&
        b.mode.plan?.rounds?.length === 2 && b.mode.rounds === 2, "reinicio a lobby con reglas originales", 15000);
      expect(reset.mode.plan.rounds[0].entry.format === "4×4" && reset.mode.plan.rounds[0].entry.opening === "Primer MC" &&
        reset.mode.plan.rounds[1].entry.format === "Temática" && reset.mode.plan.rounds[1].entry.prompt === "Ciudad del futuro" &&
        reset.mode.plan.rounds[1].entry.opening === "Alternar" && reset.mode.plan.limit === 1,
        "plan original R1/R2 y réplica restaurados");
      expect(reset.participants.map((p) => p.alias).join(",") === "A,B", "ambos MC originales se conservan en la sala");
      expect(reset.progress.every((p) => !p.ready && !p.voted) && reset.timeRemaining === 0 && !reset.phaseDeadline, "progreso y temporizador limpios");
      for (const alias of ["Bruno", "Cata", "Dante", "Eva"]) {
        const actor = actorForJudge(h, alias);
        await h.waitState(actor, (b) => b.id === bid && b.status === "lobby" && b.currentRound === 0, `${alias}: lobby reiniciado`, 10000);
        const sheet = h.ownSheet(actor.state, actor);
        expect(sheet?.ready === false && !sheet.vote && Object.keys(sheet.notes || {}).length === 0 &&
          sheet.method === METHODS[alias], `${alias}: método original conservado y notas/votos limpios`);
      }
      await h.waitMonitorPolls((entry) => entry.at >= sinceReset && entry.rooms.some((room) => room.id === bid && room.stage === "lobby" &&
        room.seats.map((s) => s.alias).join(",") === "Diego,Bruno,Cata,Dante,Eva"),
        "panel refleja la repetición reiniciada", { count: 1, timeout: 15000 });
      await h.openRoom(match);
      await h.joinJudgeViaSubstitutionLink(diego, link, bid, "Diego");
      const diegoState = await h.waitState(diego, (b) => b.id === bid && b.judges.filter((j) => j.alias === "Diego").length === 1, "Diego en mesa", 10000);
      expect(!h.ownSheet(diegoState, diego)?.vote && Object.keys(h.ownSheet(diegoState, diego)?.notes || {}).length === 0, "Diego no hereda notas ni voto de Alba");
      await h.chooseMethodAndReady(diego, "fms", { ready: true });
      if (h.profile === "M") {
        await h.auditMobile(diego, "suplente-movil");
        await h.rotateMobile(diego, "recuperacion-sustitucion");
      }
      for (const alias of ["Bruno", "Cata", "Dante", "Eva"]) await h.markReady(actorForJudge(h, alias));
      await h.waitState(org, (b) => b.id === bid && b.status === "lobby" && b.progress.length === 5 && b.progress.every((p) => p.ready), "cinco nuevos listos", 12000);
      await h.shot(org, "21-C09-lobby-reiniciado.png", { fullPage: true });
      await h.startBattle();
      const turnSeq = [];
      await h.driveEntriesUi(host, bid, {
        first: "A", second: "B", rounds: 2,
        hooks: { beforeTurn: async (_state, info) => { turnSeq.push(`${info.round}:${info.active}`); } },
      });
      expect(turnSeq.join(",") === "1:A,1:B,2:B,2:A", `orden de apertura completo A/B y B/A (${turnSeq.join(",")})`);
      expect(host.state.participants.map((p) => p.alias).join(",") === "A,B", "ambos MC en la repetición");
      expect(host.state.entriesRemaining[h.participantIdOf(host.state, "A")] === 0 &&
        host.state.entriesRemaining[h.participantIdOf(host.state, "B")] === 0, "entradas R1/R2 agotadas para ambos MC");
      const newTable = ["Diego", "Bruno", "Cata", "Dante", "Eva"];
      const targets = Object.fromEntries(newTable.map((a) => [a, "A"]));
      await fillAndVoteTarget(h, { table: newTable, target: "A", host, monitorProgress: false });
      const result = await h.announceFromHost(host, newTable, 1);
      expect(result.judgeVotes.length === 5 && result.judgeVotes.some((v) => v.judgeName === "Diego") &&
        !result.judgeVotes.some((v) => v.judgeName === "Alba") && result.winnerId === h.participantIdOf(host.state, "A"),
        "confirmación nueva de los cinco con Diego y sin Alba; A gana 5–0");
      await h.continueToResult(host, newTable);
      await h.waitMatchWinner("Cuartos de final", 0, "A");
      const counts = h.battleCounts(bid);
      expect(counts.savedVotes === 5 && counts.officialResults === 1, "PostgreSQL: cinco votos nuevos y un resultado oficial");
      return {
        observado: `Con Alba y Bruno ya tenían 6 y 3 notas FMS de R2 (${duringCut.length} sondeos en R2 con Alba offline), la sustitución por Diego con motivo «Retiro del juez» anuló el intento. El host volvió a lobby con ambos MC A/B, plan original R1 4×4 Primer MC y R2 Temática “Ciudad del futuro” Alternar, réplica límite 1 restaurada, sin notas, votos, resultados, marcador ni temporizador. Bruno, Cata, Dante y Eva conservaron sus métodos y Diego entró limpio; Diego eligió FMS. El cruce completo se repitió con orden ${turnSeq.join(" → ")}, entradas agotadas y confirmación nueva de los cinco: A ganó 5–0, con ${counts.savedVotes} votos y un resultado oficial en PostgreSQL.`,
      };
    },
  },
  C10: {
    precondicion: "Cuarto de final con mesa base de cinco, plan de dos rondas y réplica límite 1.",
    pasos: "Forzar empate 2–2–1 con voto de Eva por Réplica, anunciar sin ganador y preparar réplica; confirmar un voto de réplica, desconectar a Alba sin votar y sustituir con repetición; verificar retorno a la batalla original y límite de réplica restaurado.",
    esperado: "La sustitución durante la réplica reinicia la batalla original de dos rondas, limpia datos y restaura el límite de una réplica, que puede volver a prepararse.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      const bruno = actorForJudge(h, "Bruno");
      const diego = h.ctx.actors.standby;
      await h.createTournament();
      const bid = h.ctx.matches[0].battleId;
      const match = await matchInfo(h, "Cuartos de final", 0);
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: BASE_TABLE, methods: METHODS, start: true });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 2 });
      const tieTargets = { Alba: "A", Bruno: "B", Cata: "A", Dante: "B", Eva: "@replica" };
      for (const alias of ["Alba", "Bruno", "Cata", "Dante"]) {
        const actor = actorForJudge(h, alias);
        await h.fillPlanillaForTarget(actor, tieTargets[alias], { rounds: 2 });
      }
      await h.voteTable({ table: BASE_TABLE, targets: tieTargets, host, org, battleId: bid, monitorProgress: false });
      const tie = await h.announceFromHost(host, BASE_TABLE, 1);
      expect(tie.winnerId === undefined && tie.judgeVotes.length === 5 &&
        tie.judgeVotes.some((v) => v.votedForId === "@replica"), "empate 2–2–1 sin ganador con voto por Réplica");
      expect(Object.values(tie.scores).filter((n) => n === 2).length === 2, "marcador 2–2–1");
      expect((await h.refreshTournament()).phases[0].battles[0].winnerId === undefined, "cuadro sin avance tras empate");
      const replica = await h.prepareReplica(host);
      expect(replica.status === "replica" && replica.replicaCount === 1 && replica.jury?.revision, "réplica 1 iniciada desde votos");
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 1 });
      await h.waitState(bruno, (b) => b.id === bid && b.roundPhase === "voting" && b.status === "replica", "Bruno en votación de réplica", 12000);
      await h.confirmVote(bruno, "A", { confirmed: 0, total: 5, monitor: true, org, battleId: bid });
      const sinceCut = Date.now();
      await h.closeActorPage(alba);
      const replicaPoll = await h.waitMonitorPolls((entry) => entry.at >= sinceCut && entry.rooms.some((room) => room.id === bid &&
        room.stage === "voting" && room.replica === 1 && room.round === 1 &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" &&
        room.seats.find((s) => s.alias === "Alba")?.voted === false &&
        room.seats.find((s) => s.alias === "Bruno")?.voted === true),
        "réplica con Alba aún sin votar", { count: 2, timeout: 30000 });
      const sinceReset = Date.now();
      const confirmText = await confirmAndWaitContingency(h, org, {
        alias: "Alba", next: "Diego", reason: "Desconexión prolongada", accept: true,
        expectText: /¿Sustituir a Alba por Diego solo en este cruce\? Se anularán todos los votos y planillas del intento\. La batalla volverá al inicio\./,
      });
      expect(confirmText.includes("La batalla volverá al inicio"), "confirmación de repetición desde réplica");
      const link = await h.readContingencyLink(org);
      const reset = await h.waitState(host, (b) => b.id === bid && b.status === "lobby" && b.currentRound === 0 &&
        b.replicaCount === 0 && b.mode.rounds === 2 && b.mode.plan?.rounds?.length === 2 &&
        b.mode.table?.seats?.join(",") === "Diego,Bruno,Cata,Dante,Eva", "réplica anulada y batalla original restaurada", 15000);
      expect(reset.mode.plan.rounds[0].entry.format === "4×4" && reset.mode.plan.rounds[0].entry.opening === "Primer MC" &&
        reset.mode.plan.rounds[1].entry.format === "Temática" && reset.mode.plan.rounds[1].entry.prompt === "Ciudad del futuro" &&
        reset.mode.plan.rounds[1].entry.opening === "Alternar", "plan original de dos rondas restaurado");
      expect(reset.mode.votingSystem === "free_vote" && reset.replicaConfig?.enabled === true && reset.replicaConfig.maxReplicas === 1,
        "límite de una réplica restaurado");
      expect((reset.roundResults || []).length === 0 && Object.keys(reset.totalScores || {}).length === 0 &&
        reset.progress.every((p) => !p.ready && !p.voted), "sin resultados, marcador ni votos heredados de la réplica");
      for (const alias of ["Bruno", "Cata", "Dante", "Eva"]) {
        const actor = actorForJudge(h, alias);
        await h.waitState(actor, (b) => b.id === bid && b.status === "lobby" && b.replicaCount === 0, `${alias}: vuelve a lobby`, 10000);
        const sheet = h.ownSheet(actor.state, actor);
        expect(sheet && !sheet.vote && Object.keys(sheet.notes || {}).length === 0 && sheet.ready === false, `${alias}: planilla limpia sin herencia de réplica`);
      }
      await h.waitMonitorPolls((entry) => entry.at >= sinceReset && entry.rooms.some((room) => room.id === bid && room.stage === "lobby" && room.replica === 0),
        "panel sin réplica tras restaurar", { count: 1, timeout: 15000 });
      await h.shot(org, "20-C10-original-restaurada.png", { fullPage: true });
      await h.openRoom(match);
      await h.joinJudgeViaSubstitutionLink(diego, link, bid, "Diego");
      await h.chooseMethodAndReady(diego, "wins", { ready: true });
      if (h.profile === "M") {
        await h.rotateMobile(diego, "recuperacion-replica");
        await h.rotateMobile(org, "gestion-replica");
      }
      for (const alias of ["Bruno", "Cata", "Dante", "Eva"]) await h.markReady(actorForJudge(h, alias));
      await h.waitState(org, (b) => b.id === bid && b.status === "lobby" && b.progress.length === 5 && b.progress.every((p) => p.ready), "cinco listos para nueva batalla original", 12000);
      await h.startBattle();
      const turnSeq = [];
      await h.driveEntriesUi(host, bid, {
        first: match.pair[0], second: match.pair[1], rounds: 2,
        hooks: { beforeTurn: async (_state, info) => { turnSeq.push(`${info.round}:${info.active}`); } },
      });
      expect(turnSeq.join(",") === "1:A,1:B,2:B,2:A", "batalla original reejecutada con dos rondas");
      const newTable = ["Diego", "Bruno", "Cata", "Dante", "Eva"];
      const secondTie = { Diego: "A", Bruno: "B", Cata: "A", Dante: "B", Eva: "@replica" };
      for (const alias of ["Diego", "Bruno", "Cata", "Dante"]) {
        await h.fillPlanillaForTarget(actorForJudge(h, alias), secondTie[alias], { rounds: 2 });
      }
      await h.voteTable({ table: newTable, targets: secondTie, host, org, battleId: bid, monitorProgress: false });
      const tieAgain = await h.announceFromHost(host, newTable, 2);
      expect(tieAgain.winnerId === undefined, "segundo empate sin ganador");
      const secondReplica = await h.prepareReplica(host);
      expect(secondReplica.status === "replica" && secondReplica.replicaCount === 1, "límite restaurado: puede prepararse una nueva réplica");
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 1 });
      await fillAndVoteTarget(h, { table: newTable, target: "A", host, monitorProgress: false });
      const final = await h.announceFromHost(host, newTable, 3);
      expect(final.winnerId === h.participantIdOf(host.state, "A"), "A define la nueva réplica");
      await h.continueToResult(host, newTable);
      await h.waitMatchWinner("Cuartos de final", 0, "A");
      h.subcheck("replica-restaurada", replicaPoll.length >= 2 && secondReplica.replicaCount === 1, "sustitución desde réplica vuelve a batalla original y permite nueva réplica");
      return {
        observado: `El primer intento empató 2–2–1 con voto de Eva por Réplica y el host preparó Réplica 1. Bruno confirmó A en la réplica y Alba, aún sin votar, se desconectó (${replicaPoll.length} sondeos con réplica 1 y Alba offline). Al sustituirla por Diego con motivo «Desconexión prolongada», la sala volvió a lobby con la batalla original: dos rondas, A/B y B/A, mesa Diego/Bruno/Cata/Dante/Eva, réplica 0, sin resultados, notas, votos, marcador ni temporizador, y replicaConfig habilitado con máximo 1. Diego eligió Rondas ganadas y, tras preparar a los cinco, se repitió el cruce completo. Un segundo 2–2–1 permitió preparar una nueva Réplica 1 y A terminó ganando; el límite de réplica quedó realmente restaurado.`,
      };
    },
  },
  C11: {
    precondicion: "Cuarto de final en preparación con cuatro jueces presentes y preparados; Eva está sin entrar y se abre una segunda vista del panel del mismo organizador.",
    pasos: "Intentar alias vacío, solo espacios, duplicado con mayúsculas distintas y alias de MC; comprobar rechazo sin cambios. Abrir simultáneamente la confirmación de Diego en dos vistas del organizador, aceptar ambas y verificar un solo cambio, una plaza y un registro.",
    esperado: "Los alias inválidos se rechazan sin modificar mesa, revisión ni incidentes; de dos confirmaciones simultáneas solo una efectúa el cambio, queda una plaza Diego y un único registro de sustitución.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const pub = h.ctx.actors.spectator;
      const bruno = actorForJudge(h, "Bruno");
      await h.createTournament();
      const bid = h.ctx.matches[0].battleId;
      const match = await matchInfo(h, "Cuartos de final", 0);
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(bid);
      await h.openRoom(match);
      await h.enterViaHome(host, host.alias, bid);
      await h.enterViaHome(pub, pub.alias, bid);
      await h.assignMemberRole(host.alias, "host", /Host$/);
      await h.assignMemberRole(pub.alias, "spectator", /Público$/);
      for (const alias of ["Alba", "Bruno", "Cata", "Dante"]) {
        const actor = actorForJudge(h, alias);
        await h.joinJudgeViaCard(actor, match);
        await h.chooseMethodAndReady(actor, METHODS[alias], { ready: true });
      }
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.waitMonitor(org, /Eva · Sin entrar/, "Eva sin entrar en primera vista");
      if (h.profile === "M") await h.auditMobile(org, "panel-gestion-alias");
      const popupPromise = org.page.waitForEvent("popup");
      const opened = await org.page.evaluate(() => !!window.open(location.href, "_blank"));
      expect(opened, "window.open abre segunda vista real del organizador");
      const view2 = await popupPromise;
      view2.setDefaultTimeout(15000);
      await view2.waitForLoadState("domcontentloaded");
      await h.waitHydrated(view2);
      await h.monitorRoot(view2).waitFor({ state: "visible", timeout: 20000 });
      await waitFor(async () => /Eva · Sin entrar/.test(normalizeText(await h.monitorRoot(view2).innerText())), "segunda vista del organizador con Eva", 12000);
      h.log("organizer", "segunda-vista", "segunda vista real del mismo organizador abierta con window.open; misma sesión, contexto aparte de los roles");

      const baseSeats = BASE_TABLE.join(",");
      const baseline = { rev: host.state.jury.revision, incidents: h.incidentCount(bid) };
      const assertUnchanged = (label) => {
        expect(host.state.jury.revision === baseline.rev, `${label}: revisión sin cambios`);
        expect(host.state.mode.table.seats.join(",") === baseSeats, `${label}: mesa sigue siendo Alba, Bruno, Cata, Dante y Eva`);
        expect(h.incidentCount(bid) === baseline.incidents, `${label}: sin incidentes nuevos`);
        expect(!host.state.judges.some((j) => j.alias === "Diego"), `${label}: Diego no entró a la mesa`);
      };

      // 1) Alias vacío: validación nativa del formulario.
      let unexpectedDialog = null;
      const unexpectedHandler = (dialog) => { unexpectedDialog = dialog.message(); dialog.dismiss().catch(() => {}); };
      org.page.once("dialog", unexpectedHandler);
      {
        const { section, button } = await h.prepareContingencyForm(org, "Eva", "", "Retiro del juez");
        const validation = await section.getByLabel("Alias del suplente", { exact: true }).evaluate((el) => el.validationMessage);
        await button.click();
        await sleep(350);
        expect(validation.length > 0, "el campo required informa validación para alias vacío");
        expect(unexpectedDialog === null, "alias vacío no abre confirmación");
        assertUnchanged("alias vacío");
        h.log("organizer", "alias-rechazado", `vacío: bloqueado por formulario (${validation.slice(0, 60)})`);
      }
      org.page.off("dialog", unexpectedHandler);

      // 2) Solo espacios: el formulario envía y el servidor rechaza.
      {
        org.page.once("dialog", unexpectedHandler);
        const { button } = await h.prepareContingencyForm(org, "Eva", "   ", "Retiro del juez");
        await button.click();
        await h.waitMonitor(org, /Elige un alias distinto de los participantes y la mesa\./, "rechazo de alias solo espacios");
        await sleep(250);
        expect(unexpectedDialog === null, "alias solo espacios no abre confirmación");
        assertUnchanged("alias solo espacios");
        h.log("organizer", "alias-rechazado", "solo espacios: rechazado por servidor con alerta visible");
      }
      org.page.off("dialog", unexpectedHandler);

      // 3) Duplicado con distinta capitalización.
      {
        await confirmAndWaitContingency(h, org, {
          alias: "Eva", next: "aLbA", reason: "Retiro del juez", accept: true,
          expectText: /¿Sustituir a Eva por aLbA solo en este cruce\? Se revocará el acceso anterior\./,
        });
        await h.waitMonitor(org, /Elige un alias distinto de los participantes y la mesa\./, "rechazo de alias duplicado aLbA");
        assertUnchanged("alias duplicado aLbA");
        h.log("organizer", "alias-rechazado", "duplicado con variación de mayúsculas rechazado por servidor");
      }

      // 4) Alias de un MC.
      {
        await confirmAndWaitContingency(h, org, {
          alias: "Eva", next: "a", reason: "Retiro del juez", accept: true,
          expectText: /¿Sustituir a Eva por a solo en este cruce\? Se revocará el acceso anterior\./,
        });
        await h.waitMonitor(org, /Elige un alias distinto de los participantes y la mesa\./, "rechazo de alias de MC");
        assertUnchanged("alias de MC");
        h.log("organizer", "alias-rechazado", "alias de MC rechazado por servidor");
      }
      h.subcheck("alias-invalidos-sin-cambios", true, "vacío, espacios, duplicado aLbA y alias de MC rechazados; mesa, revisión e incidentes intactos");

      // Doble confirmación desde las dos vistas reales del organizador.
      const { button: button1 } = await h.prepareContingencyForm(org, "Eva", "Diego", "Retiro del juez");
      const root2 = h.monitorRoot(view2);
      const section2 = root2.locator("section").filter({ has: view2.locator("strong", { hasText: /^Eva · / }) }).first();
      await section2.waitFor({ state: "visible" });
      const details2 = section2.locator("details").filter({ has: view2.locator("summary", { hasText: "Gestionar ausencia" }) }).first();
      if (!(await details2.evaluate((el) => el.open))) await details2.locator("summary").click();
      await h.fillField(section2.getByLabel("Alias del suplente", { exact: true }), "Diego");
      await section2.getByLabel("Motivo", { exact: true }).selectOption({ label: "Retiro del juez" });
      const button2 = section2.getByRole("button", { name: /^Sustituir juez$/ }).first();
      await button2.waitFor({ state: "visible" });
      const dialog1Promise = org.page.waitForEvent("dialog", { timeout: 10000 });
      const click1 = button1.click({ noWaitAfter: true }).then(() => null).catch((error) => error);
      const dialog1 = await dialog1Promise;
      expect(/¿Sustituir a Eva por Diego solo en este cruce\? Se revocará el acceso anterior\./.test(dialog1.message()),
        `diálogo de confirmación en vista 1 con texto esperado (${dialog1.message()})`);
      await dialog1.accept();
      const dialog2Promise = view2.waitForEvent("dialog", { timeout: 10000 });
      const click2 = button2.click({ noWaitAfter: true }).then(() => null).catch((error) => error);
      const dialog2 = await dialog2Promise;
      expect(/¿Sustituir a Eva por Diego solo en este cruce\? Se revocará el acceso anterior\./.test(dialog2.message()),
        `diálogo de confirmación en vista 2 con texto esperado (${dialog2.message()})`);
      await dialog2.accept();
      await Promise.allSettled([click1, click2]);
      const afterDouble = await h.waitState(host, (b) => b.id === bid && b.mode.table?.seats?.join(",") === "Alba,Bruno,Cata,Dante,Diego",
        "mesa cambia una vez a Diego", 12000);
      await waitFor(() => h.incidentCount(bid) === baseline.incidents + 1, "un único registro de sustitución en PostgreSQL", 10000);
      const outcome = async (page) => page.evaluate(() => {
        const root = document.querySelector('section[aria-label="Seguimiento del jurado"]');
        if (!root) return { link: "", error: "" };
        const link = [...root.querySelectorAll('label')].filter((label) => label.innerText.includes("Invitación privada del cruce"))
          .flatMap((label) => [...label.querySelectorAll("input")]).map((input) => input.value).find((value) => value.includes("judge=Diego")) || "";
        const error = [...root.querySelectorAll('[role="alert"]')].map((el) => el.textContent || "").join(" | ");
        return { link, error };
      });
      let outcomes;
      await waitFor(async () => {
        outcomes = [await outcome(org.page), await outcome(view2)];
        return outcomes.some((item) => item.link) ? outcomes : null;
      }, "una vista obtiene enlace tras la carrera", 12000);
      const successes = outcomes.filter((item) => item.link);
      const failures = outcomes.filter((item) => !item.link);
      expect(successes.length === 1, `una sola confirmación efectiva (enlaces=${successes.length})`);
      expect(failures.length === 1, "la otra vista no obtiene enlace");
      await sleep(1000);
      outcomes = [await outcome(org.page), await outcome(view2)];
      const successIndex = outcomes.findIndex((item) => item.link);
      const failure = outcomes.find((item) => !item.link);
      expect(/plaza|mesa|cambió|votó|actualiza/i.test(failure.error), `vista perdedora muestra rechazo por plaza desactualizada: ${failure.error}`);
      expect(afterDouble.mode.table.seats.filter((alias) => alias === "Diego").length === 1 &&
        !afterDouble.mode.table.seats.includes("Eva"), "una sola plaza de Diego y ninguna de Eva");
      expect(afterDouble.judges.filter((j) => j.alias === "Diego").length === 0 && afterDouble.judges.length === 4, "Diego aún sin entrar; cuatro jueces presentes");
      h.log("organizer", "doble-confirmacion", `vista ${successIndex + 1} efectuó el cambio; la otra fue rechazada (${failure.error.slice(0, 100)}); un incidente persistido`);
      await h.shot(org, "20-C11-doble-confirmacion-vista1.png", { fullPage: true });
      await h.shot(view2, "21-C11-doble-confirmacion-vista2.png", { fullPage: true });
      await view2.close();

      // Controles privados ausentes para los demás roles.
      const forbidden = /Seguimiento del jurado|Gestionar ausencia|Sustituir juez|Obtener invitación|Registro de incidencias/;
      for (const actor of [host, bruno, pub]) {
        const text = await h.actorText(actor);
        expect(!forbidden.test(text), `${actor.key} no tiene controles de gestión del jurado`);
        expect(await actor.page.locator('section[aria-label="Seguimiento del jurado"]').count() === 0, `${actor.key} sin panel de seguimiento`);
      }
      const otherOrg = await h.addEphemeralActor("otherOrg", { alias: "Organizador Ajeno", role: "organizador de otro torneo", viewport: { width: 1366, height: 768 } });
      await h.goto(otherOrg, `${h.web}/`);
      await otherOrg.page.getByRole("button", { name: "Crear sala de batalla", exact: true }).click();
      await otherOrg.page.getByRole("button", { name: /^Torneo\b/ }).click();
      await otherOrg.page.waitForURL((url) => url.pathname === "/tournament", { timeout: 15000 });
      await h.waitHydrated(otherOrg.page);
      await h.fillField(otherOrg.page.getByLabel("Nombre del torneo", { exact: true }), `M04 ajeno ${h.runId}`.slice(0, 100));
      await otherOrg.page.getByRole("button", { name: "Crear torneo", exact: true }).click();
      await otherOrg.page.waitForURL((url) => url.pathname === "/tournament" && !!url.searchParams.get("id"), { timeout: 15000 });
      await h.waitHydrated(otherOrg.page);
      const foreignId = new URL(otherOrg.page.url()).searchParams.get("id");
      expect(!!foreignId && foreignId !== h.ctx.tournamentId, "organizador ajeno creó otro torneo real");
      await h.goto(otherOrg, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await otherOrg.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ state: "visible", timeout: 15000 });
      const foreignText = await h.actorText(otherOrg);
      expect(!forbidden.test(foreignText), "organizador de otro torneo no ve gestión sobre este cruce");
      expect(await otherOrg.page.locator('section[aria-label="Seguimiento del jurado"]').count() === 0, "sin monitor del torneo ajeno");
      expect(await otherOrg.page.getByRole("button", { name: /^Abrir sala / }).count() === 0, "sin botones de sala del torneo ajeno");
      h.log("otherOrg", "permisos-ajenos", "organizador de otro torneo sin panel ni controles sobre el cruce ajeno");
      h.subcheck("permisos-privados", true, "host, juez, público y organizador de otro torneo carecen de gestión sobre el cruce");
      return {
        observado: `Se rechazaron sin cambios mesa, revisión ni incidentes los alias vacío (validación nativa), solo espacios, «aLbA» duplicado con mayúsculas y «a» de MC. Con dos vistas reales del organizador abiertas, ambas confirmaciones con el texto correcto se aceptaron casi a la vez: solo una vista obtuvo enlace y la otra recibió rechazo por plaza desactualizada; quedó una plaza Diego, mesa Alba/Bruno/Cata/Dante/Diego, cuatro jueces presentes y exactamente un incidente persistido en PostgreSQL. Host, Bruno, Grada y un organizador real de otro torneo no vieron panel ni controles de gestión sobre este cruce.`,
      };
    },
  },
  C12: {
    precondicion: "Cuarto de final con mesa base de cinco en votación secreta; Alba, Bruno y Cata tienen planilla completa y aún no votaron.",
    pasos: "Repetir tres veces: desconectar un juez, abrir la confirmación de sustitución sin aceptarla, recuperar al titular en su misma sesión y afrontar el intento obsoleto con el voto recién confirmado variando el orden entre reconexión, voto y solicitud. Luego completar y anunciar.",
    esperado: "Toda solicitud desactualizada se rechaza sin perder votos ni plazas; se documentan los tres órdenes observados; al completar la mesa el anuncio y la clasificación son únicos.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      const bruno = actorForJudge(h, "Bruno");
      const cata = actorForJudge(h, "Cata");
      const spectator = h.ctx.actors.spectator;
      await h.createTournament();
      const bid = h.ctx.matches[0].battleId;
      const match = await matchInfo(h, "Cuartos de final", 0);
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: BASE_TABLE, methods: METHODS, start: true });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 2 });
      const notesTargets = { Alba: "A", Bruno: "A", Cata: "B", Dante: "A" };
      for (const alias of Object.keys(notesTargets)) {
        const actor = actorForJudge(h, alias);
        await h.waitState(actor, (b) => b.id === bid && b.roundPhase === "voting", `${alias}: votación`, 15000);
        await h.fillPlanillaForTarget(actor, notesTargets[alias], { rounds: 2 });
      }
      const substitutionIncidentCount = () => Number(h.psqlRead(
        `SELECT count(*) FROM live_battles, jsonb_array_elements(coalesce(mode_config->'incidents','[]'::jsonb)) inc WHERE id='${bid}' AND inc->>'message' LIKE 'Organización%';`
      ));
      const assertNoSubstitution = (label) => {
        expect(host.state.mode.table.seats.join(",") === BASE_TABLE.join(","), `${label}: mesa original intacta`);
        expect(substitutionIncidentCount() === 0, `${label}: sin incidente de organización/sustitución`);
      };
      const staleError = /La plaza cambió o ya votó\. Actualiza la mesa\./;
      const orders = [];
      const battleUrl = `${h.web}/battle/${bid}`;

      // Iteración 1: reconexión y voto completados antes de aceptar la solicitud.
      await h.closeActorPage(alba);
      await h.waitMonitor(org, /Alba · Sin conexión/, "iter1 Alba ausente");
      let held = await h.openSubstitutionDialog(org, "Alba", "Diego", "Retiro del juez");
      expect(/La batalla volverá al inicio/.test(held.message), "iter1 confirmación con texto de repetición");
      await h.reopenActorPage(alba, battleUrl);
      await h.waitState(alba, (b) => b.id === bid && b.roundPhase === "voting" && b.members?.some((m) => m.alias === "Alba" && m.connected),
        "iter1 Alba recuperada", 20000);
      if (h.profile === "M") await h.rotateMobile(alba, "recuperacion-race-1");
      await h.confirmVote(alba, "A", { confirmed: 0, total: 5, monitor: false });
      await held.dialog.accept();
      await held.clickPromise;
      await h.waitMonitor(org, staleError, "iter1 rechazo de solicitud obsoleta");
      assertNoSubstitution("iter1");
      expect(h.ownSheet(alba.state, alba).vote === h.participantIdOf(alba.state, "A") &&
        h.battleCounts(bid).savedVotes === 1, "iter1 voto de Alba conservado");
      orders.push("reconexión → voto → solicitud obsoleta rechazada");
      await h.shot(org, "20-C12-iter1-organizador.png", { fullPage: true });
      await h.shot(alba, "21-C12-iter1-juez.png", { fullPage: true });
      await h.shot(spectator, "22-C12-iter1-publico.png", { fullPage: true });

      // Iteración 2: reconexión antes de aceptar, pero el voto llega después.
      await h.closeActorPage(bruno);
      await h.waitMonitor(org, /Bruno · Sin conexión/, "iter2 Bruno ausente");
      held = await h.openSubstitutionDialog(org, "Bruno", "Diego", "Retiro del juez");
      await h.reopenActorPage(bruno, battleUrl);
      await h.waitState(bruno, (b) => b.id === bid && b.roundPhase === "voting" && b.members?.some((m) => m.alias === "Bruno" && m.connected),
        "iter2 Bruno recuperado", 20000);
      expect(h.ownSheet(bruno.state, bruno).notes && Object.keys(h.ownSheet(bruno.state, bruno).notes).length === 12, "iter2 planilla FMS de Bruno persiste tras reconectar");
      await held.dialog.accept();
      await held.clickPromise;
      await h.waitMonitor(org, staleError, "iter2 rechazo por plaza ya recuperada");
      assertNoSubstitution("iter2");
      expect(h.battleCounts(bid).savedVotes === 1, "iter2 voto confirmado de Alba no se pierde y Bruno aún no vota");
      await h.confirmVote(bruno, "A", { confirmed: 1, total: 5, monitor: false });
      expect(h.battleCounts(bid).savedVotes === 2, "iter2 voto de Bruno confirmado tras el rechazo");
      orders.push("reconexión → solicitud obsoleta rechazada → voto");
      await h.shot(org, "23-C12-iter2-organizador.png", { fullPage: true });
      await h.shot(bruno, "24-C12-iter2-juez.png", { fullPage: true });
      await h.shot(spectator, "25-C12-iter2-publico.png", { fullPage: true });

      // Iteración 3: reconexión completada; solicitud y voto se disparan en paralelo.
      await h.closeActorPage(cata);
      await h.waitMonitor(org, /Cata · Sin conexión/, "iter3 Cata ausente");
      held = await h.openSubstitutionDialog(org, "Cata", "Diego", "Retiro del juez");
      await h.reopenActorPage(cata, battleUrl);
      await h.waitState(cata, (b) => b.id === bid && b.roundPhase === "voting" && b.members?.some((m) => m.alias === "Cata" && m.connected),
        "iter3 Cata recuperada", 20000);
      const responsePromise = org.page.waitForResponse((response) => response.url().endsWith(`/api/tournaments/${h.ctx.tournamentId}/jury/contingency`) &&
        response.request().method() === "POST", { timeout: 10000 });
      await held.dialog.accept();
      const requestSentAt = Date.now();
      const votePromise = h.confirmVote(cata, "B", { confirmed: 2, total: 5, monitor: false });
      const [staleResponse] = await Promise.all([responsePromise, votePromise, held.clickPromise]);
      const requestDoneAt = Date.now();
      expect(staleResponse.status() === 409, `iter3 solicitud obsoleta respondió HTTP ${staleResponse.status()}`);
      await h.waitMonitor(org, staleError, "iter3 rechazo de solicitud concurrente");
      await waitFor(() => h.ownSheet(cata.state, cata)?.vote === h.participantIdOf(cata.state, "B"), "iter3 voto de Cata confirmado", 10000);
      assertNoSubstitution("iter3");
      const counts3 = h.battleCounts(bid);
      expect(counts3.savedVotes === 3, "iter3 tres votos confirmados sin pérdida ni duplicación");
      orders.push(`reconexión → solicitud y voto en paralelo (respuesta de solicitud en ${requestDoneAt - requestSentAt} ms; ambos exitosos solo para el voto y la solicitud rechazada 409)`);
      await h.shot(org, "26-C12-iter3-organizador.png", { fullPage: true });
      await h.shot(cata, "27-C12-iter3-juez.png", { fullPage: true });
      await h.shot(spectator, "28-C12-iter3-publico.png", { fullPage: true });

      await h.assertOutputsPrivacy("C12 tras tres carreras", { allowWinner: false });
      await h.fillPlanillaForTarget(actorForJudge(h, "Dante"), "A", { rounds: 2 });
      await h.confirmVote(actorForJudge(h, "Dante"), "A", { confirmed: 3, total: 5, monitor: false });
      await h.confirmVote(actorForJudge(h, "Eva"), "B", { confirmed: 4, total: 5, monitor: false });
      const result = await h.announceFromHost(host, BASE_TABLE, 1);
      expect(result.judgeVotes.length === 5 && result.winnerId === h.participantIdOf(host.state, "A") &&
        result.scores[h.participantIdOf(host.state, "A")] === 3 && result.scores[h.participantIdOf(host.state, "B")] === 2,
        "A gana 3–2 con los votos confirmados");
      await h.continueToResult(host, BASE_TABLE);
      await h.waitMatchWinner("Cuartos de final", 0, "A");
      const finalCounts = h.battleCounts(bid);
      expect(finalCounts.savedVotes === 5 && finalCounts.officialResults === 1, "PostgreSQL: cinco votos y un resultado oficial");
      h.log(null, "ordenes-c12", orders.join(" | "));
      h.subcheck("tres-ordenes-documentados", orders.length === 3 && substitutionIncidentCount() === 0,
        orders.join(" | "));
      return {
        observado: `Se abrió el diálogo nativo de sustitución con repetición, se recuperó al titular en su misma sesión desde otra pestaña antes de aceptar y se afrontó la solicitud obsoleta. Los tres órdenes observados fueron: (1) ${orders[0]}, con voto de Alba conservado; (2) ${orders[1]}, rechazada la plaza recuperada y luego confirmado Bruno; (3) ${orders[2]}. Las tres solicitudes obsoletas devolvieron «La plaza cambió o ya votó. Actualiza la mesa.»; no hubo incidente de organización/sustitución, la mesa siguió Alba/Bruno/Cata/Dante/Eva, los votos llegaron a 3 sin pérdida y recién entonces Dante y Eva completaron 5/5: A ganó 3–2 con un único resultado oficial.`,
      };
    },
  },
  C13: {
    precondicion: "Cuarto de final en preparación con mesa base de cinco y Alba preparada; existe otro cruce de cuartos del mismo torneo y un organizador de otro torneo.",
    pasos: "Desconectar a Alba y sustituirla por Diego antes de iniciar; entrar como Diego con el enlace nuevo; intentar volver con la sesión/enlace originales y reutilizar el enlace nuevo en otro contexto y en otro cruce; comprobar permisos de host, juez, público y organizador ajeno.",
    esperado: "La plaza de Diego se ocupa una sola vez; el enlace nuevo no sirve en otro contexto ni en otro cruce; Alba conserva acceso solo a cruces no afectados; los demás roles no tienen gestión.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const pub = h.ctx.actors.spectator;
      const alba = h.ctx.actors.J1;
      const diego = h.ctx.actors.standby;
      const bruno = actorForJudge(h, "Bruno");
      await h.createTournament();
      const bid = h.ctx.matches[0].battleId;
      const match = await matchInfo(h, "Cuartos de final", 0);
      const otherMatch = await matchInfo(h, "Cuartos de final", 1);
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: BASE_TABLE, methods: METHODS, start: false });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.waitMonitor(org, /Alba En línea/, "Alba en línea antes de sustituir");
      await h.closeActorPage(alba);
      await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === bid && room.stage === "lobby" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" && room.seats.find((s) => s.alias === "Alba")?.ready === true),
        "Alba desconectada", { count: 2, timeout: 30000 });
      const confirmText = await confirmAndWaitContingency(h, org, {
        alias: "Alba", next: "Diego", reason: "Desconexión prolongada", accept: true,
        expectText: /¿Sustituir a Alba por Diego solo en este cruce\? Se revocará el acceso anterior\./,
      });
      expect(confirmText.includes("Se revocará el acceso anterior"), "confirmación de sustitución previa");
      const newLink = await h.readContingencyLink(org);
      const newUrl = new URL(newLink);
      const newHash = new URLSearchParams(newUrl.hash.slice(1));
      expect(newHash.get("room") === bid && newHash.get("judge") === "Diego" && !!newHash.get("pass"), "enlace nuevo de Diego");
      await h.joinJudgeViaSubstitutionLink(diego, newLink, bid, "Diego");
      const hostWithDiego = await h.waitState(host, (b) => b.id === bid && b.judges?.some((j) => j.alias === "Diego") &&
        b.judges.filter((j) => j.alias === "Diego").length === 1 && !b.judges.some((j) => j.alias === "Alba"),
        "Diego ocupa la plaza una sola vez", 12000);
      expect(hostWithDiego.mode.table.seats.join(",") === "Diego,Bruno,Cata,Dante,Eva", "mesa nueva con una sola plaza de Diego");
      const judgeRows = h.psqlRead(`SELECT count(*) || '|' || count(distinct alias) || '|' || count(*) FILTER (WHERE alias='Diego') FROM live_battle_judges WHERE room_id='${bid}';`).split("|").map(Number);
      expect(judgeRows[0] === 5 && judgeRows[1] === 5 && judgeRows[2] === 1, `PostgreSQL: cinco asientos únicos y un Diego (${judgeRows.join("/")})`);
      if (h.profile === "M") {
        await h.auditMobile(diego, "suplente-movil");
        await h.rotateMobile(diego, "recuperacion-suplente");
      }
      // El titular anterior conserva su perfil y enlace de torneo, pero no la plaza del cruce afectado.
      await h.reopenActorPage(alba, h.ctx.judgeLinks.Alba);
      await alba.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
      const c13Probe = await h.probeJudgeAccess(alba, match, false);
      if (c13Probe.staleButton) {
        h.defect({
          severity: "P2",
          title: "Tarjeta global ofrece «Juzgar como Alba» tras la sustitución y luego rechaza la entrada",
          frequency: "determinista",
          reproduction: "Tras sustituir a Alba por Diego en un cuarto, abrir su enlace personal de torneo y pulsar el botón «Juzgar como Alba» que sigue en la tarjeta del cruce afectado.",
          impact: "El juez reemplazado ve una acción que termina en error; no obtiene acceso ni duplica la plaza, por lo que la revocación del servidor se mantiene.",
          evidence: ["results.jsonl"],
          hypothesis: "La tarjeta del cuadro usa la mesa base importada del torneo en vez de la mesa viva del cruce.",
          proposal: "Sincronizar la tarjeta con la mesa efectiva del cruce o deshabilitarla con explicación tras una sustitución.",
        });
      }
      await h.assertJudgeCardAccess(alba, otherMatch, true);

      const intruder = await h.addEphemeralActor("intruder", { alias: "Intruso", role: "contexto limpio", viewport: { width: 1366, height: 768 } });
      await h.reopenActorPage(intruder, newLink);
      await waitFor(() => intruder.page.url().includes(`/battle/${bid}`), "intruso intenta reutilizar enlace nuevo", 15000);
      await h.waitBody(intruder, /No se pudo entrar a la sala|Esta plaza no está disponible|invitación/i, "rechazo de reutilización del enlace nuevo", 15000);
      const intruderText = await h.actorText(intruder);
      expect(/No se pudo entrar a la sala/.test(intruderText) && /Esta plaza no está disponible/.test(intruderText),
        "segundo contexto no puede ocupar la plaza ya usada");
      const hostAfterIntruder = await h.waitState(host, (b) => b.id === bid && b.judges.filter((j) => j.alias === "Diego").length === 1 &&
        b.members.filter((m) => m.alias === "Diego").length === 1, "plaza sigue ocupada una vez tras intruso", 8000);
      expect(hostAfterIntruder.judges.length === 5, "siguen cinco jueces");
      const otherUrl = new URL(newLink);
      const otherParams = new URLSearchParams(otherUrl.hash.slice(1));
      otherParams.set("room", otherMatch.battleId);
      otherParams.set("judge", "Diego");
      otherUrl.hash = otherParams.toString();
      await intruder.page.goto(otherUrl.href, { waitUntil: "domcontentloaded" });
      await waitFor(() => intruder.page.url().includes(`/battle/${otherMatch.battleId}`), "enlace reutilizado en otro cruce", 15000);
      await h.waitHydrated(intruder.page);
      await h.waitBody(intruder, /No se pudo entrar a la sala/, "rechazo en otro cruce propio", 12000);
      const otherJudges = Number(h.psqlRead(`SELECT count(*) FROM live_battle_judges WHERE room_id='${otherMatch.battleId}';`));
      expect(otherJudges === 0, "el otro cruce no recibió ningún juez con el enlace reutilizado");

      const forbidden = /Seguimiento del jurado|Gestionar ausencia|Sustituir juez|Obtener invitación|Registro de incidencias/;
      for (const actor of [host, bruno, pub]) {
        expect(!forbidden.test(await h.actorText(actor)), `${actor.key} sin gestión sobre el cruce`);
      }
      const otherOrg = await h.addEphemeralActor("otherOrg", { alias: "Organizador Ajeno", role: "organizador de otro torneo", viewport: { width: 1366, height: 768 } });
      await h.goto(otherOrg, `${h.web}/`);
      await otherOrg.page.getByRole("button", { name: "Crear sala de batalla", exact: true }).click();
      await otherOrg.page.getByRole("button", { name: /^Torneo\b/ }).click();
      await otherOrg.page.waitForURL((url) => url.pathname === "/tournament", { timeout: 15000 });
      await h.waitHydrated(otherOrg.page);
      await h.fillField(otherOrg.page.getByLabel("Nombre del torneo", { exact: true }), `M04 ajeno ${h.runId}`.slice(0, 100));
      await otherOrg.page.getByRole("button", { name: "Crear torneo", exact: true }).click();
      await otherOrg.page.waitForURL((url) => url.pathname === "/tournament" && !!url.searchParams.get("id"), { timeout: 15000 });
      await h.waitHydrated(otherOrg.page);
      const foreignId = new URL(otherOrg.page.url()).searchParams.get("id");
      expect(!!foreignId && foreignId !== h.ctx.tournamentId, "segundo organizador con torneo propio");
      await h.goto(otherOrg, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await otherOrg.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ state: "visible", timeout: 15000 });
      expect(!forbidden.test(await h.actorText(otherOrg)), "organizador ajeno sin controles privados");
      expect(await otherOrg.page.locator('section[aria-label="Seguimiento del jurado"]').count() === 0, "sin monitor del torneo objetivo");
      expect(await otherOrg.page.getByRole("button", { name: /^Abrir sala / }).count() === 0, "sin apertura de salas del torneo objetivo");
      return {
        observado: `Tras sustituir a Alba por Diego en preparación, Diego entró una sola vez con el enlace nuevo: cinco asientos únicos en PostgreSQL y un solo Diego en host/PostgreSQL. Alba, al volver con su enlace y perfil originales, vio un botón obsoleto «Juzgar como Alba» en la tarjeta del cuarto afectado, pero al pulsarlo la sala rechazó la entrada y no la añadió a la mesa; sí conservó acceso visible en el otro cuarto propio. Un contexto limpio que intentó reutilizar el enlace nuevo fue rechazado con «Esta plaza no está disponible» y la mesa permaneció con cinco jueces; el mismo enlace apuntado a otro cuarto propio también fue rechazado y ese cruce quedó con cero jueces. Host, Bruno, Grada y un organizador real de otro torneo no tuvieron panel ni controles de gestión sobre el cruce.`,
      };
    },
  },
  C14: {
    precondicion: "Cuarto de final iniciado con un voto confirmado (Bruno A) y Alba desconectada sin votar; el panel queda abierto para sustituir con repetición.",
    pasos: "Confirmar sustitución de Alba por Diego con motivo Retiro del juez y repetición; recargar el panel y verificar historial fechado; completar el nuevo intento, cerrar el cruce, recargar el panel y revisar historial del cruce cerrado; contrastar salidas y público.",
    esperado: "El historial muestra hora, identidad, motivo, reemplazo y anulación; persiste tras recargar y en el cruce cerrado. Registro y controles privados no aparecen en ambas pantallas públicas ni en el público.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      const diego = h.ctx.actors.standby;
      const bruno = actorForJudge(h, "Bruno");
      const spectator = h.ctx.actors.spectator;
      await h.createTournament();
      const bid = h.ctx.matches[0].battleId;
      const match = await matchInfo(h, "Cuartos de final", 0);
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: BASE_TABLE, methods: METHODS, start: true });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 2 });
      await h.fillPlanillaForTarget(bruno, "A", { rounds: 2 });
      await h.confirmVote(bruno, "A", { confirmed: 0, total: 5, monitor: true, org, battleId: bid });
      await h.closeActorPage(alba);
      const sinceCut = Date.now();
      await h.waitMonitorPolls((entry) => entry.at >= sinceCut && entry.rooms.some((room) => room.id === bid && room.stage === "voting" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" && room.seats.find((s) => s.alias === "Alba")?.voted === false &&
        room.seats.filter((s) => s.voted).length === 1), "Alba offline y un voto", { count: 2, timeout: 26000 });
      const incBefore = h.incidentCount(bid);
      const sinceReset = Date.now();
      await confirmAndWaitContingency(h, org, {
        alias: "Alba", next: "Diego", reason: "Retiro del juez", accept: true,
        expectText: /¿Sustituir a Alba por Diego solo en este cruce\? Se anularán todos los votos y planillas del intento\. La batalla volverá al inicio\./,
      });
      const link = await h.readContingencyLink(org);
      await h.waitState(host, (b) => b.id === bid && b.status === "lobby" && b.currentRound === 0 &&
        b.mode.table?.seats?.join(",") === "Diego,Bruno,Cata,Dante,Eva", "host vuelve a lobby con Diego", 15000);
      await h.waitNextMonitor(sinceReset, (entry) => entry.rooms.some((room) => room.id === bid && room.stage === "lobby"), "panel registra repetición", 15000);
      expect(h.incidentCount(bid) === incBefore + 1, "un incidente de sustitución persistido");
      const historyPhrase = /Organización · Alba → Diego · Retiro del juez · Intento anulado\. Repetición desde el inicio\./;
      let text = await h.waitMonitor(org, historyPhrase, "historial con Organización, reemplazo, motivo y anulación");
      expect(/\d{1,2}:\d{2}:\d{2}/.test(text), "el historial muestra hora");
      await h.goto(org, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await h.waitHydrated(org.page);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      text = await h.waitMonitor(org, historyPhrase, "historial persiste tras recargar panel");
      expect(/\d{1,2}:\d{2}:\d{2}/.test(text), "hora persiste tras recarga");
      if (h.profile === "M") {
        await h.auditMobile(org, "historial-movil");
        await h.rotateMobile(org, "historial-movil");
      }
      await h.shot(org, "20-C14-historial-repeticion.png", { fullPage: true });

      await h.openRoom(match);
      await h.joinJudgeViaSubstitutionLink(diego, link, bid, "Diego");
      await h.chooseMethodAndReady(diego, "fms", { ready: true });
      for (const alias of ["Bruno", "Cata", "Dante", "Eva"]) await h.markReady(actorForJudge(h, alias));
      await h.waitState(org, (b) => b.id === bid && b.status === "lobby" && b.progress.length === 5 && b.progress.every((p) => p.ready), "cinco listos para cierre", 12000);
      await h.startBattle();
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 2 });
      const newTable = ["Diego", "Bruno", "Cata", "Dante", "Eva"];
      await fillAndVoteTarget(h, { table: newTable, target: "A", host, monitorProgress: false });
      const result = await h.announceFromHost(host, newTable, 1);
      expect(result.winnerId === h.participantIdOf(host.state, "A") && result.judgeVotes.length === 5, "nuevo intento cerrado con A y cinco votos");
      await h.continueToResult(host, newTable);
      await h.waitMatchWinner("Cuartos de final", 0, "A");
      await h.goto(org, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await h.waitHydrated(org.page);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.waitMonitor(org, /Finalizada/, "cruce cerrado visible en panel");
      const closedHistory = h.monitorRoot(org.page).locator("details").filter({ has: org.page.locator("summary", { hasText: "Registro de incidencias" }) }).first();
      await closedHistory.waitFor({ state: "visible", timeout: 12000 });
      if (!(await closedHistory.evaluate((el) => el.open))) await closedHistory.locator("summary").click();
      const closedText = await waitFor(async () => {
        const value = normalizeText(await closedHistory.innerText());
        return historyPhrase.test(value) ? value : null;
      }, "historial del cruce cerrado", 12000);
      expect(/\d{1,2}:\d{2}:\d{2}/.test(closedText) && /Alba → Diego/.test(closedText) &&
        /Retiro del juez/.test(closedText) && /Intento anulado/.test(closedText), "cruce cerrado conserva hora, identidad, motivo, reemplazo y anulación");
      await h.shot(org, "21-C14-cruce-cerrado-historial.png", { fullPage: true });
      await h.assertOutputsPrivacy("C14 cruce cerrado", { allowWinner: true });
      const privatePattern = /Organización|Retiro del juez|Intento anulado|Registro de incidencias|Gestionar ausencia|Sustituir/;
      for (const actor of [h.ctx.actors.projection, h.ctx.actors.streaming, spectator]) {
        expect(!privatePattern.test(await h.actorText(actor)), `${actor.key} no muestra registro ni controles privados`);
      }
      return {
        observado: `La sustitución de Alba por Diego con motivo «Retiro del juez» generó un incidente persistido y el historial visible mostró hora, «Organización · Alba → Diego · Retiro del juez · Intento anulado. Repetición desde el inicio.». El texto y la hora persistieron al recargar el panel y también en el cruce ya cerrado tras completar el nuevo intento con A y cinco votos. Proyección, streaming y el espectador no mostraron registro, nombres de la organización, motivo, anulación ni controles privados; las lecturas públicas no incluyeron el campo incidents.`,
      };
    },
  },
  C15: {
    precondicion: "Cuarto de final en votación con Alba y Bruno en FMS, Cata en Rondas ganadas, Dante en Puntaje acumulado y Eva en Voto libre; proyección, streaming y público abiertos.",
    pasos: "Con dos votos secretos confirmados y Alba aún sin votar, cerrar su pestaña, observar las salidas y el espectador; sustituir Alba con repetición; comprobar limpieza de estado obsoleto; jugar la nueva votación y anunciar observando DOM y respuestas públicas en cada etapa.",
    esperado: "Las salidas y el espectador nunca muestran notas, sentido secreto, credenciales ajenas, incidencias privadas ni ganador prematuro; tras la repetición desaparecen los 2/5 obsoletos y la votación nueva llega a 0/5→5/5 antes del anuncio.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      const diego = h.ctx.actors.standby;
      const bruno = actorForJudge(h, "Bruno");
      const cata = actorForJudge(h, "Cata");
      const projection = h.ctx.actors.projection;
      const streaming = h.ctx.actors.streaming;
      const spectator = h.ctx.actors.spectator;
      await h.createTournament();
      const bid = h.ctx.matches[0].battleId;
      const match = await matchInfo(h, "Cuartos de final", 0);
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: BASE_TABLE, methods: METHODS, start: true });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 2 });
      await h.fillPlanillaForTarget(alba, "A", { rounds: 2 });
      await h.fillPlanillaForTarget(bruno, "A", { rounds: 2 });
      await h.fillPlanillaForTarget(cata, "B", { rounds: 2 });
      await h.confirmVote(bruno, "A", { confirmed: 0, total: 5, monitor: true, org, battleId: bid });
      const sinceTwo = Date.now();
      await h.confirmVote(cata, "B", { confirmed: 1, total: 5, monitor: true, org, battleId: bid });
      await h.waitScreen(projection, /2\s*\/\s*5/, "proyección muestra 2/5 sin identidad del voto", 12000);
      await h.waitScreen(streaming, /2\s*\/\s*5/, "streaming muestra 2/5 sin identidad del voto", 12000);
      await h.assertOutputsPrivacy("C15 ausencia antes de votar", { allowWinner: false });
      const forbiddenPrivate = /Clásica FMS|Puntaje acumulado|Rondas ganadas|Voto libre|Registro de incidencias|Organización|Sustituir|Veredicto confidencial|nota[s]? privadas?/i;
      for (const actor of [projection, streaming, spectator]) {
        expect(!forbiddenPrivate.test(await h.actorText(actor)), `${actor.key} sin notas, métodos ni datos privados antes de la repetición`);
      }
      const readsBefore = h.ctx.screenReads.filter((r) => r.at >= sinceTwo);
      expect(readsBefore.some((r) => r.scene === "voting" && r.votes === 2 && r.total === 5 && !r.winner),
        "respuesta pública de votación 2/5 sin ganador");
      await h.shot(projection, "20-C15-emision-2-de-5-antes.png");
      await h.shot(spectator, "21-C15-espectador-2-de-5-antes.png", { fullPage: true });
      await h.closeActorPage(alba);
      await h.waitMonitorPolls((entry) => entry.at >= sinceTwo && entry.rooms.some((room) => room.id === bid && room.stage === "voting" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" && room.seats.find((s) => s.alias === "Alba")?.voted === false &&
        room.seats.filter((s) => s.voted).length === 2), "ausencia de Alba con dos votos secretos", { count: 2, timeout: 26000 });
      await h.assertOutputsPrivacy("C15 ausencia con 2/5", { allowWinner: false });
      await confirmAndWaitContingency(h, org, {
        alias: "Alba", next: "Diego", reason: "Desconexión prolongada", accept: true,
        expectText: /¿Sustituir a Alba por Diego solo en este cruce\? Se anularán todos los votos y planillas del intento\. La batalla volverá al inicio\./,
      });
      const link = await h.readContingencyLink(org);
      const resetAt = Date.now();
      await h.waitState(host, (b) => b.id === bid && b.status === "lobby" && b.currentRound === 0 &&
        b.mode.table?.seats?.join(",") === "Diego,Bruno,Cata,Dante,Eva", "repetición vuelve a lobby", 12000);
      await waitFor(async () => {
        const p = await h.screenView(projection);
        const s = await h.screenView(streaming);
        return !/2\s*\/\s*5|Votando|Ronda 2/i.test(p.text) && !/2\s*\/\s*5|Votando|Ronda 2/i.test(s.text);
      }, "salidas eliminan 2/5 y estado obsoleto de votación", 12000);
      await h.waitState(spectator, (b) => b.id === bid && b.status === "lobby" && b.roundPhase === "countdown" && b.progress.every((p) => !p.voted),
        "espectador recibe estado limpio de lobby", 12000);
      await h.assertOutputsPrivacy("C15 tras repetición", { allowWinner: false });
      expect(!forbiddenPrivate.test(await h.actorText(projection)) && !forbiddenPrivate.test(await h.actorText(streaming)) &&
        !forbiddenPrivate.test(await h.actorText(spectator)), "salidas y espectador sin datos privados tras repetición");
      await h.shot(projection, "22-C15-emision-reiniciada.png");
      if (h.profile === "M") {
        await h.rotateMobile(org, "gestion-repeticion-emision");
      }
      await h.openRoom(match);
      await h.joinJudgeViaSubstitutionLink(diego, link, bid, "Diego");
      await h.chooseMethodAndReady(diego, "wins", { ready: true });
      if (h.profile === "M") {
        await h.auditMobile(diego, "suplente-movil");
        await h.rotateMobile(diego, "recuperacion-suplente");
      }
      for (const alias of ["Bruno", "Cata", "Dante", "Eva"]) await h.markReady(actorForJudge(h, alias));
      await h.waitState(org, (b) => b.id === bid && b.status === "lobby" && b.progress.length === 5 && b.progress.every((p) => p.ready), "cinco listos para nueva votación", 12000);
      await h.startBattle();
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 2 });
      const newTable = ["Diego", "Bruno", "Cata", "Dante", "Eva"];
      const targets = { Diego: "A", Bruno: "A", Cata: "A", Dante: "B", Eva: "B" };
      for (const alias of newTable) {
        const actor = actorForJudge(h, alias);
        await h.waitState(actor, (b) => b.id === bid && b.roundPhase === "voting", `${alias}: nueva votación`, 12000);
        if (alias === "Diego" || alias === "Bruno" || alias === "Cata" || alias === "Dante") {
          await h.fillPlanillaForTarget(actor, targets[alias], { rounds: 2 });
        }
      }
      const newVotingAt = Date.now();
      await h.waitScreen(projection, /0\s*\/\s*5/, "nueva votación arranca en 0/5", 12000);
      await h.waitScreen(streaming, /0\s*\/\s*5/, "streaming nueva votación arranca en 0/5", 12000);
      await h.confirmVote(actorForJudge(h, "Diego"), "A", { confirmed: 0, total: 5, monitor: false });
      await h.confirmVote(actorForJudge(h, "Bruno"), "A", { confirmed: 1, total: 5, monitor: false });
      await h.waitScreen(projection, /2\s*\/\s*5/, "proyección nueva votación 2/5", 12000);
      await h.waitScreen(streaming, /2\s*\/\s*5/, "streaming nueva votación 2/5", 12000);
      await h.assertOutputsPrivacy("C15 nueva votación parcial", { allowWinner: false });
      await h.shot(projection, "23-C15-emision-nueva-votacion.png");
      await h.shot(spectator, "24-C15-espectador-nueva-votacion.png", { fullPage: true });
      await h.confirmVote(actorForJudge(h, "Cata"), "A", { confirmed: 2, total: 5, monitor: false });
      await h.confirmVote(actorForJudge(h, "Dante"), "B", { confirmed: 3, total: 5, monitor: false });
      await h.confirmVote(actorForJudge(h, "Eva"), "B", { confirmed: 4, total: 5, monitor: false });
      await h.waitPreview(host);
      await h.waitScreen(projection, /5\s*\/\s*5/, "proyección en espera 5/5", 12000);
      await h.waitScreen(streaming, /5\s*\/\s*5/, "streaming en espera 5/5", 12000);
      expect(!/Veredicto confidencial|Ganador oficial/i.test((await h.screenView(projection)).text) &&
        !/Veredicto confidencial|Ganador oficial/i.test((await h.screenView(streaming)).text), "sin filtración de veredicto previo al anuncio");
      expect(spectator.state?.preview === undefined && !/Veredicto confidencial/.test(await h.actorText(spectator)),
        "espectador sin vista previa antes del anuncio");
      await h.assertOutputsPrivacy("C15 5/5 antes de anunciar", { allowWinner: false });
      await h.shot(projection, "25-C15-emision-esperando-anuncio.png");
      await h.shot(streaming, "26-C15-streaming-esperando-anuncio.png");
      await h.shot(spectator, "27-C15-espectador-esperando-anuncio.png", { fullPage: true });
      const staleNew = h.ctx.screenReads.filter((r) => r.at >= newVotingAt && r.scene === "voting");
      expect(staleNew.length > 0 && staleNew.every((r) => r.total === 5 && Number.isInteger(r.votes) && r.votes >= 0 && r.votes <= 5),
        "lecturas nuevas con total 5 y avance 0..5, sin estado 2/5 obsoleto de la repetición");
      const result = await h.announceFromHost(host, newTable, 1);
      expect(result.winnerId === h.participantIdOf(host.state, "A") && result.judgeVotes.length === 5 &&
        result.scores[h.participantIdOf(host.state, "A")] === 3 && result.scores[h.participantIdOf(host.state, "B")] === 2, "A gana la nueva votación 3–2");
      await h.assertOutputsPrivacy("C15 anuncio", { allowWinner: true });
      await h.shot(projection, "28-C15-emision-tras-anuncio.png");
      await h.continueToResult(host, newTable);
      await h.waitMatchWinner("Cuartos de final", 0, "A");
      return {
        observado: `Con Alba/Bruno FMS, Cata Rondas ganadas, Dante Puntaje acumulado y Eva Voto libre, se confirmaron dos votos secretos (Bruno A, Cata B) y Alba aún sin votar se desconectó. Proyección y streaming mostraron 2/5 sin identidad del voto, notas, métodos, incidentes ni ganador; el espectador tampoco recibió planillas ni vista previa. Al sustituir Alba por Diego con repetición, las salidas y el espectador limpiaron el 2/5 y volvieron a lobby; proyección y streaming arrancaron la nueva votación en 0/5, avanzaron a 2/5 y 5/5 sin revelar votos ni veredicto, el público siguió esperando y recién tras el anuncio del host A ganó 3–2. Las lecturas públicas posteriores al reinicio no contuvieron el estado obsoleto de 2/5.`,
      };
    },
  },
  C16: {
    precondicion: "Torneo completo de ocho MC con reglas por entradas y mesa base de cinco; la semifinal tiene excepción de tres jueces en voto libre.",
    pasos: "Resolver los cuatro cuartos por interfaz; en la primera semifinal desconectar a Alba con dos votos, sustituirla por Diego y jugar el nuevo intento; resolver la otra semifinal; comprobar final con cinco titulares, preferencias y métodos; finalizar desde la interfaz y revisar cuadro, campeón, historial y bloqueo retroactivo.",
    esperado: "A semifinal sustituida termina con Diego; la final recupera a Alba, Bruno, Cata, Dante y Eva con sus métodos iniciales y sin Diego; el torneo termina con siete cruces, campeón único A, historial persistente y sin controles retroactivos.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      const diego = h.ctx.actors.standby;
      const bruno = actorForJudge(h, "Bruno");
      const cata = actorForJudge(h, "Cata");
      await h.createTournament();
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(h.ctx.matches[0].battleId);
      await playCleanMatch(h, { matchIndex: 0, target: "A" });
      await playCleanMatch(h, { matchIndex: 1, target: "C" });
      await playCleanMatch(h, { matchIndex: 2, target: "E" });
      await playCleanMatch(h, { matchIndex: 3, target: "G" });
      await h.waitTournament((t) => !!t.phases[1]?.battles?.[0]?.battleId && !!t.phases[1]?.battles?.[1]?.battleId,
        "ambas semifinales creadas");

      // Primera semifinal A–C: dos votos, ausencia de Alba y sustitución con repetición.
      const semi0 = await matchInfo(h, "Semifinal", 0);
      const bid0 = semi0.battleId;
      expect(semi0.pair.join("–") === "A–C", "primera semifinal A–C");
      await h.setOutputTarget(bid0);
      await h.openRoom(semi0);
      await h.prepareLobby({ match: semi0, table: SEMI_TABLE, forcedMethod: "free", joinOrder: ["Bruno", "Cata", "Alba"], start: true });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Semifinal", 0);
      await h.driveEntriesUi(host, bid0, { first: semi0.pair[0], second: semi0.pair[1], rounds: 2 });
      await h.confirmVote(bruno, "A", { confirmed: 0, total: 3, monitor: false });
      await h.confirmVote(cata, "C", { confirmed: 1, total: 3, monitor: false });
      await h.closeActorPage(alba);
      await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === bid0 && room.stage === "voting" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" &&
        room.seats.find((s) => s.alias === "Alba")?.voted === false && room.seats.filter((s) => s.voted).length === 2),
        "Alba ausente con 2/3 en semifinal", { count: 2, timeout: 30000 });
      await confirmAndWaitContingency(h, org, {
        alias: "Alba", next: "Diego", reason: "Retiro del juez", accept: true,
        expectText: /¿Sustituir a Alba por Diego solo en este cruce\? Se anularán todos los votos y planillas del intento\. La batalla volverá al inicio\./,
      });
      const link = await h.readContingencyLink(org);
      const reset = await h.waitState(host, (b) => b.id === bid0 && b.status === "lobby" && b.currentRound === 0 &&
        b.mode.table?.seats?.join(",") === "Diego,Bruno,Cata" && b.roundResults?.length === 0, "semifinal reiniciada con Diego", 15000);
      expect(reset.replicaCount === 0 && reset.mode.plan?.rounds?.length === 2, "semifinal reiniciada con reglas originales");
      await h.openRoom(semi0);
      await h.joinJudgeViaSubstitutionLink(diego, link, bid0, "Diego");
      for (const alias of ["Bruno", "Cata", "Diego"]) await h.markReady(actorForJudge(h, alias));
      await h.waitState(org, (b) => b.id === bid0 && b.status === "lobby" && b.progress.length === 3 && b.progress.every((p) => p.ready), "tres listos en semifinal nueva", 12000);
      await h.startBattle();
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Semifinal", 0);
      await h.driveEntriesUi(host, bid0, { first: semi0.pair[0], second: semi0.pair[1], rounds: 2 });
      await fillAndVoteTarget(h, { table: ["Diego", "Bruno", "Cata"], target: "A", host, monitorProgress: false });
      const semiResult = await h.announceFromHost(host, ["Diego", "Bruno", "Cata"], 1);
      expect(semiResult.judgeVotes.length === 3 && semiResult.winnerId === h.participantIdOf(host.state, "A"), "A gana semifinal con Diego, Bruno y Cata");
      await h.continueToResult(host, ["Diego", "Bruno", "Cata"]);
      await h.waitMatchWinner("Semifinal", 0, "A");
      await h.returnToPanel(org);

      // Segunda semifinal y final con mesa base de cinco.
      await h.setOutputTarget((await matchInfo(h, "Semifinal", 1)).battleId);
      await playCleanMatch(h, { phaseName: "Semifinal", matchIndex: 1, table: SEMI_TABLE, target: "E", forcedMethod: "free" });
      const finalMatch = await matchInfo(h, "Final", 0);
      expect(finalMatch.pair.join("–") === "A–E", "final A–E");
      await h.waitTournament((t) => !!t.phases[2].battles[0].battleId, "final creada");
      if (h.profile === "M") await h.rotateMobile(org, "gestion-final");
      await h.assertJudgeCardAccess(diego, finalMatch, false);
      await h.setOutputTarget(finalMatch.battleId);
      await h.openRoom(finalMatch);
      const finalState = await h.waitState(org, (b) => b.id === finalMatch.battleId && b.status === "lobby", "lobby de final", 15000);
      expect(finalState.mode.table?.seats?.join(",") === BASE_TABLE.join(",") && !finalState.mode.table.seats.includes("Diego"),
        "final recupera los cinco titulares y excluye a Diego");
      await h.prepareLobby({ match: finalMatch, table: BASE_TABLE, methods: METHODS, start: false });
      for (const alias of BASE_TABLE) {
        const actor = actorForJudge(h, alias);
        const sheet = h.ownSheet(actor.state, actor);
        expect(sheet?.method === METHODS[alias] && sheet.ready === true,
          `final: ${alias} recupera método inicial ${METHODS[alias]} y preparación`);
      }
      await h.waitState(host, (b) => b.id === finalMatch.battleId && b.status === "lobby" &&
        b.mode.table?.seats?.join(",") === BASE_TABLE.join(","), "host ve mesa de cinco en final", 10000);
      expect(await h.assertJudgeCardAccess(diego, finalMatch, false) === 0, "Diego sin tarjeta para final");
      await h.shot(org, "20-C16-final-cinco-titulares.png", { fullPage: true });
      await h.startBattle();
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Final", 0);
      await h.driveEntriesUi(host, finalMatch.battleId, { first: finalMatch.pair[0], second: finalMatch.pair[1], rounds: 2 });
      await fillAndVoteTarget(h, { table: BASE_TABLE, target: "A", host, monitorProgress: false });
      const finalResult = await h.announceFromHost(host, BASE_TABLE, 1);
      expect(finalResult.judgeVotes.length === 5 && finalResult.winnerId === h.participantIdOf(host.state, "A"), "A gana la final 5–0");
      await h.continueToResult(host, BASE_TABLE);
      await h.waitMatchWinner("Final", 0, "A");
      const finished = await h.waitTournament((t) => t.status === "finished" && t.winnerId === t.participants.find((p) => p.alias === "A").userId,
        "torneo finalizado con campeón único A", 20000);
      const allBattles = finished.phases.flatMap((phase) => phase.battles);
      expect(allBattles.length === 7 && allBattles.every((m) => !!m.winnerId && !!m.battleId), "siete cruces resueltos con sala y ganador");
      expect(finished.participants.filter((p) => p.eliminated).length === 7, "siete eliminados y campeón único");
      const finalDb = finished.phases[2].battles[0];
      expect(finalDb.mc1Id === finished.participants.find((p) => p.alias === "A").userId &&
        finalDb.mc2Id === finished.participants.find((p) => p.alias === "E").userId, "cuadro final A–E consistente");
      await h.goto(org, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await h.waitHydrated(org.page);
      await org.page.getByText("Campeón del torneo", { exact: true }).waitFor({ state: "visible", timeout: 20000 });
      const championText = await h.actorText(org);
      expect(/CAMPEÓN DEL TORNEO/i.test(championText) && /7 cruces/i.test(championText) && /3 victorias del campeón/i.test(championText),
        "vista final muestra campeón, siete cruces y tres victorias del campeón");
      await h.shot(org, "21-C16-campeon-torneo.png", { fullPage: true });
      if (h.profile === "M") await h.auditMobile(org, "torneo-finalizado");
      await h.selectMonitorMatch(org, "Semifinal", 0);
      const closed = h.monitorRoot(org.page).locator("details").filter({ has: org.page.locator("summary", { hasText: "Registro de incidencias" }) }).first();
      await closed.waitFor({ state: "visible", timeout: 12000 });
      if (!(await closed.evaluate((el) => el.open))) await closed.locator("summary").click();
      const hist = await waitFor(async () => {
        const text = normalizeText(await closed.innerText());
        return /Organización · Alba → Diego · Retiro del juez/.test(text) ? text : null;
      }, "historial de semifinal cerrada", 12000);
      expect(/Intento anulado/.test(hist) && /\d{1,2}:\d{2}:\d{2}/.test(hist), "historial con anulación y hora");
      const noMutate = await org.page.getByRole("button", { name: /^(Sustituir|Obtener invitación|Iniciar torneo|Configurar mesa)/ }).count() === 0 &&
        await org.page.getByRole("button", { name: /^Gestionar ausencia/ }).count() === 0;
      expect(noMutate, "torneo finalizado sin controles de inicio, mesa, sustitución o gestión de ausencia");
      h.subcheck("final-titulares-y-metodos", true, "final con Alba, Bruno, Cata, Dante y Eva y métodos FMS/FMS/wins/sum/free; Diego fuera");
      h.subcheck("campeon-e-historial", true, "siete cruces con ganador, campeón único A, historial de sustitución persistente y sin controles retroactivos");
      return {
        observado: `Los cuatro cuartos resolvieron A, C, E y G. En la semifinal A–C Alba confirmó ausencia con 2/3 (Bruno A, Cata C) y se sustituyó por Diego con motivo «Retiro del juez», anulando el intento; el nuevo intento con Diego, Bruno y Cata terminó 3–0 para A. La otra semifinal clasificó a E. La final recuperó a los cinco titulares Alba, Bruno, Cata, Dante y Eva con sus métodos iniciales FMS, FMS, Rondas ganadas, Puntaje acumulado y Voto libre, sin Diego en mesa ni tarjeta. La final A–E se jugó y A ganó 5–0. El torneo quedó finalizado desde la interfaz con 7 cruces resueltos, 7 eliminados, campeón único A y vista «CAMPEÓN DEL TORNEO» con 7 cruces y 3 victorias del campeón; el historial de la semifinal cerrada conserva hora, Alba → Diego, motivo y anulación. No quedaron controles mutables de Iniciar torneo, Configurar mesa, Sustituir, Obtener invitación o Gestionar ausencia (los botones «Abrir sala» de cruces cerrados quedan solo como consulta).`,
      };
    },
  },
  R01: {
    precondicion: "Semifinal con mesa de tres y voto libre; Bruno y Cata ya confirmaron (A y D) y Alba está desconectada sin votar, con 2/3 antes del reinicio.",
    pasos: "Reiniciar realmente la API en 3911 y verificar PID nuevo; recargar panel, reconectar a los roles con sus sesiones persistidas, reabrir la sesión original de Alba, reanudar, confirmar su voto y anunciar.",
    esperado: "Con PID nuevo sobreviven los dos votos y la ausencia; al volver Alba puede votar y el host anuncia una sola vez con un único resultado final.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      const bruno = actorForJudge(h, "Bruno");
      const cata = actorForJudge(h, "Cata");
      const spectator = h.ctx.actors.spectator;
      const { match } = await reachSemifinal(h, { q0Target: "A", q1Target: "D" });
      const bid = match.battleId;
      await h.setOutputTarget(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: SEMI_TABLE, forcedMethod: "free", joinOrder: ["Bruno", "Cata", "Alba"], start: true });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Semifinal", 0);
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 2 });
      await h.closeActorPage(alba);
      await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === bid && room.stage === "voting" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" && room.seats.find((s) => s.alias === "Alba")?.voted === false &&
        room.seats.filter((s) => s.voted).length === 0), "Alba ausente antes de votar", { count: 2, timeout: 30000 });
      await h.confirmVote(bruno, "A", { confirmed: 0, total: 3, monitor: true, org, battleId: bid });
      const sinceTwo = Date.now();
      await h.confirmVote(cata, "D", { confirmed: 1, total: 3, monitor: true, org, battleId: bid });
      await h.waitMonitorPolls((entry) => entry.at >= sinceTwo && entry.rooms.some((room) => room.id === bid && room.stage === "voting" &&
        room.seats.length === 3 && room.seats.filter((s) => s.voted).length === 2 &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" && room.seats.find((s) => s.alias === "Alba")?.voted === false),
        "2/3 y Alba ausente antes de reiniciar", { count: 2, timeout: 26000 });
      const before = h.battleCounts(bid);
      expect(before.status === "in_progress" && before.roundPhase === "voting" && before.savedVotes === 2 && before.officialResults === 0,
        `antes del reinicio: 2 votos guardados y sin resultado (${JSON.stringify(before)})`);
      const oldPid = h.ctx.apiProcess.pid;
      const restartAt = Date.now();
      await h.restartApi("R01-2de3-ausente");
      const newPid = h.ctx.apiProcess.pid;
      expect(newPid !== oldPid, `PID nuevo tras reinicio (${oldPid} → ${newPid})`);
      await h.goto(org, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await h.waitHydrated(org.page);
      await h.selectMonitorMatch(org, "Semifinal", 0);
      await h.waitMonitor(org, /En pausa/, "panel muestra sala en pausa tras reinicio");
      const hostState = await h.reconnectAfterRestart(host, bid, restartAt, `${h.web}/battle/${bid}`);
      expect(hostState.recovery?.paused === true, "host recibe batalla recuperada en pausa");
      await h.reconnectAfterRestart(bruno, bid, restartAt, `${h.web}/battle/${bid}`);
      await h.reconnectAfterRestart(cata, bid, restartAt, `${h.web}/battle/${bid}`);
      await h.reconnectAfterRestart(spectator, bid, restartAt, `${h.web}/battle/${bid}`);
      await h.reopenActorPage(alba, `${h.web}/battle/${bid}`);
      await h.waitState(alba, (b) => b.id === bid && b.roundPhase === "voting" && b.members?.some((m) => m.alias === "Alba" && m.connected),
        "Alba recupera su sesión persistida tras reinicio", 20000);
      await h.waitState(host, (b) => b.id === bid && ["Alba", "Bruno", "Cata"].every((alias) => b.members?.some((m) => m.alias === alias && m.connected)),
        "tres jueces conectados antes de reanudar", 15000);
      const afterRestart = h.battleCounts(bid);
      expect(afterRestart.savedVotes === 2 && afterRestart.officialResults === 0 && afterRestart.status === "in_progress",
        `PostgreSQL tras reinicio conserva 2 votos sin resultado (${JSON.stringify(afterRestart)})`);
      await h.resumeRecoveredBattle(host);
      const resumed = await h.waitState(host, (b) => b.id === bid && b.roundPhase === "voting" && b.recovery?.paused !== true, "votación reanudada", 8000);
      expect(resumed.progress.filter((p) => p.voted).length === 2 && resumed.progress.find((p) => p.id === h.judgeUid(resumed, alba))?.voted === false,
        "reanudación conserva 2/3 y el voto pendiente de Alba");
      await h.waitMonitorPolls((entry) => entry.at >= restartAt && entry.rooms.some((room) => room.id === bid && room.stage === "voting" &&
        room.seats.filter((s) => s.voted).length === 2), "panel reanudado con 2/3", { count: 2, timeout: 20000 });
      await h.confirmVote(alba, "A", { confirmed: 2, total: 3, monitor: true, org, battleId: bid });
      const result = await h.announceFromHost(host, SEMI_TABLE, 1);
      expect(result.winnerId === h.participantIdOf(host.state, "A") && result.judgeVotes.length === 3, "A gana 2–1 tras anuncio único");
      const after = h.battleCounts(bid);
      expect(after.savedVotes === 3 && after.officialResults === 1, `después: tres votos y un resultado oficial (${JSON.stringify(after)})`);
      await h.continueToResult(host, SEMI_TABLE);
      await h.waitMatchWinner("Semifinal", 0, "A");
      await h.log(null, "r01-pids", `pid_anterior=${oldPid} pid_nuevo=${newPid}; antes=${JSON.stringify(before)}; después=${JSON.stringify(after)}`);
      return {
        observado: `API reiniciada de verdad en 3911: PID ${oldPid} → ${newPid}. Antes del reinicio había 2/3 con Bruno A, Cata D y Alba ausente; PostgreSQL conservaba 2 votos y 0 resultados. Tras el reinicio el panel mostró la sala en pausa, host/jueces/espectador reconectaron con sus sesiones y Alba volvió desde su misma sesión persistida. La reanudación mantuvo 2/3; Alba confirmó A, el host anunció una vez y A ganó 2–1. El estado final registró 3 votos y un resultado oficial, sin duplicados.`,
      };
    },
  },
  R02: {
    precondicion: "Cuarto de final en preparación con los cinco jueces listos; Alba se desconecta, se confirma su sustitución por Diego y todavía no entra el suplente.",
    pasos: "Reiniciar la API justo después de confirmar la sustitución; recargar panel, comprobar revocación persistente de Alba, mesa nueva e historial, reconectar roles y entrar como Diego; confirmar planillas limpias e iniciar y cerrar desde cero.",
    esperado: "El proceso nuevo conserva la mesa sustituta y el historial, Alba sigue revocada, Bruno/Cata/Dante/Eva mantienen método y preparación con planillas vacías, Diego entra limpio y el cruce nuevo puede iniciarse y terminar.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      const diego = h.ctx.actors.standby;
      const spectator = h.ctx.actors.spectator;
      await h.createTournament();
      const bid = h.ctx.matches[0].battleId;
      const match = await matchInfo(h, "Cuartos de final", 0);
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: BASE_TABLE, methods: METHODS, start: false });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.waitMonitor(org, /Alba En línea/, "Alba preparada en línea");
      await h.closeActorPage(alba);
      await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === bid && room.stage === "lobby" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" && room.seats.find((s) => s.alias === "Alba")?.ready === true),
        "Alba offline preparada antes de sustituir", { count: 2, timeout: 30000 });
      const incidentsBeforeR02 = h.incidentCount(bid);
      const confirmText = await confirmAndWaitContingency(h, org, {
        alias: "Alba", next: "Diego", reason: "Desconexión prolongada", accept: true,
        expectText: /¿Sustituir a Alba por Diego solo en este cruce\? Se revocará el acceso anterior\./,
      });
      const link = await h.readContingencyLink(org);
      expect(confirmText.includes("Se revocará el acceso anterior") && new URL(link).hash.includes("judge=Diego"), "sustitución confirmada con enlace para Diego");
      const beforeHost = await h.waitState(host, (b) => b.id === bid && b.status === "lobby" &&
        b.mode.table?.seats?.join(",") === "Diego,Bruno,Cata,Dante,Eva", "mesa sustituida antes del reinicio", 12000);
      expect(beforeHost.judges.length === 4 && h.incidentCount(bid) === incidentsBeforeR02 + 1,
        "cuatro jueces presentes, Diego aún fuera y un incidente nuevo de sustitución");
      const oldPid = h.ctx.apiProcess.pid;
      const restartAt = Date.now();
      await h.restartApi("R02-sustitucion-sin-suplente");
      const newPid = h.ctx.apiProcess.pid;
      expect(newPid !== oldPid, `PID nuevo (${oldPid} → ${newPid})`);
      await h.goto(org, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await h.waitHydrated(org.page);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.waitMonitor(org, /Diego · Sin entrar/, "panel muestra a Diego en la mesa persistida");
      const historyPhrase = /Organización · Alba → Diego · Desconexión prolongada · Sustitución previa al inicio\./;
      const histText = await h.waitMonitor(org, historyPhrase, "historial persistido de sustitución previa");
      const orgIncidentsAfterRestart = Number(h.psqlRead(
        `SELECT count(*) FROM live_battles, jsonb_array_elements(coalesce(mode_config->'incidents','[]'::jsonb)) inc WHERE id='${bid}' AND inc->>'message' LIKE 'Organización%';`
      ));
      expect(/\d{1,2}:\d{2}:\d{2}/.test(histText) && orgIncidentsAfterRestart === 1,
        "historial fechado y único de sustitución persistido tras reinicio");
      const hostState = await h.reconnectAfterRestart(host, bid, restartAt, `${h.web}/battle/${bid}`);
      expect(hostState.status === "lobby" && hostState.mode.table.seats.join(",") === "Diego,Bruno,Cata,Dante,Eva" &&
        hostState.judges.length === 4 && !hostState.judges.some((j) => j.alias === "Alba"), "host recupera lobby con mesa sustituta");
      for (const alias of ["Bruno", "Cata", "Dante", "Eva"]) {
        const actor = actorForJudge(h, alias);
        const state = await h.reconnectAfterRestart(actor, bid, restartAt, `${h.web}/battle/${bid}`);
        const sheet = h.ownSheet(state, actor);
        expect(state.status === "lobby" && sheet?.method === METHODS[alias] && sheet.ready === true &&
          Object.keys(sheet.notes || {}).length === 0 && !sheet.vote, `${alias}: método y preparación persisten; planilla limpia`);
      }
      await h.reconnectAfterRestart(spectator, bid, restartAt, `${h.web}/battle/${bid}`);
      await h.reopenActorPage(alba, h.ctx.judgeLinks.Alba);
      await alba.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
      const r02Probe = await h.probeJudgeAccess(alba, match, false);
      if (r02Probe.staleButton) {
        h.defect({
          severity: "P2",
          title: "Tras reiniciar, la tarjeta del cuarto sustituido sigue mostrando el botón del juez revocado",
          frequency: "determinista",
          reproduction: "Sustituir a Alba por Diego, reiniciar la API, abrir el enlace personal de Alba y pulsar «Juzgar como Alba» en el cruce afectado.",
          impact: "Control visual obsoleto; el servidor rechaza la entrada y no altera la mesa.",
          evidence: ["results.jsonl"],
          hypothesis: "La mesa efectiva del cruce no se refleja en la tarjeta del cuadro del torneo.",
          proposal: "Mostrar la mesa efectiva de cada cruce y actualizar la tarjeta después de una sustitución persistida.",
        });
      }
      const otherMatch = await matchInfo(h, "Cuartos de final", 1);
      await h.assertJudgeCardAccess(alba, otherMatch, true);
      await h.joinJudgeViaSubstitutionLink(diego, link, bid, "Diego");
      const diegoState = await h.waitState(diego, (b) => b.id === bid && b.judges.filter((j) => j.alias === "Diego").length === 1, "Diego ocupa una sola plaza", 12000);
      expect(!h.ownSheet(diegoState, diego), "Diego entra con perfil limpio y sin planilla heredada");
      await h.chooseMethodAndReady(diego, "fms", { ready: true });
      if (h.profile === "M") {
        await h.auditMobile(diego, "suplente-movil");
        await h.rotateMobile(diego, "recuperacion-reinicio");
      }
      await h.waitState(host, (b) => b.id === bid && b.status === "lobby" && b.judges.length === 5 &&
        b.mode.table.seats.join(",") === "Diego,Bruno,Cata,Dante,Eva", "sala completa para iniciar desde cero", 15000);
      // Intento real desde el panel del organizador tras el reinicio.
      const orgCard = h.matchCard(org.page, "Cuartos de final", 0).card;
      const orgOpen = orgCard.getByRole("button", { name: `Abrir sala ${bid}`, exact: true });
      await orgOpen.waitFor({ state: "visible" });
      const accessPromise = org.page.waitForResponse((response) => response.url().includes(`/battles/${bid}/access`) &&
        response.request().method() === "POST", { timeout: 10000 });
      await orgOpen.click();
      const accessResponse = await accessPromise;
      const accessStatus = accessResponse.status();
      await org.page.getByText(/No se pudo abrir la sala/).first().waitFor({ state: "visible", timeout: 10000 });
      expect(!org.page.url().includes(`/battle/${bid}`), "el organizador no consigue entrar a la sala desde el panel tras el reinicio");
      await h.shot(org, "30-R02-organizador-no-puede-reabrir.png", { fullPage: true });
      h.defect({
        severity: "P2",
        title: "Tras reiniciar la API, el panel del organizador no puede reabrir una sala de lobby restaurada",
        frequency: "determinista",
        reproduction: "Confirmar la sustitución de Alba por Diego en un cuarto en lobby, reiniciar la API, recargar el panel del organizador y pulsar «Abrir sala» del cruce.",
        impact: `El panel responde «No se pudo abrir la sala» y la petición de acceso termina HTTP ${accessStatus}. El organizador puede recuperar su sesión de sala ya guardada en el perfil volviendo por la URL directa del cruce, pero el botón «Abrir sala» del panel queda inutilizable tras el reinicio.`,
        evidence: ["30-R02-organizador-no-puede-reabrir.png", "summary.json", "results.jsonl"],
        hypothesis: "Hipótesis no confirmada en producto: la sala de lobby restaurada conserva miembros admin y getBattleAdminToken no emite token nuevo para el panel.",
        proposal: "Persistir el token de administrador de la sala o rehabilitar la emisión de un token de sala para el organizador autenticado cuando el admin anterior no esté conectado; cubrir la reapertura tras reinicio en prueba de integración.",
      });
      h.log("organizer", "reapertura-tras-reinicio", `panel no pudo abrir sala tras reinicio; HTTP ${accessStatus}; se probará recuperar la sesión de sala ya guardada en el perfil`);
      // La sesión de administrador de sala que ya tenía el organizador en su perfil puede
      // recuperarse volviendo a la URL propia de la sala (historial/URL conocida), sin abrir el panel.
      await h.reopenActorPage(org, `${h.web}/battle/${bid}`);
      await h.waitState(org, (b) => b.id === bid && b.status === "lobby" && b.judges.length === 5 &&
        b.mode.table.seats.join(",") === "Diego,Bruno,Cata,Dante,Eva", "organizador recupera su sesión de sala por URL directa", 15000);
      h.log("organizer", "recuperacion-sesion-sala", "el acceso por el botón del panel dio 403, pero la sesión de sala ya guardada en el perfil permitió volver por URL directa e iniciar");
      await h.startBattle();
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 2 });
      const newTable = ["Diego", "Bruno", "Cata", "Dante", "Eva"];
      await fillAndVoteTarget(h, { table: newTable, target: "A", host, monitorProgress: false });
      const result = await h.announceFromHost(host, newTable, 1);
      expect(result.judgeVotes.length === 5 && result.winnerId === h.participantIdOf(host.state, "A"), "cruce nuevo completado con A");
      await h.continueToResult(host, newTable);
      await h.waitMatchWinner("Cuartos de final", 0, "A");
      const counts = h.battleCounts(bid);
      expect(counts.savedVotes === 5 && counts.officialResults === 1, "PostgreSQL: cinco votos y un resultado oficial tras el reinicio");
      await h.log(null, "r02-pids", `pid_anterior=${oldPid} pid_nuevo=${newPid}; counts=${JSON.stringify(counts)}`);
      return {
        observado: `La sustitución de Alba por Diego se confirmó con motivo «Desconexión prolongada» y, antes de que Diego entrara, la API se reinició realmente (PID ${oldPid} → ${newPid}). Tras recargar el panel siguieron la mesa Diego/Bruno/Cata/Dante/Eva, cuatro jueces presentes, un incidente de sustitución fechado y el texto de sustitución previa en el historial. Bruno, Cata, Dante y Eva reconectaron con sus métodos y preparación, planillas sin notas ni voto. El enlace nuevo de Diego siguió siendo válido tras el reinicio: entró limpio, sin planilla heredada, eligió FMS y se preparó. Alba conservó el botón obsoleto «Juzgar como Alba» en la tarjeta global del cuarto afectado, pero el intento real fue rechazado tras el reinicio y su plaza siguió revocada; en el otro cuarto conservó acceso visible. El botón «Abrir sala» del panel devolvió HTTP ${accessStatus} y «No se pudo abrir la sala» (D-M04-02, P2); el organizador recuperó su sesión de sala ya guardada volviendo por la URL directa del cruce y pudo iniciar desde cero. A ganó con cinco votos; PostgreSQL dejó ${counts.savedVotes} votos y ${counts.officialResults} resultado oficial.`,
      };
    },
  },
  R03: {
    precondicion: "Semifinal A–D con mesa de tres y voto libre; tras sustituir a Alba por Diego se juega un nuevo intento y se confirman 3/3 votos por A antes del anuncio.",
    pasos: "Intentar nuevo con Diego, confirmar 3/3 sin anunciar, reiniciar API real; reconectar roles, verificar únicamente host con vista previa y público esperando, generar nuevas salidas de emisión desde la interfaz, reanudar, anunciar y cerrar.",
    esperado: "PID nuevo; los tres votos persisten; solo host conectado recibe previsualización, público sigue en espera y tras anunciar existe un único resultado final.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      const bruno = actorForJudge(h, "Bruno");
      const cata = actorForJudge(h, "Cata");
      const diego = actorForJudge(h, "Diego");
      const spectator = h.ctx.actors.spectator;
      const projection = h.ctx.actors.projection;
      const streaming = h.ctx.actors.streaming;
      const { match } = await reachSemifinal(h, { q0Target: "A", q1Target: "D" });
      const bid = match.battleId;
      await h.setOutputTarget(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: SEMI_TABLE, forcedMethod: "free", joinOrder: ["Bruno", "Cata", "Alba"], start: true });
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Semifinal", 0);
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 2 });
      await h.closeActorPage(alba);
      await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === bid && room.stage === "voting" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" && room.seats.filter((s) => s.voted).length === 0),
        "Alba ausente para habilitar nuevo intento", { count: 2, timeout: 30000 });
      await confirmAndWaitContingency(h, org, {
        alias: "Alba", next: "Diego", reason: "Retiro del juez", accept: true,
        expectText: /¿Sustituir a Alba por Diego solo en este cruce\? Se anularán todos los votos y planillas del intento\. La batalla volverá al inicio\./,
      });
      const link = await h.readContingencyLink(org);
      await h.waitState(host, (b) => b.id === bid && b.status === "lobby" && b.mode.table?.seats?.join(",") === "Diego,Bruno,Cata" && b.currentRound === 0,
        "nuevo intento en lobby", 15000);
      await h.openRoom(match);
      await h.joinJudgeViaSubstitutionLink(diego, link, bid, "Diego");
      for (const alias of ["Bruno", "Cata", "Diego"]) await h.markReady(actorForJudge(h, alias));
      await h.waitState(org, (b) => b.id === bid && b.status === "lobby" && b.progress.length === 3 && b.progress.every((p) => p.ready), "tres listos para nuevo intento", 12000);
      await h.startBattle();
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Semifinal", 0);
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 2 });
      await h.voteTable({
        table: ["Bruno", "Cata", "Diego"],
        targets: { Bruno: "A", Cata: "A", Diego: "A" },
        host, org, battleId: bid, monitorProgress: true,
      });
      const preview = await h.waitPreview(host);
      expect(preview.preview === h.participantIdOf(host.state, "A"), "host ve vista previa A con 3/3");
      for (const alias of ["Bruno", "Cata", "Diego"]) {
        const actor = actorForJudge(h, alias);
        expect(actor.state.preview === undefined && !/Veredicto confidencial/.test(await h.actorText(actor)), `${alias}: sin vista previa con 3/3`);
      }
      expect(spectator.state?.preview === undefined && !/Veredicto confidencial/.test(await h.actorText(spectator)), "público sin vista previa");
      await h.waitScreen(projection, /Esperando anuncio/, "proyección esperando anuncio");
      await h.waitScreen(streaming, /Esperando anuncio/, "streaming esperando anuncio");
      expect(/3\s*\/\s*3/.test((await h.screenView(projection)).text) && /3\s*\/\s*3/.test((await h.screenView(streaming)).text), "salidas muestran 3/3 en espera");
      await h.assertOutputsPrivacy("R03 antes del reinicio", { allowWinner: false });
      const before = h.battleCounts(bid);
      expect(before.savedVotes === 3 && before.officialResults === 0 && before.roundPhase === "voting", "antes del reinicio: 3 votos, cero resultados oficiales");
      const oldPid = h.ctx.apiProcess.pid;
      const restartAt = Date.now();
      await h.restartApi("R03-nuevo-intento-3de3");
      const newPid = h.ctx.apiProcess.pid;
      expect(newPid !== oldPid, `PID nuevo (${oldPid} → ${newPid})`);
      await h.waitScreen(projection, /Emisión cerrada/, "enlace de proyección revocado en memoria", 15000);
      await h.waitScreen(streaming, /Emisión cerrada/, "enlace de streaming revocado en memoria", 15000);
      const revoked = h.ctx.screenStatuses.filter((item) => item.at >= restartAt && item.status === 403);
      expect(revoked.length >= 2, "lecturas de salidas anteriores respondieron 403 tras reinicio");
      await h.goto(org, `${h.web}/tournament?id=${h.ctx.tournamentId}`);
      await h.waitHydrated(org.page);
      await h.selectMonitorMatch(org, "Semifinal", 0);
      await h.waitMonitor(org, /En pausa/, "panel muestra semifinal en pausa tras reinicio");
      const hostState = await h.reconnectAfterRestart(host, bid, restartAt, `${h.web}/battle/${bid}`);
      expect(hostState.recovery?.paused === true, "host ve sala recuperada en pausa");
      await h.reconnectAfterRestart(bruno, bid, restartAt, `${h.web}/battle/${bid}`);
      await h.reconnectAfterRestart(cata, bid, restartAt, `${h.web}/battle/${bid}`);
      await h.reconnectAfterRestart(diego, bid, restartAt, `${h.web}/battle/${bid}`);
      await h.reconnectAfterRestart(spectator, bid, restartAt, `${h.web}/battle/${bid}`);
      await h.waitState(host, (b) => b.id === bid && ["Bruno", "Cata", "Diego"].every((alias) => b.members?.some((m) => m.alias === alias && m.connected)),
        "tres jueces conectados antes de reanudar", 18000);
      const persisted = h.battleCounts(bid);
      expect(persisted.savedVotes === 3 && persisted.officialResults === 0, "PostgreSQL conserva 3 votos y cero resultados tras reinicio");
      await h.resumeRecoveredBattle(host);
      const resumed = await h.waitState(host, (b) => b.id === bid && b.roundPhase === "voting" && b.recovery?.paused !== true &&
        b.preview === h.participantIdOf(b, "A"), "reanudado: solo host con vista previa A", 10000);
      expect(resumed.progress.every((p) => p.voted), "tres votos conservados tras reanudar");
      expect(/Veredicto confidencial/.test(await h.actorText(host)), "host conectado sigue viendo vista previa");
      for (const alias of ["Bruno", "Cata", "Diego"]) {
        const actor = actorForJudge(h, alias);
        await h.waitState(actor, (b) => b.id === bid && b.roundPhase === "voting" && b.recovery?.paused !== true, `${alias}: reanudado`, 8000);
        expect(actor.state.preview === undefined && !/Veredicto confidencial/.test(await h.actorText(actor)), `${alias}: no recibe vista previa tras reinicio`);
      }
      expect(spectator.state?.preview === undefined, "espectador sigue sin vista previa");
      // Las salidas viejas fueron revocadas por el reinicio: se generan nuevas desde la interfaz.
      h.ctx.outputErrors.projection = [];
      h.ctx.outputErrors.streaming = [];
      h.ctx.screenPrivacyErrors = [];
      await h.openOutputs(bid, /Semifinal/);
      await h.waitScreen(projection, /Esperando anuncio/, "nueva proyección esperando anuncio");
      await h.waitScreen(streaming, /Esperando anuncio/, "nuevo streaming esperando anuncio");
      await h.assertOutputsPrivacy("R03 después de reanudar", { allowWinner: false });
      expect(await h.refreshTournament().then((t) => !t.phases[1].battles[0].winnerId), "público y cuadro siguen sin ganador antes del anuncio");
      const result = await h.announceFromHost(host, ["Bruno", "Cata", "Diego"], 1);
      expect(result.winnerId === h.participantIdOf(host.state, "A") && result.judgeVotes.length === 3, "A gana 3–0 tras anuncio único");
      const after = h.battleCounts(bid);
      expect(after.savedVotes === 3 && after.officialResults === 1, "después del anuncio: tres votos y un único resultado oficial");
      await h.continueToResult(host, ["Bruno", "Cata", "Diego"]);
      await h.waitMatchWinner("Semifinal", 0, "A");
      await h.log(null, "r03-pids", `pid_anterior=${oldPid} pid_nuevo=${newPid}; revocaciones403=${revoked.length}; counts=${JSON.stringify(after)}`);
      return {
        observado: `Tras sustituir a Alba y jugar el nuevo intento con Diego/Bruno/Cata, los tres confirmaron A (3/3) antes del anuncio. La API se reinició realmente (PID ${oldPid} → ${newPid}): los enlaces de emisión anteriores respondieron 403 y mostraron «Emisión cerrada», y se generaron otros desde la interfaz. Los tres votos sobrevivieron en PostgreSQL; al reanudar, solo el host conectado vio «Veredicto confidencial · A» y la vista previa A, mientras Bruno, Cata, Diego, el espectador y ambas salidas nuevas (esperando anuncio, 3/3) no recibieron ganador ni vista previa. El host anunció una vez: A ganó 3–0, quedó un único resultado oficial y A clasificó a la final sin duplicados.`,
      };
    },
  },
  R04: {
    precondicion: "Cuarto de final en preparación con mesa base preparada; Alba tiene FMS, diseño Compacta y preparación confirmada.",
    pasos: "Cerrar la pestaña de Alba manteniendo su contexto y perfil, dejarla desconectada más de DEFAULT_RECONNECT_WINDOW_MS real, verificar el regreso con su sesión original y completar el cruce.",
    esperado: "Duración real superior a cinco minutos registrada; Alba vuelve con su misma sesión, método, diseño y preparación, y el cruce puede iniciarse y terminar tras la espera.",
    async run(h) {
      const org = h.ctx.actors.organizer;
      const host = h.ctx.actors.host;
      const alba = h.ctx.actors.J1;
      await h.createTournament();
      const bid = h.ctx.matches[0].battleId;
      const match = await matchInfo(h, "Cuartos de final", 0);
      if (h.profile === "M") {
        await h.auditMobile(org, "gestion-configuracion");
        await h.rotateMobile(org, "gestion-configuracion");
      }
      await h.openOutputs(bid);
      await h.openRoom(match);
      await h.prepareLobby({ match, table: BASE_TABLE, methods: METHODS, start: false });
      await h.setJudgeLayout(alba, "Compacta");
      const sheetBefore = h.ownSheet(alba.state, alba);
      expect(sheetBefore.method === "fms" && sheetBefore.layout === "Compacta" && sheetBefore.ready === true && !sheetBefore.vote, "Alba preparada con identidad FMS/Compacta");
      await h.returnToPanel(org);
      await h.selectMonitorMatch(org, "Cuartos de final", 0);
      await h.waitMonitor(org, /Alba En línea/, "Alba en línea antes de la espera");
      const disconnectedAt = Date.now();
      await h.closeActorPage(alba);
      await h.waitMonitor(org, /Alba · Sin conexión/, "panel detecta a Alba sin conexión");
      await h.waitMonitorPolls((entry) => entry.rooms.some((room) => room.id === bid && room.stage === "lobby" &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "offline" && room.seats.find((s) => s.alias === "Alba")?.ready === true),
        "Alba offline preparada en espera real", { count: 2, timeout: 30000 });
      h.log(null, "espera-r04-inicio", `Alba desconectada en preparación; umbral DEFAULT_RECONNECT_WINDOW_MS=300000 ms; inicio=${new Date(disconnectedAt).toISOString()}`);
      let lastProgressLog = disconnectedAt;
      while (Date.now() - disconnectedAt < 301000) {
        const remaining = 301000 - (Date.now() - disconnectedAt);
        await sleep(Math.min(30000, remaining));
        if (Date.now() - lastProgressLog >= 60000) {
          lastProgressLog = Date.now();
          h.log(null, "espera-r04", `transcurridos=${Date.now() - disconnectedAt} ms; Alba sin conexión; API pid=${h.ctx.apiProcess?.pid}`);
        }
      }
      const elapsedBeforeReturn = Date.now() - disconnectedAt;
      expect(elapsedBeforeReturn > 300000, `espera real supera 300000 ms (${elapsedBeforeReturn})`);
      const reconnectAt = Date.now();
      await h.reopenActorPage(alba, `${h.web}/battle/${bid}`);
      await h.waitState(alba, (b) => b.id === bid && b.members?.some((m) => m.alias === "Alba" && m.connected),
        "Alba regresa con su sesión original tras la ventana real", 20000);
      await h.waitState(host, (b) => b.id === bid && b.members?.some((m) => m.alias === "Alba" && m.connected), "host ve regreso de Alba", 12000);
      const sheetAfter = h.ownSheet(alba.state, alba);
      expect(sheetAfter.method === "fms" && sheetAfter.layout === "Compacta" && sheetAfter.ready === true && !sheetAfter.vote,
        "Alba conserva FMS, Compacta y preparación tras >5 minutos");
      expect(alba.state.members.filter((m) => m.alias === "Alba").length === 1 && alba.state.judges.filter((j) => j.alias === "Alba").length === 1,
        "identidad única de Alba tras la espera");
      await h.waitMonitorPolls((entry) => entry.at >= reconnectAt && entry.rooms.some((room) => room.id === bid &&
        room.seats.find((s) => s.alias === "Alba")?.connection === "online"), "panel ve a Alba de regreso", { count: 2, timeout: 20000 });
      const recoverText = await h.waitMonitor(org, /Alba recuperó su plaza/, "registro de regreso tras ventana real");
      expect(/Alba perdió la conexión/.test(recoverText), "registro de pérdida y regreso");
      if (h.profile === "M") {
        await h.auditMobile(alba, "recuperacion-ventana-real");
        await h.rotateMobile(alba, "recuperacion-ventana-real");
        const rotatedSheet = h.ownSheet(alba.state, alba);
        expect(rotatedSheet.method === "fms" && rotatedSheet.layout === "Compacta" && rotatedSheet.ready === true, "rotación tras espera conserva método, diseño y preparación");
      }
      await h.shot(org, "20-R04-regreso-tras-ventana-real.png", { fullPage: true });
      await h.openRoom(match);
      await h.startBattle();
      await h.driveEntriesUi(host, bid, { first: match.pair[0], second: match.pair[1], rounds: 2 });
      await fillAndVoteTarget(h, { table: BASE_TABLE, target: "A", host, monitorProgress: false });
      const result = await h.announceFromHost(host, BASE_TABLE, 1);
      expect(result.judgeVotes.length === 5 && result.winnerId === h.participantIdOf(host.state, "A"), "cruce completado tras la espera con A");
      await h.continueToResult(host, BASE_TABLE);
      await h.waitMatchWinner("Cuartos de final", 0, "A");
      const elapsedMs = Date.now() - disconnectedAt;
      await h.log(null, "espera-r04-fin", `duración_real_desconexión=${elapsedMs} ms; reencuentro=${Date.now() - reconnectAt} ms; DEFAULT_RECONNECT_WINDOW_MS=300000`);
      return {
        observado: `Alba permaneció desconectada en preparación durante ${elapsedMs} ms reales, superando el umbral DEFAULT_RECONNECT_WINDOW_MS de 300000 ms sin reiniciar la API. Su contexto y perfil se conservaron; al reabrir la misma pestaña con su sesión original volvió a la sala como identidad única, con FMS, diseño manual Compacta y preparación confirmadas${h.profile === "M" ? ", también tras rotar el contexto móvil" : ""}. El panel registró pérdida y recuperación. Luego el cruce se jugó y A ganó con cinco votos. La ventana activa de 24 h no se esperó en tiempo real; su contrato de expiración queda cubierto por la prueba automatizada de servidor de battleRecovery.test.ts ejecutada en G04 y no se presenta como espera real de 24 h.`,
      };
    },
  },
};

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("Uso: node scripts/mission04-contingencias.cjs --profile D|M --case C01..C16|R01..R04 --run-id <id> [--web url] [--api url] [--evidence-dir ruta]");
    process.exit(0);
  }
  if (!["D", "M"].includes(args.profile)) throw new Error("Indica --profile D o M");
  if (!/^(C(0[1-9]|1[0-6])|R0[1-4])$/.test(args.caseId || "")) throw new Error("Indica --case C01..C16 o R01..R04");
  if (!args.runId || !/^[a-z0-9][a-z0-9-]{5,60}$/.test(args.runId)) throw new Error("Indica un --run-id único en minúsculas, números y guiones");
  if (args.caseId.startsWith("R") && args.profile !== "M") throw new Error("R01–R04 se ejecutan únicamente en perfil M");
  const spec = CASES[args.caseId];
  if (!spec) throw new Error(`Caso ${args.caseId} aún no implementado en este bloque`);

  const h = new Harness(args);
  const started = Date.now();
  let estado = "FALLA";
  let observado = "";
  let errorMessage = "";
  let result;
  try {
    await h.initialize();
    await h.log(null, "caso-inicio", `${args.caseId} perfil ${args.profile}`);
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
    const resultId = args.caseId.startsWith("R") ? args.caseId : `${args.caseId}-${args.profile}`;
    result = {
      id: resultId,
      caseId: args.caseId,
      sha: h.sha,
      branch: h.branch,
      runId: h.runId,
      profile: args.profile,
      rolesConcurrentes: args.caseId.startsWith("R")
        ? "11 roles/contextos: organizador, host, Alba, Bruno, Cata, Dante, Eva, Diego en espera, espectador, proyección y streaming"
        : "11 roles/contextos: organizador, host, Alba, Bruno, Cata, Dante, Eva, Diego en espera, espectador, proyección y streaming",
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
    console.log(`\n== ${estado} ${resultId} :: ${h.runId} (${duracionMs} ms) ==`);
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

module.exports = { CASES, actorForJudge, confirmAndWaitContingency };
