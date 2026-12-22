import type { DuelPlan, Method, RoundSpec } from "./types";

export const entryFormats = ["4×4", "8×8", "Libre", "Palabras", "Temática", "Personajes"] as const;
export const openings = ["Sorteo", "Primer MC", "Segundo MC", "Alternar"] as const;
export interface EntryRound {
  format: typeof entryFormats[number];
  entries: number;
  opening: typeof openings[number];
  prompt?: string;
}
export interface EntryRules {
  rounds: EntryRound[];
  tie: EntryRound;
  limit: number;
  manual: boolean;
  live: boolean;
  method?: Method;
}
export function validEntryRound(r: EntryRound) {
  return !!r && Object.keys(r).every(k => ["format","entries","opening","prompt"].includes(k))
    && entryFormats.includes(r.format) && openings.includes(r.opening)
    && Number.isInteger(r.entries) && r.entries >= 1 && r.entries <= 24
    && (r.prompt === undefined || typeof r.prompt === "string" && r.prompt.length <= 80)
    && (!["Temática","Personajes"].includes(r.format) || !!r.prompt?.trim());
}
export function validEntryRules(v: EntryRules) {
  return !!v && Object.keys(v).every(k => ["rounds","tie","limit","manual","live","method"].includes(k))
    && Array.isArray(v.rounds) && v.rounds.length > 0 && v.rounds.length <= 5
    && v.rounds.every(validEntryRound) && validEntryRound(v.tie)
    && Number.isInteger(v.limit) && v.limit >= 0 && v.limit <= 3
    && typeof v.manual === "boolean" && typeof v.live === "boolean"
    && (v.method === undefined || ["free","fms","wins","sum"].includes(v.method));
}
export function entryPlan(v: EntryRules): DuelPlan {
  function spec(r: EntryRound): RoundSpec {
    return { entry: r, content: r.format === "Palabras" ? "concepto" : "libre",
      entries: r.entries, exchange: r.format === "8×8" ? 8 : 4 };
  }
  return { rounds: v.rounds.map(spec), tie: spec(v.tie), limit: v.limit, criterion: "majority", margin: 0 };
}
export function entryLabel(r: EntryRound) {
  return [r.format, r.prompt, r.entries + " por MC", r.opening].filter(Boolean).join(" · ");
}
