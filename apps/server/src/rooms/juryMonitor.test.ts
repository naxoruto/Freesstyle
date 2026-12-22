import { describe, expect, it, vi } from "vitest";
import { BattleRoomManager } from "./battleRoom";
import { TournamentRoomManager } from "./tournamentRoom";
import { monitorRooms } from "./juryMonitor";

const persist=vi.fn();
vi.mock("./battlePersistence", () => ({ BattlePersistence: class { async create() {} replaceSeat=persist; } }));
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
  return { manager, tournament, adminToken, room, battles };
}

describe("Seguimiento del jurado", () => {
  it("impide sustituir un voto confirmado o una plaza recuperada",async()=>{
    const {room,battles}=fixture();
    const replace=()=>battles.replaceAbsent(room,"Alba","Diego",room.jury!.revision,true,"Retiro del juez");
    expect(await replace()).toBeTruthy();
    expect(room.jury!.sheets.internal.vote).toBe("secret");
    delete room.jury!.sheets.internal.vote;
    room.members.push({userId:"internal",alias:"Alba",roles:["judge"],connected:true});
    expect(await replace()).toBeTruthy();
    expect(room.status).toBe("in_progress");
  });

  it("solo invalida el intento tras guardar y rechaza una revisión antigua",async()=>{
    const {room,battles,tournament,manager}=fixture();
    tournament.status="in_progress";
    delete room.jury!.sheets.internal.vote;
    room.mode.table!.seats.push("Eva");
    room.judges.push({alias:"Eva",id:"other"});
    room.jury!.sheets.other={method:"free",notes:{},ready:true,vote:"secret"};
    const revision=room.jury!.revision;
    const replace=()=>battles.replaceAbsent(room,"Alba","Diego",revision,true,"Retiro del juez");
    persist.mockRejectedValueOnce(Error("DB"));
    await expect(replace()).rejects.toThrow("DB");
    expect(room.jury!.sheets.other.vote).toBe("secret");
    expect(await replace()).toBeUndefined();
    expect(room.status).toBe("lobby");
    expect(room.jury!.revision).not.toBe(revision);
    expect(room.jury!.sheets.other.vote).toBeUndefined();
    expect(room.jury!.sheets.internal).toBeUndefined();
    expect(manager.invitedJudge(room.id,manager.seatLink(tournament,"Alba",room.id))).toBeUndefined();
    expect(manager.invitedJudge(room.id,manager.seatLink(tournament,"Diego",room.id))).toBe("Diego");
    expect(await battles.replaceAbsent(room,"Diego","José",revision,false,"Retiro del juez")).toBeTruthy();
    expect(battles.stateFor(room,"public").incidents).toBeUndefined();
    expect(room.incidents).toHaveLength(1);
  });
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
      revision:room.jury!.revision, id: room.id, stage: "announcement", round: room.currentRound, replica: 0, liveVotes: true,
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
