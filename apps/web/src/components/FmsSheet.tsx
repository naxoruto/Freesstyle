import { useEffect, useState } from "react";
import type { Battle, Sheet } from "@freestyle/shared";
import { Button } from "./ui";

const layouts = ["Compacta", "Táctil", "Profesional"] as const;
type Layout = typeof layouts[number];
function deviceLayout(): Layout {
  return window.innerWidth < 768 ? "Táctil" : window.innerWidth < 1200 ? "Compacta" : "Profesional";
}

function useLayout(id:string) {
  const key = "jury-layout:" + id;
  const [automatic,setAutomatic] = useState(deviceLayout);
  const [override,setOverride] = useState<Layout | null>(() => {
    try { return layouts.find(x => x === localStorage.getItem(key)) ?? null; }
    catch { return null; }
  });
  useEffect(()=>{
    const resize = () => setAutomatic(deviceLayout());
    window.addEventListener("resize",resize);
    return () => window.removeEventListener("resize",resize);
  },[]);
  function choose(value:Layout|null){
    setOverride(value);
    try {
      if(value) localStorage.setItem(key,value);
      else localStorage.removeItem(key);
    } catch { /* El diseño sigue disponible durante esta sesión. */ }
  }
  return {automatic,choose,override};
}

type Props = {
  b:Battle; sheet:Sheet; id:string; round:number; count:number;
  scores:number[][]; totals:number[];
  onLayout?:(layout:Layout|null)=>void;
  mark:(cell:string,value:number|null)=>void;
};

