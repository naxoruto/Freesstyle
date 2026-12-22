import { describe, expect, it, vi } from "vitest";
import { getDefaultModeConfig } from "../modes/modes";
import { BattleRoomManager } from "./battleRoom";
import { TournamentRoomManager } from "./tournamentRoom";

describe("E15 · fallos simulados de la capa de persistencia", () => {
  it("no cambia la mesa en memoria si falla el guardado y el reintento persiste una sola vez", async () => {
    const manager = new TournamentRoomManager(new BattleRoomManager());
    const persistence = manager["persistence"];
    const create = vi.spyOn(persistence, "create").mockResolvedValue(undefined);
    const created = manager.createTournament("Copa E15", "manual", "single_elimination", { capacity: 4 })!;
    await manager.confirmCreation(created.tournament.id);
    create.mockRestore();

    let stored: unknown;
    let failNext = true;
    const update = vi.spyOn(persistence, "update").mockImplementation(async (tournament) => {
      const snapshot = structuredClone(tournament);
      if (failNext) {
        failNext = false;
        throw new Error("fallo simulado de escritura de mesa");
      }
      stored = snapshot;
    });
    const table = { seats: ["Alba"], exceptions: {} };

    await expect(manager.configureTable(created.tournament.id, created.adminToken, table)).rejects.toThrow("fallo simulado");
    expect(manager.getTournament(created.tournament.id)?.judgeTable).toBeUndefined();
    expect(stored).toBeUndefined();
    expect(update).toHaveBeenCalledTimes(1);

    const retried = await manager.configureTable(created.tournament.id, created.adminToken, table);
    expect(retried?.judgeTable).toEqual(table);
    expect(stored).toMatchObject({ id: created.tournament.id, judgeTable: table });
    expect(update).toHaveBeenCalledTimes(2);
    // Una única mesa guardada: el reintento no duplica ni deja una versión parcial.
    expect(JSON.stringify(stored).match(/"judgeTable"/g)).toHaveLength(1);

    // "Reinicio": nueva instancia que carga el último estado confirmado en almacenamiento.
    const reloaded = new TournamentRoomManager(new BattleRoomManager());
    vi.spyOn(reloaded["persistence"], "loadActive").mockResolvedValue([
      { tournament: structuredClone(stored) as never, adminToken: created.adminToken },
    ]);
    await reloaded.loadTournamentsFromDb();
    expect(reloaded.getTournament(created.tournament.id)?.judgeTable).toEqual(table);
    update.mockRestore();
  });

  it("no confirma un voto cuya escritura falla; tras reintentar hay un único voto y ninguna confirmación falsa", async () => {
    const manager = new BattleRoomManager();
    const mode = {
      ...getDefaultModeConfig("clasico"),
      rounds: 1, timerMode: "manual" as const, turnStructure: "one_way" as const, entriesPerParticipant: 1,
      votingSystem: "free_vote" as const, individual: true, manualAnnouncement: true, liveVotes: false,
    };
    const battle = await manager.createBattleDurably(mode);
    const adminToken = manager.getAdminToken(battle.id)!;
    expect(manager.joinBattle(battle.id, "e15-admin", { id: "e15-admin", name: "Admin", alias: "Admin", role: "admin" }, adminToken)).toBeTruthy();
    expect(manager.joinBattle(battle.id, "e15-mc1", { id: "mc1", name: "A", alias: "A", role: "participant" })).toBeTruthy();
    expect(manager.joinBattle(battle.id, "e15-mc2", { id: "mc2", name: "B", alias: "B", role: "participant" })).toBeTruthy();
    expect(manager.joinBattle(battle.id, "e15-judge", { id: "e15-judge", name: "Juez", alias: "Juez", role: "judge" })).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 120));

    const revision = battle.jury!.revision;
    const prepare = async (ready: boolean) => manager.juryAction("e15-judge", { action: "prepare", method: "free", ready, revision } as never);
    expect(await prepare(false)).toBeUndefined();
    expect(await prepare(true)).toBeUndefined();
    expect(manager.startBattle("e15-admin")).toHaveProperty("battle");
    for (let i = 0; i < 8 && battle.roundPhase !== "voting"; i++) manager.nextPhase(battle.id);
    expect(battle.roundPhase).toBe("voting");
    const persistedBeforeVote = await manager["persistence"].findById(battle.id);
    expect(persistedBeforeVote?.jury?.sheets["e15-judge"]?.vote).toBeUndefined();
    expect(persistedBeforeVote?.jury?.sheets["e15-judge"]?.ready).toBe(true);

    // Falla la escritura del voto: la acción no debe considerarse confirmada.
    const update = vi.spyOn(manager["persistence"], "update").mockRejectedValueOnce(new Error("fallo simulado de voto"));
    await expect(manager.juryAction("e15-judge", { action: "confirm", choice: "mc1", revision } as never)).rejects.toThrow("fallo simulado de voto");
    update.mockRestore();
    const storedAfterFailure = await manager["persistence"].findById(battle.id);
    expect(storedAfterFailure?.jury?.sheets["e15-judge"]?.vote).toBeUndefined();
    expect(storedAfterFailure?.roundResults ?? []).toHaveLength(0);

    // El proceso bloqueó la sala y al reiniciar se recupera el último estado confirmado (sin el voto fallido).
    // Se restaura la hoja en memoria a partir del almacenamiento para reintentar la misma confirmación.
    const volatile = manager["battles"].get(battle.id)!;
    volatile.jury!.sheets["e15-judge"].vote = undefined;
    expect(await manager.juryAction("e15-judge", { action: "confirm", choice: "mc1", revision } as never)).toBeUndefined();
    const storedAfterRetry = await manager["persistence"].findById(battle.id);
    expect(storedAfterRetry?.jury?.sheets["e15-judge"]?.vote).toBe("mc1");
    expect(Object.keys(storedAfterRetry?.jury?.sheets ?? {})).toEqual(["e15-judge"]);
    // Repetir la confirmación no duplica ni modifica el voto.
    expect(await manager.juryAction("e15-judge", { action: "confirm", choice: "mc2", revision } as never)).toBe("Planilla cerrada");
    await manager.juryAction("e15-admin", { action: "announce", revision } as never);
    const storedAfterAnnounce = await manager["persistence"].findById(battle.id);
    expect(storedAfterAnnounce?.jury?.sheets["e15-judge"]?.vote).toBe("mc1");
    expect(storedAfterAnnounce?.roundResults ?? []).toHaveLength(0);
    // Al continuar, un único resultado con un único voto del juez.
    manager.nextPhase(battle.id);
    expect(battle.roundResults).toHaveLength(1);
    expect(battle.roundResults[0].judgeVotes).toHaveLength(1);
    expect(battle.roundResults[0].winnerId).toBe("mc1");
    await manager["persistence"].update(battle);
    const finalStored = await manager["persistence"].findById(battle.id);
    expect(finalStored?.roundResults).toHaveLength(1);
    expect(finalStored?.roundResults[0].judgeVotes).toHaveLength(1);
    await manager["persistence"].delete(battle.id);
  });
});
