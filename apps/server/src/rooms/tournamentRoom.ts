import { validEntryRules, entryPlan } from "@freestyle/shared";
import { createHmac } from "node:crypto";
import { juryPhases, type JudgeTable, LOCAL_PARTICIPANT_PREFIX } from "@freestyle/shared";
import { v4 as uuid } from "uuid";
import { validateConfig, type BattleModeConfig, type ReplicaConfig, type Tournament, type TournamentCapacity, type TournamentParticipant, type TournamentPhase, type TournamentType } from "@freestyle/shared";
import { BattleRoomManager } from "./battleRoom";
import { generateShortId } from "./id";
import { TournamentPersistence } from "./tournamentPersistence";
import { getDefaultModeConfig } from "../modes/modes";

interface TournamentCreateOptions {
  logo?: string;
  organizer?: string;
  capacity?: number;
  modeConfig?: BattleModeConfig;
  judgeTable?: JudgeTable;
}

function phaseName(size: number): string {
  if (size === 2) return "Final";
  if (size === 4) return "Semifinal";
  if (size === 8) return "Cuartos de final";
  if (size === 16) return "Octavos de final";
  return `Ronda de ${size}`;
}

export class TournamentRoomManager {
  private tournaments = new Map<string, Tournament>();
  private adminTokens = new Map<string, string>();
  private persistence = new TournamentPersistence();
  private joinQueues = new Map<string, Promise<unknown>>();
  private creationWrites = new Map<string, Promise<void>>();

  constructor(private battleManager: BattleRoomManager) {}

  canMonitorJury(id: string, token: string): boolean {
    return !!token && !!this.authorize(id, token)?.judgeTable;
  }

  createTournamentWithParticipants(name: string, bracketMode: "manual" | "random", type: TournamentType, aliases: unknown, options?: TournamentCreateOptions): { tournament: Tournament; adminToken: string } | null {
    if (!Array.isArray(aliases) || aliases.length < 4 || aliases.length > 128 || (aliases.length & (aliases.length - 1)) !== 0) return null;
    if (!aliases.every(alias => typeof alias === "string" && alias.trim().length > 0 && alias.trim().length <= 40)) return null;
    const created = this.createTournament(name, bracketMode, type, options, false);
    if (!created) return null;
    const participants = aliases.map(alias => ({ userId: uuid(), alias: (alias as string).trim(), eliminated: false }));
    created.tournament.participants = participants.slice(0, created.tournament.capacity);
    created.tournament.suplentes = participants.slice(created.tournament.capacity);
    this.queueCreation(created.tournament, created.adminToken);
    return created;
  }

  createTournament(name: string, bracketMode: "manual" | "random", type: TournamentType = "single_elimination", options?: TournamentCreateOptions, queueWrite = true): { tournament: Tournament; adminToken: string } | null {
    const capacity = options?.capacity ?? 8;
    if (![4, 8, 16].includes(capacity)) return null;
    if (type === "king_of_the_hill") return null;
    const modeConfig = options?.modeConfig ?? getDefaultModeConfig("clasico");
    if (!this.validRules(modeConfig)) return null;
    const id = generateShortId();
    const adminToken = uuid();
    const tournament: Tournament = {
      id,
      name: name.trim(),
      status: "setup",
      participants: [],
      phases: [],
      currentPhaseIndex: 0,
      bracketMode,
      type,
      logo: options?.logo,
      organizer: options?.organizer,
      capacity: capacity as TournamentCapacity,
      suplentes: [],
      registrationClosed: false,
      modeConfig,
      auditLog: [],
      createdAt: new Date().toISOString(),
    };
    if (options?.judgeTable !== undefined) {
      const table = this.parseTable(tournament, options.judgeTable);
      if (!table) return null;
      tournament.judgeTable = table;
    }
    this.tournaments.set(id, tournament);
    this.adminTokens.set(id, adminToken);
    if (queueWrite) this.queueCreation(tournament, adminToken);
    return { tournament, adminToken };
  }

  private queueCreation(tournament: Tournament, adminToken: string): void {
    const creation = this.persistence.create(tournament, adminToken);
    const id = tournament.id;
    this.creationWrites.set(id, creation);
    void creation.catch(error => console.error("No se pudo guardar el torneo", error));
  }

  async confirmCreation(id: string): Promise<void> {
    const write = this.creationWrites.get(id);
    if (!write) throw new Error("No hay creación pendiente");
    try {
      await write;
    } catch (error) {
      this.tournaments.delete(id);
      this.adminTokens.delete(id);
      throw error;
    } finally {
      this.creationWrites.delete(id);
    }
  }

