import { juryGroups, type Tournament } from "@freestyle/shared";

export function TournamentFinish({t}:{t:Tournament}) {
  const matches = juryGroups(t).flatMap(g=>g.battles.filter(b=>b.winnerId).map(b=>({...b,phase:g.name})));
  const final = t.grandFinalReset?.winnerId ? t.grandFinalReset : t.grandFinal?.winnerId ? t.grandFinal : t.phases.at(-1)?.battles[0];
  const runner = final?.mc1Id===t.winnerId ? final?.mc2Id : final?.mc1Id;
  const name = (id?:string)=>t.participants.find(p=>p.userId===id)?.alias;
  const path = matches.filter(m=>m.mc1Id===t.winnerId||m.mc2Id===t.winnerId);
  return <section className="space-y-5 rounded-2xl border border-amber-300/30 bg-gradient-to-b from-amber-400/10 to-black/30 p-6 text-center">
    <p className="text-sm uppercase tracking-widest text-amber-200">Campeón del torneo</p>
    <h2 className="break-words font-battle text-5xl uppercase italic">{name(t.winnerId)}</h2>
    <p>2.º {name(runner)} {t.thirdPlaceMatch?.winnerId && <> · 3.º {name(t.thirdPlaceMatch.winnerId)}</>}</p>
    <p>{matches.length} cruces · {path.filter(m=>m.winnerId===t.winnerId).length} victorias del campeón</p>
    <details className="text-left"><summary className="cursor-pointer py-3">Recorrido del campeón</summary>
      {path.map(m=><p key={m.battleId} className="break-words border-t border-white/10 py-2">
        {m.phase} · {m.winnerId===t.winnerId?"Victoria":"Derrota"} ante {name(m.mc1Id===t.winnerId?m.mc2Id:m.mc1Id)}
      </p>)}
    </details>
    <details className="text-left"><summary className="cursor-pointer py-3">Estadísticas por MC</summary>
      {t.participants.map(p=>{
        const played=matches.filter(m=>m.mc1Id===p.userId||m.mc2Id===p.userId);
        const wins=played.filter(m=>m.winnerId===p.userId).length;
        return <p key={p.userId} className="break-words border-t border-white/10 py-2">{p.alias} · {wins} G · {played.length-wins} P</p>;
      })}
    </details>
    <button className="min-h-11 underline print:hidden" onClick={()=>window.print()}>Imprimir resultados</button>
  </section>;
}
