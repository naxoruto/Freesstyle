import type { Express } from "express";
import type { BattleRoomManager } from "./rooms/battleRoom";
import type { TournamentRoomManager } from "./rooms/tournamentRoom";
import { parseCookies } from "./security/cookies";
import { belongs, Outputs, publicScreen } from "./rooms/publicScreen";

export function registerScreen(
  app: Express,
  tournamentManager: Pick<TournamentRoomManager,"getTournament"|"canMonitorJury">,
  battleManager: Pick<BattleRoomManager,"listBattles"|"getAdminToken">,
  blockedBattles: Set<string>,
) {
  const outputs = new Outputs();
  app.post("/api/screen/:kind/:id", (req,res)=>{
    res.set("Cache-Control","private, no-store");
    const {kind,id}=req.params;
    const scope=kind+"/"+id;
    const {action,key,adminToken,direction}=req.body??{};
    if (!req.is("application/json")) { res.sendStatus(415); return; }
    if (action==="read") {
      const settings=outputs.read(scope,key);
      if (!settings) { res.sendStatus(403); return; }
      const tournament=kind==="tournament"?tournamentManager.getTournament(id):undefined;
      if (kind==="tournament" && !tournament) { res.sendStatus(404); return; }
      const rooms=battleManager.listBattles().filter(b=>!blockedBattles.has(b.id) && (tournament || b.id===id));
      res.json(publicScreen(tournament,rooms,settings));
      return;
    }
    const tournament=kind==="tournament"?tournamentManager.getTournament(id):undefined;
    const battleAccess = kind==="battle" ? parseCookies(req.headers.cookie)["battle_admin_"+id] || adminToken : undefined;
    const authorized = tournament
      ? typeof adminToken==="string" && tournamentManager.canMonitorJury(id,adminToken)
      : kind==="battle" && typeof battleAccess==="string" && !!battleAccess && battleManager.getAdminToken(id)===battleAccess
        && battleManager.listBattles().some(b=>b.id===id && b.jury && !b.mode.table);
    if (!authorized) { res.sendStatus(403); return; }
    if (action==="stop") { outputs.stop(scope); res.sendStatus(204); return; }
    if (action==="open") { res.json(outputs.control(scope)); return; }
    if (action!=="direct" || !direction || !["auto","pause","intro","bracket"].includes(direction.scene)
      || typeof direction.sponsor!=="string" || direction.sponsor.length>36
      || typeof direction.room!=="string" || (direction.scene==="bracket" && !tournament)
      || (direction.room && (!tournament || !belongs(tournament,direction.room)))) {
      res.sendStatus(400); return;
    }
    const {scene,sponsor,room}=direction;
    res.json(outputs.control(scope,{scene,sponsor,room}));
  });
}