  addParticipant(tournamentId: string, adminToken: string, alias: string): Tournament | null {
    const tournament = this.authorize(tournamentId, adminToken);
    if (!tournament || tournament.status !== "setup" || !alias.trim()) return null;
    const participant = { userId: uuid(), alias: alias.trim(), eliminated: false };
    if (tournament.participants.length < tournament.capacity) {
      tournament.participants.push(participant);
      this.invalidateDraw(tournament);
    } else {
      tournament.suplentes.push(participant);
    }
    this.persist(tournament);
    return tournament;
  }

  joinTournament(tournamentId: string, alias: string, registrationId?: string): Promise<TournamentParticipant | null> {
    const key = tournamentId.toLowerCase();
    const previous = this.joinQueues.get(key) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(() => this.joinTournamentNow(key, alias, registrationId));
    this.joinQueues.set(key, current);
    void current.then(() => { if (this.joinQueues.get(key) === current) this.joinQueues.delete(key); }, () => { if (this.joinQueues.get(key) === current) this.joinQueues.delete(key); });
    return current;
  }

  private async joinTournamentNow(tournamentId: string, alias: string, registrationId?: string): Promise<TournamentParticipant | null> {
    const tournament = this.tournaments.get(tournamentId.toLowerCase());
    const cleanAlias = typeof alias === "string" ? alias.trim() : "";
    if (!tournament || !cleanAlias || cleanAlias.length > 40) return null;
    if (registrationId && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(registrationId)) return null;
    const existing = registrationId && [...tournament.participants, ...tournament.suplentes].find(participant => participant.userId === registrationId);
    if (existing) {
      await this.persistence.update(tournament);
      return existing.alias === cleanAlias ? existing : null;
    }
    if (tournament.status !== "setup" || tournament.registrationClosed) return null;
    const participant = { userId: registrationId ?? uuid(), alias: cleanAlias, eliminated: false };
    if (tournament.participants.length < tournament.capacity) tournament.participants.push(participant);
    else tournament.suplentes.push(participant);
    try {
      await this.persistence.update(tournament);
    } catch (error) {
      const titularIndex = tournament.participants.findIndex(candidate => candidate.userId === participant.userId);
      if (titularIndex >= 0) {
        tournament.participants.splice(titularIndex, 1);
        const next = tournament.suplentes.shift();
        if (next) tournament.participants.push(next);
      } else {
        const suplenteIndex = tournament.suplentes.findIndex(candidate => candidate.userId === participant.userId);
        if (suplenteIndex >= 0) tournament.suplentes.splice(suplenteIndex, 1);
      }
      throw error;
    }
    return participant;
  }

  getRegistration(tournamentId: string, participantId?: string) {
    const tournament = this.tournaments.get(tournamentId.toLowerCase());
    if (!tournament) return null;
    const titular = participantId ? tournament.participants.find(participant => participant.userId === participantId) : undefined;
    const suplente = participantId ? tournament.suplentes.find(participant => participant.userId === participantId) : undefined;
    return {
      id: tournament.id,
      name: tournament.name,
      logo: tournament.logo,
      organizer: tournament.organizer,
      capacity: tournament.capacity,
      status: titular ? "titular" as const : suplente ? "suplente" as const : "sin_inscripcion" as const,
      alias: (titular ?? suplente)?.alias,
      registrationClosed: !!tournament.registrationClosed,
      tournamentStatus: tournament.status,
      modeConfig: tournament.modeConfig ?? getDefaultModeConfig("clasico"),
      entryRules: tournament.judgeTable?.rules,
      phaseRules: tournament.judgeTable?.phaseRules,
      rulesUpdatedAt: tournament.rulesUpdatedAt,
    };
  }

  removeParticipant(tournamentId: string, adminToken: string, participantId: string): Tournament | null {
    const tournament = this.authorize(tournamentId, adminToken);
    if (!tournament || tournament.status !== "setup") return null;
    const titularIndex = tournament.participants.findIndex(participant => participant.userId === participantId);
    const suplenteIndex = tournament.suplentes.findIndex(participant => participant.userId === participantId);
    if (titularIndex < 0 && suplenteIndex < 0) return null;
    if (titularIndex >= 0 && tournament.registrationClosed) {
      tournament.auditLog.push({ at: new Date().toISOString(), actorId: "organizador", action: "cancel", detail: `Canceló el torneo por retiro de titular ${tournament.participants[titularIndex].alias}` });
      tournament.status = "finished";
      tournament.registrationClosed = true;
      tournament.drawOrder = undefined;
      this.tournaments.delete(tournament.id);
      this.adminTokens.delete(tournament.id);
      void this.persistence.delete(tournament.id).catch(error => console.error("No se pudo quitar el torneo cancelado", error));
      return null;
    }
    const removed = titularIndex >= 0 ? tournament.participants[titularIndex] : tournament.suplentes[suplenteIndex];
    if (titularIndex >= 0) {
      tournament.participants.splice(titularIndex, 1);
      const next = tournament.suplentes.shift();
      if (next) tournament.participants.push(next);
    } else {
      tournament.suplentes.splice(suplenteIndex, 1);
    }
    if (titularIndex >= 0) {
      if (tournament.drawOrder) tournament.drawOrder = tournament.participants.map(participant => participant.userId);
      else this.invalidateDraw(tournament);
    }
    tournament.auditLog.push({ at: new Date().toISOString(), actorId: "organizador", action: "remove", detail: `Quitó a ${removed.alias}; titulares actuales: ${this.participantAliases(tournament)}` });
    this.persist(tournament);
    return tournament;
  }

