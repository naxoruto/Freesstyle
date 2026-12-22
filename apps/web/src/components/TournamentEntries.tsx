import { useState } from "react";
import {
  entryFormats, entryLabel, openings, juryPhases, validEntryRound,
  type EntryRound, type EntryRules, type JudgeTable, type Tournament,
} from "@freestyle/shared";
import { Button } from "./ui";

const methods = { fms:"FMS", wins:"Rondas ganadas", sum:"Puntaje acumulado", free:"Voto libre" };
const control = "mt-1 block min-h-11 w-full rounded-lg border border-white/20 bg-slate-950 p-2 text-white";
const numbers = (n: number) => Array.from({length:n}, (_,i) => i+1);
const blank = (): EntryRound => ({ format:"4×4", entries:4, opening:"Alternar" });
export function template(count: number, limit: number): EntryRules {
  return {
    rounds: numbers(count).map(i => ({ ...blank(), opening:i===1?"Sorteo":"Alternar" })),
    tie: { format:"4×4", entries:3, opening:"Sorteo" }, limit, manual:true, live:false,
  };
}

function Round({name, value:r, change}: {name:string;value:EntryRound;change:(r:EntryRound)=>void}) {
  const prompt = r.format==="Temática" || r.format==="Personajes";
  return <fieldset className="rounded-xl border border-white/15 bg-black/20 p-4">
    <legend className="px-2 font-bold text-red-300">{name} · {2*r.entries} entradas</legend>
    <div className="grid gap-3 sm:grid-cols-3">
      <label>Formato<select className={control} value={r.format}
        onChange={e=>change({...r,format:e.target.value as EntryRound["format"],prompt:undefined})}>
        {entryFormats.map(f=><option key={f}>{f}</option>)}</select></label>
      <label>Entradas por MC<select className={control} value={r.entries}
        onChange={e=>change({...r,entries:Number(e.target.value)})}>
        {numbers(24).map(n=><option key={n}>{n}</option>)}</select></label>
      <label>Apertura<select className={control} value={r.opening}
        onChange={e=>change({...r,opening:e.target.value as EntryRound["opening"]})}>
        {openings.map(f=><option key={f}>{f}</option>)}</select></label>
      {prompt && <label className="sm:col-span-3">Consigna pública para ambos MC
        <input className={control} maxLength={80} value={r.prompt??""} aria-invalid={!validEntryRound(r)}
          placeholder={r.format==="Temática"?"Ej. La ciudad del futuro":"Ej. Detective contra sospechoso"}
          onChange={e=>change({...r,prompt:e.target.value})}/></label>}
    </div>
    {!validEntryRound(r) && <p className="mt-2 text-amber-300">Escribe la consigna para guardar.</p>}
  </fieldset>;
}

type Props = {
  tournament:Pick<Tournament,"type"|"capacity">; base?:EntryRules; setBase:(v?:EntryRules)=>void;
  phases:Record<string,EntryRules>; setPhases:(v:Record<string,EntryRules>)=>void;
};

