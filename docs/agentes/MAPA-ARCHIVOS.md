# Mapa de consulta puntual

Desde la raíz usa rg -n con el símbolo y la ruta. Lee solo el bloque necesario. Si el símbolo cambió, amplía primero al directorio contenedor.

| Necesidad | Ruta o símbolo |
|---|---|
| Torneo y acceso de suplente | apps/web/src/app/tournament/page.tsx |
| Configuración | apps/web/src/components/TournamentJury.tsx y TournamentEntries.tsx en el mismo directorio |
| Mesa y registro | apps/web/src/components/JuryMonitor.tsx · useMonitor, Contingency, History |
| Batalla y planilla | apps/web/src/app/battle/[id]/page.tsx y apps/web/src/components/Jury.tsx |
| Emisión | apps/web/src/components/ScreenDesk.tsx y apps/web/public/emision.html |
| HTTP y sockets | apps/server/src/index.ts · jury/contingency, jury/history, enqueueRoomTask |
| Sala | apps/server/src/rooms/battleRoom.ts · handleDisconnect, reconnectPersisted, replaceAbsent |
| Persistencia | apps/server/src/rooms/battlePersistence.ts · replaceSeat |
| Mesa por fase | apps/server/src/rooms/tournamentRoom.ts · invitedJudge, seatLink |
| Privacidad | apps/server/src/rooms/jury.ts · view, act y apps/server/src/rooms/juryMonitor.ts · monitorRooms |
| Tipos | packages/shared/src/types.ts · Battle, JuryMonitorRoom |
| Regresiones | apps/server/src/rooms/juryMonitor.test.ts y battleRecovery.test.ts en el mismo directorio |

En PowerShell usa Get-Content -LiteralPath para rutas con corchetes.