  moveParticipant(tournamentId: string, adminToken: string, participantId: string, destination: "titular" | "suplente"): Tournament | null {
    const tournament = this.authorize(tournamentId, adminToken);
    if (!tournament || tournament.status !== "setup") return null;
    let movedAlias: string;
    let movedTitular = false;
    if (destination === "titular") {
      const index = tournament.suplentes.findIndex(participant => participant.userId === participantId);
      if (index < 0) return null;
      const [promoted] = tournament.suplentes.splice(index, 1);
      movedAlias = promoted.alias;
      if (tournament.participants.length >= tournament.capacity) {
        const displaced = tournament.participants.pop()!;
        tournament.suplentes.unshift(displaced);
      }
      tournament.participants.push(promoted);
    } else {
      const index = tournament.participants.findIndex(participant => participant.userId === participantId);
      if (index < 0) return null;
      const [demoted] = tournament.participants.splice(index, 1);
      movedAlias = demoted.alias;
      movedTitular = true;
      tournament.suplentes.unshift(demoted);
    }
    if (destination === "titular" || movedTitular) {
      if (tournament.drawOrder) tournament.drawOrder = tournament.participants.map(participant => participant.userId);
      else this.invalidateDraw(tournament);
    }
    tournament.auditLog.push({ at: new Date().toISOString(), actorId: "organizador", action: "move", detail: `Movió a ${movedAlias} a ${destination}; titulares actuales: ${this.participantAliases(tournament)}` });
    this.persist(tournament);
    return tournament;
  }

  confirmParticipants(tournamentId: string, adminToken: string): Tournament | null {
    const tournament = this.authorize(tournamentId, adminToken);
    if (!tournament || tournament.status !== "setup" || tournament.participants.length !== tournament.capacity) return null;
    if (tournament.registrationClosed) return tournament;
    tournament.registrationClosed = true;
    tournament.auditLog.push({ at: new Date().toISOString(), actorId: "admin", action: "confirm", detail: `Confirmó ${tournament.capacity} titulares` });
    this.persist(tournament);
    return tournament;
  }

  updateRules(tournamentId: string, adminToken: string, modeConfig: BattleModeConfig): Tournament | null {
    const tournament = this.authorize(tournamentId, adminToken);
    if (!tournament || tournament.status !== "setup" || !this.validRules(modeConfig)) return null;
    tournament.modeConfig = modeConfig;
    tournament.rulesUpdatedAt = new Date().toISOString();
    tournament.auditLog.push({ at: tournament.rulesUpdatedAt, actorId: "admin", action: "rules", detail: `Actualizó las reglas: ${modeConfig.mode}, ${modeConfig.format}` });
    this.persist(tournament);
    return tournament;
  }

  sortParticipants(tournamentId: string, adminToken: string): Tournament | null {
    const tournament = this.authorize(tournamentId, adminToken);
    if (!tournament || tournament.status !== "setup" || !tournament.registrationClosed || tournament.participants.length !== tournament.capacity) return null;
    tournament.participants = this.shuffle(tournament.participants);
    tournament.drawOrder = this.participantOrder(tournament).split(",");
    tournament.auditLog.push({ at: new Date().toISOString(), actorId: "organizador", action: "sort", detail: `Sorteó el orden de titulares: ${this.participantAliases(tournament)}` });
    this.persist(tournament);
    return tournament;
  }

  reorderParticipants(tournamentId: string, adminToken: string, orderedIds: string[]): Tournament | null {
    const tournament = this.authorize(tournamentId, adminToken);
    if (!tournament || tournament.status !== "setup" || !Array.isArray(orderedIds)) return null;
    const current = tournament.participants;
    if (current.length !== tournament.capacity || !tournament.drawOrder || tournament.drawOrder.join(",") !== this.participantOrder(tournament)) return null;
    if (orderedIds.length !== current.length || new Set(orderedIds).size !== current.length) return null;
    const byId = new Map(current.map(participant => [participant.userId, participant]));
    if (!orderedIds.every(id => byId.has(id))) return null;
    tournament.participants = orderedIds.map(id => byId.get(id)!);
    tournament.drawOrder = this.participantOrder(tournament).split(",");
    tournament.auditLog.push({ at: new Date().toISOString(), actorId: "organizador", action: "reorder", detail: `Ajustó el orden del cuadro: ${this.participantAliases(tournament)}` });
    this.persist(tournament);
    return tournament;
  }

