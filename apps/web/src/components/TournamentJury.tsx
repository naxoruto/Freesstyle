import { TournamentEntries, RulesPreview } from "./TournamentEntries";
import { useState } from "react";
import { juryPhases, validEntryRules, type JudgeTable, type Tournament } from "@freestyle/shared";
import { Button, Panel, TextArea, TextField } from "./ui";

const methods={free:"Voto libre",fms:"Clásica FMS",wins:"Rondas ganadas",sum:"Puntaje acumulado"};
const lines=(text:string)=>text.split("\n").map(s=>s.trim().replace(/\s+/g," ")).filter(Boolean);

export function TournamentJury({t,token,save,loading}:{t:Tournament;token:string;save:(v:JudgeTable|null)=>Promise<boolean>;loading:boolean}){
  const [names,setNames]=useState(t.judgeTable?.seats.join("\n")??"");
  const [rules,setRules]=useState(t.judgeTable?.exceptions??{});
  const [links,setLinks]=useState<{alias:string;pass:string}[]>([]);
  const [message,setMessage]=useState("");
  const [editing,setEditing]=useState(false);
  const [base,setBase]=useState(t.judgeTable?.rules);
  const [phases,setPhases]=useState(t.judgeTable?.phaseRules ?? {});
  async function invite(){
    try{
      const res=await fetch((process.env.NEXT_PUBLIC_WS_URL||"")+"/api/tournaments/"+t.id+"/jury/links",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({adminToken:token})
      });
      if(!res.ok)throw Error();
      setLinks(await res.json());
      setMessage("Comparte cada enlace únicamente con su juez. Sirve para todos sus cruces.");
    }catch{setMessage("No se pudieron obtener las invitaciones.");}
  }
  async function apply(table:JudgeTable|null){
    if (table?.rules && (!validEntryRules(table.rules) || !Object.values(table.phaseRules??{}).every(validEntryRules))) {
      setMessage("Revisa las consignas de las rondas y réplicas de cada fase."); return;
    }
    if(await save(table)){
      setLinks([]);setMessage("Cambios guardados");setEditing(false);
      if(!table){setNames("");setRules({});setBase(undefined);setPhases({});}
    }else setMessage("Revisa cada mesa. Usa 1, 3 o 5 nombres diferentes.");
  }
  return <Panel className="space-y-4">
    <h2 className="font-battle text-2xl">{token && t.status !== "setup" ? "Integrantes y reglas" : "Mesa de jueces"}</h2>
    <p>{t.judgeTable?.seats.join(" · ")??"Sin mesa permanente"}</p>
    {!editing && t.judgeTable?.rules && <RulesPreview table={t.judgeTable}/>}
    {t.judgeTable&&Object.entries(t.judgeTable.exceptions).map(([phase,e])=>
      <p key={phase}>{phase} · {e.seats.join(", ")} · {e.method?methods[e.method]:"Elección individual"}</p>)}
    {token&&t.status==="setup"&&<Button variant="secondary" onClick={()=>setEditing(!editing)}>{editing?"Cerrar editor":"Configurar mesa"}</Button>}
    {editing&&t.status==="setup"&&<div className="space-y-3">
      <p>Usa 1, 3 o 5 jueces, uno por línea. Los MC del cuadro participan presencialmente. Cada juez elige su método y confirma antes de cada cruce.</p>
      <TextArea label="Jueces titulares" value={names} onChange={e=>setNames(e.target.value)}/>
      <TournamentEntries tournament={t} base={base} setBase={setBase} phases={phases} setPhases={setPhases}/>
      <h3>Excepciones por fase</h3>
      <p>Marca una fase solo para sustituir integrantes o su método. Este selector tiene prioridad sobre el método de las rondas. Los demás cruces usan la mesa titular.</p>
      {juryPhases(t).map(phase=>{
        const rule=rules[phase];
        return <div key={phase} className="space-y-2 border-t border-white/15 py-2">
          <label><input type="checkbox" checked={!!rule} onChange={e=>{
            const next={...rules};
            if(e.target.checked) next[phase]={seats:lines(names),method:(phases[phase]??base)?.method};
            else delete next[phase];
            setRules(next);
          }}/> {phase}</label>
          {rule&&<>
            <TextArea label={"Jueces · "+phase} value={rule.seats.join("\n")} onChange={e=>setRules({...rules,[phase]:{...rule,seats:e.target.value.split("\n")}})}/>
            <select className="rounded bg-slate-900 p-3" aria-label={"Método · "+phase} value={rule.method??""}
              onChange={e=>setRules({...rules,[phase]:{...rule,method:(e.target.value||undefined) as typeof rule.method}})}>
              <option value="">Elección individual</option>
              {Object.entries(methods).map(([k,label])=><option key={k} value={k}>{label}</option>)}
            </select>
          </>}
        </div>;
      })}
      <Button disabled={loading} onClick={()=>apply({rules:base,phaseRules:base?phases:undefined,seats:lines(names),exceptions:Object.fromEntries(Object.entries(rules).map(([k,r])=>[k,{...r,seats:lines(r.seats.join("\n"))}]))})}>Guardar mesa</Button>
      {t.judgeTable&&<Button variant="ghost" disabled={loading} onClick={()=>apply(null)}>Quitar mesa</Button>}
    </div>}
    {token&&t.judgeTable&&t.status!=="finished"&&<Button variant="secondary" onClick={invite}>Ver invitaciones personales</Button>}
    <p role="status">{message}</p>
    {links.map(({alias,pass})=><TextField key={alias} readOnly label={alias} onFocus={e=>e.target.select()}
      value={location.origin+"/tournament?id="+t.id+"#"+new URLSearchParams({judge:alias,pass})}/>)}
  </Panel>;
}
