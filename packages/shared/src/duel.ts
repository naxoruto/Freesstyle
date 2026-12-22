import { entryLabel, validEntryRound } from "./tournamentEntries";
import type { Battle, BattleModeConfig, DuelPlan, RoundSpec } from "./types";

export const contentNames = { libre: "Libre", concepto: "Concepto", easy: "Easy Mode", hard: "Hard Mode", deluxe: "Deluxe" };

export function validRound(r: RoundSpec) {
  return !!r && !r.entry && typeof r.content === "string" && Object.hasOwn(contentNames, r.content)
    && [4,8,12,16].includes(r.exchange) && Number.isInteger(r.entries)
    && r.entries >= 1 && r.entries <= 5 && (r.exchange !== 4 || r.entries >= 3)
    && (r.exchange !== 16 || r.entries === 1) && (r.content !== "deluxe" || r.exchange === 4);
}

export function validPlan(p: DuelPlan, tournament = false) {
  const valid = (r: RoundSpec) => tournament && r?.entry
    ? validEntryRound(r.entry) && r.entries === r.entry.entries && [4,8].includes(r.exchange)
    : validRound(r);
  return !!p && Array.isArray(p.rounds) && p.rounds.length >= 1 && p.rounds.length <= 5
    && p.rounds.every(valid) && valid(p.tie)
    && Number.isInteger(p.limit) && p.limit >= 0 && p.limit <= 5
    && (p.criterion === "majority" || p.criterion === "points")
    && Number.isInteger(p.margin) && p.margin >= 0 && p.margin <= 100;
}

export function describeRound(r: RoundSpec) {
  if (r.entry) return entryLabel(r.entry);
  return contentNames[r.content]+" · "+r.exchange+"×"+r.exchange+" · "+
    (r.exchange === 16 ? "60 s · ida y vuelta" : r.entries+" por MC"+(r.exchange === 12 ? " · 30 s" : ""));
}

export function duelMode(base: BattleModeConfig, plan: DuelPlan, index = 0, tie = false): BattleModeConfig {
  const r = tie ? plan.tie : plan.rounds[index];
  return {
    ...base, plan, rounds: tie ? 1 : plan.rounds.length,
    mode: r.content === "libre" || r.content === "deluxe" ? "libre" : "clasico",
    format: r.exchange === 4 ? "4x4" : r.exchange === 8 ? "8x8" : "1x1",
    timePerTurn: r.exchange === 12 ? 30 : 60,
    timerMode: r.exchange < 12 ? "manual" : "countdown",
    turnStructure: r.exchange === 16 ? "round_trip" : "one_way",
    entriesPerParticipant: r.entries, liveControlEnabled: true,
    votingSystem: tie || plan.criterion === "majority" ? "free_vote" : "rubrica",
  };
}

export function canRequestTie(b: Battle) {
  return (!!b.mode.plan || !!b.jury) && !b.mode.exhibition && b.currentRound === b.mode.rounds &&
    !!b.replicaConfig?.enabled && b.replicaCount < b.replicaConfig.maxReplicas;
}

export function needsTie(b: Battle) {
  if (!canRequestTie(b)) return false;
  const [a,c] = b.participants.map(p=>b.totalScores[p.userId] ?? 0);
  return b.mode.votingSystem === "free_vote" ? Math.max(a,c) <= b.judges.length / 2
    : Math.abs(a-c) <= b.replicaConfig!.tieRange;
}

import type { Sheet } from "./types";

export function width(b:Battle, round:number, method:Sheet["method"]) {
  if (method !== "fms") return 1;
  const m=b.mode, r=m.plan?.rounds[round];
  if (r) return 2+(r.exchange===16 ? 12 : r.entries*r.exchange/4);
  return 2+(m.timerMode==="manual" ? m.entriesPerParticipant*(m.format==="8x8"?2:1)
    : Math.ceil(m.timePerTurn/10)*(m.turnStructure==="round_trip"?2:1));
}

export function evaluate(b:Battle, sheet:Sheet) {
  const totals=[0,0];
  let missing=0;
  const rounds=Array.from({length:b.mode.rounds},(_,r)=>{
    const scores=[0,1].map(mc=>{
      let sum=0;
      for(let i=0;i<width(b,r,sheet.method);i++){
        const n=sheet.notes[[r,mc,i].join("-")];
        if(n===undefined) missing++;
        else sum+=n;
      }
      return sum;
    });
    scores.forEach((n,i)=>totals[i]+=sheet.method==="wins"?Number(n>scores[1-i]):n);
    return scores;
  });
  const choice=totals[0]===totals[1]? (canRequestTie(b)?"@replica":undefined)
    : b.participants[Number(totals[1]>totals[0])]?.userId;
  return {rounds,totals,missing,choice:missing?undefined:choice};
}

export function juryPhases(t:Pick<import("./types").Tournament,"type"|"capacity">){
  const phases:string[]=[];
  for(let n:number=t.capacity;n>=2;n/=2) phases.push(n===2?"Final":n===4?"Semifinal":n===8?"Cuartos de final":"Octavos de final");
  if(t.type==="with_third_place") phases.push("Tercer puesto");
  if(t.type==="double_elimination"){
    const count=2*(phases.length-1);
    for(let i=1;i<=count;i++) phases.push("Repesca · Ronda "+i);
    phases.push("Gran final","Final de reinicio");
  }
  return phases;
}
