import { FmsSheet } from "./FmsSheet";
import { useState } from "react";
import { Battle, JuryAction, Method, Sheet, canRequestTie, evaluate, width } from "@freestyle/shared";
import { Panel, Button } from "./ui";

const methods={fms:"Clásica FMS",wins:"Rondas ganadas",sum:"Puntaje acumulado",free:"Voto libre"};
type Send=(event:Omit<JuryAction,"type"|"revision">)=>void;

function Card({b,s,send,id}:{id?:string;b:Battle;s:Sheet;send?:Send}){
  const [selected,setSelected]=useState<number>();
  const [choice,setChoice]=useState("");
  const lobby=b.status==="lobby";
  const fms=s.method==="fms";
  const free=s.method==="free";
  const r=selected??Math.max(0,b.currentRound-1);
  const count=width(b,r,s.method);
  const result=evaluate(b,s);
  const vote=free?choice:result.choice??choice;
  const name=(id:string)=>b.participants.find(p=>p.userId===id)?.alias??"Réplica";
  return <div className="space-y-3">
    <strong>{methods[s.method]} {lobby?"· Vista previa":"· Método bloqueado"}</strong>
    {free?<p>Escucha toda la actuación y elige al cierre.</p>:<>
      <p>{fms?"Patrones, Escena y Flow · 0 a 4 en medios puntos":"Una nota entera por MC · 0 a 10"}</p>
      <div className="flex flex-wrap gap-2">{result.rounds.map((scores,i)=>
        <Button key={i} variant="option" aria-pressed={r===i} disabled={!lobby && i>=b.currentRound}
          onClick={()=>setSelected(i)}>R{i+1} · {scores.join(" / ")}</Button>)}</div>
      {selected!==undefined && !lobby && r!==b.currentRound-1 &&
        <Button variant="secondary" onClick={()=>setSelected(undefined)}>Volver a la ronda actual</Button>}
      {fms && id && send ? <FmsSheet key={id+":"+r} b={b} sheet={s} id={id} round={r} count={count}
        scores={result.rounds} totals={result.totals}
        onLayout={b.mode.table && !s.vote ? layout=>send({action:"layout",layout}):undefined} mark={(cell,value)=>send({action:"mark",cell,value})}/> :
      [0,1].map(mc=><fieldset key={mc} className="min-w-0">
        <legend className="font-bold">{b.participants[mc]?.alias??"MC "+(mc+1)} · {result.rounds[r][mc]} pts</legend>
        <div className={fms?"grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8":"max-w-40"}>{Array.from({length:count},(_,i)=>{
          const cell=[r,mc,i].join("-");
          return <label key={cell} className="text-sm text-slate-300">{!fms?"Nota":i===count-1?"Flow":i===count-2?"Escena":"P"+(i+1)}
            <select className="block min-h-12 w-full rounded border border-slate-600 bg-slate-900 px-1 text-base text-white disabled:opacity-80"
              disabled={!send||lobby||!!s.vote} value={s.notes[cell]??""}
              onChange={e=>send?.({action:"mark",cell,value:e.target.value===""?null:Number(e.target.value)})}>
              <option value="">—</option>{Array.from({length:fms?9:11},(_,n)=><option key={n} value={fms?n/2:n}>{fms?n/2:n}</option>)}
            </select></label>;
        })}</div>
      </fieldset>)}
      <p>{s.method==="wins"?"Rondas ganadas":"Acumulado"} · {result.totals.join(" / ")} · {result.missing} pendientes</p>
      {send&&!lobby&&<small>Las notas aparecen al guardarse. Puedes corregirlas hasta confirmar.</small>}
    </>}
    {s.vote?<p role="status">Voto confirmado · {name(s.vote)}</p>:send && b.roundPhase==="voting" && (free||!result.missing) && <>
      {(free||!result.choice)&&<div className="flex flex-wrap gap-2">
        {!free&&<p>Empate sin réplicas disponibles. Elige un MC.</p>}
        {[...b.participants.map(p=>p.userId),...(canRequestTie(b)?["@replica"]:[])].map(id=>
          <Button variant="option" key={id} aria-pressed={choice===id} onClick={()=>setChoice(id)}>{name(id)}</Button>)}
      </div>}
      <Button disabled={!vote} onClick={()=>send({action:"confirm",choice:vote})}>{free?"Confirmar voto":"Confirmar planilla"} {vote&&"· "+name(vote)}</Button>
    </>}
  </div>;
}

