import { randomUUID } from "node:crypto";
import { juryGroups, contentNames, type Battle, type Tournament } from "@freestyle/shared";

export type Direction = {
  scene: "auto" | "pause" | "bracket" | "intro";
  room: string;
  sponsor: string;
};

export class Outputs {
  private feeds = new Map<string, {key:string; direction:Direction}>();

  control(scope:string, direction?:Direction) {
    const feed = this.feeds.get(scope) ?? {
      key: randomUUID(), direction: { scene:"auto" as const, room:"", sponsor:"" },
    };
    if (direction) feed.direction = direction;
    this.feeds.set(scope,feed);
    return feed;
  }

  read(scope:string, key:string) {
    const feed = this.feeds.get(scope);
    return feed && feed.key === key ? feed.direction : undefined;
  }

  stop(scope:string) { this.feeds.delete(scope); }
}

export function belongs(t:Tournament, id:string) {
  return juryGroups(t).some(group=>group.battles.some(m=>m.battleId===id));
}

// This is an allowlist. Never send a Battle, a sheet or an unpublished tally.
export function publicScreen(t:Tournament | undefined, rooms:Battle[], d:Direction) {
  const alias = (id?:string)=>t?.participants.find(p=>p.userId===id)?.alias;
  const groups = t ? juryGroups(t) : [];
  const matches = groups.flatMap(g=>g.battles);
  const bracket = groups.map(g=>({phase:g.name, pairs:g.battles.map(m=>({
    names:[alias(m.mc1Id),alias(m.mc2Id)], winner:alias(m.winnerId),
  }))}));
  const base = { title:t?.name ?? "Freestyle Arena", sponsor:d.sponsor };
  if (d.scene==="pause") return {...base, scene:"break"};
  if (d.scene==="bracket" && t) return {...base, scene:"bracket", bracket};
  if (t?.status==="finished" && t.winnerId && !d.room && d.scene==="auto")
    return {...base,scene:"champion",winner:alias(t.winnerId)};
  const eligible = t ? rooms.filter(b=>b.mode.table?.tournamentId===t.id && matches.some(m=>m.battleId===b.id)) : rooms;
  const b = d.room ? eligible.find(r=>r.id===d.room) :
    eligible.find(r=>r.status==="in_progress"||r.status==="replica") ??
    eligible.find(r=>r.status==="lobby"&&r.judges.length) ?? eligible.find(r=>r.status==="lobby") ?? eligible.at(-1);
  if (!b || b.recovery?.paused) return {...base,scene:"break"};
  if (b.status==="finished" && b.jury && !b.jury.released) return {...base,scene:"break"};
  const names = b.participants.slice(0,2).map(p=>p.alias);
  const common = {...base, names, phase:b.mode.table?.phase ?? "1 vs 1", replica:b.replicaCount};
  if (b.status==="lobby" || d.scene==="intro") return {...common,scene:"intro"};
  if (b.status==="finished") {
    const official=b.roundResults.at(-1);
    const winner=b.participants.find(p=>p.userId===official?.winnerId);
    const scores = b.jury?.released && official && winner
      ? b.participants.map(p=>official.scores[p.userId]??0) : undefined;
    return {...common,scene:"result",winner:winner?.alias,scores};
  }
  if (b.roundPhase==="voting" || b.roundPhase==="entry_voting") {
    const total=b.mode.table?.seats.length ?? b.judges.length;
    const votes=b.judges.filter(j=>b.jury?.sheets[j.id]?.vote).length;
    return {...common,scene:b.jury && total && total===votes && b.mode.manualAnnouncement && !b.jury.released
      ? "waiting":"voting",votes:b.jury?votes:undefined,total:b.jury?total:undefined};
  }
  const plan=b.mode.plan;
  const spec=b.replicaCount ? plan?.tie : plan?.rounds[b.currentRound-1];
  const active=b.participants.findIndex(p=>p.userId===b.currentTurn);
  const turn=b.roundPhase==="mc1_turn"||b.roundPhase==="mc2_turn";
  const entries=b.mode.timerMode==="manual"?b.mode.entriesPerParticipant:undefined;
  const remaining=b.entriesRemaining[b.currentTurn]??entries;
  return {...common,scene:turn?"turn":b.roundPhase,round:b.currentRound,rounds:b.mode.rounds,
    format:spec?.entry?.format ?? (spec?contentNames[spec.content]:b.mode.format),
    prompt:turn ? spec?.entry?.prompt || (b.mode.mode!=="libre"?b.currentWord?.text:undefined) : undefined,
    active:turn?active:undefined,entries,
    entry:turn && entries && remaining!==undefined?Math.min(entries,entries-remaining+1):undefined,
    seconds:turn && !entries && b.phaseDeadline?Math.max(0,Math.ceil((Date.parse(b.phaseDeadline)-Date.now())/1000)):undefined,
  };
}