  substituteParticipant(tournamentId: string, adminToken: string, absentId: string): Tournament | null {
    const tournament = this.authorize(tournamentId, adminToken);
    if (!tournament || tournament.status !== "setup") return null;
    const absentIndex = tournament.participants.findIndex(participant => participant.userId === absentId);
    if (absentIndex < 0) return null;
    const suplente = tournament.suplentes.shift();
    if (!suplente) return null;
    const absent = tournament.participants[absentIndex];
    tournament.participants[absentIndex] = suplente;
    this.invalidateDraw(tournament);
    tournament.auditLog.push({
      at: new Date().toISOString(),
      actorId: "admin",
      action: "substitute",
      detail: `${absent.alias} → ${suplente.alias}`,
    });
    this.persist(tournament);
    return tournament;
  }

  async configureTable(id:string, token:string, input:JudgeTable|null){
    const t=this.authorize(id,token);
    if(!t || t.status!=="setup" || t.type==="king_of_the_hill") return null;
    const table = this.parseTable(t, input);
    if (table === null) return null;
    const updated={...t,judgeTable:table};
    await this.persistence.update(updated);
    t.judgeTable=table;
    return t;
  }

  private parseTable(t:Tournament, input:JudgeTable|null){
    const valid=(a:string[])=>Array.isArray(a)&&[1,3,5].includes(a.length)
      && a.every(n=>typeof n==="string" && n===n.trim().replace(/\s+/g," ") && n.length>0 && n.length<=40 && !/[<>]/.test(n))
      && new Set(a.map(n=>n.toLowerCase())).size===a.length;
    let table:JudgeTable|undefined;
    if(input!==null){
      if(!input||!valid(input.seats)||!input.exceptions||typeof input.exceptions!=="object"||Array.isArray(input.exceptions))return null;
      table={seats:input.seats,exceptions:{}};
      if (input.rules !== undefined) {
        if (!validEntryRules(input.rules)) return null;
        table.rules = input.rules;
      }
      if (input.phaseRules !== undefined) {
        if (!table.rules || !input.phaseRules || typeof input.phaseRules !== "object" || Array.isArray(input.phaseRules)) return null;
        table.phaseRules = {};
        for (const [name, rules] of Object.entries(input.phaseRules)) {
          if (!juryPhases(t).includes(name) || !validEntryRules(rules)) return null;
          table.phaseRules[name] = rules;
        }
      }
      for(const [name,item] of Object.entries(input.exceptions)){
        if(!juryPhases(t).includes(name)||!item||!valid(item.seats)||
           (item.method!==undefined&&!["free","fms","wins","sum"].includes(item.method)))return null;
        table.exceptions[name]={seats:item.seats,method:item.method};
      }
    }
    return table;
  }

  seatLink(t:Tournament,alias:string,roomId:string){
    return createHmac("sha256",this.adminTokens.get(t.id)!).update(JSON.stringify([t.id,roomId,alias])).digest("hex");
  }

  private pass(t:Tournament,alias:string){
    return createHmac("sha256",this.adminTokens.get(t.id)!).update(JSON.stringify([t.id,alias])).digest("hex");
  }

  invitations(id:string,token:string){
    const t=this.authorize(id,token);
    if(!t?.judgeTable)return null;
    const names=new Set([...t.judgeTable.seats,...Object.values(t.judgeTable.exceptions).flatMap(e=>e.seats)]);
    return [...names].map(alias=>({alias,pass:this.pass(t,alias)}));
  }

  invitedJudge(battleId:string,pass:string){
    const b=this.battleManager.listBattles().find(room=>room.id===battleId.toLowerCase());
    const table=b?.mode.table;
    if(!table || b?.status!=="lobby" || this.futureBattle(b.id))return;
    const t=this.getTournament(table.tournamentId);
    if(!t?.judgeTable || t.status!=="in_progress")return;
    const alias=table.seats.find(n=>this.pass(t,n)===pass || this.seatLink(t,n,b.id)===pass);
    if(!alias || b.judges.some(j=>j.alias===alias))return;
    return alias;
  }

  restorePreference(b:import("@freestyle/shared").Battle,id:string,alias:string){
    const table=b.mode.table;
    if(!table||!b.jury)return;
    const saved=this.persistence.preferences.get(table.tournamentId)?.["seat:"+alias];
    const method=table.method??saved?.method;
    if(method || saved?.layout)b.jury.sheets[id]={method:method??"free",layout:saved?.layout,ready:false,notes:{}};
  }

  async remember(b:import("@freestyle/shared").Battle,id:string){
    const table=b.mode.table, seat=b.judges.find(j=>j.id===id),sheet=b.jury?.sheets[id];
    if(!table||!seat||!sheet)return;
    const t=this.getTournament(table.tournamentId);
    if(!t)return;
    const prefs=this.persistence.preferences.get(t.id)??{};
    const key="seat:"+seat.alias;
    const method=table.method?prefs[key]?.method:sheet.method;
    if(method || sheet.layout){
      this.persistence.preferences.set(t.id,{...prefs,[key]:{method,layout:sheet.layout}});
      await this.persistence.update(t);
    }
  }