export function Jury({b,id,send,config}:{b:Battle;id:string;send:Send;config:(v:Partial<Battle["mode"]>)=>void}){
  if(!b.jury||b.recovery)return null;
  const lobby=b.status==="lobby";
  const judge=b.judges.some(j=>j.id===id);
  const own=b.jury.sheets[id];
  const progress=b.progress??[];
  const label=(v?:string)=>b.participants.find(p=>p.userId===v)?.alias??"Réplica";
  return <Panel className="space-y-4">
    <h2 className="font-battle text-2xl">Mesa de jueces · {progress.filter(p=>lobby?p.ready:p.voted).length}/{b.judges.length} {lobby?"listos":"votos"}</h2>
    <p>{b.mode.liveVotes?"Votación en vivo · el público ve notas y votos":"Voto secreto"} · Anuncio {b.mode.manualAnnouncement?"manual":"automático"}</p>
    {lobby&&!b.mode.table&&b.members.some(m=>m.userId===id&&m.roles.includes("admin"))&&<div className="flex flex-wrap gap-4">
      <label><input type="checkbox" checked={!!b.mode.liveVotes} onChange={e=>config({liveVotes:e.target.checked})}/> Mostrar notas y votos en vivo</label>
      <label><input type="checkbox" checked={!!b.mode.manualAnnouncement} onChange={e=>config({manualAnnouncement:e.target.checked})}/> Anuncio manual por host u organizador</label>
    </div>}
    <div className="flex flex-wrap gap-3 text-sm text-slate-300">{b.judges.map(j=>{
      const p=progress.find(x=>x.id===j.id);
      return <span key={j.id}>{j.alias} · {!b.members.some(m=>m.userId===j.id&&m.connected)?"Desconectado":lobby?p?.ready?"Listo":"Preparando":p?.voted?"Confirmado":"Pendiente"}</span>;
    })}</div>
    {b.mode.table&&<p>{b.mode.table.phase} · {b.mode.table.seats.join(" · ")} · {b.mode.table.method?methods[b.mode.table.method]:"Elección individual"}</p>}
    {judge&&lobby&&!b.mode.table?.method&&<div className="flex flex-wrap gap-2">{(Object.keys(methods) as Method[]).map(method=>
      <Button key={method} variant="option" aria-pressed={own?.method===method} onClick={()=>send({action:"prepare",method,ready:false})}>{methods[method]}</Button>)}</div>}
    {judge&&own&&<Card id={id} key={own.method} b={b} s={own} send={send}/>}
    {judge&&own&&lobby&&<Button disabled={own.ready} onClick={()=>send({action:"prepare",method:own.method,ready:true})}>{own.ready?"Listo · esperando al organizador":"Estoy listo"}</Button>}
    {!lobby&&b.judges.map(j=>j.id!==id&&b.jury?.sheets[j.id]&&<details key={j.id}><summary>{j.alias} · {b.jury.sheets[j.id].vote?"Confirmado":"Provisional"}</summary><Card b={b} s={b.jury.sheets[j.id]}/></details>)}
    {b.preview?<div className="space-y-2"><p>Veredicto confidencial · {label(b.preview)}</p><Button onClick={()=>send({action:"announce"})}>Veredicto anunciado</Button></div>
      :b.roundPhase==="voting"&&progress.every(p=>p.voted)&&<p>Esperando el anuncio del veredicto</p>}
    {b.roundResults.filter(x=>x.judgeVotes.length).map(x=><details open key={x.replica??0}>
      <summary>{x.replica?"Réplica "+x.replica:"Batalla"} · {label(x.winnerId)}</summary>
      {x.judgeVotes.map(v=><p key={v.judgeId}>{v.judgeName} · {label(v.votedForId)}</p>)}
    </details>)}
  </Panel>;
}
