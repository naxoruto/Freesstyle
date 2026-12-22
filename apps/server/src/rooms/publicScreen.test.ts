import { expect, it, vi } from "vitest";
import { BattleRoomManager } from "./battleRoom";
import { publicScreen, Outputs, type Direction } from "./publicScreen";

vi.mock("./battlePersistence",()=>({ BattlePersistence: class { async create() {} } }));
const direction:Direction={scene:"auto",room:"",sponsor:""};
function fixture() {
  const b=new BattleRoomManager().createBattle({individual:true,manualAnnouncement:true,liveVotes:true});
  b.status="in_progress";
  b.roundPhase="voting";
  b.participants=["Rojo","Azul"].map(alias=>({
    alias,name:alias,userId:"private-"+alias,roundsWon:0,currentScore:0,isActive:false,
  }));
  b.judges=[{id:"private",alias:"hidden"}];
  b.jury!.sheets.private={method:"fms",ready:true,notes:{"0-0-0":4},vote:"private-Rojo"};
  return b;
}

it("muestra solo el progreso antes del anuncio incluso con voto en vivo",()=>{
  const b=fixture();
  expect(JSON.parse(JSON.stringify(publicScreen(undefined,[b],direction)))).toEqual({
    title:"Freestyle Arena",sponsor:"",names:["Rojo","Azul"],phase:"1 vs 1",replica:0,
    scene:"waiting",votes:1,total:1,
  });
  b.status="finished";
  b.roundResults=[{round:1,winnerId:"private-Rojo",scores:{"private-Rojo":1},judgeVotes:[]}];
  expect(publicScreen(undefined,[b],direction).scene).toBe("break");
  b.jury!.released=true;
  expect(publicScreen(undefined,[b],direction)).toMatchObject({scene:"result",winner:"Rojo",scores:[1,0]});
});
it("usa las entradas reales y oculta el turno durante la recuperación",()=>{
  const b=fixture();
  b.mode.timerMode="manual";
  b.mode.entriesPerParticipant=6;
  b.entriesRemaining["private-Azul"]=4;
  b.currentTurn="private-Azul";
  b.roundPhase="mc2_turn";
  b.replicaCount=1;
  expect(publicScreen(undefined,[b],direction)).toMatchObject({active:1,entry:3,entries:6,replica:1});
  b.recovery={paused:true};
  expect(publicScreen(undefined,[b],direction)).toEqual({scene:"break",title:"Freestyle Arena",sponsor:""});
});
it("aísla las emisiones y revoca enlaces anteriores",()=>{
  const feeds=new Outputs();
  const {key}=feeds.control("A");
  feeds.control("B");
  expect(feeds.read("B",key)).toBeUndefined();
  feeds.control("A",{...direction,scene:"pause"});
  expect(feeds.read("A",key)?.scene).toBe("pause");
  feeds.stop("A");
  expect(feeds.control("A").key).not.toBe(key);
  expect(feeds.read("A",key)).toBeUndefined();
});
