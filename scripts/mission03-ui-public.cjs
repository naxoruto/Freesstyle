"use strict";

const fs = require("node:fs");
const path = require("node:path");

const MC = ["A", "B", "C", "D", "E", "F", "G", "H"];
const JUDGES = ["Alba", "Bruno", "Cata", "Dante", "Eva"];
const KEYS = ["J1", "J2", "J3", "J4", "J5"];
const METHODS = { Alba: "fms", Bruno: "fms", Cata: "wins", Dante: "sum", Eva: "free" };
const METHOD_LABEL = { fms: "Clásica FMS", wins: "Rondas ganadas", sum: "Puntaje acumulado", free: "Voto libre" };
const BASE_TABLE = JUDGES.slice();
const SEMI_TABLE = ["Alba", "Cata", "Eva"];
const EXPECTED_RULES = {
  rounds: [
    { format: "4×4", entries: 6, opening: "Primer MC" },
    { format: "Temática", prompt: "Ciudad del futuro", entries: 2, opening: "Alternar" },
    { format: "8×8", entries: 1, opening: "Segundo MC" },
  ],
  tie: { format: "4×4", entries: 3, opening: "Sorteo" },
  limit: 1,
  manual: true,
  live: false,
};

function schedule() {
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

module.exports.runUiPublic = async function runUiPublic(d) {
  const {
    ctx, args, WEB, API, ROOT, SHOTS_DIR, EVIDENCE_DIR,
    sleep, waitFor, expect, getTournament, gotoActor, waitHydrated, fillField,
    waitState, recordResult, log, screenshot, checkOverflow, beat,
    openOrganizerRoom, ensureBattleExists, matchCard, joinJudgeViaCard, judgeActor,
    assignMemberRole, chooseMethodAndCheckPreferences, markReady, ownSheet, juryPanel,
    fillNotesForMc, voteAndAnnounce, assertPostMatch, participantIdOf, aliasOf,
    layoutPressed, assertNoPrivacyViolations, psql, validateId, setCurrentCase, extraRun,
  } = d;
  const org = ctx.actors.organizer;
  const host = ctx.actors.host;
  const pub = ctx.actors.public;
  let tournament = null;
  let adminToken = null;
  let judgeLinks = {};
  let currentDef = null;
  const screenReads = [];
  const screenReadErrors = [];
  const outputErrors = { projection: [], streaming: [] };
  let screen = null;
  const screenBase = ["title", "sponsor", "names", "phase", "replica", "scene"];
  const screenAllowed = {
    break: new Set(["title", "sponsor", "scene"]),
    bracket: new Set(["title", "sponsor", "scene", "bracket"]),
    champion: new Set(["title", "sponsor", "scene", "winner"]),
    intro: new Set(screenBase),
    result: new Set([...screenBase, "winner", "scores"]),
    voting: new Set([...screenBase, "votes", "total"]),
    waiting: new Set([...screenBase, "votes", "total"]),
    turn: new Set([...screenBase, "round", "rounds", "format", "prompt", "active", "entries", "entry", "seconds"]),
    countdown: new Set([...screenBase, "round", "rounds", "format", "prompt", "active", "entries", "entry", "seconds"]),
    pause: new Set([...screenBase, "round", "rounds", "format", "prompt", "active", "entries", "entry", "seconds"]),
    round_result: new Set([...screenBase, "round", "rounds", "format", "prompt", "active", "entries", "entry", "seconds"]),
  };

  const rulesFor = (manual = true, live = false) => ({ ...EXPECTED_RULES, manual, live });
  const sameJson = (a, b) => {
    const sort = (value) => {
      if (Array.isArray(value)) return value.map(sort);
      if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sort(value[key])]));
      return value;
    };
    return JSON.stringify(sort(a)) === JSON.stringify(sort(b));
  };
  const phaseText = (value) => (value == null ? "" : String(value).replace(/\s+/g, " "));
  const roundBox = (page, name) => page.locator("fieldset").filter({
    has: page.locator("legend", { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} ·`) }),
  }).first();
  async function shotPage(page, name) {
    const file = path.join(SHOTS_DIR, name);
    await page.screenshot({ path: file, fullPage: false });
    log({ event: "captura", summary: `pantalla pública: ${path.relative(ROOT, file).replace(/\\/g, "/")}` });
    return file;
  }
  async function screenView(kind, page = screen[kind].page) {
    return page.evaluate((which) => {
      const q = (s) => document.querySelector(s);
      const txt = (s) => q(s)?.textContent?.trim() || "";
      const box = q("#screen");
      const text = box?.innerText || "";
      let active = "";
      let names = [];
      if (which === "projection") {
        active = txt("#screen .center .giant");
        names = [txt("#screen .alias.a"), txt("#screen .alias.b")].filter(Boolean);
      } else {
        for (const side of [...document.querySelectorAll("#screen .lower > div")]) {
          if ((side.textContent || "").includes("● Al micro")) active = side.querySelector(".display")?.textContent?.trim() || "";
        }
        const sides = [...document.querySelectorAll("#screen .lower > div")];
        names = sides.length >= 3 ? [sides[0].querySelector(".display")?.textContent?.trim() || "", sides[2].querySelector(".display")?.textContent?.trim() || ""] : [];
      }
      return {
        text, textLower: text.toLocaleLowerCase("es"), active, names,
        overlay: document.body.classList.contains("overlay"),
        bodyBg: getComputedStyle(document.body).backgroundColor,
        screenBg: box ? getComputedStyle(box).backgroundColor : "",
        interactive: document.querySelectorAll("button,a,input,select,textarea").length,
        fullscreen: !!document.fullscreenElement,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      };
    }, kind);
  }
  async function waitScreen(kind, pattern, label, timeout = 16000) {
    const insensitive = new RegExp(pattern.source, pattern.flags.includes("i") ? pattern.flags : pattern.flags + "i");
    return waitFor(async () => {
      const view = await screenView(kind);
      return insensitive.test(view.text) ? view : null;
    }, `${kind}: ${label}`, timeout);
  }
  const has = (view, text) => view.textLower.includes(text.toLocaleLowerCase("es"));
  async function waitScreenNames(expected, label, timeout = 16000) {
    await waitFor(async () => {
      for (const kind of ["projection", "streaming"]) {
        const v = await screenView(kind);
        if (v.names.length !== expected.length || v.names.some((name, i) => name !== expected[i])) return false;
      }
      return true;
    }, `pantallas: ${label} (${expected.join(" vs ")})`, timeout);
  }
  function attachScreenResponses(kind, page) {
    page.on("response", async (response) => {
      try {
        const url = new URL(response.url());
        if (!url.pathname.startsWith("/api/screen/")) return;
        let body;
        try { body = response.request().postDataJSON(); } catch { return; }
        if (body?.action !== "read" || !response.ok()) return;
        const data = await response.json();
        const keys = Object.keys(data).sort();
        const allowed = screenAllowed[data.scene];
        if (!allowed || !keys.every((key) => allowed.has(key))) {
          screenReadErrors.push({ kind, scene: data.scene || "(sin escena)", keys, reason: "claves fuera de la lista permitida" });
        }
        const raw = JSON.stringify(data);
        if (/"(notes|sheets|judgeId|votedForId|method|layout|adminToken|pass|session|preview|judgeVotes|recipient|ballot)"/.test(raw)) {
          screenReadErrors.push({ kind, scene: data.scene || "(sin escena)", keys, reason: "campo privado detectado" });
        }
        screenReads.push({
          kind, scene: data.scene || "(sin escena)", keys, at: Date.now(),
          votes: data.votes, total: data.total, winner: !!data.winner, names: data.names,
        });
      } catch { /* una respuesta interrumpida no se usa como evidencia */ }
    });
    page.on("pageerror", (error) => outputErrors[kind].push(String(error.message).slice(0, 180)));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      // Chrome solicita /favicon.ico en la página estática /emision.html (sin <link rel=icon>).
      // El texto del mensaje no incluye la URL; se comprueba también la ubicación para ignorar
      // solo ese 404 benigno, como ya pretendía el filtro original.
      const sourceUrl = message.location()?.url || "";
      if (/favicon|ERR_INTERNET_DISCONNECTED/.test(message.text()) || /favicon/i.test(sourceUrl)) return;
      outputErrors[kind].push(String(message.text()).slice(0, 180));
    });
  }
  function assertScreenReads(stage) {
    expect(screenReadErrors.length === 0, `${stage}: lecturas públicas fuera del contrato: ${screenReadErrors.slice(0, 2).map((e) => `${e.kind}/${e.scene}:${e.reason}:${e.keys.join(",")}`).join(" | ")}`);
    expect(outputErrors.projection.length === 0 && outputErrors.streaming.length === 0,
      `${stage}: errores de las salidas: ${JSON.stringify(outputErrors).slice(0, 500)}`);
  }
  async function ensureConsole(tid = ctx.tournamentId, heading = "Cuartos de final") {
    const url = org.page.url();
    if (!url.includes(`/tournament?id=${tid}`) || !(await org.page.locator("details").filter({ has: org.page.locator("summary", { hasText: "Pantalla pública · Proyección y streaming" }) }).count())) {
      await gotoActor(org, `${WEB}/tournament?id=${tid}`);
    }
    if (heading === "Campeón del torneo") await org.page.getByText(heading, { exact: true }).first().waitFor({ timeout: 20000 });
    else await org.page.getByRole("heading", { name: heading, exact: true }).first().waitFor({ timeout: 20000 });
    const details = org.page.locator("details").filter({ has: org.page.locator("summary", { hasText: "Pantalla pública · Proyección y streaming" }) }).first();
    await details.waitFor({ state: "visible", timeout: 16000 });
    if (!(await details.evaluate((el) => el.open))) await details.locator("summary").click();
    const open = details.getByRole("button", { name: "Abrir consola", exact: true });
    if ((await open.count()) && await open.first().isVisible()) await open.first().click();
    await details.getByRole("button", { name: "Proyección", exact: true }).waitFor({ state: "visible" });
    await details.getByRole("button", { name: "Proyección", exact: true }).waitFor({ state: "visible" });
    return details;
  }
  async function openPublicOutputs() {
    setCurrentCase("P01–P04");
    let details = await ensureConsole();
    const iframe = details.locator('iframe[title="Previsualización de pantalla pública"]');
    await iframe.waitFor({ state: "visible" });
    expect((await iframe.getAttribute("src") || "").startsWith("/emision.html#"), "la vista previa usa la ruta real /emision.html");
    // P01: abrir la salida limpia desde el enlace real, sin consola dentro.
    await details.getByRole("button", { name: "Proyección", exact: true }).click();
    const link = details.getByRole("link", { name: /Abrir salida limpia/ });
    const venueHref = await link.getAttribute("href");
    expect((await link.getAttribute("target")) === "_blank", "el enlace de salida limpia abre ventana separada");
    const popupPromise = org.page.waitForEvent("popup");
    await link.click();
    const popup = await popupPromise;
    await popup.waitForLoadState("domcontentloaded");
    await popup.locator("#screen").waitFor({ state: "visible" });
    const popupView = await popup.evaluate(() => ({
      interactive: document.querySelectorAll("button,a,input,select,textarea,nav").length,
      hasAdmin: /admin|organizador|consola|token|sesión/i.test(document.body.innerText),
      text: document.querySelector("#screen")?.innerText || "",
    }));
    expect(popupView.interactive === 0, "salida limpia sin menús, botones ni controles");
    expect(!popupView.hasAdmin, "salida limpia sin credenciales ni panel administrativo");
    expect(popupView.text.length > 0, "salida limpia muestra escena");
    await popup.close();
    log({ event: "P01", summary: `vista previa iframe visible y salida limpia en ventana separada; controles interactivos=${popupView.interactive}; sin panel administrativo` });
    recordResult("P01", "PASA", "Desde el panel se abrió «Pantalla pública»: vista previa con /emision.html, enlace de salida limpia en ventana separada y sin menú, botones, credenciales ni panel administrativo en la salida.");

    // P02: dos contextos limpios e independientes, cada uno con su modo de URL.
    await details.getByRole("button", { name: "Streaming", exact: true }).click();
    const streamHref = await details.getByRole("link", { name: /Abrir salida limpia/ }).getAttribute("href");
    await details.getByRole("button", { name: "Proyección", exact: true }).click();
    const pctx = await ctx.browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const sctx = await ctx.browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const projection = { context: pctx, page: await pctx.newPage() };
    const streaming = { context: sctx, page: await sctx.newPage() };
    screen = { projection, streaming, venueHref, streamHref };
    ctx.screen = screen;
    ctx.screenReads = screenReads;
    ctx.screenReadErrors = screenReadErrors;
    ctx.screenOutputErrors = outputErrors;
    projection.page.setDefaultTimeout(15000);
    streaming.page.setDefaultTimeout(15000);
    attachScreenResponses("projection", projection.page);
    attachScreenResponses("streaming", streaming.page);
    await projection.page.goto(new URL(venueHref, WEB).href, { waitUntil: "domcontentloaded" });
    await streaming.page.goto(new URL(streamHref, WEB).href, { waitUntil: "domcontentloaded" });
    await waitScreen("projection", /Cuartos de final/, "torneo y fase en proyección");
    await waitScreen("streaming", /Cuartos de final/, "torneo y fase en streaming");
    let pv = await screenView("projection");
    let sv = await screenView("streaming");
    expect(!pv.overlay && sv.overlay, "cada salida conserva su modo (proyección opaca, streaming overlay)");
    expect(pv.interactive === 0 && sv.interactive === 0, "salidas sin controles interactivos");
    // Cambiar la vista en consola no cambia el modo de las ventanas ya abiertas.
    await details.getByRole("button", { name: "Streaming", exact: true }).click();
    await details.getByRole("button", { name: "Proyección", exact: true }).click();
    pv = await screenView("projection");
    sv = await screenView("streaming");
    expect(!pv.overlay && sv.overlay, "los dos modos son independientes al cambiar de vista en consola");
    expect(screen.venueHref.includes("mode=venue") && screen.streamHref.includes("mode=stream"), "enlaces con modos distintos");
    log({ event: "P02", summary: "salidas de proyección y streaming abiertas simultáneamente en contextos sin sesión; conservan overlay/no overlay al alternar la consola" });
    recordResult("P02", "PASA", "Se abrieron simultáneamente enlaces independientes de proyección y streaming, sin sesión administrativa; cada contexto conservó su modo (proyección opaca y streaming con overlay) aunque la consola alternara la vista.");

    // P03: identidad, fase, MC, patrocinador como texto, tildes y espacios.
    const sponsor = "Patrocinio Ñandú & Compañía";
    await details.getByRole("textbox", { name: "Patrocinador", exact: true }).fill(sponsor);
    await details.getByRole("button", { name: "Aplicar rótulo", exact: true }).click();
    // La pausa ocupa toda la pantalla (sin overlay): es una escena donde el patrocinador
    // debe aparecer tanto en la salida opaca como en la de streaming.
    await details.getByRole("button", { name: "Pausa técnica", exact: true }).click();
    await waitScreen("projection", /Pausa técnica/, "patrocinador en pausa de proyección");
    await waitScreen("streaming", /Pausa técnica/, "patrocinador en pausa de streaming");
    const sponsorP = await screenView("projection");
    const sponsorS = await screenView("streaming");
    expect(has(sponsorP, sponsor) && has(sponsorS, sponsor), "patrocinador literal visible en ambas salidas");
    expect(has(sponsorP, "&amp;") === false && has(sponsorS, "&amp;") === false, "patrocinador escapado sin HTML visible");
    await shotPage(projection.page, "p03-proyeccion-patrocinador.png");
    await shotPage(streaming.page, "p03-streaming-patrocinador.png");
    const introSince = Date.now();
    await details.getByRole("button", { name: "Presentación", exact: true }).click();
    await waitFor(() => ["projection", "streaming"].every((kind) => screenReads.some((r) => r.kind === kind && r.at >= introSince && r.scene === "intro")),
      "escena intro recibida por ambas salidas");
    await waitScreen("projection", /VS/, "presentación en proyección");
    await waitScreenNames(["A", "B"], "presentación con MC A y B");
    const p03p = await screenView("projection");
    const p03s = await screenView("streaming");
    expect(has(p03p, ctx.tournamentName) && has(p03p, "Cuartos de final"), "proyección muestra torneo y fase");
    expect(has(p03s, ctx.tournamentName), "streaming muestra torneo");
    expect(has(p03p, "VS") && has(p03s, "A") && has(p03s, "B"), "ambas salidas muestran los dos MC");
    await shotPage(projection.page, "p03-proyeccion-presentacion.png");
    await shotPage(streaming.page, "p03-streaming-presentacion.png");
    log({ event: "P03", summary: "identidad, Cuartos de final y MC A/B visibles en ambas salidas; patrocinador con tilde, ñ, espacios y & mostrado como texto" });
    recordResult("P03", "PASA", "La proyección y el streaming mostraron identidad del torneo, fase y ambos MC; el patrocinador «Patrocinio Ñandú & Compañía» se mostró como texto (con acento, eñe, espacios y ampersand) y no como HTML interpretado.");

    // P04: sala seleccionada explícita frente al resto de salas simultáneas.
    const c2 = tournament.phases[0].battles[1].battleId;
    const selector = details.getByRole("combobox", { name: "Cruce en emisión", exact: true });
    await selector.selectOption(c2);
    await waitScreenNames(["C", "D"], "selección explícita de C vs D");
    let bothScoped = await Promise.all([screenView("projection"), screenView("streaming")]);
    expect(bothScoped.every((v) => has(v, "C vs D") || (has(v, "C") && has(v, "D"))), "C y D visibles en ambas salidas");
    expect(bothScoped.every((v) => !has(v, "A vs B")), "sala distinta no contamina C–D");
    await selector.selectOption("");
    await waitScreenNames(["A", "B"], "volver a seguir torneo");
    log({ event: "P04", summary: "selector de cruce mostró C–D en ambas salidas sin A–B; «Seguir torneo» volvió a elegir la sala automática A–B" });
    recordResult("P04", "PASA", "En simultaneidad, seleccionar C–D y luego «Seguir torneo» cambió ambas salidas de forma consistente: la sala seleccionada mostró C–D sin contaminarse de A–B y el modo automático volvió a la primera sala disponible.");
    return details;
  }

  async function checkScreenResponsiveP12() {
    setCurrentCase("P12");
    const sizes = [];
    for (const [w, h] of [[1280, 720], [1920, 1080]]) {
      await screen.projection.page.setViewportSize({ width: w, height: h });
      const v = await screenView("projection");
      const rect = await screen.projection.page.locator("#screen").boundingBox();
      expect(rect && rect.x >= -1 && rect.y >= -1 && rect.x + rect.width <= w + 1 && rect.y + rect.height <= h + 1, `proyección ${w}×${h} sin recorte`);
      expect(v.scrollWidth <= w + 1, `proyección ${w}×${h} sin desbordamiento horizontal`);
      await shotPage(screen.projection.page, `p12-proyeccion-${w}x${h}.png`);
      sizes.push(`proyección ${w}×${h}`);
    }
    await screen.projection.page.setViewportSize({ width: 1280, height: 720 });
    const oldOrg = org.page.viewportSize();
    for (const [w, h] of [[390, 844], [1366, 768]]) {
      await org.page.setViewportSize({ width: w, height: h });
      await sleep(250);
      const info = await org.page.evaluate(() => {
        const details = [...document.querySelectorAll("details")].find((d) => d.innerText.includes("Pantalla pública · Proyección y streaming"));
        if (!details) return null;
        if (!details.open) details.open = true;
        const controls = [...details.querySelectorAll("button,a,input,select,summary")].filter((el) => {
          const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
        }).map((el) => ({ text: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 36), r: el.getBoundingClientRect().toJSON() }));
        return { scroll: document.documentElement.scrollWidth, width: innerWidth, controls };
      });
      expect(info, `consola visible en ${w}×${h}`);
      expect(info.scroll <= info.width + 1, `consola ${w}×${h}: sin desbordamiento horizontal`);
      for (const c of info.controls) expect(c.r.left >= -2 && c.r.right <= w + 2, `consola ${w}×${h}: control dentro del ancho (${c.text})`);
      await shotPage(org.page, `p12-consola-${w}x${h}.png`);
      sizes.push(`consola ${w}×${h}`);
    }
    await org.page.setViewportSize(oldOrg || { width: 1440, height: 900 });
    // Doble clic a pantalla completa en la proyección (contexto compatible).
    let fullscreen = false;
    try {
      await screen.projection.page.dblclick("#screen");
      fullscreen = await waitFor(() => screen.projection.page.evaluate(() => !!document.fullscreenElement).then((v) => v || null), "pantalla completa por doble clic", 2500).then(() => true).catch(() => false);
      if (fullscreen) await screen.projection.page.dblclick("#screen");
    } catch {}
    ctx.p12 = { sizes, fullscreen, transparent: false };
    log({ event: "P12-viewports", summary: `viewports revisados: ${sizes.join(", ")}; fullscreen por doble clic=${fullscreen}` });
  }

  async function assertC1TurnOnScreens(info) {
    const wanted = { round: info.round, active: info.active, entry: info.entry, perMc: info.perMc };
    const expectedRight = info.round === 1 ? "4×4" : info.round === 2 ? "Ciudad del futuro" : "8×8";
    for (const kind of ["projection", "streaming"]) {
      await waitFor(async () => {
        const v = await screenView(kind);
        return v.active === wanted.active &&
          new RegExp(`Entrada\\s+${wanted.entry}\\s*/\\s*${wanted.perMc}`, "i").test(v.text) &&
          has(v, `Ronda ${wanted.round} / 3`) &&
          has(v, expectedRight);
      }, `${kind}: P05 R${info.round} entrada ${info.entry}/${info.perMc} de ${info.active}`, 14000);
    }
  }
  async function waitWaitingAnnouncement(def, total, replica) {
    if (!screen) return;
    const since = Date.now();
    await waitScreen("projection", /Esperando anuncio/, "espera de anuncio en proyección");
    await waitScreen("streaming", /Esperando anuncio/, "espera de anuncio en streaming");
    const voteText = new RegExp(`${total} \\/ ${total} votos`);
    await waitScreen("projection", voteText, `${total}/${total} en proyección`);
    await waitScreen("streaming", voteText, `${total}/${total} en streaming`);
    await waitFor(() => screenReads.filter((r) => r.at >= since && r.scene === "waiting" && r.votes === total && r.total === total).length >= 2,
      `dos actualizaciones públicas de espera ${total}/${total}`, 9000);
    const recent = screenReads.filter((r) => r.at >= since && r.scene === "waiting" && r.votes === total && r.total === total);
    expect(recent.every((r) => !r.winner && !r.keys.includes("winner")), "sin ganador anticipado en lecturas de espera");
    // Recargar una de las salidas en el estado intermedio: debe permanecer en espera.
    await screen.streaming.page.reload({ waitUntil: "domcontentloaded" });
    await waitScreen("streaming", /Esperando anuncio/, "recarga en espera: proyección de anuncio");
    await waitScreen("streaming", voteText, "recarga conserva progreso");
    const afterReload = screenReads.filter((r) => r.at >= since && r.kind === "streaming" && r.scene === "waiting");
    expect(afterReload.length >= 2 && afterReload.every((r) => !r.winner), "recarga conserva la espera sin ganador");
    await assertScreenReads(`espera ${def.caseId}`);
    log({ event: "P07", summary: `${def.caseId}${replica ? " réplica" : ""}: pantallas en ${total}/${total}, dos lecturas waiting y recarga de streaming sin ganador` });
  }
  function recordProgress(def, confirmed, total, replica) {
    if (!replica && (def.caseId === "C1" || def.caseId === "S1")) {
      ctx.screenProgress ||= {};
      ctx.screenProgress[def.caseId] ||= [];
      const text = `${confirmed}/${total}`;
      if (!ctx.screenProgress[def.caseId].includes(text)) ctx.screenProgress[def.caseId].push(text);
    }
  }
  async function onVoteProgress(def, confirmed, total, replica) {
    if (!screen) return;
    for (const kind of ["projection", "streaming"]) {
      await waitScreen(kind, new RegExp(`${confirmed} \\/ ${total} votos`), `${def.caseId} progreso ${confirmed}/${total}`);
    }
    recordProgress(def, confirmed, total, replica);
    if (confirmed === total) {
      await waitWaitingAnnouncement(def, total, replica);
      if (!replica && def.caseId === "C1") {
        // P11 antes del anuncio: cuadro sin ganador oficial todavía.
        const details = await ensureConsole();
        await details.getByRole("button", { name: "Cuadro", exact: true }).click();
        await waitScreen("projection", /Cuadro 1 \//, "cuadro previo al anuncio en proyección");
        await waitScreen("streaming", /Cuadro 1 \//, "cuadro previo al anuncio en streaming");
        expect((await screen.projection.page.locator("#screen .pair .lime").count()) === 0, "cuadro previo al anuncio sin ganador oficial");
        await shotPage(screen.projection.page, "p11-cuadro-antes-anuncio.png");
      }
    } else if (!replica && (def.caseId === "C1" || def.caseId === "S1")) {
      // El estado intermedio se registra tras confirmar cada voto, no antes.
      log({ event: "P07-progreso", summary: `${def.caseId}: ${confirmed}/${total} visible en ambas salidas` });
    }
  }

  function c1TurnHooks() {
    const state = { paused: false, offline: false, verified: false };
    return {
      beforeTurn: async (s, info) => {
        await assertC1TurnOnScreens(info);
        if (!state.verified) {
          state.verified = true;
          await shotPage(screen.projection.page, "p05-proyeccion-turno.png");
          await shotPage(screen.streaming.page, "p05-streaming-turno.png");
          await checkStreamingTransparencyP12();
          log({ event: "P05", summary: `C1 turno inicial ${info.active}: quien está al micro, ronda/formato, entrada 1/6 y total 6 visibles y sincronizados en ambas salidas` });
        }
        // P09: pausa técnica visual sola, sin tocar la sala.
        if (info.round === 1 && info.entry === 1 && info.turnIndex === 1) {
          const details = await ensureConsole();
          const token = s.phaseToken;
          const before = JSON.stringify({ status: s.status, roundPhase: s.roundPhase, currentTurn: s.currentTurn, round: s.currentRound });
          await details.getByRole("button", { name: "Pausa técnica", exact: true }).click();
          await waitScreen("projection", /Pausa técnica/, "pausa técnica en proyección");
          await waitScreen("streaming", /Pausa técnica/, "pausa técnica en streaming");
          expect(host.state?.phaseToken === token && JSON.stringify({ status: host.state.status, roundPhase: host.state.roundPhase, currentTurn: host.state.currentTurn, round: host.state.currentRound }) === before,
            "la pausa técnica sólo cambia la imagen, no el estado de la sala");
          await shotPage(screen.projection.page, "p09-pausa-tecnica.png");
          state.paused = true;
          log({ event: "P09", summary: "pausa técnica visible en ambas salidas; estado/token de la sala intactos" });
        }
        // P10: cortar sólo la red de proyección; la consola y streaming siguen.
        if (info.round === 1 && info.entry === 2 && info.turnIndex === 2) {
          state.offline = true;
          state.offlineSince = Date.now();
          await screen.projection.context.setOffline(true);
          await waitScreen("projection", /Reconectando/, "proyección avisa Reconectando", 12000);
          expect(has(await screenView("streaming"), info.active), "streaming sigue activo mientras proyección está sin red");
          state.offlineBeforeNav = await screen.projection.page.evaluate(() => performance.getEntriesByType("navigation").length);
          log({ event: "P10", summary: "sólo proyección sin red: aviso Reconectando; consola y streaming activos" });
        }
      },
      afterComplete: async (s, info) => {
        if (state.paused) {
          state.paused = false;
          const next = await waitHostTurn(1, info.first || "A");
          const details = await ensureConsole();
          await details.getByRole("button", { name: "En directo", exact: true }).click();
          await assertC1TurnOnScreens({ round: 1, active: defAlias(next, info.first), entry: 2, perMc: 6 });
          log({ event: "P09", summary: `vuelta a directo sincronizada con la sala en ${info.first}, entrada 2/6` });
        }
        if (state.offline) {
          state.offline = false;
          const next = await waitHostTurn(1, info.second || "B");
          await screen.projection.context.setOffline(false);
          await assertC1TurnOnScreens({ round: 1, active: info.second, entry: 2, perMc: 6 });
          expect(has(await screenView("streaming"), "Entrada 2 / 6"), "streaming también avanzó durante el corte");
          const navCount = await screen.projection.page.evaluate(() => performance.getEntriesByType("navigation").length);
          expect(navCount === state.offlineBeforeNav, "proyección recuperó sin recargar manualmente");
          log({ event: "P10", summary: `proyección reconectó sin recarga y mostró turno vigente ${info.second} entrada 2/6 tras ${Date.now() - state.offlineSince}ms` });
        }
      },
    };
    function defAlias(_next, alias) { return alias; }
  }
  async function setupInitialVoteProgress(def) {
    if (!screen || !["C1", "S1"].includes(def.caseId)) return;
    for (const kind of ["projection", "streaming"]) {
      await waitScreen(kind, new RegExp(`0 \\/ ${def.table.length} votos`), `${def.caseId}: progreso 0/${def.table.length}`);
    }
    recordProgress(def, 0, def.table.length, false);
  }
  async function checkStreamingTransparencyP12() {
    if (!screen) return;
    const v = await screenView("streaming");
    expect(v.overlay, "streaming está en modo overlay durante la batalla");
    const alphaZero = (color) => color === "transparent" || /^rgba\(0,\s*0,\s*0,\s*0\)$/.test(color) || /(?:rgba\([^)]*,\s*0\))$/.test(color);
    expect(alphaZero(v.bodyBg) && alphaZero(v.screenBg), `streaming con fondo transparente real (body=${v.bodyBg}, screen=${v.screenBg})`);
    const center = await screen.streaming.page.evaluate(() => {
      const box = document.querySelector("#screen");
      const r = box.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        centerChildren: document.querySelectorAll("#screen .center").length,
        centerHit: hit ? (hit.id || hit.tagName) : null,
        top: !!document.querySelector("#screen .top"),
        lower: !!document.querySelector("#screen .lower"),
      };
    });
    expect(center.centerChildren === 0 && center.top && center.lower, "streaming overlay sólo con bandas superiores/inferiores");
    expect(center.centerHit === "screen" || center.centerHit === "BODY", `zona central libre durante el turno (elemento en centro: ${center.centerHit})`);
    await screen.streaming.page.screenshot({ path: path.join(SHOTS_DIR, "p12-streaming-transparente.png"), omitBackground: true });
    if (ctx.p12) ctx.p12.transparent = true;
    log({ event: "P12-transparencia", summary: `streaming: body=${v.bodyBg}, screen=${v.screenBg}, .center=${center.centerChildren}, centro=${center.centerHit}; PNG omitBackground guardado` });
  }
  async function setAutoTrackingBeforeFinal() {
    if (!screen) return;
    const details = await ensureConsole();
    await details.getByRole("button", { name: "En directo", exact: true }).click();
    await details.getByRole("combobox", { name: "Cruce en emisión", exact: true }).selectOption("");
    await waitScreenNames(["A", "H"], "seguimiento automático de la final");
    for (const kind of ["projection", "streaming"]) await waitScreen(kind, /Final/, `${kind}: fase Final en seguimiento automático`);
    log({ event: "P11-auto", summary: "consola en En directo + Automático · Seguir torneo; ambas salidas muestran la final A–H antes de jugarla" });
  }

  async function openNewTournamentForm() {
    await gotoActor(org, `${WEB}/tournament`);
    await waitHydrated(org.page);
    await org.page.getByRole("heading", { name: "Torneos", exact: true }).waitFor({ timeout: 20000 });
  }
  async function setFormText(label, value, exact = true) {
    await fillField(org.page.getByLabel(label, { exact }), value);
  }
  async function formTemplate(title) {
    await org.page.getByRole("button", { name: new RegExp(`^${title}\\b`) }).first().click();
    const rounds = { "Rápido": 1, "Plaza": 2, "Competitivo": 3, "Gran evento": 3 }[title];
    await waitFor(async () => (await org.page.locator("fieldset").filter({ has: org.page.locator("legend", { hasText: /^Ronda \d+ ·/ }) }).count()) === rounds,
      `plantilla ${title}: ${rounds} rondas visibles`);
  }
  async function create16EventForU14() {
    const page = org.page;
    const longNames = ["Ñandú del Sur", "Bárbara Luna", "Ciro Eléctrico", "Dani Flow", "Eva & Sol", "Franco Norte", "Gala Azul", "Hugo Doble", "Irene Son", "Jota Ka", "Kira Flow", "Luis MC", "Mora Sur", "Nico Crema", "Omar Paz", "Pía Ñ"];
    await formTemplate("Gran evento");
    await page.getByRole("button", { name: /Con repesca/ }).first().click();
    await fillField(page.getByLabel("Nombre del torneo"), `Misión 03 Gran evento UI ${ctx.runId}`.slice(0, 100));
    await fillField(page.getByLabel("Lista de participantes"), longNames.join("\n"));
    await fillField(page.getByLabel("Mesa de jueces", { exact: true }), "Alba\nCata\nEva");
    const random = page.getByLabel(/Emparejamientos aleatorios/);
    if (await random.isChecked()) await random.click();
    const before = await page.evaluate(() => window.__m03TournamentPosts || 0);
    await page.getByRole("button", { name: "Crear torneo", exact: true }).click();
    await page.waitForURL((url) => url.pathname === "/tournament" && !!url.searchParams.get("id"), { timeout: 20000 });
    await waitHydrated(page);
    const id = new URL(page.url()).searchParams.get("id");
    await readAdminToken(id);
    let t = await getTournament(id);
    expect(t.capacity === 16 && t.type === "double_elimination" && t.participants.length === 16 && t.judgeTable?.seats?.length === 3, "Gran evento: 16, doble eliminación y mesa de 3");
    expect(t.judgeTable?.rules?.rounds?.length === 3 && !!t.judgeTable?.phaseRules?.["Octavos de final"] && t.judgeTable?.phaseRules?.Final?.method === "fms",
      "Gran evento: base de 3 rondas, Octavos y Final FMS por fase");
    extraRun(id, { label: "U14-gran-evento-16" });
    await page.getByRole("button", { name: "Confirmar titulares", exact: true }).click();
    await waitFor(async () => (await getTournament(id)).registrationClosed === true, "Gran evento: inscripción cerrada");
    await page.getByRole("button", { name: "Sortear", exact: true }).click();
    await waitFor(async () => {
      const fresh = await getTournament(id);
      return fresh.drawOrder?.length === 16;
    }, "Gran evento: sorteo de 16");
    await page.getByRole("button", { name: "Iniciar torneo", exact: true }).click();
    await page.getByRole("heading", { name: "Octavos de final", exact: true }).first().waitFor({ timeout: 30000 });
    t = await getTournament(id);
    expect(t.status === "in_progress" && t.phases[0].battles.length === 8 && t.losersPhases?.length >= 2, "Gran evento: 8 octavos y repesca creados");
    const details = await ensureConsole(id, "Octavos de final");
    const link = await details.getByRole("link", { name: /Abrir salida limpia/ }).getAttribute("href");
    const extraCtx = await ctx.browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const extraPage = await extraCtx.newPage();
    extraPage.setDefaultTimeout(15000);
    await extraPage.goto(new URL(link, WEB).href, { waitUntil: "domcontentloaded" });
    await waitFor(async () => (await extraPage.locator("#screen").innerText().catch(() => "")).length > 0, "pantalla del evento 16 carga escena", 12000);
    await details.getByRole("button", { name: "Cuadro", exact: true }).click();
    let firstText = "";
    try {
      await waitFor(async () => {
        firstText = await extraPage.locator("#screen").innerText().catch(() => "");
        return /Cuadro 1 \//i.test(firstText);
      }, "cuadro 16: página 1", 12000);
    } catch (error) {
      const diagText = await extraPage.locator("#screen").innerText().catch(() => "");
      log({ event: "debug-16-cuadro", summary: `texto visible: ${JSON.stringify(diagText.slice(0, 400))}` });
      await shotPage(extraPage, "debug-16-cuadro.png").catch(() => {});
      throw error;
    }
    const pagesMatch = firstText.match(/Cuadro 1 \/ (\d+)/i);
    expect(pagesMatch && Number(pagesMatch[1]) >= 2, "cuadro de 16/repesca tiene más de una página");
    await shotPage(extraPage, "p11-cuadro-16-pagina1.png");
    let secondText = "";
    await waitFor(async () => {
      secondText = await extraPage.locator("#screen").innerText().catch(() => "");
      return /Cuadro 2 \//i.test(secondText);
    }, "cuadro 16: paginación automática a página 2", 11000);
    expect(/ÑANDÚ DEL SUR|BÁRBARA LUNA|PÍA Ñ/i.test(firstText + secondText), "nombres largos, con acentos, espacios y eñe visibles en el cuadro");
    await shotPage(extraPage, "p11-cuadro-16-pagina2.png");
    await extraCtx.close();
    log({ event: "P11-paginacion", summary: `evento adicional de 16 MC con repesca: ${pagesMatch[1]} páginas de cuadro; avanzó automáticamente a la página 2` });
    return { id, battleId: t.phases[0].battles[0].battleId };
  }
  async function uiCreate4PlayerFinalFms() {
    const page = org.page;
    await openNewTournamentForm();
    await formTemplate("Rápido");
    const random = page.getByLabel(/Emparejamientos aleatorios/);
    if (await random.isChecked()) await random.click();
    await fillField(page.getByLabel("Nombre del torneo"), `Misión 03 Final FMS UI ${ctx.runId}`.slice(0, 100));
    await fillField(page.getByLabel("Lista de participantes"), "A\nB\nC\nD");
    await fillField(page.getByLabel("Mesa de jueces", { exact: true }), "Alba\nCata\nEva");
    const baseRound = roundBox(page, "Ronda 1");
    await baseRound.getByRole("combobox", { name: "Entradas por MC", exact: true }).selectOption("1");
    await baseRound.getByRole("combobox", { name: "Apertura", exact: true }).selectOption("Primer MC");
    await page.getByRole("combobox", { name: "Evaluación del jurado", exact: true }).selectOption("free");
    await setCheck(page.getByLabel("Voto en vivo", { exact: true }), true, "Voto en vivo de la copa adicional");
    const phaseSelect = page.getByRole("combobox", { name: "Editar reglas de", exact: true });
    await phaseSelect.selectOption("Final");
    await page.getByRole("button", { name: "Rápido · 1R", exact: true }).click();
    await roundBox(page, "Ronda 1").getByRole("combobox", { name: "Entradas por MC", exact: true }).selectOption("3");
    await page.getByRole("combobox", { name: "Evaluación del jurado", exact: true }).selectOption("fms");
    await page.getByRole("button", { name: "Crear torneo", exact: true }).click();
    await page.waitForURL((url) => url.pathname === "/tournament" && !!url.searchParams.get("id"), { timeout: 20000 });
    await waitHydrated(page);
    const id = new URL(page.url()).searchParams.get("id");
    await readAdminToken(id);
    let t = await getTournament(id);
    expect(t.capacity === 4 && t.type === "single_elimination" && t.participants.length === 4, "copa de 4 para la final FMS");
    expect(t.judgeTable?.rules?.rounds?.[0]?.entries === 1 && t.judgeTable?.rules?.method === "free", "base de 1 entrada y voto libre");
    expect(t.judgeTable?.phaseRules?.Final?.rounds?.[0]?.entries === 3 && t.judgeTable?.phaseRules?.Final?.method === "fms"
      && t.judgeTable?.phaseRules?.Final?.rounds?.[0]?.opening === "Sorteo", "Final: 3 entradas por MC, FMS obligatorio y apertura por sorteo");
    extraRun(id, { label: "U14-final-fms" });
    await page.getByRole("button", { name: "Confirmar titulares", exact: true }).click();
    await waitFor(async () => (await getTournament(id)).registrationClosed === true, "copa 4: inscripción cerrada");
    await page.getByRole("button", { name: "Sortear", exact: true }).click();
    await waitFor(async () => (await getTournament(id)).drawOrder?.length === 4, "copa 4: sorteo");
    await page.getByRole("button", { name: "Iniciar torneo", exact: true }).click();
    await page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor({ timeout: 30000 });
    await readAdminToken(id);
    // Salida pública adicional del evento en voto en vivo (P08): se abre desde la consola real.
    const details = await ensureConsole(id, "Semifinal");
    const link = await details.getByRole("link", { name: /Abrir salida limpia/ }).getAttribute("href");
    const liveCtx = await ctx.browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const livePage = await liveCtx.newPage();
    livePage.setDefaultTimeout(15000);
    ctx.liveScreenReads = [];
    ctx.liveScreenErrors = [];
    livePage.on("response", async (response) => {
      try {
        const u = new URL(response.url());
        if (!u.pathname.startsWith("/api/screen/") || !response.ok()) return;
        const body = response.request().postDataJSON();
        if (body?.action !== "read") return;
        const data = await response.json();
        const keys = Object.keys(data).sort();
        const allowed = screenAllowed[data.scene];
        if (!allowed || !keys.every((k) => allowed.has(k))) ctx.liveScreenErrors.push({ scene: data.scene, keys, reason: "clave fuera de lista" });
        const raw = JSON.stringify(data);
        if (/"(notes|sheets|judgeId|votedForId|method|layout|adminToken|pass|session|preview|judgeVotes)"/.test(raw)) ctx.liveScreenErrors.push({ scene: data.scene, keys, reason: "campo privado" });
        ctx.liveScreenReads.push({ scene: data.scene, keys, votes: data.votes, total: data.total, winner: !!data.winner, at: Date.now() });
      } catch {}
    });
    await livePage.goto(new URL(link, WEB).href, { waitUntil: "domcontentloaded" });
    await waitFor(async () => /Semifinal/i.test(await livePage.locator("#screen").innerText().catch(() => "")), "salida del evento en vivo carga fase", 12000);
    ctx.liveScreen = { context: liveCtx, page: livePage };
    // Invitaciones personales del nuevo torneo para los tres jueces.
    await page.getByRole("button", { name: "Ver invitaciones personales", exact: true }).click();
    const links = {};
    for (const alias of SEMI_TABLE) {
      const field = page.getByLabel(alias, { exact: true });
      await field.waitFor({ state: "visible" });
      links[alias] = await field.inputValue();
      await gotoActor(judgeActor(alias), links[alias]);
      await judgeActor(alias).page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor({ timeout: 20000 });
    }
    return { id, t };
  }
  async function playQuickFreeSemi(def) {
    const info = await ensureBattleExists(def);
    const bid = info.battleId;
    ctx.battleId = bid;
    await openOrganizerRoom(def, bid);
    await waitState(org, (b) => b.id === bid && b.status === "lobby", `${def.caseId}: lobby`);
    await enterBattleViaHome(host, bid, "Voz");
    await enterBattleViaHome(pub, bid, "Grada");
    await assignMemberRole("Voz", "host", /Host$/);
    await assignMemberRole("Grada", "spectator", /Público$/);
    for (const alias of def.table) await joinJudgeViaCard(judgeActor(alias), def, bid);
    for (const alias of def.table) await chooseJudgeMethod(judgeActor(alias), def);
    for (const alias of def.table) await markReady(judgeActor(alias));
    await waitFor(async () => {
      const s = org.state;
      return s?.id === bid && s.progress?.length === def.table.length && s.progress.every((p) => p.ready);
    }, `${def.caseId}: mesa lista`);
    const start = org.page.getByRole("button", { name: "Iniciar batalla", exact: true });
    await waitFor(async () => !(await start.isDisabled()), `${def.caseId}: inicio habilitado`);
    await start.click();
    await waitState(host, (b) => b.id === bid && b.status === "in_progress" && b.roundPhase === "countdown" && b.currentRound === 1, `${def.caseId}: inicio`, 15000);
    await driveEntriesUi(def, bid, [{ round: 1, perMc: 1, order: def.pair }], { totalRounds: 1 });
    await voteAndAnnounce(def, { organizerFallback: false, roundNumber: 1 });
    const cont = host.page.getByRole("button", { name: "Continuar al resultado", exact: true });
    await cont.waitFor({ state: "visible" });
    await cont.click();
    await waitFor(async () => {
      const s = host.state;
      return s?.id === bid && s.status === "finished";
    }, `${def.caseId}: finalizada`, 15000);
    await waitFor(async () => {
      const tt = await getTournament(ctx.tournamentId);
      return tt.phases[0].battles[def.matchIndex].winnerId === tt.participants.find((p) => p.alias === def.target).userId;
    }, `${def.caseId}: ${def.target} avanza`, 15000);
  }
  async function openFinalFmsRoom(finalDef) {
    const info = await ensureBattleExists(finalDef);
    const bid = info.battleId;
    ctx.battleId = bid;
    await openOrganizerRoom(finalDef, bid);
    await waitState(org, (b) => b.id === bid && b.status === "lobby", "Final FMS: lobby");
    const opened = await waitState(org, (b) => b.id === bid && b.mode.table?.method === "fms" && b.mode.plan?.rounds?.[0]?.entry?.entries === 3, "Final FMS: método y entradas en sala");
    expect(opened.mode.table?.seats?.join(",") === SEMI_TABLE.join(","), "Final FMS: mesa de 3");
    for (const alias of SEMI_TABLE) await joinJudgeViaCard(judgeActor(alias), finalDef, bid);
    for (const alias of SEMI_TABLE) {
      const actor = judgeActor(alias);
      const s = await waitState(actor, (b) => b.id === bid && b.judges?.some((j) => j.alias === alias), `${alias}: Final FMS en sala`);
      expect(ownSheet(s, actor)?.method === "fms", `${alias}: método FMS impuesto al entrar a la Final`);
      expect((await actor.page.getByRole("button", { name: /^(Clásica FMS|Rondas ganadas|Puntaje acumulado|Voto libre)$/ }).count()) === 0,
        `${alias}: sin selector de método en Final FMS`);
    }
    const cata = ctx.actors.J3;
    await cata.page.locator("[data-cell]").first().waitFor({ state: "visible", timeout: 20000 });
    const cellCount = await cata.page.locator("[data-cell]").count();
    const sheetText = phaseText(await cata.page.locator("body").innerText());
    expect(cellCount === 10, `Final FMS: 5 casillas por MC (10 en escritorio; vio ${cellCount})`);
    expect(/Escena/.test(sheetText) && /Flow/.test(sheetText), "Final FMS: casillas incluyen Escena y Flow");
    await shotPage(cata.page, "u14-final-fms-casillas.png");
    for (const alias of SEMI_TABLE) await markReady(judgeActor(alias));
    await waitFor(async () => {
      const s = org.state;
      return s?.id === bid && s.progress?.length === 3 && s.progress.every((p) => p.ready);
    }, "Final FMS: mesa lista");
    await org.page.getByRole("button", { name: "Iniciar batalla", exact: true }).click();
    const state = await waitState(org, (b) => b.id === bid && b.status === "in_progress" && b.roundPhase === "countdown" && b.currentRound === 1, "Final FMS: inicio", 15000);
    expect(state.mode.table?.method === "fms" && state.mode.plan?.rounds?.[0]?.entry?.entries === 3, "Final FMS iniciada con método bloqueado y 3 entradas");
    expect(!state.mode.coin?.opener, "Final FMS: apertura pendiente por sorteo");
    await org.page.getByRole("heading", { name: "Sorteo de apertura", exact: true }).waitFor({ state: "visible" });
    await org.page.getByRole("button", { name: "Lanzar moneda", exact: true }).waitFor({ state: "visible" });
    await shotPage(org.page, "u14-final-fms-apertura.png");
    log({ event: "U14-final", summary: "Final real: FMS bloqueado, 3 entradas por MC (5 casillas por MC, 10 en escritorio), apertura Sorteo con botón Lanzar moneda visible" });
    return { bid, state };
  }
  async function runU14Variants() {
    setCurrentCase("U14");
    ctx.onVoteProgress = null;
    const mainId = ctx.tournamentId;
    const mainToken = adminToken;
    const page = org.page;
    await openNewTournamentForm();
    let posts = 0;
    const onReq = (req) => {
      try {
        const u = new URL(req.url());
        if (req.method() === "POST" && u.pathname === "/api/tournaments") posts++;
      } catch {}
    };
    page.on("request", onReq);
    try {
      // Plantillas y rangos editables.
      for (const [title, rounds, cap] of [["Rápido", 1, 4], ["Plaza", 2, 8], ["Gran evento", 3, 16]]) {
        await formTemplate(title);
        const roundCount = await page.locator("fieldset").filter({ has: page.locator("legend", { hasText: /^Ronda \d+ ·/ }) }).count();
        expect(roundCount === rounds, `plantilla ${title}: ${rounds} rondas (vio ${roundCount})`);
        const pressed = await page.getByRole("button", { name: String(cap), exact: true }).getAttribute("aria-pressed").catch(() => null);
        if (pressed !== null) expect(pressed === "true", `plantilla ${title}: capacidad ${cap} seleccionada`);
        if (title === "Gran evento") {
          const txt = phaseText(await page.locator("body").innerText());
          expect(/Octavos de final/.test(txt) && /Final/.test(txt), "Gran evento muestra fases con reglas propias");
        }
      }
      await formTemplate("Rápido");
      const roundsSelect = page.getByRole("combobox", { name: "Rondas", exact: true });
      await roundsSelect.selectOption("5");
      expect(await page.locator("fieldset").filter({ has: page.locator("legend", { hasText: /^Ronda \d+ ·/ }) }).count() === 5, "selector de 5 rondas");
      await roundsSelect.selectOption("1");
      expect(await page.locator("fieldset").filter({ has: page.locator("legend", { hasText: /^Ronda \d+ ·/ }) }).count() === 1, "selector de 1 ronda");
      const r1 = roundBox(page, "Ronda 1");
      await r1.getByRole("combobox", { name: "Entradas por MC", exact: true }).selectOption("24");
      expect(await r1.getByRole("combobox", { name: "Entradas por MC", exact: true }).inputValue() === "24", "selector admite 24 entradas por MC");
      await r1.getByRole("combobox", { name: "Entradas por MC", exact: true }).selectOption("1");
      expect(await r1.getByRole("combobox", { name: "Entradas por MC", exact: true }).inputValue() === "1", "selector admite 1 entrada por MC");
      await r1.getByRole("combobox", { name: "Formato", exact: true }).selectOption("Palabras");
      expect(await r1.getByRole("textbox", { name: /Consigna pública/ }).count() === 0, "Palabras no pide consigna");
      await r1.getByRole("combobox", { name: "Formato", exact: true }).selectOption("Temática");
      expect(await r1.getByRole("textbox", { name: /Consigna pública/ }).count() === 1, "Temática pide consigna pública");
      await fillField(page.getByLabel("Nombre del torneo"), `Misión 03 inválido ${ctx.runId}`.slice(0, 100));
      await fillField(page.getByLabel("Lista de participantes"), "A\nB\nC\nD");
      await fillField(page.getByLabel("Mesa de jueces", { exact: true }), "Alba\nCata\nEva");
      const random = page.getByLabel(/Emparejamientos aleatorios/);
      if (await random.isChecked()) await random.click();
      const beforeInvalid = posts;
      await page.getByRole("button", { name: "Crear torneo", exact: true }).click();
      await page.getByText("Revisa las consignas y escribe 1, 3 o 5 jueces distintos.", { exact: true }).waitFor();
      expect(posts === beforeInvalid && !new URL(page.url()).searchParams.get("id"), "Temática sin consigna no crea torneo");
      await r1.getByRole("textbox", { name: /Consigna pública/ }).fill("Ciudad del futuro");
      await waitFor(async () => await r1.getByText("Escribe la consigna para guardar.", { exact: true }).count() === 0, "consigna válida quita el aviso");
      await fillField(page.getByLabel("Mesa de jueces", { exact: true }), "Alba\nAlba\nCata");
      await page.getByRole("button", { name: "Crear torneo", exact: true }).click();
      await page.getByText("Revisa las consignas y escribe 1, 3 o 5 jueces distintos.", { exact: true }).waitFor();
      expect(posts === beforeInvalid, "jueces repetidos no crean torneo");
      await fillField(page.getByLabel("Mesa de jueces", { exact: true }), "Alba\nCata\nEva");
      await r1.getByRole("combobox", { name: "Formato", exact: true }).selectOption("Personajes");
      await r1.getByRole("textbox", { name: /Consigna pública/ }).fill("Detective contra sospechoso");
      await waitFor(async () => await r1.getByText("Escribe la consigna para guardar.", { exact: true }).count() === 0, "Personajes con consigna válida");
      await page.getByText("Detective contra sospechoso").first().waitFor({ state: "visible", timeout: 5000 });
      log({ event: "U14-form", summary: "plantillas Rápido/Plaza/Gran evento; 1/5 rondas; 1/24 entradas; Palabras; Temática sin consigna y jueces repetidos rechazados sin POST; Personajes con consigna válido" });

      // Evento adicional 16 MC con repesca para P11 (paginación).
      const extra16 = await create16EventForU14();

      // Copa de 4 con Final FMS obligatoria y 3 entradas por MC frente a base de 1.
      const four = await uiCreate4PlayerFinalFms();
      ctx.tournamentId = four.id;
      let t4 = await getTournament(four.id);
      const semi1 = t4.phases[0].battles[0];
      const semi2 = t4.phases[0].battles[1];
      const alias = (id) => t4.participants.find((p) => p.userId === id)?.alias;
      const q1 = [alias(semi1.mc1Id), alias(semi1.mc2Id)];
      const q2 = [alias(semi2.mc1Id), alias(semi2.mc2Id)];
      const votesFor = (target, table) => Object.fromEntries(table.map((name) => [name, target]));
      const defS1 = { caseId: "U14-S1", phaseIndex: 0, phaseName: "Semifinal", matchIndex: 0, pair: q1, table: SEMI_TABLE, forcedMethod: "free", allowLive: true, target: q1[0], votes: votesFor(q1[0], SEMI_TABLE) };
      const defS2 = { caseId: "U14-S2", phaseIndex: 0, phaseName: "Semifinal", matchIndex: 1, pair: q2, table: SEMI_TABLE, forcedMethod: "free", allowLive: true, target: q2[0], votes: votesFor(q2[0], SEMI_TABLE) };
      ctx.onVoteProgress = async (defVote, confirmed, total, replica) => {
        if (!ctx.liveScreen || !["U14-S1", "U14-S2"].includes(defVote.caseId) || replica) return;
        await waitFor(async () => new RegExp(`${confirmed}\\s*/\\s*${total} votos`, "i").test(await ctx.liveScreen.page.locator("#screen").innerText().catch(() => "")),
          `P08 en vivo: ${defVote.caseId} ${confirmed}/${total} visible en salida`, 8000);
        await waitFor(() => ctx.liveScreenReads?.some((r) => ["voting", "waiting"].includes(r.scene) && r.votes === confirmed && r.total === total),
          `P08 en vivo: lectura ${confirmed}/${total}`, 5000);
      };
      await playQuickFreeSemi(defS1);
      await playQuickFreeSemi(defS2);
      ctx.onVoteProgress = null;
      await waitFor(() => ctx.liveScreenReads?.some((r) => ["voting", "waiting"].includes(r.scene) && r.total === 3),
        "P08: lectura pública en vivo con progreso de 3 votos", 12000);
      expect((ctx.liveScreenErrors || []).length === 0, `P08: sin campos privados en lectura pública en vivo (${JSON.stringify(ctx.liveScreenErrors || []).slice(0, 300)})`);
      expect((ctx.liveScreenReads || []).filter((r) => ["voting", "waiting"].includes(r.scene)).every((r) => !r.winner), "P08: sin ganador anticipado en voto en vivo");
      const liveDom = phaseText(await ctx.liveScreen.page.locator("#screen").innerText());
      expect(!/Alba|Cata|Eva|planilla|nota/i.test(liveDom), "P08: DOM público en vivo sin jueces ni planillas");
      log({ event: "P08-vivo", summary: `lecturas del evento en vivo: ${(ctx.liveScreenReads || []).length}; escenas ${[...new Set((ctx.liveScreenReads || []).map((r) => r.scene))].join("/")}; sólo progreso, sin notas/votos individuales` });
      await ctx.liveScreen.context.close();
      t4 = await waitFor(async () => {
        const fresh = await getTournament(four.id);
        return fresh.phases[1].battles[0]?.battleId ? fresh : null;
      }, "copa de 4: final creada", 16000);
      const finalMatch = t4.phases[1].battles[0];
      const finalPair = [alias(finalMatch.mc1Id), alias(finalMatch.mc2Id)];
      expect(finalPair[0] === q1[0] && finalPair[1] === q2[0], `copa de 4: finalistas ${q1[0]} y ${q2[0]} (son ${finalPair.join("–")})`);
      const defFinal = { caseId: "U14-Final-FMS", phaseIndex: 1, phaseName: "Final", matchIndex: 0, pair: finalPair, table: SEMI_TABLE, forcedMethod: "fms", allowLive: true, target: finalPair[0], votes: {} };
      await openFinalFmsRoom(defFinal);
      ctx.tournamentId = mainId;
      recordResult("U14", "PASA", "Plantillas Rápido/Plaza/Gran evento aplicadas y editables; 1 y 5 rondas; 1 y 24 entradas; Palabras sin consigna; Temática sin consigna y jueces repetidos rechazados sin crear torneo; Personajes con consigna válido. Evento de 16 MC con repesca: 8 octavos, repesca y cuadro paginado. Copa de 4 con base de 1 entrada y Final FMS obligatoria de 3 entradas: la sala real mostró 5 casillas por MC (10 en escritorio), incluyó Escena y Flow, bloqueó el método FMS sin selector y pidió sorteo de apertura con «Lanzar moneda».");
      log({ event: "U14", summary: "variantes de formulario válidas/inválidas, evento 16 con repesca y Final FMS real con 3 entradas y 5 casillas por MC" });
      return { extra16, fourId: four.id, fourBattleId: finalMatch.battleId };
    } catch (error) {
      ctx.tournamentId = mainId;
      adminToken = mainToken;
      throw error;
    } finally {
      page.off("request", onReq);
      ctx.tournamentId = mainId;
      adminToken = mainToken;
    }
  }
  async function checkPublicPermissionsAndRevocation(extra) {
    setCurrentCase("P13");
    const mainId = ctx.tournamentId;
    const parsed = new URL(screen.projection.page.url());
    const fragment = new URLSearchParams(parsed.hash.slice(1));
    const scope = fragment.get("scope");
    const key = fragment.get("key");
    expect(scope === `tournament/${mainId}` && !!key, "lectura de la salida con su propio scope y clave (no se registran)");
    const otherId = extra.extra16.id;
    const otherBattle = extra.extra16.battleId;
    const statuses = await screen.projection.page.evaluate(async ({ scope, key, otherId }) => {
      const post = async (path, body) => (await fetch(path, {
        method: "POST", credentials: "omit", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      })).status;
      return {
        readSinClave: await post(`/api/screen/${scope}`, { action: "read" }),
        readOtroEvento: await post(`/api/screen/tournament/${otherId}`, { action: "read", key }),
        abrir: await post(`/api/screen/${scope}`, { action: "open", adminToken: key }),
        dirigir: await post(`/api/screen/${scope}`, { action: "direct", adminToken: key, key, direction: { scene: "pause", sponsor: "suplantado" } }),
        cerrar: await post(`/api/screen/${scope}`, { action: "stop", adminToken: key, key }),
      };
    }, { scope, key, otherId });
    for (const [label, status] of Object.entries(statuses)) expect(status === 403, `P13 ${label}: lectura no debe administrar (HTTP ${status})`);
    const externalStatus = await org.page.evaluate(async ({ mainId, adminToken, otherBattle }) => {
      const res = await fetch(`/api/screen/tournament/${mainId}`, {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "direct", adminToken, direction: { scene: "auto", room: otherBattle, sponsor: "" } }),
      });
      return res.status;
    }, { mainId, adminToken, otherBattle });
    expect(externalStatus === 400, `P13: selección de cruce externo rechazada con 400 (fue ${externalStatus})`);
    const details = await ensureConsole(mainId, "Campeón del torneo");
    org.page.once("dialog", (dialog) => dialog.accept());
    await details.getByRole("button", { name: "Cerrar emisión", exact: true }).click();
    await waitScreen("projection", /Emisión cerrada/, "revocación en proyección");
    await waitScreen("streaming", /Emisión cerrada/, "revocación en streaming");
    const oldWhileClosed = await org.page.evaluate(async ({ scope, key }) => (await fetch(`/api/screen/${scope}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "read", key }),
    })).status, { scope, key });
    expect(oldWhileClosed === 403, "P13: enlace anterior revocado al cerrar la emisión");
    const reopened = await ensureConsole(mainId, "Campeón del torneo");
    await reopened.getByRole("button", { name: "Proyección", exact: true }).waitFor();
    const oldAfterReopen = await org.page.evaluate(async ({ scope, key }) => (await fetch(`/api/screen/${scope}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "read", key }),
    })).status, { scope, key });
    expect(oldAfterReopen === 403, "P13: al reabrir, el enlace antiguo sigue inválido");
    log({ event: "P13", summary: "lectura: 403 sin clave, con scope ajeno y para open/direct/stop; admin autenticado: 400 para cruce externo; cierre revocó ambas salidas; al reabrir el enlace previo siguió en 403" });
    recordResult("P13", "PASA", "El enlace de lectura limpio no permitió administrar: 403 sin clave, con el mismo key contra otro evento y para abrir consola, dirigir/cambiar patrocinador o cerrar. Un administrador autenticado tampoco pudo seleccionar un cruce de otro evento (400). Cerrar emisión revocó ambas salidas; tras reabrir la consola, el enlace antiguo siguió respondiendo 403.");
  }
  async function openResumedMainOutputs() {
    const details = await ensureConsole(ctx.tournamentId, "Campeón del torneo");
    await details.getByRole("button", { name: "Proyección", exact: true }).click();
    const venueHref = await details.getByRole("link", { name: /Abrir salida limpia/ }).getAttribute("href");
    await details.getByRole("button", { name: "Streaming", exact: true }).click();
    const streamHref = await details.getByRole("link", { name: /Abrir salida limpia/ }).getAttribute("href");
    await details.getByRole("button", { name: "Proyección", exact: true }).click();
    const pctx = await ctx.browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const sctx = await ctx.browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const projection = { context: pctx, page: await pctx.newPage() };
    const streaming = { context: sctx, page: await sctx.newPage() };
    screen = { projection, streaming, venueHref, streamHref };
    ctx.screen = screen;
    ctx.screenReads = screenReads;
    ctx.screenReadErrors = screenReadErrors;
    ctx.screenOutputErrors = outputErrors;
    attachScreenResponses("projection", projection.page);
    attachScreenResponses("streaming", streaming.page);
    await projection.page.goto(new URL(venueHref, WEB).href, { waitUntil: "domcontentloaded" });
    await streaming.page.goto(new URL(streamHref, WEB).href, { waitUntil: "domcontentloaded" });
    await waitFor(async () => (await projection.page.locator("#screen").innerText().catch(() => "")).length > 0, "salida principal de reanudación de depuración", 12000);
  }
  async function runIndependentJuryBattleP14() {
    setCurrentCase("P14");
    ctx.onVoteProgress = null;
    const admin = org;
    const page = admin.page;
    await gotoActor(admin, `${WEB}/`);
    await admin.page.getByRole("button", { name: "Crear sala de batalla", exact: true }).click();
    await admin.page.getByRole("button", { name: /^1vs1\b/ }).first().click();
    await admin.page.getByRole("heading", { name: "Nueva batalla 1vs1", exact: true }).waitFor();
    await fillField(admin.page.getByLabel("Tu AKA o nombre visible"), "Admin Uno");
    await admin.page.getByRole("button", { name: /Crear Sala de Batalla/ }).click();
    await waitFor(() => /\/battle\/[a-z0-9]+$/.test(new URL(admin.page.url()).pathname), "P14: sala 1vs1 creada desde la web");
    await waitHydrated(admin.page);
    const bid = new URL(admin.page.url()).pathname.split("/").pop();
    expect(validateId(bid), "P14: id de sala válido");
    ctx.battleId = bid;
    await waitState(admin, (b) => b.id === bid && b.status === "lobby", "P14: lobby 1vs1");
    expect(admin.state.mode.individual === true && !!admin.state.jury, "P14: batalla individual con jurado habilitado");
    // MC presenciales por el diálogo real "Agregar MC presencial".
    for (const alias of ["Norte", "Sur"]) {
      const add = admin.page.locator("button:not([disabled])").filter({ hasText: "Agregar MC presencial" }).first();
      await add.click();
      await admin.page.getByRole("dialog").getByLabel("Nombre o AKA", { exact: true }).fill(alias);
      await admin.page.getByRole("dialog").getByRole("button", { name: "Guardar MC", exact: true }).click();
      await waitState(admin, (b) => b.id === bid && b.participants?.some((p) => p.alias === alias), `P14: MC ${alias}`);
    }
    // Host y tres jueces entran por portada con el código; luego el administrador asigna roles.
    await enterBattleViaHome(host, bid, "Voz");
    for (const alias of SEMI_TABLE) await enterBattleViaHome(judgeActor(alias), bid, alias);
    await assignMemberRole("Voz", "host", /Host$/);
    for (const alias of SEMI_TABLE) await assignMemberRole(alias, "judge", /Juez$/);
    const manual = admin.page.getByLabel(/Anuncio manual/);
    await manual.waitFor({ state: "visible" });
    if (!(await manual.isChecked())) await manual.click();
    await waitState(admin, (b) => b.id === bid && b.mode.manualAnnouncement === true, "P14: anuncio manual");
    const def = { caseId: "P14", table: SEMI_TABLE, votes: { Alba: "Norte", Cata: "Norte", Eva: "Sur" } };
    for (const alias of SEMI_TABLE) {
      const actor = judgeActor(alias);
      await waitState(actor, (b) => b.id === bid && b.judges?.some((j) => j.alias === alias), `P14 ${alias}: juez en sala`);
      if (ownSheet(actor.state, actor)?.method !== "free") {
        const freeButton = actor.page.getByRole("button", { name: "Voto libre", exact: true });
        await freeButton.waitFor({ state: "visible" });
        await beat(actor);
        await freeButton.click();
        await waitFor(() => ownSheet(actor.state, actor)?.method === "free", `P14 ${alias}: elige Voto libre`);
      }
      expect((await actor.page.getByRole("button", { name: "Voto libre", exact: true }).getAttribute("aria-pressed")) === "true",
        `P14 ${alias}: Voto libre seleccionado`);
    }
    for (const alias of SEMI_TABLE) await markReady(judgeActor(alias));
    await waitFor(async () => {
      const s = admin.state;
      return s?.id === bid && s.progress?.length === 3 && s.progress.every((p) => p.ready);
    }, "P14: tres jueces listos");
    // Una sola pantalla pública de batalla individual, ninguna consola de torneo dentro del cruce.
    expect((await admin.page.locator('section[aria-label="Seguimiento del jurado"]').count()) === 0, "P14: sin seguimiento de torneo dentro de la batalla individual");
    const publicConsoles = await admin.page.locator("details").filter({ has: admin.page.locator("summary", { hasText: "Pantalla pública · Proyección y streaming" }) }).count();
    expect(publicConsoles === 1, `P14: una única consola pública de la batalla individual (vio ${publicConsoles})`);
    await admin.page.getByRole("button", { name: "Iniciar batalla", exact: true }).click();
    const started = await waitState(host, (b) => b.id === bid && b.status === "in_progress" && b.roundPhase === "countdown", "P14: inicio 1vs1", 15000);
    expect(started.mode.format === "1x1" && started.mode.timerMode === "countdown" && started.mode.timePerTurn === 60, "P14: 1vs1 con reloj de 60s por MC");
    await waitFor(() => admin.state?.id === bid && ["mc1_turn", "mc2_turn"].includes(admin.state.roundPhase), "P14: primer turno con reloj", 12000);
    await admin.page.getByText(/\d+s \/ 60s/).first().waitFor({ state: "visible", timeout: 10000 });
    await shotPage(admin.page, "p14-1vs1-turno-reloj.png");
    log({ event: "P14", summary: "batalla 1vs1 con jurado creada por portada; administrator, 3 jueces, host, MC presenciales; turno con reloj visible y una sola consola pública, sin JuryMonitor de torneo" });
    await waitFor(() => admin.state?.id === bid && admin.state.roundPhase === "voting", "P14: votación tras los dos turnos con reloj", 160000);
    for (const alias of SEMI_TABLE) {
      const actor = judgeActor(alias);
      await waitState(actor, (b) => b.id === bid && b.roundPhase === "voting", `P14 ${alias}: votación`, 15000);
      const panel = juryPanel(actor);
      await panel.waitFor({ state: "visible" });
      const pick = def.votes[alias];
      await panel.getByRole("button", { name: pick, exact: true }).click();
      const confirm = panel.getByRole("button", { name: /Confirmar voto/ }).first();
      await waitFor(async () => (await confirm.innerText()).includes(pick), `P14 ${alias}: sugerencia ${pick}`);
      await confirm.click();
      await waitFor(() => {
        const s = actor.state;
        return s?.id === bid && ownSheet(s, actor)?.vote === participantIdOf(s, pick);
      }, `P14 ${alias}: voto confirmado`);
    }
    const hostPreview = await waitState(host, (b) => b.id === bid && b.preview !== undefined, "P14: vista previa del host", 15000);
    expect(aliasOf({ participants: hostPreview.participants }, hostPreview.preview) === "Norte", "P14: vista previa confidencial del host = Norte");
    for (const alias of SEMI_TABLE) expect(ownSheet(judgeActor(alias).state, judgeActor(alias))?.vote === participantIdOf(judgeActor(alias).state, def.votes[alias]), `${alias}: voto propio conservado`);
    const announce = host.page.getByRole("button", { name: "Veredicto anunciado", exact: true });
    await announce.waitFor({ state: "visible" });
    await announce.click();
    await waitState(host, (b) => b.id === bid && b.roundPhase === "round_result" && b.roundResults?.length === 1, "P14: resultado tras anuncio", 15000);
    const result = host.state.roundResults[0];
    expect(result.winnerId === participantIdOf(host.state, "Norte") && result.judgeVotes?.length === 3, "P14: Norte gana 2–1 con tres votos");
    await admin.page.getByRole("button", { name: "Continuar al resultado", exact: true }).click();
    await waitFor(() => admin.state?.id === bid && admin.state.status === "finished" && host.state?.id === bid && host.state.status === "finished", "P14: cierre", 15000);
    for (const alias of SEMI_TABLE) await judgeActor(alias).page.getByText("Batalla finalizada", { exact: true }).waitFor();
    await shotPage(admin.page, "p14-1vs1-resultado.png");
    log({ event: "P14-resultado", summary: "voto de 3 jueces, anuncio del host, resultado Norte 2–1 y cierre visible en todas las sesiones" });
    // Limpieza exclusiva de la sala independiente de esta ejecución.
    psql(`BEGIN;\nDELETE FROM live_battles WHERE id='${bid}';\nCOMMIT;`);
    const left = psql(`SELECT count(*) FROM live_battles WHERE id='${bid}';`);
    expect(left === "0", "P14: sala independiente eliminada de la base");
    recordResult("P14", "PASA", "Batalla 1vs1 independiente creada desde la portada, con administrador, host, tres jueces y MC presenciales Norte/Sur; turno con reloj de 60s, votación libre 2–1 para Norte, veredicto anunciado por el host, resultado y cierre; sólo una consola pública de batalla individual y ninguna consola de seguimiento de torneo dentro del cruce.");
  }
  async function setCheck(loc, checked, label) {
    await loc.waitFor({ state: "visible" });
    if ((await loc.isChecked()) !== checked) await loc.click();
    expect((await loc.isChecked()) === checked, `casilla ${label} = ${checked}`);
  }
  async function setRound(page, name, value) {
    const box = roundBox(page, name);
    await box.waitFor({ state: "visible" });
    await box.getByRole("combobox", { name: "Formato", exact: true }).selectOption(value.format);
    if (value.prompt !== undefined) {
      await box.getByRole("textbox", { name: /Consigna pública para ambos MC/ }).fill(value.prompt);
    } else if (value.format === "Temática" || value.format === "Personajes") {
      await box.getByRole("textbox", { name: /Consigna pública para ambos MC/ }).fill("");
    }
    await box.getByRole("combobox", { name: "Entradas por MC", exact: true }).selectOption(String(value.entries));
    await box.getByRole("combobox", { name: "Apertura", exact: true }).selectOption(value.opening);
  }
  async function readAdminToken(id) {
    adminToken = await waitFor(async () => {
      const value = await org.page.evaluate((tid) => sessionStorage.getItem(`tournament_admin_${tid}`), id).catch(() => null);
      return value || null;
    }, "token de organizador de la sesión del navegador");
    return adminToken;
  }
  function assertRules(t) {
    expect(t.status === "setup", "el torneo recién creado está en preparación");
    expect(t.capacity === 8 && t.bracketMode === "manual" && t.type === "single_elimination", "copa de 8, orden manual, eliminación directa");
    expect(t.participants.map((p) => p.alias).join(",") === MC.join(","), "titulares A–H cargados desde el formulario");
    expect(t.judgeTable?.seats?.join(",") === BASE_TABLE.join(","), "mesa base Alba, Bruno, Cata, Dante y Eva");
    expect(sameJson(t.judgeTable?.rules, EXPECTED_RULES), "reglas por entradas persistidas íntegras (incluye consigna, apertura, réplica y voto)");
  }

  async function createFromInterface() {
    setCurrentCase("U01–U04");
    ctx.tournamentName = `Misión 03 Copa UI ${ctx.runId}`;
    // Navegación real: portada → crear sala → Torneo.
    await gotoActor(org, `${WEB}/`);
    await org.page.getByRole("button", { name: "Crear sala de batalla", exact: true }).click();
    await org.page.getByRole("button", { name: /^Torneo\b/ }).click();
    await org.page.waitForURL((url) => url.pathname === "/tournament", { timeout: 20000 });
    await waitHydrated(org.page);
    await org.page.getByRole("heading", { name: "Torneos", exact: true }).waitFor();

    await org.page.getByRole("button", { name: /^Competitivo\b/ }).first().click();
    const manualPairs = org.page.getByLabel(/Emparejamientos aleatorios/);
    if (await manualPairs.isChecked()) await manualPairs.click();
    expect(!(await manualPairs.isChecked()), "orden manual seleccionado");
    await org.page.getByRole("button", { name: /Eliminación directa/ }).first().click();

    await fillField(org.page.getByLabel("Nombre del torneo"), ctx.tournamentName);
    await fillField(org.page.getByLabel("Organizador (opcional)"), "Mesa de prueba");
    await fillField(org.page.getByLabel("Lista de participantes"), MC.join("\n"));
    await org.page.getByRole("button", { name: "8", exact: true }).click();
    await setCheck(org.page.getByLabel("Personalizar rondas por entradas"), true, "Personalizar rondas por entradas");
    await setRound(org.page, "Ronda 1", EXPECTED_RULES.rounds[0]);
    await setRound(org.page, "Ronda 2", EXPECTED_RULES.rounds[1]);
    await setRound(org.page, "Ronda 3", EXPECTED_RULES.rounds[2]);
    await org.page.getByRole("combobox", { name: "Máximo de réplicas", exact: true }).selectOption("1");
    await setRound(org.page, "Réplica · Voto libre", EXPECTED_RULES.tie);
    await org.page.getByRole("combobox", { name: "Evaluación del jurado", exact: true }).selectOption("");
    await setCheck(org.page.getByLabel("Anuncio manual", { exact: true }), true, "Anuncio manual");
    await setCheck(org.page.getByLabel("Voto en vivo", { exact: true }), false, "Voto en vivo");
    await fillField(org.page.getByLabel("Mesa de jueces", { exact: true }), BASE_TABLE.join("\n"));
    const preview = phaseText(await org.page.locator("main, body").first().innerText());
    expect(/Base · 9 entradas por MC/.test(preview), "resumen base suma 9 entradas por MC");
    expect(/R1 · 4×4 · 6 por MC · Primer MC/.test(preview), "resumen R1 4×4, 6, Primer MC");
    expect(/R2 · Temática · Ciudad del futuro · 2 por MC · Alternar/.test(preview), "resumen R2 Temática, 2, Alternar");
    expect(/R3 · 8×8 · 1 por MC · Segundo MC/.test(preview), "resumen R3 8×8, 1, Segundo MC");
    expect(/Hasta 1 réplica\(s\) · 4×4 · 3 por MC · Sorteo/.test(preview), "resumen réplica 4×4, 3, Sorteo");
    expect(/Elección individual · Anuncio manual · Secreto/.test(preview), "resumen método individual, manual y secreto");
    log({ event: "U01-U04-formulario", summary: "Competitivo/8/directa; R1 4×4 6 Primer MC, R2 Temática “Ciudad del futuro” 2 Alternar, R3 8×8 1 Segundo MC; réplica 4×4 3 Sorteo; 5 jueces; manual/secreto; resumen 9 entradas/MC" });
    await screenshot(org, "u01-u04-formulario.png", { fullPage: true });
    await org.page.getByRole("button", { name: "Crear torneo", exact: true }).click();
    await org.page.waitForURL((url) => url.pathname === "/tournament" && !!url.searchParams.get("id"), { timeout: 20000 });
    await waitHydrated(org.page);
    const id = new URL(org.page.url()).searchParams.get("id");
    expect(!!id, "torneo creado con id");
    ctx.tournamentId = id;
    await readAdminToken(id);
    tournament = await getTournament(id);
    assertRules(tournament);
    expect(tournament.judgeTable?.rules?.rounds.reduce((n, r) => n + r.entries, 0) === 9, "9 intervenciones por MC y 18 por cruce sin réplica");
    recordResult("U01", "PASA", "Portada → crear sala → Torneo; plantilla Competitivo con 8 MC, eliminación directa, nombre y orden manual, campos editables y capacidad correcta.");
    recordResult("U02", "PASA", "Reglas por entradas configuradas con controles visibles: R1 4×4, 6, Primer MC; R2 Temática “Ciudad del futuro”, 2, Alternar; R3 8×8, 1, Segundo MC. Total 9 entradas por MC y 18 por cruce; las rondas quedaron independientes.");
    recordResult("U03", "PASA", "Réplica 4×4 de 3 entradas por MC con apertura por sorteo, voto secreto, anuncio manual, elección individual de método y réplica por voto libre; sin reloj de fin de turno de MC (control por entradas).");
    recordResult("U04", "PASA", "Titulares A–H y jueces Alba, Bruno, Cata, Dante y Eva creados desde el botón web; la API de lectura confirmó cupo, orden manual, reglas, consigna, apertura, réplica, límite, voto secreto, anuncio manual y mesa.");
    await screenshot(org, "u04-torneo-creado.png", { fullPage: true });
  }

  async function configureSemifinalException() {
    setCurrentCase("U05");
    const page = org.page;
    await page.getByRole("button", { name: "Configurar mesa", exact: true }).click();
    await page.getByLabel("Jueces titulares", { exact: true }).waitFor({ state: "visible" });
    // Excepción de rondas: crear una copia independiente de Semifinal, comprobarla y restaurar la base.
    const phaseSelect = page.getByRole("combobox", { name: "Editar reglas de", exact: true });
    await phaseSelect.selectOption("Semifinal");
    await page.getByText("El primer cambio crea una copia independiente de las reglas generales para esta fase.").waitFor();
    await page.getByRole("button", { name: "Rápido · 1R", exact: true }).click();
    await page.getByText("Esta fase conserva su propia configuración completa.").waitFor();
    const phaseBox = roundBox(page, "Ronda 1");
    await phaseBox.getByRole("combobox", { name: "Entradas por MC", exact: true }).selectOption("7");
    await phaseBox.getByRole("combobox", { name: "Apertura", exact: true }).selectOption("Segundo MC");
    expect((await phaseSelect.locator('option[value="Semifinal"]').innerText()).includes("Personalizada"), "Semifinal marcada como regla personalizada");
    // La base no se alteró al editar la copia.
    await phaseSelect.selectOption("");
    expect(await roundBox(page, "Ronda 1").getByRole("combobox", { name: "Entradas por MC", exact: true }).inputValue() === "6", "editar Semifinal no alteró R1 base");
    expect(await roundBox(page, "Ronda 3").getByRole("combobox", { name: "Formato", exact: true }).inputValue() === "8×8", "editar Semifinal no alteró R3 base");
    await phaseSelect.selectOption("Semifinal");
    await page.getByRole("button", { name: "Restaurar base", exact: true }).click();
    await page.getByText("El primer cambio crea una copia independiente de las reglas generales para esta fase.").waitFor();
    expect(!(await phaseSelect.locator('option[value="Semifinal"]').innerText()).includes("Personalizada"), "Semifinal vuelve a heredar la base");
    await phaseSelect.selectOption("");
    // Excepción de mesa y método en Semifinal; Final sigue heredando la mesa base.
    await page.getByRole("checkbox", { name: "Semifinal", exact: true }).check();
    await fillField(page.getByLabel("Jueces · Semifinal", { exact: true }), SEMI_TABLE.join("\n"));
    await page.getByLabel("Método · Semifinal", { exact: true }).selectOption("free");
    await page.getByRole("button", { name: "Guardar mesa", exact: true }).click();
    await page.getByText("Cambios guardados", { exact: true }).waitFor();
    await waitFor(async () => {
      tournament = await getTournament(ctx.tournamentId);
      const ex = tournament.judgeTable?.exceptions?.Semifinal;
      return ex?.seats?.join(",") === SEMI_TABLE.join(",") && ex?.method === "free";
    }, "excepción Semifinal persistida");
    expect(sameJson(tournament.judgeTable.rules, EXPECTED_RULES), "reglas base intactas tras restaurar la excepción de rondas");
    expect(!tournament.judgeTable.exceptions.Final, "Final sin excepción: conserva los cinco jueces y elección individual");
    expect(await page.getByText("Semifinal · Alba, Cata, Eva · Voto libre", { exact: true }).isVisible(), "resumen visible de la excepción Semifinal coincide");
    expect(await page.getByText("Sin mesa permanente", { exact: true }).count() === 0, "la mesa base sigue presente");
    log({ event: "U05", summary: "Semifinal: copia de rondas personalizada y restaurada sin alterar base R1/R3; excepción Alba/Cata/Eva + voto libre guardada; Final con mesa base y método individual" });
    await screenshot(org, "u05-semifinal-excepcion.png", { fullPage: true });
    recordResult("U05", "PASA", "«Configurar mesa»: excepción de rondas de Semifinal creada en copia independiente, base R1/R3 intactas y «Restaurar base» recuperó la herencia; excepción Semifinal Alba/Cata/Eva con voto libre guardada y resumen coincide; Final conserva cinco jueces y elección individual.");
  }

  async function confirmSortAndReorder() {
    setCurrentCase("U06");
    const page = org.page;
    // Recarga real del panel de organizador; la sesión administrativa propia persiste.
    await gotoActor(org, `${WEB}/tournament?id=${ctx.tournamentId}`);
    await page.getByRole("heading", { name: "Mesa de jueces", exact: true }).waitFor({ timeout: 20000 });
    expect(!!(await readAdminToken(ctx.tournamentId)), "sesión de organizador persiste tras recargar");
    tournament = await getTournament(ctx.tournamentId);
    expect(tournament.judgeTable?.exceptions?.Semifinal?.method === "free", "excepción Semifinal persiste tras recargar");
    expect(tournament.judgeTable?.rules?.rounds?.length === 3, "tres rondas persisten tras recargar");
    const joinLink = await page.getByLabel("Enlace de inscripción", { exact: true }).inputValue();
    expect(joinLink.startsWith(`${WEB}/tournament/join/${ctx.tournamentId}`), "enlace de inscripción generado por la consola");
    await gotoActor(pub, joinLink);
    await waitFor(async () => /Base · 3 ronda\(s\)/.test(phaseText(await pub.page.locator("body").innerText())), "inscripción pública carga las reglas por entradas", 20000);
    const joinText = phaseText(await pub.page.locator("body").innerText());
    for (const part of [/Base · 3 ronda\(s\)/, /R1 · 4×4 · 6 por MC · Primer MC/, /R2 · Temática · Ciudad del futuro · 2 por MC · Alternar/, /R3 · 8×8 · 1 por MC · Segundo MC/, /Hasta 1 réplica\(s\) · 4×4 · 3 por MC · Sorteo/, /Mayoría · Voto secreto · Anuncio manual/]) {
      expect(part.test(joinText), `inscripción pública muestra ${part}`);
    }
    await screenshot(pub, "u06-inscripcion-publica.png", { fullPage: true });
    // Reabrir consola de organizador tras la revisión pública.
    await gotoActor(org, `${WEB}/tournament?id=${ctx.tournamentId}`);
    await page.getByRole("heading", { name: "Mesa de jueces", exact: true }).waitFor();
    await page.getByRole("button", { name: "Ver invitaciones personales", exact: true }).click();
    judgeLinks = {};
    for (const alias of BASE_TABLE) {
      const field = page.getByLabel(alias, { exact: true });
      await field.waitFor({ state: "visible" });
      const link = await field.inputValue();
      const u = new URL(link);
      expect(u.origin === WEB && u.pathname === "/tournament" && u.searchParams.get("id") === ctx.tournamentId, `invitación de ${alias} al torneo correcto`);
      expect(u.hash.includes("judge=") && u.hash.includes("&pass="), `invitación personal de ${alias} con fragmento`);
      judgeLinks[alias] = link;
    }
    log({ event: "U06", summary: "recarga conserva reglas/mesa; inscripción pública muestra 3 rondas, 9 entradas/MC y réplica; 5 invitaciones personales generadas (no se registran)" });

    await page.getByRole("button", { name: "Confirmar titulares", exact: true }).click();
    await waitFor(async () => (await getTournament(ctx.tournamentId)).registrationClosed === true, "inscripción pública cerrada");
    await page.getByRole("button", { name: "Sortear", exact: true }).click();
    await waitFor(async () => {
      const t = await getTournament(ctx.tournamentId);
      return t.drawOrder?.length === 8 && t.drawOrder.join(",") === t.participants.map((p) => p.userId).join(",");
    }, "sorteo guardado");
    for (let i = 0; i < MC.length; i++) {
      let guard = 0;
      for (;;) {
        const t = await getTournament(ctx.tournamentId);
        if (t.participants[i].alias === MC[i]) break;
        expect(guard++ < 25, `reordenar ${MC[i]} no converge`);
        const target = MC[i];
        const from = t.participants.findIndex((p) => p.alias === target);
        expect(from > i, `${target} debe estar debajo de la posición ${i}`);
        await page.getByRole("button", { name: `Subir a ${target}`, exact: true }).click();
        await waitFor(async () => {
          const fresh = await getTournament(ctx.tournamentId);
          return fresh.participants.findIndex((p) => p.alias === target) === from - 1;
        }, `subir ${target}`);
      }
    }
    const fights = page.locator("p", { hasText: "Enfrentamientos" }).locator("xpath=..");
    await fights.waitFor({ state: "visible" });
    const fightText = phaseText(await fights.innerText());
    for (const [first, second] of [["A", "B"], ["C", "D"], ["E", "F"], ["G", "H"]]) {
      expect(new RegExp(`(^|\\s)${first}\\s*vs\\s*${second}(\\s|$)`).test(fightText), `emparejamiento ${first} vs ${second}`);
    }
    await gotoActor(org, `${WEB}/tournament?id=${ctx.tournamentId}`);
    await page.getByRole("status").filter({ hasText: /Sorteo realizado/ }).waitFor();
    expect((await getTournament(ctx.tournamentId)).participants.map((p) => p.alias).join(",") === MC.join(","), "recarga conserva orden A–H y sorteo");
    await screenshot(org, "u06-cuadro-preparacion.png", { fullPage: true });
    recordResult("U06", "PASA", "Recarga conserva reglas, mesa y enlace; inscripción pública muestra entradas por ronda, réplica, privacidad y anuncio; cinco invitaciones personales generadas. Titulares confirmados, sorteo y flechas de reordenamiento dejan A–H y los cuatro cruces A–B/C–D/E–F/G–H persistidos.");
  }

  async function startAndOpenInvitations() {
    setCurrentCase("U07");
    const page = org.page;
    await page.getByRole("button", { name: "Iniciar torneo", exact: true }).click();
    await page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ timeout: 30000 });
    await waitFor(async () => (await getTournament(ctx.tournamentId)).status === "in_progress", "torneo en curso");
    tournament = await getTournament(ctx.tournamentId);
    expect(tournament.phases.length === 3 && tournament.phases.map((p) => p.name).join(",") === "Cuartos de final,Semifinal,Final", "fases de 8");
    expect(tournament.phases[0].battles.length === 4 && tournament.phases[0].battles.every((m) => m.battleId && m.mc1Id && m.mc2Id), "cuatro salas de cuartos con ambos MC");
    expect(tournament.phases[1].battles.every((m) => !m.battleId) && tournament.phases[2].battles.every((m) => !m.battleId), "solo cuatro salas jugables al iniciar");
    expect(tournament.phases[0].battleIds === undefined, "no se asume campo derivado");
    ctx.battleIds = tournament.phases[0].battles.map((m) => m.battleId);
    ctx.battleId = ctx.battleIds[0];
    await waitFor(async () => (await page.getByRole("button", { name: /^Abrir sala / }).count()) === 4, "cuatro botones Abrir sala");
    const importantErrors = (org.pageErrors || []).filter((e) => !/Warning:/.test(e) && !/favicon/.test(e));
    expect(importantErrors.length === 0, `errores de consola del organizador al iniciar: ${importantErrors.slice(0, 2).join(" | ")}`);
    await screenshot(org, "u07-cuadro-cuartos.png", { fullPage: true });
    log({ event: "U07", summary: `torneo iniciado desde UI; 4 cuartos con sala; errores relevantes=${importantErrors.length}` });
    recordResult("U07", "PASA", "Torneo iniciado desde el botón visible: cuatro cruces de cuartos con sala y ambos MC; semifinal/final sin salas hasta resolver; sin errores de consola relevantes.");

    for (const alias of BASE_TABLE) {
      const actor = judgeActor(alias);
      await gotoActor(actor, judgeLinks[alias]);
      await actor.page.getByRole("heading", { name: "Cuartos de final", exact: true }).first().waitFor({ timeout: 20000 });
      const seat = await actor.page.evaluate((tid) => sessionStorage.getItem(`seat_${tid}`), ctx.tournamentId);
      expect(!!seat && seat.includes(alias), `sesión de silla ${alias} guardada por el enlace`);
      const count = await actor.page.getByRole("button", { name: `Juzgar como ${alias}`, exact: true }).count();
      expect(count === 4, `${alias} ve cuatro plazas de cuartos (vio ${count})`);
    }
    log({ event: "U07-invitaciones", summary: "5 enlaces personales abiertos en contextos aislados; cada juez ve 4 plazas de cuartos" });
  }

  async function enterBattleViaHome(actor, battleId, alias) {
    await gotoActor(actor, `${WEB}/`);
    await actor.page.getByRole("button", { name: "Unirse a batalla", exact: true }).click();
    await actor.page.getByLabel("Código de sala", { exact: true }).fill(battleId);
    await actor.page.getByLabel("Tu alias", { exact: true }).fill(alias);
    await actor.page.getByRole("button", { name: /Unirse a la Batalla/ }).click();
    await waitFor(() => actor.page.url().includes(`/battle/${battleId}`), `${alias}: navegación a la sala`);
    await waitHydrated(actor.page);
    await waitState(actor, (b) => b.id === battleId && b.members?.some((m) => m.alias === alias), `${alias} presente en la sala como pendiente`);
  }

  async function chooseJudgeMethod(actor, def) {
    const s = await waitState(actor, (b) => b.id === ctx.battleId && b.judges?.some((j) => j.alias === actor.alias), `${actor.alias}: estado en sala`);
    const uid = judgeUidCompat(s, actor);
    expect(!!uid, `${actor.alias}: userId de juez`);
    const sheet = s.jury?.sheets?.[uid];
    const method = def.forcedMethod || METHODS[actor.alias];
    const labels = Object.values(METHOD_LABEL);
    const buttons = actor.page.getByRole("button", { name: new RegExp(`^(${labels.join("|")})$`) });
    if (def.forcedMethod) {
      expect(sheet?.method === def.forcedMethod, `${actor.alias}: fase impone ${def.forcedMethod}`);
      expect((await buttons.count()) === 0, `${actor.alias}: sin botones de método con método impuesto`);
    } else if (sheet) {
      expect(sheet.method === method, `${actor.alias}: preferencia de método ${method} restaurada`);
      expect((await actor.page.getByRole("button", { name: METHOD_LABEL[method], exact: true }).getAttribute("aria-pressed")) === "true", `${actor.alias}: método marcado sin tocar`);
    } else {
      await beat(actor);
      await actor.page.getByRole("button", { name: METHOD_LABEL[method], exact: true }).click();
      await waitFor(() => ownSheet(actor.state, actor)?.method === method, `${actor.alias} elige ${METHOD_LABEL[method]}`);
    }
  }
  function judgeUidCompat(state, actor) {
    const member = state?.members?.find((m) => m.alias === actor.alias);
    return member?.userId || state?.judges?.find((j) => j.alias === actor.alias)?.id;
  }
  async function configureUiLayouts() {
    const alba = ctx.actors.J1;
    await alba.page.setViewportSize({ width: 390, height: 844 });
    await waitFor(() => layoutPressed(alba, "Táctil"), "Alba automático Táctil");
    await beat(alba);
    await alba.page.getByRole("button", { name: "Compacta", exact: true }).click();
    await waitFor(() => ownSheet(alba.state, alba)?.layout === "Compacta", "Alba fija Compacta");
    const bruno = ctx.actors.J2;
    await bruno.page.setViewportSize({ width: 900, height: 1024 });
    await waitFor(() => layoutPressed(bruno, "Compacta"), "Bruno automático Compacta");
    await beat(bruno);
    await bruno.page.getByRole("button", { name: "Profesional", exact: true }).click();
    await waitFor(() => ownSheet(bruno.state, bruno)?.layout === "Profesional", "Bruno fija Profesional");
  }
  function notesShapeForRound(round) {
    return [8, 4, 4][round];
  }
  function assertUiNotesComplete(def) {
    for (const alias of def.table) {
      const actor = judgeActor(alias);
      const sheet = ownSheet(actor.state, actor);
      expect(!!sheet, `${alias}: planilla propia`);
      if (sheet.method === "fms") {
        for (let r = 0; r < 3; r++) for (let m = 0; m < 2; m++) {
          const count = notesShapeForRound(r);
          expect(Object.keys(sheet.notes || {}).filter((k) => k.startsWith(`${r}-${m}-`)).length === count,
            `${alias}: FMS R${r + 1} MC${m + 1} con ${count} casillas completas`);
        }
      } else if (sheet.method === "wins" || sheet.method === "sum") {
        expect(Object.keys(sheet.notes || {}).length === 6, `${alias}: seis notas de ronda completas`);
      } else {
        expect(sheet.method === "free" && Object.keys(sheet.notes || {}).length === 0, `${alias}: voto libre sin notas`);
      }
    }
  }

  async function waitHostTurn(round, alias, timeout = 16000) {
    const pid = participantIdOf(host.state || {}, alias);
    return waitState(host, (b) => b.id === ctx.battleId && b.currentRound === round && b.currentTurn === pid &&
      (b.roundPhase === "mc1_turn" || b.roundPhase === "mc2_turn") && b.participants?.find((p) => p.userId === pid)?.alias === alias,
    `R${round} turno de ${alias}`, timeout);
  }
  async function clickCompleteEntryUi(bid, activeAlias, round) {
    await waitHostTurn(round, activeAlias);
    const button = host.page.getByRole("button", { name: "Entrada completada", exact: true });
    await button.waitFor({ state: "visible" });
    expect(!(await button.isDisabled()), `Entrada completada habilitada para ${activeAlias}`);
    const token = host.state.phaseToken;
    await button.click();
    await waitFor(() => host.state?.id === bid && host.state.phaseToken !== token, `${activeAlias}: transición tras Entrada completada`, 8000);
  }

  async function driveEntriesUi(def, bid, roundSpecs, { totalRounds = 3, hooks = {} } = {}) {
    const hostAlias = host.alias;
    expect(hostAlias === "Voz", "Host de la copa");
    let lastRound = 0;
    for (const spec of roundSpecs) {
      const { round, perMc, order } = spec;
      let turnIndex = 0;
      for (let pair = 0; pair < perMc; pair++) {
        for (const alias of order) {
          await waitHostTurn(round, alias);
          const s = host.state;
          expect(s.mode.entriesPerParticipant === perMc, `R${round}: entradas configuradas ${perMc}`);
          const pid = participantIdOf(s, alias);
          const remainingBefore = s.entriesRemaining?.[pid];
          expect(remainingBefore > 0, `R${round} ${alias}: quedan entradas antes de completar`);
          const info = { round, active: alias, entry: pair + 1, perMc, turnIndex, order, first: def.pair[0], second: def.pair[1] };
          if (hooks.beforeTurn) await hooks.beforeTurn(s, info);
          await clickCompleteEntryUi(bid, alias, round);
          await waitFor(() => {
            const current = host.state;
            if (!current || current.id !== bid) return false;
            return current.entriesRemaining?.[pid] === remainingBefore - 1;
          }, `R${round} ${alias}: entrada decrementada`, 8000);
          if (hooks.afterComplete) await hooks.afterComplete(host.state, info);
          turnIndex++;
        }
      }
      lastRound = round;
      if (round < totalRounds) {
        await waitState(host, (b) => b.id === bid && b.currentRound === round && b.roundPhase === "round_result", `R${round}: cierre intermedio`, 15000);
        const next = host.page.getByRole("button", { name: "Siguiente ronda", exact: true });
        await next.waitFor({ state: "visible" });
        await next.click();
        await waitState(host, (b) => b.id === bid && b.currentRound === round + 1 && b.roundPhase === "countdown", `R${round + 1}: cuenta previa`, 12000);
        // La pausa visual/transición la controla el sistema; no se emite nada por socket.
        await sleep(4250);
      }
    }
    expect(lastRound === totalRounds, `${totalRounds} rondas por entradas completadas`);
    await waitState(host, (b) => b.id === bid && b.currentRound === totalRounds && b.roundPhase === "voting", "votación final tras las rondas", 15000);
  }

  async function playUiMatch(def) {
    currentDef = def;
    setCurrentCase(def.caseId);
    const info = await ensureBattleExists(def);
    const bid = info.battleId;
    ctx.battleId = bid;
    if (!ctx.battleIds.includes(bid)) ctx.battleIds.push(bid);
    log({ event: "cruce-ui", summary: `${def.caseId}: ${def.pair[0]} vs ${def.pair[1]} sala=${bid}; mesa=${def.table.join("/")}` });

    await openOrganizerRoom(def, bid);
    const orgState = await waitState(org, (b) => b.id === bid && b.status === "lobby", `${def.caseId}: lobby del organizador`);
    expect(orgState.judges.length === 0, `${def.caseId}: la sala nueva no hereda jueces`);
    expect((orgState.jury?.sheets && Object.keys(orgState.jury.sheets).length) === 0, `${def.caseId}: sala nueva sin planillas`);
    expect(!orgState.preview && orgState.roundResults.length === 0, `${def.caseId}: sala nueva sin vista previa ni resultado`);
    expect(orgState.mode.plan?.rounds?.map((r) => r.entry?.entries).join(",") === "6,2,1", `${def.caseId}: plan 6/2/1 en la sala`);
    expect(orgState.mode.plan?.tie?.entry?.entries === 3, `${def.caseId}: réplica de 3 por MC en la sala`);
    expect(orgState.mode.votingSystem === "free_vote" && orgState.mode.manualAnnouncement === true && orgState.mode.liveVotes !== true, `${def.caseId}: voto secreto/manual y jurado individual`);
    expect(orgState.mode.plan?.rounds?.[0]?.entry?.prompt === undefined && orgState.mode.plan?.rounds?.[1]?.entry?.prompt === "Ciudad del futuro", `${def.caseId}: consigna R2 conservada`);
    // Host y público entran por la portada con el código de sala; luego el organizador asigna sus roles.
    await enterBattleViaHome(host, bid, "Voz");
    await enterBattleViaHome(pub, bid, "Grada");
    await assignMemberRole("Voz", "host", /Host$/);
    await assignMemberRole("Grada", "spectator", /Público$/);
    await waitState(host, (b) => b.id === bid && b.members?.some((m) => m.alias === "Voz" && m.roles?.includes("host")), "host reconoce su rol");
    await waitState(pub, (b) => b.id === bid && b.members?.some((m) => m.alias === "Grada" && m.roles?.includes("spectator")), "público reconoce su rol");

    // Mesa incompleta: entra una plaza menos; el botón de inicio debe estar deshabilitado.
    for (const alias of def.table.slice(0, -1)) await joinJudgeViaCard(judgeActor(alias), def, bid);
    const startButton = org.page.getByRole("button", { name: "Iniciar batalla", exact: true });
    await startButton.waitFor({ state: "visible" });
    await waitFor(async () => await startButton.isDisabled(), `${def.caseId}: inicio bloqueado con una plaza ausente`);
    await joinJudgeViaCard(judgeActor(def.table[def.table.length - 1]), def, bid);
    await waitState(org, (b) => b.id === bid && b.judges.length === def.table.length && b.judges.every((j) => def.table.includes(j.alias)), `${def.caseId}: mesa completa`);
    await waitFor(async () => await startButton.isDisabled(), `${def.caseId}: inicio bloqueado con jueces sin preparar`);
    expect(await startButton.isDisabled(), `${def.caseId}: el botón de inicio sigue deshabilitado sin preparación`);
    log({ event: "U08-bloqueo", summary: `${def.caseId}: con una plaza ausente y luego con mesa completa sin preparar, Iniciar batalla permanece deshabilitado; la sala no inició` });

    if (def.caseId === "S1") {
      for (const excluded of ["J2", "J4"]) {
        const actor = ctx.actors[excluded];
        await gotoActor(actor, `${WEB}/tournament?id=${ctx.tournamentId}`);
        await actor.page.getByRole("heading", { name: "Semifinal", exact: true }).first().waitFor();
        const { section } = matchCard(actor.page, "Semifinal", 0);
        expect((await section.getByRole("button", { name: `Juzgar como ${actor.alias}`, exact: true }).count()) === 0, `${actor.alias} excluido de Semifinal sin botón`);
      }
      log({ event: "U09-exclusion", summary: "Bruno y Dante no ven Juzgar como en Semifinal" });
    }
    for (const alias of def.table) await chooseJudgeMethod(judgeActor(alias), def);
    if (def.caseId === "C1") await configureUiLayouts();
    if (def.caseId === "F") {
      for (const [key, alias] of KEYS.map((k, i) => [k, JUDGES[i]])) {
        const actor = ctx.actors[key];
        const sheet = ownSheet(actor.state, actor);
        expect(sheet?.method === METHODS[alias], `Final: ${alias} recupera método ${METHODS[alias]}`);
        if (alias === "Alba" || alias === "Bruno") {
          const layout = alias === "Alba" ? "Compacta" : "Profesional";
          expect(sheet?.layout === layout, `Final: ${alias} recupera diseño ${layout}`);
          expect(await layoutPressed(actor, layout), `Final: botón ${layout} marcado para ${alias}`);
        }
      }
      log({ event: "U09-final", summary: "Final recupera los 5 métodos y los diseños Compacta/Profesional de Alba/Bruno" });
    }
    if (def.caseId === "C2" || def.caseId === "C3" || def.caseId === "C4") {
      // Las preferencias se conservan en cada cruce nuevo sin tocarlas.
      for (const alias of def.table) {
        expect(ownSheet(judgeActor(alias).state, judgeActor(alias))?.method === METHODS[alias], `${def.caseId}: ${alias} prefiere ${METHODS[alias]}`);
      }
    }
    for (const alias of def.table) await markReady(judgeActor(alias));
    await waitFor(async () => {
      const s = org.state;
      return s?.id === bid && s.progress?.length === def.table.length && s.progress.every((p) => p.ready);
    }, `${def.caseId}: todos preparados`);
    await checkOverflow(`lobby-${def.caseId}`);
    await screenshot(org, `${def.caseId.toLowerCase()}-lobby.png`, { fullPage: true });
    await beat(org);
    await startButton.click();
    await waitState(host, (b) => b.id === bid && b.status === "in_progress" && b.roundPhase === "countdown" && b.currentRound === 1, `${def.caseId}: inicio en host`, 15000);
    const initial = await waitState(org, (b) => b.id === bid && b.status === "in_progress" && b.roundPhase === "countdown" && b.currentRound === 1, `${def.caseId}: inicio en organizador`, 12000);
    expect(initial.judges.length === def.table.length && initial.mode.manualAnnouncement === true, `${def.caseId}: mesa activa y anuncio manual`);
    if (def.caseId === "S1" || def.caseId === "S2") expect(initial.mode.table?.method === "free" && initial.mode.table?.seats?.join(",") === SEMI_TABLE.join(","), `${def.caseId}: excepción de semifinal efectiva en la sala`);
    if (def.caseId === "C1" || def.caseId === "C2" || def.caseId === "C3" || def.caseId === "C4" || def.caseId === "F") expect(initial.mode.table?.method === undefined && initial.mode.table?.seats?.join(",") === BASE_TABLE.join(","), `${def.caseId}: mesa base con elección individual`);
    log({ event: "cruce-iniciado", summary: `${def.caseId}: inicio visible; ${def.table.length} jueces; R1/R2/R3=6/2/1 entradas por MC; manual/secreto` });
    await checkpoint(`U08-${def.caseId}`, `Mesa incompleta y sin preparar bloquean el inicio; al completar y confirmar se inició ${def.caseId} con ${def.table.length} jueces y la mesa/método efectivos esperados.`);

    const first = def.pair[0], second = def.pair[1];
    await driveEntriesUi(def, bid, [
      { round: 1, perMc: 6, order: [first, second] },
      { round: 2, perMc: 2, order: [second, first] },
      { round: 3, perMc: 1, order: [second, first] },
    ], { hooks: def.caseId === "C1" && screen ? c1TurnHooks() : {} });
    expect(host.state.currentRound === 3 && host.state.roundPhase === "voting", `${def.caseId}: votación tras 18 entradas`);
    for (const alias of def.table) {
      const s = await waitState(judgeActor(alias), (b) => b.id === bid && b.roundPhase === "voting" && b.currentRound === 3, `${def.caseId} ${alias}: votación`);
      expect(s.entriesRemaining?.[participantIdOf(s, first)] === 0 && s.entriesRemaining?.[participantIdOf(s, second)] === 0, `${def.caseId}: inventario de entradas agotado por ambos MC`);
    }
    await checkpoint(`U10-${def.caseId}`, `${def.caseId} recorrió por controles visibles R1 ${first}${second}×6, R2 ${second}${first}×2, R3 ${second}${first}×1 (18 entradas), con transiciones de ronda y contadores coherentes; quedó en votación.`);
    await screenshot(host, `${def.caseId.toLowerCase()}-votacion.png`, { fullPage: true });
    await setupInitialVoteProgress(def);

    // Planillas completas antes de confirmar.
    for (let round = 0; round < 3; round++) for (let mcIdx = 0; mcIdx < 2; mcIdx++) {
      for (const alias of def.table) {
        const pick = def.votes[alias];
        if (pick === "@replica" && METHODS[alias] === "free") continue;
        await fillNotesForMc(judgeActor(alias), round, mcIdx, pick);
      }
    }
    assertUiNotesComplete(def);
    await checkpoint(`U11-${def.caseId}`, `${def.caseId}: planillas completas antes de confirmar (FMS con 8/4/4 casillas por MC y Escena/Flow; rondas/acumulado con seis notas; libre sin planilla) y sugerencias independientes coherentes con el guion.`);

    ctx.onVoteProgress = onVoteProgress;
    let firstResult = await voteAndAnnounce(def, { organizerFallback: false });
    if (def.replica) {
      expect(firstResult.winnerId === undefined, "C3: primera instancia sin mayoría y sin avance");
      const tAfterTie = await getTournament(ctx.tournamentId);
      expect(!tAfterTie.phases[0].battles[2].winnerId, "C3: cuadro sin avance tras empate");
      if (screen) {
        const sinceTie = Date.now();
        await waitScreen("projection", /Cierre de ronda/, "C3 sin ganador antes de preparar réplica");
        await waitScreen("streaming", /Cierre de ronda/, "C3 sin ganador en streaming");
        expect(screenReads.filter((r) => r.at >= sinceTie && r.scene === "round_result").every((r) => !r.winner), "C3: ninguna lectura pública anuncia ganador en el empate");
      }
      const revBefore = host.state.jury.revision;
      const prep = host.page.getByRole("button", { name: "Preparar réplica", exact: true });
      await prep.waitFor({ state: "visible" });
      await prep.click();
      let replica = await waitState(host, (b) => b.id === bid && b.status === "replica" && b.replicaCount === 1 && b.currentRound === 1 && b.roundPhase === "countdown",
        "C3: réplica creada", 20000);
      expect(replica.jury.revision !== revBefore && replica.mode.rounds === 1 && replica.mode.votingSystem === "free_vote", "réplica nueva, una ronda y voto libre");
      expect(replica.mode.table?.seats?.join(",") === BASE_TABLE.join(","), "réplica conserva mesa de 5");
      expect(replica.progress.every((p) => p.ready && !p.voted), "réplica sin votos heredados y jueces listos");
      if (screen) {
        await waitScreen("projection", /Réplica 1/, "réplica 1 en proyección");
        await waitScreen("streaming", /Réplica 1/, "réplica 1 en streaming");
        await shotPage(screen.projection.page, "p06-replica-inicio.png");
      }
      for (const alias of def.table) {
        const actor = judgeActor(alias);
        const js = await waitState(actor, (b) => b.id === bid && b.status === "replica" && b.replicaCount === 1 && b.roundPhase === "countdown", `${alias}: réplica`);
        const sh = ownSheet(js, actor);
        expect(sh?.method === "free" && sh.ready && !sh.vote && Object.keys(sh.notes || {}).length === 0, `${alias}: planilla vacía y voto libre en réplica`);
      }
      await checkpoint("P06-setup", "C3 entró en réplica 1 nueva: una ronda, 3 entradas por MC, voto libre, revisión de jurado nueva, mesa de 5 y contadores de voto en cero.");
      // Sorteo de apertura visible de la réplica.
      const toss = host.page.getByRole("button", { name: "Lanzar moneda", exact: true });
      await toss.waitFor({ state: "visible" });
      await toss.click();
      await waitState(host, (b) => b.id === bid && !!b.mode.coin?.winner, "C3 réplica: moneda lanzada", 8000);
      await host.page.getByRole("button", { name: "Empezar", exact: true }).click();
      await waitState(host, (b) => b.id === bid && !!b.mode.coin?.opener, "C3 réplica: apertura decidida", 8000);
      replica = await waitState(host, (b) => b.id === bid && (b.roundPhase === "mc1_turn" || b.roundPhase === "mc2_turn"), "C3 réplica: primer turno", 15000);
      const openerId = replica.mode.coin.opener;
      const openerAlias = aliasOf({ participants: replica.participants }, openerId);
      const otherAlias = openerAlias === first ? second : first;
      expect(openerAlias === first || openerAlias === second, "apertura de réplica corresponde a uno de los MC");
      const replicaHooks = screen ? {
        beforeTurn: async (_s, info) => {
          for (const kind of ["projection", "streaming"]) {
            await waitFor(async () => {
              const v = await screenView(kind);
              return v.active === info.active && has(v, "Réplica 1") && new RegExp(`Entrada\\s+${info.entry}\\s*/\\s*3`, "i").test(v.text);
            }, `${kind}: réplica entrada ${info.entry}/3 de ${info.active}`, 14000);
          }
        },
      } : {};
      await driveEntriesUi(def, bid, [{ round: 1, perMc: 3, order: [openerAlias, otherAlias] }], { totalRounds: 1, hooks: replicaHooks });
      // Tras 6 entradas de réplica la fase es voting (currentRound=1).
      await waitFor(() => host.state?.id === bid && host.state.status === "replica" && host.state.roundPhase === "voting", "C3 réplica: votación tras 6 entradas", 15000);
      if (screen) {
        for (const kind of ["projection", "streaming"]) {
          await waitScreen(kind, /Réplica 1/, `${kind}: réplica en votación`);
          await waitScreen(kind, /0 \/ 5 votos/, `${kind}: progreso de votos de réplica reiniciado`);
        }
        await shotPage(screen.streaming.page, "p06-replica-votacion.png");
      }
      await checkpoint("U10-C3-replica", `C3 réplica: moneda lanzada y apertura alternada ${openerAlias}/${otherAlias}×3; seis entradas completadas por controles visibles hasta votación.`);
      await voteAndAnnounce(def, { replica: true, organizerFallback: false });
      const finishedReplica = await waitState(host, (b) => b.id === bid && b.roundPhase === "round_result" && b.status === "replica", "C3 réplica: resultado anunciado", 12000);
      expect(finishedReplica.roundResults.at(-1)?.winnerId === participantIdOf(finishedReplica, def.target), "C3 réplica: E vence 3–2");
    }
    if (def.caseId === "C1" && screen) {
      const details = await ensureConsole();
      expect((await screen.projection.page.locator("#screen .pair .lime").count()) === 0, "P11: el cuadro sigue sin ganador oficial antes de continuar");
      log({ event: "P11-antes", summary: "cuadro público antes del anuncio: A–B presentes y ningún ganador oficial marcado" });
      await shotPage(screen.projection.page, "p11-cuadro-antes-de-continuar.png");
    }
    const continueButton = host.page.getByRole("button", { name: "Continuar al resultado", exact: true });
    await continueButton.waitFor({ state: "visible" });
    await continueButton.click();
    await waitFor(() => {
      return host.state?.id === bid && host.state.status === "finished" &&
        def.table.every((alias) => judgeActor(alias).state?.id === bid && judgeActor(alias).state?.status === "finished");
    }, `${def.caseId}: batalla finalizada`, 15000);
    await waitFor(async () => {
      const t = await getTournament(ctx.tournamentId);
      return t.phases[def.phaseIndex].battles[def.matchIndex].winnerId === t.participants.find((p) => p.alias === def.target).userId;
    }, `${def.caseId}: ${def.target} en el cuadro`, 16000);
    const updated = await assertPostMatch(def);
    assertNoPrivacyViolations(`${def.caseId} cierre`);
    if (def.caseId === "C1" && screen) {
      await waitFor(async () => (await screen.projection.page.locator("#screen .pair .lime").allInnerTexts()).join(" ").includes("A"), "P11: cuadro público actualiza ganador oficial A tras el anuncio", 12000);
      const streamingLime = (await screen.streaming.page.locator("#screen .pair .lime").allInnerTexts()).join(" ");
      await waitFor(async () => ((await screen.streaming.page.locator("#screen .pair .lime").allInnerTexts()).join(" ")).includes("A"),
        "P11: cuadro en streaming marca ganador oficial A", 8000);
      await shotPage(screen.projection.page, "p11-cuadro-despues-anuncio.png");
      await shotPage(screen.streaming.page, "p11-cuadro-despues-anuncio-streaming.png");
      const details = await ensureConsole();
      await details.getByRole("button", { name: "En directo", exact: true }).click();
      log({ event: "P11", summary: "cuadro público y streaming marcaron A como ganador oficial tras el anuncio/continuación; vuelta a En directo" });
    }
    await checkpoint(`U12-${def.caseId}`, `${def.caseId}: confirmaciones individuales por jueces y anuncio manual del host, sin ganador público antes del anuncio; una única transición y clasificación de ${def.target}.`);
    recordResult(def.caseId, "PASA", `${def.caseId} ${def.pair[0]} vs ${def.pair[1]}: ${def.target} avanza con ${def.table.length} jueces${def.replica ? "; C3 empató 2–2–1, réplica por sorteo con 6 entradas visibles y voto libre 3–2" : ""}; ${def.target} ocupa una única plaza.`);
    if (def.caseId === "C4") await screenshot(org, "cuadro-tras-cuartos-ui.png", { fullPage: true }).catch(() => {});
    return updated;
  }

  async function checkpoint(id, summary) {
    // Evita duplicar filas si se repite una ejecución parcial.
    if (!ctx.uiPublicCheckpoints) ctx.uiPublicCheckpoints = new Set();
    const key = id + "|" + ctx.runId;
    if (ctx.uiPublicCheckpoints.has(key)) return;
    ctx.uiPublicCheckpoints.add(key);
    recordResult(id, "PASA", summary);
  }

  try {
    const resumeId = process.env.M03_UI_RESUME_ID?.trim();
    if (resumeId) {
      const tokenRow = psql(`SELECT admin_token FROM tournaments WHERE id='${resumeId}';`);
      adminToken = tokenRow.trim();
      ctx.tournamentId = resumeId;
      ctx.tournamentName = (await getTournament(resumeId)).name;
      await gotoActor(org, `${WEB}/tournament`);
      await org.page.evaluate(([id, token]) => sessionStorage.setItem(`tournament_admin_${id}`, token), [resumeId, adminToken]);
    } else {
    await createFromInterface();
    await configureSemifinalException();
    await confirmSortAndReorder();
    await startAndOpenInvitations();
    await openPublicOutputs();
    await checkScreenResponsiveP12();
    const list = schedule();
    for (const def of list) {
      if (def.caseId === "F") await setAutoTrackingBeforeFinal();
      await playUiMatch(def);
      if (def.caseId === "C1" && screen) {
        expect(ctx.screenProgress?.C1?.join(",") === "0/5,1/5,2/5,3/5,4/5,5/5", `P07 C1 progreso ${ctx.screenProgress?.C1?.join(",")}`);
        expect(ctx.p12?.transparent === true, "P12: transparencia comprobada durante el turno de C1");
        recordResult("P05", "PASA", "En C1, ambas salidas mostraron en cada turno quién estaba al micro, ronda/formato, la consigna de R2, la entrada actual y el total por MC; los 18 turnos siguieron la apertura y el cambio de turno reales, con reinicio del contador en R2 y R3.");
        recordResult("P09", "PASA", "Pausa técnica desde la consola cambió sólo la imagen en ambas salidas; el token y estado de la sala no cambiaron, el host avanzó una entrada y al volver a «En directo» las salidas coincidieron con el turno vigente.");
        recordResult("P10", "PASA", "Se desconectó únicamente el contexto de proyección con consola y streaming activos: mostró «Reconectando», la sala avanzó y al restablecer la red recuperó el turno vigente sin recargar ni repetir anuncios.");
        recordResult("P12", "PASA", `Proyección en 1280×720 y 1920×1080 y consola en 390×844 y 1366×768 sin recortes, controles fuera de ancho ni desbordamiento horizontal; doble clic en proyección activó pantalla completa=${ctx.p12.fullscreen}; streaming con body y #screen transparentes (${"rgba(0, 0, 0, 0)"}), sin .center durante el turno y zona central libre comprobada con elementFromPoint; PNG con omitBackground guardado.`);
        assertScreenReads("C1");
      }
      if (def.caseId === "C3") {
        recordResult("P06", "PASA", "C3: antes de la réplica no hubo ganador público; al prepararla apareció «Réplica 1», una ronda, entradas 1/3..3/3 visibles, seis entradas completadas y progreso de votos reiniciado a 0/5 en ambas salidas antes de las nuevas confirmaciones.");
      }
      if (def.caseId === "S1") {
        expect(ctx.screenProgress?.S1?.join(",") === "0/3,1/3,2/3,3/3", `P07 S1 progreso ${ctx.screenProgress?.S1?.join(",")}`);
      }
      if (def.caseId === "F" && screen) {
        await waitScreen("projection", /Campeón/, "coronación en proyección");
        await waitScreen("streaming", /Campeón/, "coronación en streaming");
        const cp = await screenView("projection");
        const cs = await screenView("streaming");
        expect(cp.active === "A" && has(cs, "A"), "A campeón visible en ambas salidas");
        expect(!has(cp, "H segundo") && !has(cs, "H segundo"), "la coronación pública no inventa subtítulo");
        await shotPage(screen.projection.page, "p11-coronacion-proyeccion.png");
        await shotPage(screen.streaming.page, "p11-coronacion-streaming.png");
        log({ event: "P11-coronacion", summary: "ambas salidas independientes muestran Campeón A tras la final, sin acción manual" });
      }
    }
    expect(ctx.screenProgress?.C1?.join(",") === "0/5,1/5,2/5,3/5,4/5,5/5", "P07 C1 0/5..5/5");
    expect(ctx.screenProgress?.S1?.join(",") === "0/3,1/3,2/3,3/3", "P07 S1 0/3..3/3");
    recordResult("P07", "PASA", "Ambas salidas mostraron el progreso 0/5→1/5→2/5→3/5→4/5→5/5 en C1 y 0/3→1/3→2/3→3/3 en S1; con el último voto se detuvieron en «Esperando anuncio», se observaron dos lecturas waiting correctas por turno y al recargar streaming permaneció sin ganador ni marcador anticipado.");
    assertScreenReads("cierre del recorrido");
    }

    setCurrentCase("U13");
    await gotoActor(org, `${WEB}/tournament?id=${ctx.tournamentId}`);
    await org.page.getByText("Campeón del torneo", { exact: true }).waitFor({ timeout: 20000 });
    tournament = await getTournament(ctx.tournamentId);
    expect(tournament.status === "finished" && tournament.winnerId === tournament.participants.find((p) => p.alias === "A").userId, "A campeón único");
    expect(tournament.participants.filter((p) => p.eliminated).length === 7, "siete eliminados");
    expect(tournament.phases.flatMap((p) => p.battles).every((m) => !!m.winnerId), "siete cruces resueltos");
    await org.page.getByText("Recorrido del campeón", { exact: true }).click();
    await org.page.getByText("Estadísticas por MC", { exact: true }).click();
    const finishText = phaseText(await org.page.locator("body").innerText());
    expect(/A · 3 G · 0 P/.test(finishText), "A suma tres victorias");
    expect(/H · 2 G · 1 P/.test(finishText), "H suma dos victorias y una derrota");
    expect(/7 cruces · 3 victorias del campeón/.test(finishText), "resumen 7 cruces y 3 victorias");
    expect(/2\.º H/.test(finishText), "subcampeón H visible");
    expect(/Victoria ante B/.test(finishText) && /Victoria ante D/.test(finishText) && /Victoria ante H/.test(finishText), "recorrido del campeón A: B, D y H");
    const printButton = org.page.getByRole("button", { name: "Imprimir resultados", exact: true });
    // La acción de impresión se verifica sin abrir el diálogo del sistema.
    await org.page.evaluate(() => { window.__m03PrintCalled = 0; window.print = () => { window.__m03PrintCalled++; }; });
    await printButton.click();
    expect(await org.page.evaluate(() => window.__m03PrintCalled) === 1, "botón de impresión invoca window.print");
    await gotoActor(pub, `${WEB}/tournament?id=${ctx.tournamentId}`);
    await pub.page.getByText("Campeón del torneo", { exact: true }).waitFor({ timeout: 20000 });
    await pub.page.getByText("Recorrido del campeón", { exact: true }).click();
    await pub.page.getByText("Estadísticas por MC", { exact: true }).click();
    const pubText = phaseText(await pub.page.locator("body").innerText());
    expect(/A · 3 G · 0 P/.test(pubText) && /H · 2 G · 1 P/.test(pubText), "público ve estadísticas de A y H");
    expect((await pub.page.getByRole("button", { name: /^Abrir sala / }).count()) === 0, "público sin controles administrativos");
    await screenshot(org, "u13-campeon-organizador.png", { fullPage: true });
    await screenshot(pub, "u13-campeon-publico.png", { fullPage: true });
    await checkOverflow("final-ui-public");
    recordResult("U13", "PASA", "Cierre verificado desde organizador y público: A campeón único, H subcampeón, recorrido A–B/A–D/A–H, siete cruces, siete eliminados, A 3G y H 2G–1P; recarga persistente, impresión invocada y capturas guardadas.");

    const extra = await runU14Variants();
    if (process.env.M03_UI_STOP_AFTER_U14 === "1") {
      log({ event: "DEBUG-UI-TAIL", summary: `corte de depuración tras U14 con torneo base ${ctx.tournamentId}` });
      return;
    }
    assertScreenReads("P08 secreto");
    expect((ctx.liveScreenErrors || []).length === 0, "P08: lectura del evento en vivo sin campos privados");
    recordResult("P08", "PASA", "En voto secreto (torneo principal) y en vivo (copa adicional FMS): se observaron respuestas reales de lectura y el DOM de las salidas. Cada escena usó sólo campos permitidos (title, sponsor, names, phase, replica, scene y, según escena, round/rounds/format/prompt/active/entries/entry/votes/total/winner/scores/bracket). No aparecieron votos individuales, ids de jueces, planillas, notas, métodos, diseños, tokens ni sesiones; ningún ganador apareció antes del anuncio.");
    recordResult("P11", "PASA", "Antes del anuncio, el cuadro público de cuartos no marcó ganador oficial; tras anunciar y continuar apareció A como ganador oficial en proyección y streaming. La consola volvió a «En directo» y a seguimiento automático antes de la final; ambas salidas independientes mostraron «Campeón A» tras la final. En un evento adicional de 16 MC con repesca el cuadro tuvo varias páginas (1/N→2/N automáticamente) con nombres largos, acentos y eñes.");
    if (process.env.M03_UI_SKIP_P13 !== "1") {
      if (!screen) await openResumedMainOutputs();
      await checkPublicPermissionsAndRevocation(extra);
    }
    if (process.env.M03_UI_SKIP_P14 !== "1") await runIndependentJuryBattleP14();
  } finally {
    assertNoPrivacyViolations("fin ui-public");
  }
};
