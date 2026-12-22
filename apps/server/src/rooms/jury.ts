import { Battle, JuryAction, evaluate, width, canRequestTie } from "@freestyle/shared";
import { randomUUID } from "node:crypto";

export function resetJury(b:Battle){
  b.jury=undefined;
  if(!b.mode.individual || b.mode.exhibition || b.mode.plan?.criterion==="points") return;
  b.mode.votingSystem="free_vote";
  b.mode.showScoresToSpectators=b.mode.liveVotes===true;
  b.jury={revision:randomUUID(),sheets:{}};
}

function complete(b:Battle){
  return b.roundPhase==="voting" && b.judges.length>0 && b.judges.every(j=>b.jury?.sheets[j.id]?.vote);
}

function canAnnounce(b:Battle,id:string){
  const host=b.members.find(m=>m.connected && m.userId===b.hostId);
  return host ? host.userId===id : b.members.some(m=>m.connected && m.userId===id && m.roles.includes("admin"));
}

export function tally(b:Battle){
  const judgeVotes=b.judges.map(j=>({judgeName:j.alias,judgeId:j.id,votedForId:b.jury!.sheets[j.id].vote}));
  const scores=Object.fromEntries(b.participants.map(p=>[p.userId,judgeVotes.filter(v=>v.votedForId===p.userId).length]));
  return {judgeVotes,scores,winnerId:Object.keys(scores).find(id=>scores[id]>judgeVotes.length/2)};
}

export function view(b:Battle,id=""):Battle {
  if(!b.jury) return b;
  const {sheets,revision}=b.jury;
  const progress=b.judges.map(j=>({id:j.id,ready:!!sheets[j.id]?.ready,voted:!!sheets[j.id]?.vote}));
  const member=b.members.find(m=>m.userId===id);
  const live=b.mode.liveVotes===true && !b.participants.some(p=>p.userId===id)
    && (member?.roles.includes("judge") ? !!sheets[id]?.vote : member?.roles.includes("spectator"));
  const visible=Object.fromEntries(b.judges.filter(j=>live || j.id===id).map(j=>[j.id,sheets[j.id]]));
  const preview=b.mode.manualAnnouncement && complete(b) && canAnnounce(b,id) ? tally(b).winnerId??"@replica":undefined;
  return {...b,incidents:undefined,initialMode:undefined,progress,preview,jury:{revision,sheets:visible}};
}

export function act(b:Battle,id:string,e:JuryAction){
  const jury=b.jury;
  if(!jury || b.recovery || b.status==="finished" || jury.revision!==e.revision) return "Acción fuera de plazo";
  if(e.action==="announce"){
    if(!complete(b)||!canAnnounce(b,id)||!b.mode.manualAnnouncement) return "Anuncio no autorizado";
    jury.released=true;
    return;
  }
  if(!b.judges.some(j=>j.id===id)) return "No eres juez";
  const sheet=jury.sheets[id];
  if(e.action==="layout" && b.mode.table && sheet && !sheet.vote){
    sheet.layout=e.layout??undefined;
    return;
  }
  if(e.action==="prepare" && b.status==="lobby" && e.method){
    if(b.mode.table?.method && b.mode.table.method!==e.method)return "Método definido por la fase";
    if(e.ready && sheet?.method!==e.method) return "Revisa tu método";
    jury.sheets[id]={layout:sheet?.layout,method:e.method,ready:!!e.ready,notes:{}};
    return;
  }
  if(!sheet?.ready || sheet.vote || b.status==="lobby") return "Planilla cerrada";
  if(e.action==="mark" && e.cell && sheet.method!=="free"){
    const [r,m,i]=e.cell.split("-").map(Number);
    const n=e.value;
    if(!/^\d+-[01]-\d+$/.test(e.cell)||e.cell!==[r,m,i].join("-")||r>=b.currentRound||i>=width(b,r,sheet.method)) return "Casilla inválida";
    if(n===null) delete sheet.notes[e.cell];
    else if(typeof n==="number" && n>=0 && (sheet.method==="fms"?n<=4 && Number.isInteger(n*2):n<=10 && Number.isInteger(n))) sheet.notes[e.cell]=n;
    else return "Nota inválida";
    return;
  }
  if(e.action!=="confirm" || b.roundPhase!=="voting") return "Espera al cierre";
  const result=sheet.method==="free"?undefined:evaluate(b,sheet);
  if(result?.missing) return "Completa la planilla";
  const vote=result?.choice??e.choice;
  if(!vote || !(b.participants.some(p=>p.userId===vote) || vote==="@replica" && canRequestTie(b))) return "Elige un MC";
  sheet.vote=vote;
  if(complete(b) && !b.mode.manualAnnouncement) jury.released=true;
}
