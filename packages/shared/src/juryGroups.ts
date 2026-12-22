import type { Tournament, TournamentBattle } from "./types";

export function juryGroups(t: Tournament) {
  const groups: { name: string; battles: TournamentBattle[] }[] = [
    ...t.phases, ...(t.losersPhases ?? []),
  ].map(({ name, battles }) => ({ name, battles }));
  if (t.thirdPlaceMatch) groups.push({ name: "Tercer puesto", battles: [t.thirdPlaceMatch] });
  if (t.grandFinal) groups.push({ name: "Gran final", battles: [t.grandFinal] });
  if (t.grandFinalReset) groups.push({ name: "Final de reinicio", battles: [t.grandFinalReset] });
  return groups;
}
