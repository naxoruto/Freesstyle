import { describe, expect, it, vi } from "vitest";
import { BattleRoomManager } from "./battleRoom";
import { TournamentRoomManager } from "./tournamentRoom";
import { monitorRooms } from "./juryMonitor";

vi.mock("./battlePersistence", () => ({ BattlePersistence: class { async create() {} } }));
vi.mock("./tournamentPersistence", () => ({ TournamentPersistence: class { async create() {} async update() {} } }));

function fixture() {
  const battles = new BattleRoomManager();
  const manager = new TournamentRoomManager(battles);
  const { tournament, adminToken } = manager.createTournament("Copa", "manual", "single_elimination")!;
  tournament.judgeTable = { seats: ["Alba"], exceptions: {} };
  const room = battles.createBattle({
    individual: true, manualAnnouncement: true,
    table: { tournamentId: tournament.id, phase: "Final", seats: ["Alba"] },
  });
  tournament.grandFinal = { battleId: room.id };
  room.status = "in_progress";
  room.roundPhase = "voting";
  room.judges.push({ alias: "Alba", id: "internal" });
  room.jury!.sheets.internal = { method: "fms", layout: "Compacta", notes: { "0-0-0": 3 }, ready: true, vote: "secret" };
  return { manager, tournament, adminToken, room };
}

describe("Seguimiento del jurado", () => {
  it("exige el permiso de ese torneo", () => {
    const { manager, tournament, adminToken } = fixture();
    const other = manager.createTournament("Otro", "manual")!;
    expect(manager.canMonitorJury(tournament.id, other.adminToken)).toBe(false);
    expect(manager.canMonitorJury(tournament.id, "")).toBe(false);
    expect(manager.canMonitorJury(tournament.id, adminToken)).toBe(true);
  });

  it("conserva un voto tras desconexión sin exponer la planilla, incluso con voto en vivo", () => {
    const { tournament, room } = fixture();
    room.mode.liveVotes = true;
    room.hostId = "host";
    room.members.push({ userId: "host", alias: "Voz", connected: true, roles: ["host"] });
    expect(monitorRooms(tournament, [room])).toEqual([{
      id: room.id, stage: "announcement", round: room.currentRound, replica: 0, liveVotes: true,
      host: { alias: "Voz", connected: true },
      seats: [{ alias: "Alba", connection: "offline", ready: true, voted: true }],
    }]);
    room.recovery = { paused: true };
    expect(monitorRooms(tournament, [room])[0].stage).toBe("paused");
  });

  it("omite salas externas, cruces resueltos y anuncios incompletos", () => {
    const { tournament, room } = fixture();
    room.mode.table!.seats.push("Bruno", "Cata");
    const states = monitorRooms(tournament, [room, { ...room, id: "other" }]);
    expect(states).toHaveLength(1);
    const [state] = states;
    expect(state.stage).toBe("voting");
    expect(state.seats[1].connection).toBe("absent");
    tournament.grandFinal!.winnerId = "winner";
    expect(monitorRooms(tournament, [room])).toEqual([]);
  });
});