  private room(t:Tournament,phase:string,mode:BattleModeConfig,a?:string,b?:string,replicaConfig?:ReplicaConfig){
    if(!t.judgeTable)return this.battleManager.createBattle(mode,[],replicaConfig).id;
    const rule=t.judgeTable.exceptions[phase];
    const settings = t.judgeTable.phaseRules?.[phase] ?? t.judgeTable.rules;
    const table={tournamentId:t.id,phase,seats:rule?.seats??t.judgeTable.seats,method:rule ? rule.method : settings?.method};
    if (settings) mode = { ...mode, plan: entryPlan(settings), manualAnnouncement: settings.manual,
      liveVotes: settings.live, showScoresToSpectators: settings.live };
    const participants=[a,b].map(id=>{
      const person=t.participants.find(p=>p.userId===id)!;
      return {userId:LOCAL_PARTICIPANT_PREFIX+person.userId,alias:person.alias,name:person.alias,currentScore:0,roundsWon:0,isActive:false};
    });
    // La réplica se juega en la misma fase: conserva su mesa (incluidas las excepciones de
    // la fase), el modo individual y la configuración de voto de la fase actual.
    const configuredReplica:ReplicaConfig|undefined=!settings && replicaConfig?{
      ...replicaConfig,
      mode:{...mode,...replicaConfig.mode,table,individual:true,exhibition:false,
        liveVotes:mode.liveVotes===true,manualAnnouncement:mode.manualAnnouncement===true},
    }:undefined;
    return this.battleManager.createBattle({...mode,table,individual:true,exhibition:false,liveControlEnabled:true,
      plan:mode.plan?{...mode.plan,criterion:"majority"}:undefined},participants,configuredReplica).id;
  }

  startTournament(
    tournamentId: string,
    adminToken: string,
    modeConfig: BattleModeConfig,
    replicaConfig?: ReplicaConfig,
  ): Tournament | null {
    const tournament = this.authorize(tournamentId, adminToken);
    if (!tournament || tournament.status !== "setup") return null;
    const participantCount = tournament.participants.length;
    if (!tournament.registrationClosed || participantCount !== tournament.capacity) return null;
    if (tournament.drawOrder && tournament.drawOrder.join(",") === this.participantOrder(tournament)) {
      // Preserve a reviewed draw when present.
    } else if (tournament.bracketMode === "manual") {
      // Explicit manual ordering remains supported for legacy callers and older tournaments.
      tournament.drawOrder = this.participantOrder(tournament).split(",");
    } else if (tournament.bracketMode === "random") {
      tournament.participants = this.shuffle(tournament.participants);
      tournament.drawOrder = this.participantOrder(tournament).split(",");
      tournament.auditLog.push({ at: new Date().toISOString(), actorId: "organizador", action: "sort", detail: `Sorteó el orden de titulares: ${this.participantAliases(tournament)}` });
      this.persist(tournament);
    } else return null;
    modeConfig = tournament.modeConfig ?? modeConfig;

    const participants = [...tournament.participants];

    const phases: TournamentPhase[] = [];
    if (tournament.type === "king_of_the_hill") {
      const roomVoteMode = { ...modeConfig, votingSystem: "room_vote" as const };
      phases.push({
        name: "Rey de la pista",
        modeConfig: roomVoteMode,
        replicaConfig,
        battles: [{
          mc1Id: participants[0].userId,
          mc2Id: participants[1].userId,
          battleId: this.battleManager.createBattle(roomVoteMode).id,
        }],
      });
      tournament.participants = participants;
    } else {
      for (let size = participantCount; size >= 2; size /= 2) {
        phases.push({
          name: phaseName(size),
          modeConfig: { ...modeConfig },
          replicaConfig,
          battles: Array.from({ length: size / 2 }, () => ({})),
        });
      }
      phases[0].battles.forEach((match, index) => {
        match.mc1Id = participants[index * 2].userId;
        match.mc2Id = participants[index * 2 + 1].userId;
        match.battleId = this.room(tournament,phases[0].name,modeConfig,match.mc1Id,match.mc2Id,phases[0].replicaConfig);
      });
    }

    tournament.phases = phases;
    tournament.status = "in_progress";

    if (tournament.type === "double_elimination") {
      const winnerRoundCount = phases.length;
      tournament.losersPhases = [];
      for (let round = 0; round < (winnerRoundCount - 1) * 2; round++) {
        const size = Math.max(1, participantCount / 2 ** (Math.floor(round / 2) + 2));
        tournament.losersPhases.push({
          name: `Repesca · Ronda ${round + 1}`,
          modeConfig: { ...modeConfig },
          replicaConfig,
          battles: Array.from({ length: size }, () => ({})),
        });
      }
      tournament.grandFinal = {};
    }

    if (tournament.type === "with_third_place" && phases.length >= 2) {
      tournament.thirdPlaceMatch = {};
    }

    this.persist(tournament);
    return tournament;
  }

