import { expect, it, vi } from "vitest";
import { width, type EntryRules, type Method } from "@freestyle/shared";
import { BattleRoomManager, needsOpeningCoin } from "./battleRoom";
import { TournamentRoomManager } from "./tournamentRoom";
import { getDefaultModeConfig } from "../modes/modes";
import { act } from "./jury";

vi.mock("./battlePersistence", () => ({ BattlePersistence: class {
  async create() {} async update() {} async addJudge() {} async commitMemberRoles() {}
  async commitBattleAndResult() {} async saveSession() {}
} }));
vi.mock("./tournamentPersistence", () => ({ TournamentPersistence: class {
  async create() {} async update() {}
} }));

const rules: EntryRules = {
  rounds: [
    { format:"4×4",entries:6,opening:"Primer MC" },
    { format:"Temática",prompt:"Ciudad",entries:2,opening:"Alternar" },
    { format:"8×8",entries:1,opening:"Segundo MC" },
  ],
  limit:1,tie:{format:"4×4", entries:2,opening:"Sorteo"},manual:true,live:false,
};

it("alterna las entradas por ronda, conserva índices FMS y aplica la excepción de final", async ()=>{
  const rooms=new BattleRoomManager();
  const tournaments=new TournamentRoomManager(rooms);
  const {tournament:t,adminToken:key}=tournaments.createTournamentWithParticipants(
    "Copa","manual","single_elimination",["A","B","C","D"],{capacity:4})!;
  await tournaments.confirmCreation(t.id);
  const seats=["Sol","Luz","Mar"];
  const table={seats,exceptions:{},rules,phaseRules:{Final:{...rules,method:"fms" as const,rounds:[rules.rounds[2]]}}};
  const created=tournaments.createTournament("Otra copa","manual","single_elimination",{capacity:4,judgeTable:table})!;
  expect(tournaments.getRegistration(created.tournament.id)?.entryRules).toEqual(rules);
  expect(tournaments.createTournament("Otra copa","manual","single_elimination",{capacity:4,judgeTable:{
    ...table,phaseRules:{"Octavos de final":rules},
  }})).toBeNull();
  for(const entries of [0,1.5,25]){
    expect(await tournaments.configureTable(t.id,key,{...table,rules:{...rules,rounds:[{...rules.rounds[0],entries}]}})).toBeNull();
  }
  expect(await tournaments.configureTable(t.id,key,table)).toBe(t);
  tournaments.confirmParticipants(t.id,key);
  tournaments.startTournament(t.id,key,getDefaultModeConfig("clasico"));
  const b=rooms.listBattles()[0];
  expect(b.mode.timerMode).toBe("manual");
  expect(b.replicaConfig?.mode.entriesPerParticipant).toBe(2);
  expect([0,1,2].map(i=>width(b,i,"fms"))).toEqual([8,4,4]);
  rooms.joinBattle(b.id,"admin",{id:"admin",name:"Admin",alias:"Admin",role:"admin"},rooms.getAdminToken(b.id));
  const methods:Method[]=["fms","free","wins"];
  seats.forEach((alias,i)=>{
    rooms.joinBattle(b.id,alias,{id:alias,name:alias,alias,role:"judge"});
    for(const ready of [false,true])
      expect(act(b,alias,{type:"jury",action:"prepare",method:methods[i],ready,revision:b.jury!.revision})).toBeUndefined();
  });
  expect(rooms.startBattle("admin",false)).toHaveProperty("battle");
  for(const [index,n] of [6,2,1].entries()){
    expect(b.currentRound).toBe(index+1);
    expect(b.mode.entriesPerParticipant).toBe(n);
    for(let i=0;i<2*n;i++){
      rooms.nextPhase(b.id);
      expect(b.currentTurn).toBe(b.participants[(i+Number(index>0))%2].userId);
      expect(rooms.completeEntry("admin",false)).toHaveProperty("shouldAdvance",true);
      rooms.nextPhase(b.id);
    }
    expect(Object.values(b.entriesRemaining)).toEqual([0,0]);
    if(index<2)rooms.nextPhase(b.id);
  }
  expect(b.roundPhase).toBe("voting");
  for(const match of t.phases[0].battles)tournaments.recordBattleResult(match.battleId!,match.mc1Id!);
  const final=rooms.listBattles().at(-1)!;
  expect(final.mode.rounds).toBe(1);
  expect(final.mode.table?.method).toBe("fms");
  rooms.joinBattle(final.id,"last",{id:"last",name:"Sol",alias:"Sol",role:"judge"});
  expect(act(final,"last",{type:"jury",action:"prepare",method:"free",revision:final.jury!.revision})).toBe("Método definido por la fase");
});

it("solo espera la moneda cuando falta la apertura de una ronda por entradas", () => {
  const round = { format: "4×4" as const, entries: 2, opening: "Primer MC" as const };
  const plan = { rounds: [round], tie: round, limit: 1, criterion: "majority" as const, margin: 0 };
  const plain = { mode: {} } as unknown as Parameters<typeof needsOpeningCoin>[0];
  expect(needsOpeningCoin(plain)).toBe(false);
  const preset = { mode: { plan, coin: { opener: "MC 1" } } } as unknown as Parameters<typeof needsOpeningCoin>[0];
  expect(needsOpeningCoin(preset)).toBe(false);
  (preset.mode as { coin?: object }).coin = {};
  expect(needsOpeningCoin(preset)).toBe(true);
});