export function FmsSheet({b,sheet,id,round,count,scores,totals,mark,onLayout}:Props){
  const local=useLayout(id);
  const override=onLayout?sheet.layout:local.override;
  const layout=override??local.automatic;
  const choose=onLayout??local.choose;
  const [selection,setSelection]=useState<{turn:string;mc:number;index:number}>();
  const [history,setHistory]=useState<{cell:string;previous:number|null}[]>([]);
  const active=b.participants.findIndex(p=>p.userId===b.currentTurn);
  const turn=[round,b.currentRound,b.turnSequenceIndex].join(":");
  const editing=b.status!=="lobby"&&!sheet.vote;
  const touch=layout==="Táctil";
  const labels=Array.from({length:count},(_,i)=>i===count-2?"Escena":i===count-1?"Flow":"P"+(i+1));
  const name=(mc:number)=>b.participants[mc]?.alias??"MC "+(mc+1);
  const key=(mc:number,i:number)=>[round,mc,i].join("-");
  const first=(mc:number)=>Math.max(0,labels.findIndex((_,i)=>sheet.notes[key(mc,i)]===undefined));
  const mc=selection?.turn===turn?selection.mc:Math.max(0,active);
  const index=selection?.turn===turn?selection.index:first(mc);
  const cell=key(mc,index);
  const select=(mc:number,index=first(mc))=>setSelection({turn,mc,index});
  function enter(value:number|null){
    const previous=sheet.notes[cell]??null;
    if(previous!==value){
      setHistory(h=>[...h,{cell,previous}]);
      mark(cell,value);
    }
    if(value===null) return select(mc,index);
    for(let step=1;step<count;step++){
      const next=(index+step)%count;
      if(sheet.notes[key(mc,next)]===undefined)return select(mc,next);
    }
    select(mc,index);
  }
  function undo(){
    const last=history.at(-1);
    if(!last)return;
    mark(last.cell,last.previous);
    setHistory(h=>h.slice(0,-1));
    const [,who,i]=last.cell.split("-").map(Number);
    select(who,i);
  }
  const atMic=(who:number)=>round===b.currentRound-1&&who===active;
  function box(who:number,i:number,short=false){
    const value=sheet.notes[key(who,i)]??"—";
    return <button type="button" key={i} data-cell={key(who,i)} aria-label={name(who)+" "+labels[i]+" · "+value}
      disabled={!editing} aria-pressed={who===mc&&index===i}
      onClick={()=>select(who,i)}
      className={"grid min-h-12 min-w-0 w-full place-items-center rounded-lg border py-1 font-bold tabular-nums focus-visible:outline-white aria-pressed:border-white aria-pressed:ring-1 aria-pressed:ring-white "+
        (i>=count-2?"border-violet-400/40 bg-violet-400/15 text-violet-100":"border-slate-700 bg-slate-900 text-white")}>
      {!short&&<span className="text-xs font-medium text-slate-300">{labels[i]}</span>}{value}
    </button>;
  }
  const card=(who:number)=><section key={who} className={"min-w-0 space-y-2 rounded-xl border p-3 "+(atMic(who)?"border-red-400 bg-red-500/5":"border-white/15")}>
    <h3 className="flex flex-wrap justify-between gap-1 font-bold"><span className="break-all">{name(who)}
      {atMic(who)&&<span className="text-red-300"> · Al micro</span>}</span>{scores[round][who]} pts</h3>
    <div className="grid grid-cols-4 gap-2">{labels.slice(0,-2).map((_,i)=>box(who,i))}</div>
    <div className="grid grid-cols-2 gap-2">{box(who,count-2)}{box(who,count-1)}</div>
  </section>;
  return <div className="min-w-0 space-y-3">
    <div role="group" aria-label="Diseño de planilla" className="flex flex-wrap gap-1">
      {layouts.map(l=><Button key={l} variant={layout===l?"primary":"option"} size="sm" className="min-h-11" aria-pressed={layout===l} onClick={()=>choose(l)}>{l}</Button>)}
      {override&&<Button variant="ghost" size="sm" onClick={()=>choose(null)}>Usar automático</Button>}
    </div>
    {touch?<div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">{[0,1].map(w=><Button key={w} variant="option" aria-pressed={mc===w} onClick={()=>select(w)}>{name(w)}</Button>)}</div>
      {card(mc)}
    </div>:layout==="Compacta"?<div className="grid gap-3 md:grid-cols-2">{[0,1].map(card)}</div>:
    <div className="overflow-x-auto">
      <table aria-label="Planilla por patrón" className="w-full text-center text-sm">
        <thead><tr><th>MC</th>{labels.map(l=><th key={l} className="min-w-12 py-2">{l}</th>)}<th>Total</th></tr></thead>
        <tbody>{[0,1].map(w=><tr key={w}><th className="sticky left-0 bg-black p-2">{name(w)}{atMic(w)&&<span className="block text-red-300">Al micro</span>}</th>
          {labels.map((_,i)=><td className="p-1" key={i}>{box(w,i,true)}</td>)}<td>{scores[round][w]}</td></tr>)}</tbody>
      </table>
      <table aria-label="Acumulado por ronda" className="mt-4 w-full text-center text-sm">
        <thead><tr><th>MC</th>{scores.map((_,i)=><th key={i}>R{i+1}</th>)}<th>Total</th></tr></thead>
        <tbody>{[0,1].map(w=><tr key={w}><th>{name(w)}</th>{scores.map((v,i)=><td key={i}>{i<b.currentRound?v[w]:"—"}</td>)}<td>{totals[w]}</td></tr>)}</tbody>
      </table>
    </div>}
    {editing&&<section className="space-y-2 rounded-xl bg-slate-950 p-2">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <strong>{name(mc)} · {labels[index]}</strong>
        <div><Button size="sm" variant="ghost" disabled={!history.length} onClick={undo}>Deshacer</Button>
        <Button size="sm" variant="ghost" onClick={()=>enter(null)}>Borrar</Button></div>
      </div>
      <div className={touch?"grid grid-cols-3 gap-2":"grid grid-cols-5 gap-1 md:grid-cols-9"}>
        {Array.from({length:9},(_,n)=><button key={n} type="button" data-note={n/2}
          aria-pressed={sheet.notes[cell]===n/2} onClick={()=>enter(n/2)}
          className={"rounded-lg bg-slate-800 font-bold hover:bg-slate-700 aria-pressed:bg-red-600 "+(touch?"min-h-14 text-2xl":"min-h-12 text-lg")}>{String(n/2).replace(".",",")}</button>)}
      </div>
    </section>}
  </div>;
}
