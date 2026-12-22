import { juryGroups, type Battle, type JuryMonitorRoom, type Tournament } from "@freestyle/shared";

// Only disclose operational state, even when the battle itself uses live voting.
export function monitorRooms(tournament: Tournament, rooms: Battle[]): JuryMonitorRoom[] {
  const ids = new Set(juryGroups(tournament).flatMap(group =>
    group.battles.filter(match => !match.winnerId).map(match => match.battleId)));
  const result: JuryMonitorRoom[] = [];
  for (const b of rooms) {
    const table = b.mode.table;
    if (!ids.has(b.id) || table?.tournamentId !== tournament.id || !b.jury) continue;
    const host = b.members.find(member => member.userId === b.hostId);
    const seats = table.seats.map((alias): JuryMonitorRoom["seats"][number] => {
      const judge = b.judges.find(j => j.alias === alias);
      const member = judge && b.members.find(m => m.userId === judge.id);
      const sheet = judge && b.jury?.sheets[judge.id];
      return {
        alias, connection: !judge ? "absent" : member?.connected ? "online" : "offline",
        ready: !!sheet?.ready, voted: !!sheet?.vote,
      };
    });
    const pending = b.mode.manualAnnouncement && !b.jury.released && seats.length && seats.every(s => s.voted);
    const stage = b.recovery?.paused ? "paused" : b.status === "lobby" ? "lobby"
      : b.status === "finished" || b.roundPhase === "round_result" ? "result"
      : b.roundPhase === "voting" ? (pending ? "announcement" : "voting") : "battle";
    result.push({
      revision:b.jury.revision, incidents:b.incidents,
      id: b.id, stage, round: b.currentRound, replica: b.replicaCount, liveVotes: !!b.mode.liveVotes,
      host: host && { alias: host.alias, connected: host.connected }, seats,
    });
  }
  return result;
}