  recordWinner(tournamentId: string, adminToken: string, battleId: string, winnerId: string): Tournament | null {
    const tournament = this.authorize(tournamentId, adminToken);
    if (!tournament || tournament.judgeTable || tournament.status !== "in_progress") return null;
    const result = this.advanceWinner(tournament, battleId, winnerId);
    if (result) this.persist(tournament);
    return result;
  }

  recordBattleResult(battleId: string, winnerId: string): Tournament | null {
    for (const tournament of this.tournaments.values()) {
      if (tournament.status !== "in_progress") continue;
      // Check all phases (not just current) for the battle
      const found = tournament.phases.some(phase =>
        phase.battles.some(match => match.battleId === battleId && !match.winnerId)
      ) || tournament.losersPhases?.some(phase => phase.battles.some(match => match.battleId === battleId && !match.winnerId))
        || (tournament.thirdPlaceMatch?.battleId === battleId && !tournament.thirdPlaceMatch.winnerId)
        || (tournament.grandFinal?.battleId === battleId && !tournament.grandFinal.winnerId)
        || (tournament.grandFinalReset?.battleId === battleId && !tournament.grandFinalReset.winnerId);
      if (found) {
        const result = this.advanceWinner(tournament, battleId, winnerId);
        if (result) this.persist(tournament);
        return result;
      }
    }
    return null;
  }

  private advanceWinner(tournament: Tournament, battleId: string, winnerId: string): Tournament | null {
    if (tournament.type === "double_elimination") return this.advanceDoubleElimination(tournament, battleId, winnerId);
    // Third place match — prevent double registration
    if (tournament.thirdPlaceMatch?.battleId === battleId) {
      if (tournament.thirdPlaceMatch.winnerId) return null;
      if (winnerId !== tournament.thirdPlaceMatch.mc1Id && winnerId !== tournament.thirdPlaceMatch.mc2Id) return null;
      tournament.thirdPlaceMatch.winnerId = winnerId;
      if(tournament.winnerId)tournament.status="finished";
      return tournament;
    }

    const phase = tournament.phases[tournament.currentPhaseIndex];
    const matchIndex = phase?.battles.findIndex(match => match.battleId === battleId) ?? -1;
    if (!phase || matchIndex < 0) return null;
    const match = phase.battles[matchIndex];
    if (match.winnerId) return null;
    if (winnerId !== match.mc1Id && winnerId !== match.mc2Id) return null;
    match.winnerId = winnerId;
    const loserId = winnerId === match.mc1Id ? match.mc2Id : match.mc1Id;
    const loser = tournament.participants.find(participant => participant.userId === loserId);
    if (loser) loser.eliminated = true;

    if (tournament.type === "king_of_the_hill") {
      const nextChallenger = tournament.participants[phase.battles.length + 1];
      if (!nextChallenger) {
        tournament.status = "finished";
        tournament.winnerId = winnerId;
        return tournament;
      }
      phase.battles.push({
        mc1Id: winnerId,
        mc2Id: nextChallenger.userId,
        battleId: this.battleManager.createBattle(phase.modeConfig).id,
      });
      return tournament;
    }

    if (tournament.currentPhaseIndex === tournament.phases.length - 1) {
      // Generate third place match if semifinal losers have been identified
      if (tournament.type === "with_third_place" && tournament.phases.length >= 2) {
        const semiPhase = tournament.phases.at(-2)!;
        const semiLosers = semiPhase.battles
          .map((b, i) => {
            const loserId = b.winnerId === b.mc1Id ? b.mc2Id : b.winnerId === b.mc2Id ? b.mc1Id : undefined;
            return loserId;
          })
          .filter(Boolean) as string[];
        if (semiLosers.length === 2 && tournament.thirdPlaceMatch && !tournament.thirdPlaceMatch.battleId) {
          tournament.thirdPlaceMatch.mc1Id = semiLosers[0];
          tournament.thirdPlaceMatch.mc2Id = semiLosers[1];
          const mode = tournament.phases[0].modeConfig;
          tournament.thirdPlaceMatch.battleId = this.room(tournament,"Tercer puesto",mode,semiLosers[0],semiLosers[1],tournament.phases[0].replicaConfig);
        }
      }
      if(!tournament.thirdPlaceMatch?.battleId || tournament.thirdPlaceMatch.winnerId)tournament.status="finished";
      tournament.winnerId = winnerId;
      return tournament;
    }

    const nextPhase = tournament.phases[tournament.currentPhaseIndex + 1];
    const nextMatch = nextPhase.battles[Math.floor(matchIndex / 2)];
    if (matchIndex % 2 === 0) nextMatch.mc1Id = winnerId;
    else nextMatch.mc2Id = winnerId;
    // Show the pairings as they form, but only provision playable rooms for the active phase.
    if (phase.battles.every(current => current.winnerId)) {
      tournament.currentPhaseIndex++;
      for (const m of nextPhase.battles) {
        if (m.mc1Id && m.mc2Id && !m.battleId)
          m.battleId = this.room(tournament,nextPhase.name,nextPhase.modeConfig,m.mc1Id,m.mc2Id,nextPhase.replicaConfig);
      }
    }
    return tournament;
  }

