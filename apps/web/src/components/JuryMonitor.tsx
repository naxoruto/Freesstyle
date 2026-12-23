import { ScreenDesk } from "./ScreenDesk";
import { useEffect, useState } from "react";
import { juryGroups, type JuryMonitorRoom as Room, type Tournament } from "@freestyle/shared";
import { Button } from "./ui";

const labels = {
  lobby: "Preparación", battle: "En batalla", voting: "Votación",
  announcement: "Anuncio pendiente", paused: "En pausa", result: "Resultado",
};
const connections = { online: "En línea", offline: "Sin conexión", absent: "Sin entrar" };
const readyCount = (room: Room) => room.seats.filter(s => s.ready).length;
const voteCount = (room: Room) => room.seats.filter(s => s.voted).length;
type Snapshot = { rooms: Room[]; time: string; events: { text: string; id: string; time: string }[] };

function update(previous: Snapshot, rooms: Room[], time: string): Snapshot {
  const events = rooms.flatMap(room => {
    const before = previous.rooms.find(r => r.id === room.id);
    const changes: string[] = [];
    if (!before || before.stage !== room.stage || before.replica !== room.replica)
      changes.push(labels[room.stage] + (room.replica ? " · Réplica " + room.replica : ""));
    if (before) {
      for (const seat of room.seats) {
        const old = before.seats.find(s => s.alias === seat.alias);
        if (old?.connection !== seat.connection) changes.push(seat.alias + " · " + connections[seat.connection]);
        if (seat.ready && !old?.ready) changes.push(seat.alias + " confirmó preparación");
      }
      if (before.host?.connected !== room.host?.connected)
        changes.push(room.host?.connected ? "Host en línea" : "Host sin conexión");
    }
    if (voteCount(room) && (!before || voteCount(before) !== voteCount(room)))
      changes.push("Votos recibidos · " + voteCount(room) + " de " + room.seats.length);
    return changes.map(text => ({ id: room.id, time, text }));
  });
  return { rooms, time, events: [...events, ...previous.events].slice(0, 100) };
}

function useMonitor(id: string, token: string, finished: boolean) {
  const [data, setData] = useState<Snapshot>({ rooms: [], events: [], time: "" });
  const [error, setError] = useState("");
  useEffect(() => {
    if (finished) return;
    let stopped = false;
    let pending = false;
    let controller: AbortController | undefined;
    async function refresh() {
      if (document.hidden || pending || stopped) return;
      pending = true;
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 6000);
      try {
        const res = await fetch((process.env.NEXT_PUBLIC_WS_URL || "") + "/api/tournaments/" + id + "/jury/monitor", {
          method: "POST", cache: "no-store", signal: controller.signal,
          headers: { "Content-Type": "application/json" }, body: JSON.stringify({ adminToken: token }),
        });
        if (res.status === 403 && !stopped) {
          setData({ rooms: [], time: "", events: [] });
          setError("Acceso de organizador no disponible.");
          stopped = true;
          return;
        }
        if (!res.ok) throw Error();
        const rooms: Room[] = await res.json();
        if (stopped) return;
        const time = new Date().toLocaleTimeString("es-CL", { hour12: false });
        setData(old => update(old, rooms, time));
        setError("");
      } catch {
        if (!stopped) setError("Sin actualización. Los datos pueden haber cambiado. Reintentando…");
      } finally {
        pending = false;
        window.clearTimeout(timeout);
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 3000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true;
      controller?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [id, token, finished]);
  return { ...data, error: finished ? "" : error };
}

function History({id,token,battleId}:{id:string;token:string;battleId:string}){
  const [items,setItems]=useState<Room["incidents"]>();
  const [failed,fail]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    fetch((process.env.NEXT_PUBLIC_WS_URL||"")+"/api/tournaments/"+id+"/jury/history",{
      method:"POST",signal:controller.signal,headers:{"Content-Type":"application/json"},
      body:JSON.stringify({adminToken:token,battleId})
    }).then(res=>{if(!res.ok)throw Error();return res.json();}).then(setItems)
      .catch(()=>{if(!controller.signal.aborted)fail(true);});
    return ()=>controller.abort();
  },[battleId,id,token]);
  return <details><summary className="cursor-pointer">Registro de incidencias</summary>
    {failed?"Registro no disponible":!items?"Consultando…":!items.length?"Sin incidencias":items.map((i,k)=>
      <p key={k}>{new Date(i.at).toLocaleString("es-CL")} · {i.message}</p>)}</details>
}

