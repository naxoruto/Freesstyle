import { useState } from "react";
import { juryGroups, type Tournament } from "@freestyle/shared";
import { Button } from "./ui";

type Direction = { scene:string; room:string; sponsor:string };
type Feed = { key:string; direction:Direction };

export function ScreenDesk({id,token,tournament:t}:{id:string;token?:string;tournament?:Tournament}) {
  const [feed,setFeed]=useState<Feed>();
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [stream,setStream]=useState(false);
  const [sponsor,setSponsor]=useState("");
  const scope=(t?"tournament/":"battle/")+id;
  const url=feed ? "/emision.html#"+new URLSearchParams({scope,key:feed.key,mode:stream?"stream":"venue"}) : "";
  const alias=(id?:string)=>t?.participants.find(p=>p.userId===id)?.alias??"Por definir";

  async function send(action:string, patch?:Partial<Direction>) {
    setBusy(true);
    setNotice("");
    try {
      const response=await fetch((process.env.NEXT_PUBLIC_WS_URL??"")+"/api/screen/"+scope,{
        method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action,adminToken:token,direction:patch && {...feed?.direction,...patch}}),
      });
      if(!response.ok) throw Error();
      if(action==="stop"){
        setFeed(undefined);
        setNotice("Emisión cerrada. Los enlaces anteriores han caducado.");
      } else {
        const current:Feed=await response.json();
        setFeed(current);
        if(action==="open") setSponsor(current.direction.sponsor);
      }
    } catch {setNotice("No se pudo actualizar la emisión. Comprueba la conexión y vuelve a abrir la consola.");}
    finally {setBusy(false);}
  }

  return <details className="rounded-2xl border border-white/15 bg-slate-950 p-4">
    <summary className="cursor-pointer py-2 font-bold">Pantalla pública · Proyección y streaming</summary>
    {!feed ? <Button disabled={busy} onClick={()=>send("open")}>Abrir consola</Button> :
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      <div className="flex flex-wrap gap-2">
        {["Proyección","Streaming"].map((name,i)=><Button key={name} variant="option"
          aria-pressed={stream===!!i} onClick={()=>setStream(!!i)}>{name}</Button>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <iframe className="aspect-video w-full rounded-lg bg-slate-700" key={url} src={url}
          title="Previsualización de pantalla pública" allowFullScreen/>
        <div className="min-w-0 space-y-3">
          {t && <label className="block text-sm">Cruce en emisión
            <select className="mt-1 block min-h-11 w-full rounded-lg bg-slate-800 p-2" value={feed.direction.room}
              onChange={e=>send("direct",{room:e.target.value,scene:"auto"})}>
              <option value="">Automático · Seguir torneo</option>
              {juryGroups(t).flatMap(g=>g.battles.filter(m=>m.battleId).map(m=>
                <option key={m.battleId} value={m.battleId}>{g.name} · {alias(m.mc1Id)} vs {alias(m.mc2Id)}</option>))}
            </select>
          </label>}
          <div className="flex flex-wrap gap-2">
            {Object.entries({auto:"En directo",intro:"Presentación",...(t?{bracket:"Cuadro"}:{}),pause:"Pausa técnica"}).map(([scene,label])=>
              <Button key={scene} variant="option" aria-pressed={scene===feed.direction.scene}
                onClick={()=>send("direct",{scene})}>{label}</Button>)}
          </div>
          <label className="block text-sm">Patrocinador
            <input maxLength={36} className="mt-1 block w-full rounded-lg bg-slate-800 p-3"
              value={sponsor} onChange={e=>setSponsor(e.target.value)}/>
          </label>
          <Button variant="secondary" onClick={()=>send("direct",{sponsor:sponsor.trim()})}>Aplicar rótulo</Button>
        </div>
      </div>
      <p className="text-sm text-gray-300">{stream?"Añade el enlace en OBS como fuente de navegador a 1920 × 1080. El cuadro y las pausas cubren el vídeo.":"Abre la salida en el proyector y haz doble clic para ampliar."} Cambiar de vista selecciona el enlace que vas a abrir. Las escenas se sincronizan en ambas salidas.</p>
      <div className="flex flex-wrap items-center gap-3">
        <a className="rounded-lg bg-red-600 px-4 py-3 font-bold" href={url} target="_blank" rel="noreferrer">Abrir salida limpia ↗</a>
        <Button variant="secondary" onClick={async()=>{
          try { await navigator.clipboard.writeText(new URL(url,location.href).href);setNotice("Enlace de solo lectura copiado."); }
          catch {setNotice("Copia el enlace con el menú de «Abrir salida limpia».");}
        }}>Copiar enlace</Button>
        <Button variant="ghost" onClick={()=>{if(window.confirm("¿Cerrar todas las salidas de esta emisión?"))void send("stop");}}>Cerrar emisión</Button>
      </div>
      <p className="text-xs text-gray-400">El enlace de lectura caduca al cerrar la emisión o reiniciar el servidor. La pausa visual no detiene la batalla.</p>
    </fieldset>}
    <p role="status">{notice}</p>
  </details>;
}