  private advanceDoubleElimination(tournament: Tournament, battleId: string, winnerId: string): Tournament | null {
    const winnersPhase = tournament.phases.find(phase => phase.battles.some(match => match.battleId === battleId));
    const losersPhase = tournament.losersPhases?.find(phase => phase.battles.some(match => match.battleId === battleId));
    const grandFinal = tournament.grandFinal?.battleId === battleId ? tournament.grandFinal : undefined;
    const resetFinal = tournament.grandFinalReset?.battleId === battleId ? tournament.grandFinalReset : undefined;
    const match = winnersPhase?.battles.find(candidate => candidate.battleId === battleId)
      ?? losersPhase?.battles.find(candidate => candidate.battleId === battleId)
      ?? grandFinal
      ?? resetFinal;
    if (!match || match.winnerId || (winnerId !== match.mc1Id && winnerId !== match.mc2Id)) return null;

    match.winnerId = winnerId;
    const loserId = winnerId === match.mc1Id ? match.mc2Id : match.mc1Id;
    const loser = tournament.participants.find(participant => participant.userId === loserId);

    if (resetFinal) {
      tournament.status = "finished";
      tournament.winnerId = winnerId;
      if (loser) loser.eliminated = true;
      return tournament;
    }

    if (grandFinal) {
      if (winnerId === grandFinal.mc1Id) {
        tournament.status = "finished";
        tournament.winnerId = winnerId;
        if (loser) loser.eliminated = true;
      } else {
        tournament.grandFinalReset = {
          mc1Id: grandFinal.mc1Id,
          mc2Id: grandFinal.mc2Id,
          battleId: this.room(tournament,"Final de reinicio",tournament.phases[0].modeConfig,grandFinal.mc1Id,grandFinal.mc2Id,tournament.phases[0].replicaConfig),
        };
      }
      return tournament;
    }

    if (winnersPhase) {
      const nextPhase = tournament.phases[tournament.phases.indexOf(winnersPhase) + 1];
      if (nextPhase) {
        const matchIndex = winnersPhase.battles.indexOf(match);
        const nextMatch = nextPhase.battles[Math.floor(matchIndex / 2)];
        if (matchIndex % 2 === 0) nextMatch.mc1Id = winnerId;
        else nextMatch.mc2Id = winnerId;
        if (nextMatch.mc1Id && nextMatch.mc2Id && !nextMatch.battleId) nextMatch.battleId = this.room(tournament,nextPhase.name,nextPhase.modeConfig,nextMatch.mc1Id,nextMatch.mc2Id,nextPhase.replicaConfig);
      }
    }

    if (loser && losersPhase) loser.eliminated = true;
    this.prepareDoubleElimination(tournament);
    return tournament;
  }

  private prepareDoubleElimination(tournament: Tournament): void {
    const losersPhases = tournament.losersPhases;
    if (!losersPhases) return;
    const loserOf = (match: { mc1Id?: string; mc2Id?: string; winnerId?: string }): string | undefined => {
      if (!match.winnerId) return undefined;
      return match.winnerId === match.mc1Id ? match.mc2Id : match.mc1Id;
    };
    const winnerOf = (match: { winnerId?: string }): string | undefined => match.winnerId;

    for (let phaseIndex = 0; phaseIndex < losersPhases.length; phaseIndex++) {
      const phase = losersPhases[phaseIndex];
      const ids: (string | undefined)[] = [];
      if (phaseIndex === 0) {
        ids.push(...tournament.phases[0].battles.map(loserOf));
      } else if (phaseIndex % 2 === 0) {
        ids.push(...losersPhases[phaseIndex - 1].battles.map(winnerOf));
      } else {
        const winnersFromPrevious = losersPhases[phaseIndex - 1].battles.map(winnerOf);
        const winnersPhaseIndex = (phaseIndex + 1) / 2;
        const losersFromWinners = tournament.phases[winnersPhaseIndex]?.battles.map(loserOf) ?? [];
        for (let index = 0; index < Math.max(winnersFromPrevious.length, losersFromWinners.length); index++) {
          ids.push(winnersFromPrevious[index], losersFromWinners[index]);
        }
      }

      if (ids.length < phase.battles.length * 2 || ids.some(id => !id)) continue;
      for (let index = 0; index < phase.battles.length; index++) {
        const match = phase.battles[index];
        if (match.battleId) continue;
        match.mc1Id = ids[index * 2];
        match.mc2Id = ids[index * 2 + 1];
        match.battleId = this.room(tournament,phase.name,phase.modeConfig,match.mc1Id,match.mc2Id,phase.replicaConfig);
      }
    }

    const finalWinners = tournament.phases.at(-1)?.battles[0]?.winnerId;
    const finalLoserWinner = losersPhases.at(-1)?.battles[0]?.winnerId;
    if (finalWinners && finalLoserWinner && !tournament.grandFinal?.battleId) {
      tournament.grandFinal = {
        mc1Id: finalWinners,
        mc2Id: finalLoserWinner,
        battleId: this.room(tournament,"Gran final",tournament.phases[0].modeConfig,finalWinners,finalLoserWinner,tournament.phases[0].replicaConfig),
      };
    }
  }

