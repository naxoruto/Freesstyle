# Misión 04 · Defectos observados

Producto verificado: `48a4d672dd61f1588fe21147cfb4466a76884e5c`. No se modificó producto.

## D-M04-01 · P2 · Tarjeta del cuadro conserva el botón del juez sustituido

- **Frecuencia:** determinista en ambos perfiles (C04-D/M, C13-D/M, R02).
- **Reproducción mínima:** en un cuarto en preparación, sustituir a Alba por Diego. Abrir de nuevo el enlace personal de torneo de Alba: la tarjeta global del cuarto afectado aún ofrece «Juzgar como Alba». Al pulsarlo, el servidor rechaza la entrada y Alba no queda en la mesa; el otro cuarto de final de Alba sí conserva acceso visible.
- **Impacto:** control obsoleto que lleva a un error de entrada. No concede acceso ni duplica la plaza: la revocación del servidor se mantiene.
- **Evidencia depurada:** `docs/producto/evidencia/jurado-torneos/fase-4/m04-d-c04-001/summary.json`, `m04-m-c04-001/summary.json`, `events.jsonl` y capturas de C04; también C13-D/M y m04-r02-001.
- **Hipótesis (no confirmada):** `apps/web/src/app/tournament/page.tsx:268` decide el botón con `seats`, calculado desde la mesa base del torneo, y no con la mesa efectiva que `replaceAbsent` cambió en la sala.
- **Propuesta:** exponer la mesa efectiva del cruce en la tarjeta o consultar el estado de la sala y ocultar el botón cuando la plaza ya no coincida; añadir regresión de UI tras sustituir.

## D-M04-02 · P2 · El panel del organizador no reabre una sala de lobby restaurada

- **Frecuencia:** determinista tras reiniciar la API en R02 (M).
- **Reproducción mínima:** confirmar en preparación la sustitución de Alba por Diego, reiniciar realmente la API, recargar el panel del organizador y pulsar «Abrir sala» del cuarto sustituto.
- **Impacto:** la petición de acceso responde HTTP 403 y el panel muestra «No se pudo abrir la sala». El organizador sí puede recuperar la sesión de sala que ya conservaba en su perfil volviendo por la URL directa del cruce (también alcanzable desde el historial); desde allí inicia desde cero y completa el cruce con cinco votos. Es una alternativa funcional, no un bloqueo definitivo, pero el botón del panel queda inutilizable tras el reinicio.
- **Evidencia depurada:** `m04-r02-001/screenshots/30-R02-organizador-no-puede-reabrir.png`, `m04-r02-001/summary.json` y `events.jsonl`.
- **Hipótesis (no confirmada):** `apps/server/src/rooms/tournamentRoom.ts:707-717` pide el token de sala; tras restaurar el lobby, `restoreTournamentAdminToken` en `apps/server/src/rooms/battleRoom.ts:142-148` no emite token si la sala restaurada tiene administradores persistidos.
- **Propuesta:** persistir y restaurar el token de administrador de sala, o permitir emitir uno nuevo al organizador autenticado cuando ningún administrador anterior esté conectado; cubrir la reapertura desde el panel después de reiniciar.

## D-M04-03 · P2 condicional · Una semifinal jugada antes de cerrar todos los cuartos pierde su ganador en el cuadro

- **Alcance:** hallazgo adicional durante la preparación de C06; no es una fila obligatoria ni afecta a las corridas finales, que resolvieron primero los cuatro cuartos y luego las semifinales en el orden activo.
- **Frecuencia:** determinista si se juega fuera del orden de fase.
- **Reproducción mínima:** crear un torneo de 8 MC; resolver sólo los dos primeros cuartos, con lo que aparece la semifinal A–D y su botón «Abrir sala». Abrirla, completar la sala especial, jugar y anunciar/continuar hasta finalizarla. La batalla queda `finished` y anunciada, pero `tournaments.data.phases[1].battles[0].winnerId` permanece vacío y la fase activa sigue siendo Cuartos de final.
- **Impacto:** el resultado se descarta del torneo; respetar el orden activo evita el problema, pero el botón ofrecido permite iniciar el cruce antes de tiempo y esa tarjeta queda sin avance.
- **Evidencia:** consulta de sólo lectura sobre la base descartable al cierre de la exploración: torneo `qohp6v7y`, batalla `1fq42utf`, `currentPhaseIndex=0`, `status=finished`, `released=true`, `winnerId=NULL`. Se preserva el resumen en `docs/producto/evidencia/jurado-torneos/fase-4/defectos/D-M04-03.json`.
- **Hipótesis (no confirmada):** `advanceWinner` en `apps/server/src/rooms/tournamentRoom.ts:545` busca el `battleId` sólo en `tournament.phases[tournament.currentPhaseIndex]`; una semifinal de una fase posterior no se encuentra y el resultado se ignora.
- **Propuesta:** impedir abrir/iniciar cruces de fases futuras hasta que la fase activa termine, o localizar el cruce en todas las fases manteniendo el avance al completar la fase correcta; añadir regresión de resultado fuera de orden.