export function TournamentEntries({tournament,base,setBase,phases,setPhases}:Props) {
  const [phase,select]=useState("");
  const current = juryPhases(tournament).includes(phase) ? phase : "";
  const value=phases[current]??base;
  function update(v:EntryRules) {
    if (current) setPhases({...phases,[current]:v});
    else setBase(v);
  }
  const templates = [["Rápido",1,1],["Plaza",2,1],["Competitivo",3,2],["Gran evento",5,3]] as const;
  return <div className="space-y-4 border-y border-white/15 py-4">
    <label className="flex items-center gap-3 font-bold">
      <input className="size-5 accent-red-500" type="checkbox" checked={!!base}
        onChange={e=>{select("");setBase(e.target.checked?template(3,2):undefined);setPhases({});}}/>
      Personalizar rondas por entradas
    </label>
    {!base && <p className="text-sm text-white/65">Activa esta opción para reemplazar el reloj por intervenciones alternadas.</p>}
    {base && value && <>
      <label>Editar reglas de<select className={control} value={current} onChange={e=>select(e.target.value)}>
        <option value="">Todas las fases · Base</option>
        {juryPhases(tournament).map(p=><option key={p} value={p}>{p} · {phases[p]?"Personalizada":"Heredada"}</option>)}
      </select></label>
      {current && <div className="space-y-2 text-sm text-white/75">
        {phases[phase]?<><p>Esta fase conserva su propia configuración completa.</p>
          <Button variant="secondary" onClick={()=>{const next={...phases};delete next[phase];setPhases(next);}}>Restaurar base</Button></>
          : "El primer cambio crea una copia independiente de las reglas generales para esta fase."}
      </div>}
      <div className="flex flex-wrap gap-2">{templates.map(([title,n,limit])=>
        <Button key={title} variant="secondary" onClick={()=>update({...value,rounds:template(n,limit).rounds,limit})}>{title} · {n}R</Button>)}</div>
      <label>Rondas<select className={control} value={value.rounds.length}
        onChange={e=>update({...value,rounds:numbers(Number(e.target.value)).map(i=>value.rounds[i-1]??blank())})}>
        {numbers(5).map(i=><option key={i}>{i}</option>)}</select></label>
      <p className="text-sm text-white/75">Cada entrada es una intervención. «Alternar» invierte la apertura anterior y empieza con el primer MC en la ronda inicial.</p>
      {value.rounds.map((r,i)=><Round key={i} name={"Ronda "+(i+1)} value={r}
        change={next=>update({...value,rounds:value.rounds.map((old,j)=>j===i?next:old)})}/>)}
      <strong className="block text-emerald-300">{value.rounds.reduce((n,r)=>n+r.entries,0)} entradas por MC sin réplicas</strong>
      <label>Máximo de réplicas<select className={control} value={value.limit}
        onChange={e=>update({...value,limit:Number(e.target.value),tie:!Number(e.target.value)&&!validEntryRound(value.tie)?blank():value.tie})}>
        <option value="0">Sin réplica</option>{numbers(3).map(i=><option key={i}>{i}</option>)}</select></label>
      {value.limit>0 && <Round name="Réplica · Voto libre" value={value.tie} change={tie=>update({...value,tie})}/>}
      <label>Evaluación del jurado<select className={control} value={value.method??""}
        onChange={e=>update({...value,method:(e.target.value||undefined) as EntryRules["method"]})}>
        <option value="">Cada juez elige su método</option>
        {Object.entries(methods).map(([k,v])=><option key={k} value={k}>Todos con {v}</option>)}</select></label>
      <p className="text-sm text-white/70">Cada juez prepara su planilla en la sala. Cada voto pesa lo mismo, incluso si combinan FMS, rondas, acumulado y voto libre.</p>
      <div className="flex flex-wrap gap-5">
        <label><input type="checkbox" checked={value.manual} onChange={e=>update({...value,manual:e.target.checked})}/> Anuncio manual</label>
        <label><input type="checkbox" checked={value.live} onChange={e=>update({...value,live:e.target.checked})}/> Voto en vivo</label>
      </div>
    </>}
  </div>;
}

export function RulesPreview({table}:{table:JudgeTable}) {
  if (!table.rules) return null;
  return <div className="space-y-3">{Object.entries({Base:table.rules,...table.phaseRules}).map(([name,r])=>{
    const method=table.exceptions[name]?table.exceptions[name].method:r.method;
    return <div className="rounded-xl bg-black/25 p-4 text-sm" key={name}>
      <b>{name} · {r.rounds.reduce((n,x)=>n+x.entries,0)} entradas por MC</b>
      {r.rounds.map((round,i)=><p key={i}>R{i+1} · {entryLabel(round)}</p>)}
      <p>{r.limit?"Hasta "+r.limit+" réplica(s) · "+entryLabel(r.tie):"Sin réplica"}</p>
      <p className="text-red-300">{method?"Todos con "+methods[method]:"Elección individual"} · {r.manual?"Anuncio manual":"Automático"} · {r.live?"En vivo":"Secreto"}</p>
    </div>;
  })}</div>;
}