  getTournament(tournamentId: string): Tournament | undefined {
    return this.tournaments.get(tournamentId.toLowerCase());
  }

  // Also guard rooms created before the phase gate was introduced.
  futureBattle(battleId:string) {
    return [...this.tournaments.values()].some(t=>t.status==="in_progress" && t.type!=="double_elimination" &&
      t.phases.some((phase,index)=>index>t.currentPhaseIndex && phase.battles.some(m=>m.battleId===battleId)));
  }

  judgeRooms(id:string,alias:string,pass:string) {
    const t=this.getTournament(id);
    if(!t?.judgeTable || t.status!=="in_progress" || this.pass(t,alias)!==pass)return [];
    return this.battleManager.listBattles().filter(b=>b.mode.table?.tournamentId===id &&
      b.status!=="finished" && b.mode.table.seats.includes(alias) && !this.futureBattle(b.id)).map(b=>b.id);
  }

  getBattleAdminToken(tournamentId: string, adminToken: string, battleId: string): string | null {
    if(this.futureBattle(battleId))return null;
    const tournament = this.authorize(tournamentId, adminToken);
    const belongsToTournament = tournament && (
      tournament.phases.some(phase => phase.battles.some(match => match.battleId === battleId))
      || tournament.losersPhases?.some(phase => phase.battles.some(match => match.battleId === battleId))
      || tournament.thirdPlaceMatch?.battleId === battleId
      || tournament.grandFinal?.battleId === battleId
      || tournament.grandFinalReset?.battleId === battleId
    );
    if (!belongsToTournament) return null;
    return this.battleManager.getAdminToken(battleId) ?? (tournament.judgeTable ? this.battleManager.restoreTournamentAdminToken(battleId) : undefined) ?? null;
  }

  async loadTournamentsFromDb(): Promise<void> {
    const rows = await this.persistence.loadActive();
    for (const { tournament, adminToken } of rows) {
      this.tournaments.set(tournament.id, tournament);
      this.adminTokens.set(tournament.id, adminToken);
    }
  }

  private persist(tournament: Tournament): void {
    void this.persistence.update(tournament).catch(error => {
      console.error("No se pudo guardar el torneo", error);
    });
  }

  private authorize(tournamentId: string, adminToken: string): Tournament | null {
    const id = tournamentId.toLowerCase();
    if (this.adminTokens.get(id) !== adminToken) return null;
    return this.tournaments.get(id) ?? null;
  }

  private validRules(modeConfig: BattleModeConfig): boolean {
    try {
      if (!modeConfig || modeConfig.table || typeof modeConfig !== "object") return false;
      const required = ["mode", "format", "rounds", "timePerTurn", "difficulty", "showScoresToSpectators", "timerMode", "entriesPerParticipant", "votingSystem", "turnStructure", "liveControlEnabled", "exhibition"] as const;
      if (required.some(key => modeConfig[key] === undefined || modeConfig[key] === null)) return false;
      if (!Number.isInteger(modeConfig.rounds) || !Number.isInteger(modeConfig.timePerTurn) || !Number.isInteger(modeConfig.entriesPerParticipant)) return false;
      if ([modeConfig.showScoresToSpectators, modeConfig.liveControlEnabled, modeConfig.exhibition].some(value => typeof value !== "boolean")) return false;
      return validateConfig(modeConfig).valid;
    } catch {
      return false;
    }
  }

  private shuffle<T>(items: T[]): T[] {
    const shuffled = [...items];
    for (let index = shuffled.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
    }
    return shuffled;
  }

  private participantOrder(tournament: Tournament): string {
    return tournament.participants.map(participant => participant.userId).join(",");
  }

  private participantAliases(tournament: Tournament): string {
    return tournament.participants.map((participant, index) => `${index + 1}. ${participant.alias}`).join(" → ");
  }

  private invalidateDraw(tournament: Tournament): void {
    tournament.drawOrder = undefined;
  }
}
