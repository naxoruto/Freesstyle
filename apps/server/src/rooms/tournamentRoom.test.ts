import { describe, expect, it, vi } from "vitest";
import { getDefaultModeConfig } from "../modes/modes";
import { BattleRoomManager } from "./battleRoom";
import { TournamentRoomManager } from "./tournamentRoom";

vi.mock("./battlePersistence", () => ({
  BattlePersistence: class {
    create = vi.fn().mockResolvedValue(undefined);
    update = vi.fn().mockResolvedValue(undefined);
  },
}));

describe("TournamentRoomManager", () => {
  it("M04-03 solo abre semifinales tras cerrar los cuatro cuartos y registra al ganador una vez",()=>{
    const manager=new TournamentRoomManager(new BattleRoomManager());
    const {tournament:t,adminToken:key}=manager.createTournamentWithParticipants("Copa","manual","single_elimination",Array.from("ABCDEFGH"),{capacity:8})!;
    manager.confirmParticipants(t.id,key);
    manager.sortParticipants(t.id,key);
    manager.startTournament(t.id,key,getDefaultModeConfig("clasico"));
    const quarters=t.phases[0].battles;
    const semi=t.phases[1].battles[0];
    for(const m of quarters.slice(0,2))manager.recordBattleResult(m.battleId!,m.mc1Id!);
    expect(semi.mc2Id).toBeTruthy();
    expect(semi.battleId).toBeFalsy();
    semi.battleId="legacy";
    expect(manager.futureBattle("legacy")).toBe(true);
    expect(manager.getBattleAdminToken(t.id,key,"legacy")).toBeNull();
    delete semi.battleId;
    for(const m of quarters.slice(2))manager.recordBattleResult(m.battleId!,m.mc1Id!);
    expect(t.phases[1].battles.every(m=>!!m.battleId)).toBe(true);
    expect(manager.getBattleAdminToken(t.id,key,semi.battleId!)).toBeTruthy();
    expect(manager.recordBattleResult(semi.battleId!,semi.mc1Id!)).toBe(t);
    expect(manager.recordBattleResult(semi.battleId!,semi.mc2Id!)).toBeNull();
    expect(semi.winnerId).toBe(semi.mc1Id);
  });

  it("M04-01 devuelve al titular solo los cruces donde conserva plaza",async()=>{
    const rooms=new BattleRoomManager();
    const manager=new TournamentRoomManager(rooms);
    const {tournament:t,adminToken:key}=manager.createTournamentWithParticipants("Copa","manual","single_elimination",Array.from("ABCD"),{capacity:4})!;
    await manager.configureTable(t.id,key,{seats:["Alba"],exceptions:{}});
    manager.confirmParticipants(t.id,key);
    manager.sortParticipants(t.id,key);
    manager.startTournament(t.id,key,getDefaultModeConfig("clasico"));
    const pass=manager.invitations(t.id,key)![0].pass;
    const [first,second]=rooms.listBattles();
    expect(manager.judgeRooms(t.id,"Alba",pass)).toHaveLength(2);
    first.mode.table={...first.mode.table!,seats:["Diego"]};
    expect(manager.judgeRooms(t.id,"Alba",pass)).toEqual([second.id]);
    expect(manager.judgeRooms(t.id,"Diego",pass)).toEqual([]);
    expect(manager.invitedJudge(first.id,pass)).toBeUndefined();
  });
  it("allows public enrollment until confirmation and reports the provisional place", async () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const created = manager.createTournament("Copa", "manual", "single_elimination", { capacity: 4 })!;
    const ids: string[] = [];
    for (const alias of ["A", "B", "C", "D", "E"]) {
      const participant = await manager.joinTournament(created.tournament.id, alias);
      expect(participant).not.toBeNull();
      ids.push(participant!.userId);
    }
    expect(created.tournament.participants).toHaveLength(4);
    expect(created.tournament.suplentes).toHaveLength(1);
    expect(manager.getRegistration(created.tournament.id, ids[4])?.status).toBe("suplente");
    expect(manager.getRegistration(created.tournament.id, ids[0])?.status).toBe("titular");
    manager.updateRules(created.tournament.id, created.adminToken, getDefaultModeConfig("libre"));
    expect(manager.getRegistration(created.tournament.id, ids[0])?.modeConfig.mode).toBe("libre");
    expect(manager.getRegistration(created.tournament.id, ids[0])?.rulesUpdatedAt).toBeTruthy();
    expect(await manager.joinTournament(created.tournament.id, " ")).toBeNull();
    expect(await manager.joinTournament(created.tournament.id, "x".repeat(41))).toBeNull();
    expect(manager.confirmParticipants(created.tournament.id, created.adminToken)).not.toBeNull();
    expect(await manager.joinTournament(created.tournament.id, "F")).toBeNull();
    expect(manager.getRegistration(created.tournament.id, ids[4])?.registrationClosed).toBe(true);
    manager.startTournament(created.tournament.id, created.adminToken, getDefaultModeConfig("clasico"));
    expect(await manager.joinTournament(created.tournament.id, "F")).toBeNull();
  });

  it("does not duplicate a public registration retried with the same identifier", async () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const created = manager.createTournament("Copa", "manual", "single_elimination", { capacity: 4 })!;
    const registrationId = "a1b2c3d4-e5f6-4abc-8def-0123456789ab";
    const first = await manager.joinTournament(created.tournament.id, "A", registrationId);
    const retry = await manager.joinTournament(created.tournament.id, "A", registrationId);
    expect(retry?.userId).toBe(first?.userId);
    expect(created.tournament.participants).toHaveLength(1);
    expect(await manager.joinTournament(created.tournament.id, "B", registrationId)).toBeNull();
  });

  it("rolls back a failed public enrollment and allows a retry", async () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const created = manager.createTournament("Copa", "manual", "single_elimination", { capacity: 4 })!;
    const persistence = (manager as unknown as { persistence: { update: (tournament: unknown) => Promise<void> } }).persistence;
    const update = vi.spyOn(persistence, "update").mockRejectedValueOnce(new Error("database unavailable"));
    const registrationId = "a1b2c3d4-e5f6-4abc-8def-0123456789ab";
    await expect(manager.joinTournament(created.tournament.id, "A", registrationId)).rejects.toThrow("database unavailable");
    expect(created.tournament.participants).toHaveLength(0);
    expect(await manager.joinTournament(created.tournament.id, "A", registrationId)).toMatchObject({ userId: registrationId });
    expect(created.tournament.participants).toHaveLength(1);
    update.mockRestore();
  });
  it("creates a tournament with all participants in one operation", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const result = manager.createTournamentWithParticipants("Copa", "manual", "single_elimination", ["A", "B", "C", "D"]);
    expect(result?.tournament.participants.map(participant => participant.alias)).toEqual(["A", "B", "C", "D"]);
    expect(result?.adminToken).toBeTruthy();
  });

  it("queues the initial roster with the first tournament write", async () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const persistence = (manager as unknown as { persistence: { create: (tournament: unknown, token: string) => Promise<void> } }).persistence;
    let rosterAtWrite: string[] = [];
    const create = vi.spyOn(persistence, "create").mockImplementation(async tournament => {
      rosterAtWrite = (tournament as { participants: { alias: string }[] }).participants.map(p => p.alias);
    });
    const result = manager.createTournamentWithParticipants("Copa", "manual", "single_elimination", ["A", "B", "C", "D"]);
    expect(rosterAtWrite).toEqual(["A", "B", "C", "D"]);
    await manager.confirmCreation(result!.tournament.id);
    create.mockRestore();
  });

  it.each([4, 8])("runs the %i-player organizer flow with a substitute and final result", async capacity => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const persistence = (manager as unknown as { persistence: { create: (tournament: unknown, token: string) => Promise<void>; update: (tournament: unknown) => Promise<void> } }).persistence;
    vi.spyOn(persistence, "create").mockResolvedValue();
    vi.spyOn(persistence, "update").mockResolvedValue();
    const created = manager.createTournament(`Copa ${capacity}`, "random", "single_elimination", { capacity })!;
    await manager.confirmCreation(created.tournament.id);
    const { tournament, adminToken } = created;
    for (let index = 0; index < capacity + 1; index++) manager.addParticipant(tournament.id, adminToken, `MC ${index + 1}`);
    const absentId = tournament.participants[0].userId;
    expect(manager.substituteParticipant(tournament.id, adminToken, absentId)).toBe(tournament);
    expect(tournament.participants[0].alias).toBe(`MC ${capacity + 1}`);
    expect(manager.confirmParticipants(tournament.id, adminToken)).toBe(tournament);
    expect(manager.sortParticipants(tournament.id, adminToken)).toBe(tournament);
    const order = tournament.participants.map(p => p.userId);
    expect(manager.reorderParticipants(tournament.id, adminToken, [...order].reverse())).toBe(tournament);
    expect(manager.startTournament(tournament.id, adminToken, getDefaultModeConfig("clasico"))).toBe(tournament);
    for (const phase of tournament.phases) {
      for (const match of phase.battles) {
        expect(match.battleId).toBeTruthy();
        expect(manager.recordWinner(tournament.id, adminToken, match.battleId!, match.mc1Id!)).toBe(tournament);
      }
    }
    expect(tournament.status).toBe("finished");
    expect(tournament.winnerId).toBeTruthy();
    expect(tournament.auditLog.map(entry => entry.action)).toEqual(expect.arrayContaining(["substitute", "confirm", "sort", "reorder"]));
  });

  it("separa la carga inicial entre titulares y suplentes según la capacidad", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const result = manager.createTournamentWithParticipants("Copa", "manual", "single_elimination", ["A", "B", "C", "D", "E", "F", "G", "H"], { capacity: 4 });
    expect(result?.tournament.participants.map(participant => participant.alias)).toEqual(["A", "B", "C", "D"]);
    expect(result?.tournament.suplentes.map(participant => participant.alias)).toEqual(["E", "F", "G", "H"]);
  });

  it("rejects an invalid participant list without creating a tournament", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    expect(manager.createTournamentWithParticipants("Copa", "manual", "single_elimination", ["A", "B", "C", " "])).toBeNull();
    expect(manager.createTournamentWithParticipants("Copa", "manual", "single_elimination", ["A", "B", "C"])).toBeNull();
  });

  it("rechaza capacidad y tipo inválidos", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    expect(manager.createTournament("Copa", "random", "single_elimination", { capacity: 3 })).toBeNull();
    expect(manager.createTournament("Copa", "random", "single_elimination", { capacity: 7 })).toBeNull();
    expect(manager.createTournament("Copa", "random", "king_of_the_hill")).toBeNull();
    expect(manager.createTournament("Copa", "random", "single_elimination", { capacity: 16 })).not.toBeNull();
  });

  it("mantiene titulares y suplentes según la capacidad", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "random", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D", "E", "F"]) manager.addParticipant(tournament.id, adminToken, alias);
    expect(tournament.participants.map(participant => participant.alias)).toEqual(["A", "B", "C", "D"]);
    expect(tournament.suplentes.map(participant => participant.alias)).toEqual(["E", "F"]);
  });

  it("requiere confirmar el cupo antes de iniciar y cierra la inscripción pública", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "manual", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C"]) manager.addParticipant(tournament.id, adminToken, alias);
    expect(manager.confirmParticipants(tournament.id, adminToken)).toBeNull();
    expect(manager.startTournament(tournament.id, adminToken, getDefaultModeConfig("clasico"))).toBeNull();
    manager.addParticipant(tournament.id, adminToken, "D");
    expect(manager.confirmParticipants(tournament.id, "incorrecto")).toBeNull();
    expect(manager.confirmParticipants(tournament.id, adminToken)).toBe(tournament);
    expect(tournament.registrationClosed).toBe(true);
    expect(manager.startTournament(tournament.id, adminToken, getDefaultModeConfig("clasico"))).toBe(tournament);
  });

  it("permite mover titulares y suplentes y quitar una inscripción con autorización", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "manual", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D", "E"]) manager.addParticipant(tournament.id, adminToken, alias);
    const a = tournament.participants[0].userId;
    const e = tournament.suplentes[0].userId;
    expect(manager.moveParticipant(tournament.id, "incorrecto", e, "titular")).toBeNull();
    expect(manager.moveParticipant(tournament.id, adminToken, e, "titular")).toBe(tournament);
    expect(tournament.participants.map(participant => participant.alias)).toEqual(["A", "B", "C", "E"]);
    expect(tournament.suplentes.map(participant => participant.alias)).toEqual(["D"]);
    expect(manager.removeParticipant(tournament.id, adminToken, a)).toBe(tournament);
    expect(tournament.participants.map(participant => participant.alias)).toEqual(["B", "C", "E", "D"]);
    expect(manager.removeParticipant(tournament.id, adminToken, "desconocido")).toBeNull();
  });

  it("conserva las reglas elegidas y permite editarlas solo antes de iniciar", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const libre = getDefaultModeConfig("libre");
    const { tournament, adminToken } = manager.createTournament("Copa", "manual", "single_elimination", { capacity: 4, modeConfig: libre })!;
    expect(tournament.modeConfig?.mode).toBe("libre");
    const clasico = getDefaultModeConfig("clasico");
    expect(manager.updateRules(tournament.id, "incorrecto", clasico)).toBeNull();
    expect(manager.updateRules(tournament.id, adminToken, clasico)).toBe(tournament);
    expect(tournament.modeConfig?.mode).toBe("clasico");
    expect(tournament.rulesUpdatedAt).toBeTruthy();
    for (const alias of ["A", "B", "C", "D"]) manager.addParticipant(tournament.id, adminToken, alias);
    manager.confirmParticipants(tournament.id, adminToken);
    manager.sortParticipants(tournament.id, adminToken);
    manager.startTournament(tournament.id, adminToken, clasico);
    expect(manager.updateRules(tournament.id, adminToken, libre)).toBeNull();
    expect(tournament.phases[0].modeConfig.mode).toBe("clasico");
  });

  it("rechaza reglas incompletas y aplica el tiempo anunciado a la sala", () => {
    const battles = new BattleRoomManager();
    const manager = new TournamentRoomManager(battles);
    const rules = { ...getDefaultModeConfig("clasico"), timePerTurn: 45 };
    const created = manager.createTournament("Copa", "manual", "single_elimination", { capacity: 4, modeConfig: rules })!;
    expect(manager.updateRules(created.tournament.id, created.adminToken, { ...rules, rounds: undefined } as unknown as typeof rules)).toBeNull();
    for (const alias of ["A", "B", "C", "D"]) manager.addParticipant(created.tournament.id, created.adminToken, alias);
    manager.confirmParticipants(created.tournament.id, created.adminToken);
    manager.sortParticipants(created.tournament.id, created.adminToken);
    manager.startTournament(created.tournament.id, created.adminToken, rules);
    expect(created.tournament.phases[0].modeConfig.timePerTurn).toBe(45);
    expect(battles.createBattle(rules).mode.timePerTurn).toBe(45);
  });

  it("deja una auditoría de las correcciones de inscripción y reglas", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "manual", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D", "E"]) manager.addParticipant(tournament.id, adminToken, alias);
    manager.moveParticipant(tournament.id, adminToken, tournament.suplentes[0].userId, "titular");
    manager.removeParticipant(tournament.id, adminToken, tournament.suplentes[0].userId);
    manager.updateRules(tournament.id, adminToken, getDefaultModeConfig("libre"));
    manager.confirmParticipants(tournament.id, adminToken);
    expect(tournament.auditLog.map(entry => entry.action)).toEqual(["move", "remove", "rules", "confirm"]);
  });

  it("registra el sorteo y el reorden en la auditoría", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "manual", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D"]) manager.addParticipant(tournament.id, adminToken, alias);

    manager.confirmParticipants(tournament.id, adminToken);
    manager.sortParticipants(tournament.id, adminToken);
    expect(tournament.auditLog.some(entry => entry.action === "sort")).toBe(true);

    const ids = tournament.participants.map(participant => participant.userId);
    expect(manager.reorderParticipants(tournament.id, adminToken, [ids[1], ids[0], ids[2], ids[3]])).toBe(tournament);
    expect(tournament.participants.map(participant => participant.userId)).toEqual([ids[1], ids[0], ids[2], ids[3]]);
    expect(tournament.auditLog.some(entry => entry.action === "reorder")).toBe(true);
  });

  it("sustituye a un titular ausente por un suplente", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "random", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D", "E"]) manager.addParticipant(tournament.id, adminToken, alias);

    const absent = tournament.participants[0];
    manager.substituteParticipant(tournament.id, adminToken, absent.userId);
    expect(tournament.participants[0].alias).toBe("E");
    expect(tournament.suplentes).toHaveLength(0);
    expect(tournament.auditLog.some(entry => entry.action === "substitute")).toBe(true);
  });
  it("builds a bracket and advances winners to the final", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "manual", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D"]) manager.addParticipant(tournament.id, adminToken, alias);

    manager.confirmParticipants(tournament.id, adminToken);

    tournament.drawOrder = tournament.participants.map(participant => participant.userId);
    expect(manager.startTournament(tournament.id, adminToken, getDefaultModeConfig("clasico"))).toBe(tournament);
    expect(tournament.phases).toHaveLength(2);
    expect(tournament.phases[0].battles).toHaveLength(2);

    const [first, second] = tournament.phases[0].battles;
    expect(manager.getBattleAdminToken(tournament.id, adminToken, first.battleId!)).toBeTruthy();
    expect(manager.getBattleAdminToken(tournament.id, "invalid", first.battleId!)).toBeNull();
    manager.recordWinner(tournament.id, adminToken, first.battleId!, first.mc1Id!);
    manager.recordWinner(tournament.id, adminToken, second.battleId!, second.mc1Id!);

    expect(tournament.currentPhaseIndex).toBe(1);
    expect(tournament.phases[1].battles[0]).toMatchObject({ mc1Id: first.mc1Id, mc2Id: second.mc1Id });
    expect(tournament.phases[1].battles[0].battleId).toBeTruthy();
  });

  it("requires a power-of-two participant count", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "manual")!;
    for (const alias of ["A", "B", "C"]) manager.addParticipant(tournament.id, adminToken, alias);
    expect(manager.startTournament(tournament.id, adminToken, getDefaultModeConfig("clasico"))).toBeNull();
  });

  it("accepts automatic results from completed battle rooms", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "manual", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D"]) manager.addParticipant(tournament.id, adminToken, alias);
    manager.confirmParticipants(tournament.id, adminToken);
    manager.startTournament(tournament.id, adminToken, getDefaultModeConfig("clasico"));
    const match = tournament.phases[0].battles[0];

    expect(manager.recordBattleResult(match.battleId!, match.mc1Id!)).toBe(tournament);
    expect(match.winnerId).toBe(match.mc1Id);
  });

  it("reorders participants during setup and the bracket respects the new order", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "manual", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D"]) manager.addParticipant(tournament.id, adminToken, alias);
    const [a, b, c, d] = tournament.participants;

    manager.confirmParticipants(tournament.id, adminToken);
    tournament.drawOrder = tournament.participants.map(participant => participant.userId);
    const reordered = manager.reorderParticipants(tournament.id, adminToken, [d.userId, a.userId, b.userId, c.userId]);
    expect(reordered).toBe(tournament);
    expect(tournament.participants.map(participant => participant.alias)).toEqual(["D", "A", "B", "C"]);

    manager.startTournament(tournament.id, adminToken, getDefaultModeConfig("clasico"));
    const [first, second] = tournament.phases[0].battles;
    expect(first).toMatchObject({ mc1Id: d.userId, mc2Id: a.userId });
    expect(second).toMatchObject({ mc1Id: b.userId, mc2Id: c.userId });
  });

  it("sorts participants before starting and preserves the reviewed order when starting", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Sorteo", "random", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D"]) manager.addParticipant(tournament.id, adminToken, alias);
    manager.confirmParticipants(tournament.id, adminToken);
    const originalRandom = Math.random;
    Math.random = () => 0;
    try {
      expect(manager.sortParticipants(tournament.id, adminToken)).toBe(tournament);
    } finally {
      Math.random = originalRandom;
    }
    const reviewed = [...tournament.participants];
    expect(tournament.auditLog.at(-1)?.action).toBe("sort");
    const reversed = [...reviewed].reverse();
    expect(manager.reorderParticipants(tournament.id, adminToken, reversed.map(participant => participant.userId))).toBe(tournament);
    const finalOrder = [...tournament.participants];
    manager.startTournament(tournament.id, adminToken, getDefaultModeConfig("clasico"));
    expect(tournament.participants.map(participant => participant.userId)).toEqual(finalOrder.map(participant => participant.userId));
    expect(tournament.phases[0].battles[0]).toMatchObject({ mc1Id: reversed[0].userId, mc2Id: reversed[1].userId });
    expect(tournament.auditLog.at(-1)?.action).toBe("reorder");
  });

  it("keeps the bracket open and its draw intact when a titular changes position", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "random", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D", "E"]) manager.addParticipant(tournament.id, adminToken, alias);
    manager.confirmParticipants(tournament.id, adminToken);
    manager.sortParticipants(tournament.id, adminToken);
    const drawn = [...tournament.participants];
    expect(manager.moveParticipant(tournament.id, adminToken, drawn[1].userId, "suplente")).toBe(tournament);
    expect(tournament.registrationClosed).toBe(true);
    expect(tournament.drawOrder).toEqual(tournament.participants.map(participant => participant.userId));
    expect(tournament.auditLog.some(entry => entry.action === "move")).toBe(true);
  });

  it("cancels a confirmed tournament when a titular is removed", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "random", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D"]) manager.addParticipant(tournament.id, adminToken, alias);
    manager.confirmParticipants(tournament.id, adminToken);
    manager.sortParticipants(tournament.id, adminToken);
    expect(manager.removeParticipant(tournament.id, adminToken, tournament.participants[0].userId)).toBeNull();
    expect(manager.getTournament(tournament.id)).toBeUndefined();
  });

  it("rejects reorder with an invalid admin token", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "manual")!;
    for (const alias of ["A", "B", "C", "D"]) manager.addParticipant(tournament.id, adminToken, alias);
    const ids = tournament.participants.map(participant => participant.userId);

    expect(manager.reorderParticipants(tournament.id, "invalid-token", [...ids].reverse())).toBeNull();
    expect(tournament.participants.map(participant => participant.userId)).toEqual(ids);
  });

  it("rejects reorder once the tournament has started", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "manual", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D"]) manager.addParticipant(tournament.id, adminToken, alias);
    manager.confirmParticipants(tournament.id, adminToken);
    manager.startTournament(tournament.id, adminToken, getDefaultModeConfig("clasico"));
    const ids = tournament.participants.map(participant => participant.userId);

    expect(manager.reorderParticipants(tournament.id, adminToken, [...ids].reverse())).toBeNull();
    expect(tournament.participants.map(participant => participant.userId)).toEqual(ids);
  });

  it("clears the saved draw when titular membership changes", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "random", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D", "E"]) manager.addParticipant(tournament.id, adminToken, alias);
    manager.confirmParticipants(tournament.id, adminToken);
    manager.sortParticipants(tournament.id, adminToken);
    expect(tournament.drawOrder).toEqual(tournament.participants.map(participant => participant.userId));
    manager.removeParticipant(tournament.id, adminToken, tournament.participants[0].userId);
    expect(tournament.drawOrder).toBeUndefined();
    expect(tournament.registrationClosed).toBe(true);
  });

  it("requires confirmation and a full roster before drawing", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "random", "single_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C"]) manager.addParticipant(tournament.id, adminToken, alias);
    expect(manager.sortParticipants(tournament.id, adminToken)).toBeNull();
    manager.addParticipant(tournament.id, adminToken, "D");
    expect(manager.sortParticipants(tournament.id, adminToken)).toBeNull();
    manager.confirmParticipants(tournament.id, adminToken);
    expect(manager.sortParticipants(tournament.id, adminToken)).toBe(tournament);
    const drawOrder = [...tournament.drawOrder!];
    manager.addParticipant(tournament.id, adminToken, "Suplente");
    expect(tournament.registrationClosed).toBe(true);
    expect(tournament.drawOrder).toEqual(drawOrder);
    expect(tournament.suplentes.map(participant => participant.alias)).toContain("Suplente");
  });

  it("rejects reorder with missing, duplicate or unknown ids", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Copa", "manual")!;
    for (const alias of ["A", "B", "C", "D"]) manager.addParticipant(tournament.id, adminToken, alias);
    const ids = tournament.participants.map(participant => participant.userId);

    expect(manager.reorderParticipants(tournament.id, adminToken, ids.slice(1))).toBeNull();
    expect(manager.reorderParticipants(tournament.id, adminToken, [ids[0], ids[0], ids[1], ids[2]])).toBeNull();
    expect(manager.reorderParticipants(tournament.id, adminToken, [...ids.slice(1), "unknown-id"])).toBeNull();
    expect(tournament.participants.map(participant => participant.userId)).toEqual(ids);
  });

  it("runs a four-player double-elimination bracket and reaches the grand final", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Repesca", "manual", "double_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D"]) manager.addParticipant(tournament.id, adminToken, alias);
    const [a, b, c, d] = tournament.participants;

    manager.confirmParticipants(tournament.id, adminToken);
    tournament.drawOrder = tournament.participants.map(participant => participant.userId);
    expect(manager.startTournament(tournament.id, adminToken, getDefaultModeConfig("clasico"))).toBe(tournament);
    expect(tournament.losersPhases).toHaveLength(2);
    const [first, second] = tournament.phases[0].battles;
    manager.recordWinner(tournament.id, adminToken, first.battleId!, a.userId);
    manager.recordWinner(tournament.id, adminToken, second.battleId!, c.userId);

    const winnersFinal = tournament.phases[1].battles[0];
    expect(winnersFinal).toMatchObject({ mc1Id: a.userId, mc2Id: c.userId });
    manager.recordWinner(tournament.id, adminToken, winnersFinal.battleId!, a.userId);

    const losersRound = tournament.losersPhases![0].battles[0];
    expect(losersRound).toMatchObject({ mc1Id: b.userId, mc2Id: d.userId });
    manager.recordWinner(tournament.id, adminToken, losersRound.battleId!, b.userId);

    const losersFinal = tournament.losersPhases![1].battles[0];
    expect(losersFinal).toMatchObject({ mc1Id: b.userId, mc2Id: c.userId });
    manager.recordWinner(tournament.id, adminToken, losersFinal.battleId!, b.userId);

    expect(tournament.grandFinal).toMatchObject({ mc1Id: a.userId, mc2Id: b.userId });
    manager.recordWinner(tournament.id, adminToken, tournament.grandFinal!.battleId!, a.userId);
    expect(tournament).toMatchObject({ status: "finished", winnerId: a.userId });
  });

  it("creates a reset final when the repesca champion beats the undefeated champion", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Repesca", "manual", "double_elimination", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D"]) manager.addParticipant(tournament.id, adminToken, alias);
    manager.confirmParticipants(tournament.id, adminToken);
    manager.startTournament(tournament.id, adminToken, getDefaultModeConfig("clasico"));
    const [first, second] = tournament.phases[0].battles;
    manager.recordWinner(tournament.id, adminToken, first.battleId!, first.mc1Id!);
    manager.recordWinner(tournament.id, adminToken, second.battleId!, second.mc1Id!);
    const winnersFinal = tournament.phases[1].battles[0];
    manager.recordWinner(tournament.id, adminToken, winnersFinal.battleId!, winnersFinal.mc1Id!);
    const losersRound = tournament.losersPhases![0].battles[0];
    manager.recordWinner(tournament.id, adminToken, losersRound.battleId!, losersRound.mc1Id!);
    const losersFinal = tournament.losersPhases![1].battles[0];
    manager.recordWinner(tournament.id, adminToken, losersFinal.battleId!, losersFinal.mc1Id!);
    manager.recordWinner(tournament.id, adminToken, tournament.grandFinal!.battleId!, tournament.grandFinal!.mc2Id!);

    expect(tournament.status).toBe("in_progress");
    expect(tournament.grandFinalReset?.battleId).toBeTruthy();
    manager.recordWinner(tournament.id, adminToken, tournament.grandFinalReset!.battleId!, tournament.grandFinalReset!.mc2Id!);
    expect(tournament).toMatchObject({ status: "finished", winnerId: tournament.grandFinalReset!.mc2Id });
  });

  it("generates the standard loser bracket sizes for 8 and 16 participants", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    for (const [count, expected] of [[8, [2, 2, 1, 1]], [16, [4, 4, 2, 2, 1, 1]]] as const) {
      const { tournament, adminToken } = manager.createTournament(`Repesca ${count}`, "manual", "double_elimination", { capacity: count })!;
      for (let index = 0; index < count; index++) manager.addParticipant(tournament.id, adminToken, `MC ${index + 1}`);
      manager.confirmParticipants(tournament.id, adminToken);
      manager.sortParticipants(tournament.id, adminToken);
      expect(manager.startTournament(tournament.id, adminToken, getDefaultModeConfig("clasico"))).toBe(tournament);
      expect(tournament.losersPhases?.map(phase => phase.battles.length)).toEqual(expected);
    }
  });

  it("advances an 8-player loser bracket into the grand final", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Repesca 8", "manual", "double_elimination")!;
    for (let index = 0; index < 8; index++) manager.addParticipant(tournament.id, adminToken, `MC ${index + 1}`);
    manager.confirmParticipants(tournament.id, adminToken);
    manager.startTournament(tournament.id, adminToken, getDefaultModeConfig("clasico"));

    for (const match of tournament.phases[0].battles) manager.recordWinner(tournament.id, adminToken, match.battleId!, match.mc1Id!);
    for (const match of tournament.phases[1].battles) manager.recordWinner(tournament.id, adminToken, match.battleId!, match.mc1Id!);
    for (const match of tournament.losersPhases![0].battles) manager.recordWinner(tournament.id, adminToken, match.battleId!, match.mc1Id!);
    for (const match of tournament.losersPhases![1].battles) manager.recordWinner(tournament.id, adminToken, match.battleId!, match.mc1Id!);
    const winnersFinal = tournament.phases[2].battles[0];
    manager.recordWinner(tournament.id, adminToken, winnersFinal.battleId!, winnersFinal.mc1Id!);
    manager.recordWinner(tournament.id, adminToken, tournament.losersPhases![2].battles[0].battleId!, tournament.losersPhases![2].battles[0].mc1Id!);
    manager.recordWinner(tournament.id, adminToken, tournament.losersPhases![3].battles[0].battleId!, tournament.losersPhases![3].battles[0].mc1Id!);

    expect(tournament.grandFinal?.battleId).toBeTruthy();
  });

  it("entrega la réplica configurada a las salas del torneo y conserva mesa, excepción de fase e individualidad", async () => {
    const rooms = new BattleRoomManager();
    const manager = new TournamentRoomManager(rooms);
    const created = manager.createTournamentWithParticipants("Copa con réplica", "manual", "single_elimination", ["A", "B", "C", "D"], { capacity: 4 })!;
    const id = created.tournament.id;
    const token = created.adminToken;
    const table = { seats: ["Alba", "Bruno", "Cata"], exceptions: { Final: { seats: ["Alba", "Dante", "Eva"], method: "free" as const } } };
    expect(await manager.configureTable(id, token, table)).toBeTruthy();
    manager.confirmParticipants(id, token);
    manager.sortParticipants(id, token);
    const mode = { ...getDefaultModeConfig("clasico"), rounds: 3, votingSystem: "free_vote" as const, individual: true, liveVotes: false, manualAnnouncement: true };
    manager.updateRules(id, token, mode);
    const replica = { enabled: true, maxReplicas: 1, tieRange: 0, mode: { ...mode, rounds: 1 } };
    const tournament = manager.startTournament(id, token, mode, replica)!;
    const battles = () => rooms.listBattles().filter((battle) => battle.mode.table?.tournamentId === id);

    const firstPhase = battles().filter((battle) => battle.mode.table?.phase === tournament.phases[0].name);
    expect(firstPhase).toHaveLength(2);
    for (const battle of firstPhase) {
      expect(battle.replicaConfig).toMatchObject({ enabled: true, maxReplicas: 1, tieRange: 0 });
      expect(battle.replicaConfig?.mode).toMatchObject({
        table: { tournamentId: id, phase: "Semifinal", seats: ["Alba", "Bruno", "Cata"] },
        individual: true, liveVotes: false, manualAnnouncement: true, rounds: 1, votingSystem: "free_vote", exhibition: false,
      });
    }

    // Con mesa configurada las salas informan el ganador oficial; recordWinner está reservado al flujo clásico.
    for (const match of tournament.phases[0].battles) expect(manager.recordBattleResult(match.battleId!, match.mc1Id!)).toBeTruthy();
    const finalBattle = battles().find((battle) => battle.mode.table?.phase === "Final");
    expect(finalBattle).toBeTruthy();
    expect(finalBattle?.replicaConfig?.enabled).toBe(true);
    expect(finalBattle?.replicaConfig?.mode).toMatchObject({
      table: { phase: "Final", seats: ["Alba", "Dante", "Eva"], method: "free" },
      individual: true, liveVotes: false, manualAnnouncement: true,
    });
  });

  it("mantiene el torneo en curso hasta resolver el tercer puesto (flujo clásico sin mesa)", () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const { tournament, adminToken } = manager.createTournament("Tercer puesto", "manual", "with_third_place", { capacity: 4 })!;
    for (const alias of ["A", "B", "C", "D"]) manager.addParticipant(tournament.id, adminToken, alias);
    manager.confirmParticipants(tournament.id, adminToken);
    const started = manager.startTournament(tournament.id, adminToken, getDefaultModeConfig("clasico"))!;
    const [semi1, semi2] = started.phases[0].battles;
    const byAlias = (alias: string) => started.participants.find((p) => p.alias === alias)!;
    expect(manager.recordWinner(tournament.id, adminToken, semi1.battleId!, byAlias("A").userId)).toBe(tournament);
    expect(manager.recordWinner(tournament.id, adminToken, semi2.battleId!, byAlias("C").userId)).toBe(tournament);
    const final = started.phases[1].battles[0];
    expect(manager.recordWinner(tournament.id, adminToken, final.battleId!, byAlias("A").userId)).toBe(tournament);
    // El finalista ya es campeón, pero el tercer puesto sigue pendiente y debe poder jugarse.
    expect(tournament.thirdPlaceMatch?.mc1Id).toBe(byAlias("B").userId);
    expect(tournament.thirdPlaceMatch?.mc2Id).toBe(byAlias("D").userId);
    expect(tournament.thirdPlaceMatch?.battleId).toBeTruthy();
    expect(tournament.status).toBe("in_progress");
    expect(tournament.winnerId).toBe(byAlias("A").userId);
    expect(manager.recordWinner(tournament.id, adminToken, tournament.thirdPlaceMatch!.battleId!, byAlias("D").userId)).toBe(tournament);
    expect(tournament.thirdPlaceMatch?.winnerId).toBe(byAlias("D").userId);
    expect(tournament.status).toBe("finished");
    expect(tournament.winnerId).toBe(byAlias("A").userId);
  });
});
