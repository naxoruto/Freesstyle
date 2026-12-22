import type { Battle, BattleModeConfig, DuelPlan, RoundSpec } from "./types";

export const contentNames = { libre: "Libre", concepto: "Concepto", easy: "Easy Mode", hard: "Hard Mode", deluxe: "Deluxe" };

export function validRound(r: RoundSpec) {
  return !!r && typeof r.content === "string" && Object.hasOwn(contentNames, r.content)
    && [4,8,12,16].includes(r.exchange) && Number.isInteger(r.entries)
    && r.entries >= 1 && r.entries <= 5 && (r.exchange !== 4 || r.entries >= 3)
    && (r.exchange !== 16 || r.entries === 1) && (r.content !== "deluxe" || r.exchange === 4);
}

export function validPlan(p: DuelPlan) {
  return !!p && Array.isArray(p.rounds) && p.rounds.length >= 1 && p.rounds.length <= 5
    && p.rounds.every(validRound) && validRound(p.tie)
    && Number.isInteger(p.limit) && p.limit >= 0 && p.limit <= 5
    && (p.criterion === "majority" || p.criterion === "points")
    && Number.isInteger(p.margin) && p.margin >= 0 && p.margin <= 100;
}

export function describeRound(r: RoundSpec) {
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
  return !!b.mode.plan && !b.mode.exhibition && b.currentRound === b.mode.rounds &&
    !!b.replicaConfig?.enabled && b.replicaCount < b.replicaConfig.maxReplicas;
}

export function needsTie(b: Battle) {
  if (!canRequestTie(b)) return false;
  const [a,c] = b.participants.map(p=>b.totalScores[p.userId] ?? 0);
  return b.mode.votingSystem === "free_vote" ? Math.max(a,c) <= b.judges.length / 2
    : Math.abs(a-c) <= b.replicaConfig!.tieRange;
}