function Contingency({room,id,token}:{room:Room;id:string;token:string}){
  const [link,setLink]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const repeat=room.stage!=="lobby";
  async function send(alias:string,next?:string,reason?:string){
    if(next&&!window.confirm("¿Sustituir a "+alias+" por "+next+" solo en este cruce? "+
      (repeat?"Se anularán todos los votos y planillas del intento. La batalla volverá al inicio.":"Se revocará el acceso anterior.")))return;
    setBusy(true);setError("");setLink("");
    try{
      const res=await fetch((process.env.NEXT_PUBLIC_WS_URL||"")+"/api/tournaments/"+id+"/jury/contingency",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({adminToken:token,battleId:room.id,alias,next,reason,repeat,revision:room.revision})
      });
      const data=await res.json();
      if(!res.ok)throw Error(data.error||"Consulta el estado de la mesa.");
      setLink(location.origin+"/tournament?id="+id+"#"+new URLSearchParams({room:room.id,judge:next??alias,pass:data.pass}));
    }catch(err){setError(err instanceof Error&&!(err instanceof SyntaxError)?err.message:"Actualiza la mesa antes de continuar.");}
    finally{setBusy(false);}
  }
  return <div className="space-y-3">
    {room.stage!=="result"&&room.seats.filter(s=>s.connection!=="online").map(s=>
      <section key={s.alias} className="rounded-xl border border-amber-400/30 bg-amber-400/5 p-4">
        <strong className="text-amber-200">{s.alias} · {connections[s.connection]}</strong>
        <p className="my-2 text-sm">{s.voted?"Voto confirmado y conservado. El host puede anunciar cuando la mesa esté completa.":
          s.connection==="offline"?"Para recuperar su plaza, el juez debe volver a abrir la sala desde su sesión original.":"Comparte la invitación privada con este juez."}</p>
        {s.connection==="absent"&&<Button variant="secondary" disabled={busy} onClick={()=>send(s.alias)}>Obtener invitación</Button>}
        {!s.voted&&<details className="mt-3"><summary className="cursor-pointer">Gestionar ausencia</summary>
          <p className="my-3 text-sm">{repeat?"El suplente deberá presenciar la batalla completa. Se anularán todas las evaluaciones de este intento.":"El cambio solo afecta a este cruce."}</p>
          <form className="flex flex-wrap gap-3" onSubmit={event=>{
            event.preventDefault();const form=new FormData(event.currentTarget);
            void send(s.alias,String(form.get("alias")).trim(),String(form.get("reason")));
          }}>
            <input className="min-h-11 max-w-full rounded-lg bg-zinc-900 px-3" required name="alias" aria-label="Alias del suplente" placeholder="Alias del suplente" maxLength={30}/>
            <select className="min-h-11 max-w-full rounded-lg bg-zinc-900 px-3" name="reason" aria-label="Motivo">
              <option>Desconexión prolongada</option><option>Retiro del juez</option><option>Fallo del dispositivo</option>
            </select>
            <Button type="submit" disabled={busy}>{repeat?"Sustituir y repetir":"Sustituir juez"}</Button>
          </form></details>}
      </section>)}
    {link&&<label className="block">Invitación privada del cruce · copia y comparte con el juez
      <input readOnly className="block w-full rounded-lg bg-zinc-900 p-3" value={link} onFocus={e=>e.target.select()}/></label>}
    {error&&<p role="alert">{error}</p>}
    {!!room.incidents?.length&&<details open className="rounded-xl border border-white/15 p-4">
      <summary className="cursor-pointer font-bold">Registro de incidencias</summary>
      <ol className="mt-2 max-h-48 overflow-auto text-sm">{room.incidents.slice().reverse().map((i,k)=>
        <li key={k} className="py-1"><time className="text-gray-400">{new Date(i.at).toLocaleString("es-CL")}</time> · {i.message}</li>)}</ol>
    </details>}
  </div>
}

type Props = { tournament: Tournament; token: string; openBattle: (id: string) => Promise<void> };

