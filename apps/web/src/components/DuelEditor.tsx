"use client";

import { useState } from "react";
import { contentNames, describeRound, validPlan, validRound, type DuelPlan, type RoundSpec } from "@freestyle/shared";
import { Alert, Button, Panel } from "./ui";

const blank = (): RoundSpec => ({ content:"libre", exchange:4, entries:4 });
export const initialPlan = (): DuelPlan => ({
  rounds:[blank(),{content:"concepto",exchange:12,entries:2}], tie:blank(), limit:1, criterion:"majority", margin:0,
});

function RoundFields({r, change}: {r:RoundSpec; change:(r:RoundSpec)=>void}) {
  const field = "block mt-1 w-full rounded border border-white/25 bg-[#111522] p-3 text-base";
  return <div className="space-y-3">
    <div className="grid gap-3 lg:grid-cols-3">
      <label>Contenido<select className={field} value={r.content} onChange={e=>change({...r,content:e.target.value as RoundSpec["content"]})}>
        {Object.entries(contentNames).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Intercambio<select className={field} value={r.exchange} onChange={e=>change({...r,exchange:Number(e.target.value) as RoundSpec["exchange"]})}>
        {[4,8,12,16].map(n=><option key={n} value={n} disabled={r.content==="deluxe" && n!==4}>{n}×{n}</option>)}
      </select></label>
      <label>Entradas por MC<select className={field} value={r.entries} onChange={e=>change({...r,entries:Number(e.target.value)})}>
        {[1,2,3,4,5].map(n=><option key={n} value={n} disabled={!validRound({...r,entries:n})}>{n}</option>)}
      </select></label>
    </div>
    <p className="text-sm text-slate-300">{r.content==="deluxe"?"4×4 · Dos entradas a capela por MC y el resto con base. ":r.content==="easy"?"Palabra cada 10 segundos. ":r.content==="hard"?"Palabra cada 5 segundos. ":""}
      {r.exchange===16?"Elige 1 bloque de ida y vuelta. Cada MC rapea dos minutos.":r.exchange===12?"30 segundos por intervención.": "El host o el organizador marca cada entrada."}</p>
    {!validRound(r) && <Alert variant="warning">Elige una combinación válida. Deluxe requiere 4×4, el 4×4 admite de 3 a 5 entradas y el 16×16 requiere 1 bloque.</Alert>}
  </div>;
}

export function DuelSummary({plan,exhibition}:{plan:DuelPlan;exhibition?:boolean}) {
  return <div className="space-y-2 text-sm text-slate-200">
    {plan.rounds.map((r,i)=><p key={i}><b>R{i+1}</b> · {describeRound(r)}</p>)}
    {!exhibition && <><p>{plan.criterion==="majority"?"Voto libre final · Mayoría absoluta":"Rúbrica por ronda · Puntos acumulados"}</p>
    <p>{plan.limit ? "Réplicas · Máximo "+plan.limit+" · "+describeRound(plan.tie)+(plan.criterion==="points"?" · Diferencia ≤ "+plan.margin+" pts":""):"Sin réplicas"}</p></>}
  </div>;
}

export function DuelEditor({value,onApply,exhibition}:{value:DuelPlan;onApply:(p:DuelPlan)=>void;exhibition?:boolean}) {
  const [p,set] = useState(value);
  const [i,select] = useState(0);
  const update = (patch:Partial<DuelPlan>)=>set({...p,...patch});
  return <Panel className="space-y-5">
    <h3 className="font-battle text-2xl uppercase">Diseña tus rondas</h3>
    <div className="flex flex-wrap gap-2">
      {p.rounds.map((r,n)=><Button key={n} variant="option" aria-pressed={i===n} onClick={()=>select(n)}>R{n+1}{validRound(r)?"":" !"}</Button>)}
      <Button variant="secondary" disabled={p.rounds.length===5} onClick={()=>{select(p.rounds.length);update({rounds:[...p.rounds,blank()]});}}>+ Ronda</Button>
      <Button variant="ghost" disabled={p.rounds.length===1} onClick={()=>{update({rounds:p.rounds.filter((_,n)=>i!==n)});select(Math.max(0,i-1));}}>Quitar R{i+1}</Button>
    </div>
    <RoundFields r={p.rounds[i]} change={r=>update({rounds:p.rounds.map((old,n)=>n===i?r:old)})}/>
    {!exhibition && <div className="space-y-4 border-t border-white/20 pt-4">
      <h3 className="font-battle text-2xl uppercase">Veredicto y réplicas</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="option" aria-pressed={p.criterion==="majority"} onClick={()=>update({criterion:"majority"})}>Mayoría absoluta · voto libre al final</Button>
        <Button variant="option" aria-pressed={p.criterion==="points"} onClick={()=>update({criterion:"points"})}>Por puntos · rúbrica por ronda</Button>
      </div>
      <label className="block">Máximo de réplicas
        <select className="ml-2 rounded bg-slate-800 p-3" value={p.limit} onChange={e=>update({limit:Number(e.target.value),tie:validRound(p.tie)?p.tie:blank()})}>
          {[0,1,2,3,4,5].map(n=><option value={n} key={n}>{n||"Ninguna"}</option>)}
        </select>
      </label>
      {p.limit>0 && <>
        {p.criterion==="points" && <label className="block">Diferencia máxima · {p.margin} puntos<input className="block w-full" type="range" max="100" value={p.margin} onChange={e=>update({margin:Number(e.target.value)})}/></label>}
        <h4>Formato de cada réplica</h4>
        <RoundFields r={p.tie} change={tie=>update({tie})}/>
        <p className="text-sm text-slate-300">Cada réplica se decide por voto libre. En la última hay que elegir a un MC.</p>
      </>}
    </div>}
    {validPlan(p) && <DuelSummary plan={p} exhibition={exhibition}/>}
    <Button fullWidth disabled={!validPlan(p)} onClick={()=>onApply(p)}>Aplicar configuración</Button>
  </Panel>;
}