export function JuryMonitor({ tournament: t, token, openBattle }: Props) {
  const [selection, select] = useState<{ phase: string; index: number }>();
  const [opening, setOpening] = useState(false);
  const [message, setMessage] = useState("");
  const { rooms, time, events, error } = useMonitor(t.id, token, t.status === "finished");
  const groups = juryGroups(t);
  const alias = (id?: string) => t.participants.find(p => p.userId === id)?.alias ?? "Por definir";
  const matches = groups.flatMap(g => g.battles.map((m, index) => ({
    ...m, phase: g.name, index, room: rooms.find(r => r.id === m.battleId),
    locked:t.type!=="double_elimination" && t.phases.findIndex(p=>p.name===g.name)>t.currentPhaseIndex,
  })));
  const active = matches.filter(m => !m.locked && !m.winnerId && m.battleId);
  const direct = active.find(m => m.room?.stage === "announcement")
    ?? active.find(m => m.room && m.room.stage !== "lobby")
    ?? active.find(m => m.room?.seats.some(s => s.connection === "online")) ?? active[0];
  const selected = matches.find(m => m.phase === selection?.phase && m.index === selection.index)
    ?? direct ?? matches.slice().reverse().find(m => m.winnerId && m.winnerId === t.winnerId) ?? matches.at(-1);
  if (!selected || !t.judgeTable) return null;
  const { phase, battleId, winnerId } = selected;
  const room = winnerId || selected.locked ? undefined : selected.room;
  const rule = t.judgeTable.exceptions[phase];
  const seats = room?.seats ?? (rule?.seats ?? t.judgeTable.seats).map(alias => ({ alias }));
  const votes = room ? voteCount(room) : 0;
  const prep = room?.stage === "lobby";
  const count = room && prep ? readyCount(room) : votes;
  const online = room?.seats.filter(s => s.connection === "online").length ?? 0;
  const pending = room?.stage === "announcement";
  const activity = events.filter(e => e.id === battleId).slice(0, 5);
  const stage = (m: typeof selected) => m.winnerId ? "Finalizada" : m.locked ? "Próxima fase" : !m.battleId ? "Por definir"
    : m.room ? labels[m.room.stage] : time ? "Sin datos" : "Consultando…";
  const info = pending ? (room.host?.connected ? "El host debe anunciar." : "Puedes anunciar desde la sala.")
    : prep ? online < seats.length ? "Faltan jueces por conectar." : count < seats.length ? "Falta confirmar preparación." : "Mesa lista."
    : room?.stage === "paused" ? "Reanuda la batalla desde la sala."
    : room?.stage === "voting" ? (votes === seats.length ? "Procesando resultado…" : "Esperando confirmaciones.")
    : room ? "Ronda " + room.round : "Sin información de sala.";
  return <section className="my-6 space-y-4" aria-label="Seguimiento del jurado">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-sm text-gray-400">{t.name}</p>
        <h2 className="font-battle text-4xl uppercase italic">Mesa de jueces</h2></div>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Fase del jurado" className="min-h-11 max-w-full rounded-lg border border-white/20 bg-zinc-900 px-3"
          value={phase} onChange={e => select({ phase: e.target.value, index: 0 })}>
          {groups.map(g => <option key={g.name}>{g.name}</option>)}
        </select>
        {direct && <Button variant="secondary" onClick={() => select(undefined)}>Ir al directo</Button>}
      </div>
    </div>
    <ScreenDesk id={t.id} tournament={t} token={token}/>
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    <nav aria-label="Cruces de la fase" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {matches.filter(m => m.phase === phase).map(m => <button key={m.index} aria-pressed={selected === m}
        onClick={() => select({ phase, index: m.index })}
        className={"rounded-xl border p-3 text-left text-sm " + (selected === m ? "border-red-400 bg-red-500/10" : "border-white/15 bg-white/5 hover:border-white/50")}>
        <span className={m.winnerId ? "text-emerald-300" : "text-gray-300"}>{m.index + 1} · {stage(m)}</span>
        <strong className="mt-1 block break-words">{alias(m.mc1Id)} vs {alias(m.mc2Id)}</strong>
      </button>)}
    </nav>
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-r from-red-950 via-zinc-900 to-blue-950 text-center">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-3 py-6 font-battle text-3xl uppercase italic sm:text-5xl">
        <span className="min-w-0 break-words text-red-300">{alias(selected.mc1Id)}</span>
        <span className="text-xl">VS</span>
        <span className="min-w-0 break-words text-blue-300">{alias(selected.mc2Id)}</span>
      </div>
      <p className="bg-black/40 p-3 text-sm">{phase} · {stage(selected)}
        {!!room?.replica && " · Réplica " + room.replica}
        {room && (room.liveVotes ? " · Voto en vivo" : " · Voto secreto")}
        {winnerId && <strong className="text-emerald-300"> · Ganador · {alias(winnerId)}</strong>}</p>
    </div>
    {winnerId&&battleId&&<History key={battleId} battleId={battleId} id={t.id} token={token}/>}
    {room&&<Contingency key={room.id} room={room} id={t.id} token={token}/>}
    <div className="grid gap-4 lg:grid-cols-[1.8fr_1fr]">
      <div className="rounded-2xl border border-white/10 bg-white/5">
        <div className="flex flex-wrap items-center justify-between gap-2 p-4">
          <h3 className="font-bold">Estado del jurado</h3>
          <span className="text-sm text-gray-300">{room ? online + "/" + seats.length + " en línea" : seats.length + " plazas"}</span>
        </div>
        <ul>{seats.map(({ alias }, i) => {
          const seat = room?.seats[i];
          return <li key={alias} className="grid grid-cols-2 items-center gap-2 border-t border-white/10 px-4 py-3 text-sm sm:grid-cols-[1.3fr_1fr_1fr_1fr]">
            <strong className="break-words">{alias}</strong>
            {seat && <>
              <span className={seat.connection === "online" ? "text-emerald-300" : "text-amber-300"}>{connections[seat.connection]}</span>
              <span>{seat.ready ? "Listo" : "Sin preparar"}</span>
              <span className={seat.voted ? "text-emerald-300" : "text-gray-300"}>
                {seat.voted ? "✓ Votó" : room.stage === "voting" ? "Falta voto" : "Sin voto"}
              </span>
            </>}
          </li>;
        })}</ul>
        <p className="border-t border-white/10 p-4 text-xs text-gray-300">
          {rule && "Mesa especial de esta fase. "}El panel oculta las notas y el voto individual.
        </p>
      </div>
      <aside className="space-y-4 rounded-2xl border border-white/10 bg-white/5 p-4">
        {room && <div role="status">
          <div className="flex items-center justify-between"><strong>{prep ? "Jueces listos" : "Votos recibidos"}</strong>
            <span className="text-2xl font-bold">{count} / {seats.length}</span></div>
          <div className="my-3 flex gap-1">{seats.map((s, i) => <span key={s.alias}
            className={"h-2 flex-1 rounded " + (i < count ? "bg-emerald-400" : "bg-white/15")}/>)}</div>
          <p className="text-sm">{error ? "Datos sin actualizar" : info}</p>
          <p className="mt-2 break-words text-sm text-gray-300">Host · {room.host ? room.host.alias + (room.host.connected ? " · En línea" : " · Sin conexión") : "Sin asignar"}</p>
        </div>}
        {selected.locked && <p>Completa la fase anterior para abrir este cruce.</p>}
        {!selected.locked && battleId && !winnerId && <Button fullWidth disabled={opening || !!error} onClick={async () => {
          setOpening(true);
          setMessage("");
          try { await openBattle(battleId); }
          catch { setMessage("No se pudo abrir la sala. Reintenta la conexión."); }
          finally { setOpening(false); }
        }}>{pending && !room.host?.connected ? "Ir a la sala para anunciar" : "Abrir sala"}</Button>}
        {message && <p role="alert">{message}</p>}
        <div className="border-t border-white/10 pt-3">
          <h3 className="font-semibold">Actividad de esta sesión</h3>
          {winnerId && <p className="mt-2 break-words text-sm text-emerald-300">Victoria de {alias(winnerId)}</p>}
          <ol>{activity.map((e, i) => <li key={i} className="mt-2 break-words text-sm">
            <time className="mr-2 font-mono text-xs text-gray-400">{e.time}</time>{e.text}</li>)}</ol>
          {!activity.length && !winnerId && <p className="text-sm text-gray-400">Sin cambios observados.</p>}
          {time && !winnerId && <p className="mt-3 text-xs text-gray-400">Última consulta · {time}</p>}
        </div>
      </aside>
    </div>
  </section>;
}
