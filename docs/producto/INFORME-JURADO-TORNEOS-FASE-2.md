# Informe · jurado de torneos · Fase 2 (consolidación, estabilidad y recuperación)

Fecha de ejecución: 22/12/2026. Rama: `codex/t10-tournament-enrollment`. Misión: ejecutar y documentar la consolidación de la rama del panel, la repetición del torneo principal, los casos M01–M12, E01–E15 y R1–R4, y las verificaciones globales. La evidencia anterior (`main-after-fix-02`) se conserva como antecedente y no se reutilizó como resultado de esta fase.

## 1. Resumen ejecutivo

**Dictamen: APTO PARA LANZAMIENTO** en los escenarios ejecutados: no quedan defectos P0 ni P1 abiertos, el recorrido principal y los cuatro reinicios reales pasan, las pruebas críticas de privacidad y duplicación pasan y la compilación está aprobada. Queda **una decisión de producto pendiente** (E10: política de ausencia/sustitución de un juez) y observaciones P2/P3 que no bloquean el lanzamiento.

- Escenarios funcionales aprobados: **46** (A01–A09, C1–C4, S1, S2, F, M01–M12, E01–E09, E11–E15, R1–R4).
- Escenarios funcionales fallidos: **0**.
- Escenarios funcionales bloqueados: **0**.
- Escenarios con estado **PENDIENTE DE DECISIÓN**: **1** (E10).
- Verificaciones globales aprobadas: **6** (lint, typecheck, suite del servidor 284/284, build, `pnpm check`, control 1vs1 `verify-jury-browser.cjs`).
- Defectos P0/P1 encontrados y corregidos en esta fase: **0**; se corrigió un defecto **P2** (tercer puesto clásico sin mesa inaccesible, D-01) con prueba de regresión.
- Evidencia depurada: [evidencia de la fase 2](evidencia/jurado-torneos/fase-2/README.md), [matriz de validación](MATRIZ-VALIDACION-JURADO.md), [decisiones pendientes](DECISIONES-PENDIENTES-JURADO.md), [progreso](PROGRESO-VALIDACION-JURADO.md).

## 2. Rama y commits utilizados

| Hito | Commit | Descripción |
|---|---|---|
| Ancestro común | `764ed0a` | Base de ambas ramas |
| Panel del organizador | `b8d2f9e` | Seguimiento privado del jurado por fase y cruce |
| Corrección de réplica y recorrido principal previo | `68cfbc9` | `replicaConfig` llega a las salas; evidencia `main-after-fix-02` |
| Fusión | `f0d3713` | Integra `codex/panel-organizador` en `codex/t10-tournament-enrollment`; resuelve `docs/producto/CAMBIOS.md` conservando ambos registros |
| Escenarios y corrección D-01 | `5bc4ae8` | Implementa `--scenario edges` (E01–E15) y `--scenario recovery` (R1–R4), amplía `main` con M01–M12, corrige el tercer puesto clásico y añade pruebas de regresión |

La rama `codex/panel-organizador` se conserva intacta en su worktree. No se hizo rebase, reset, clean, force push ni borrado de ramas/worktrees.

## 3. Entorno de pruebas

- Windows, Node `v22.22.2`, pnpm `9.12.0`, Chrome `159.0.8154.110`, `playwright-core 1.66.1` en `.turbo/jury-check`.
- PostgreSQL 16 descartable: contenedor `freestyle-audit-postgres`, `127.0.0.1:55433`, base `freestyle_test`; nunca se usó la base de desarrollo del puerto 5433 ni datos de producción.
- API aislada en `http://127.0.0.1:3911` con `DATABASE_URL` de la base descartable y `ALLOWED_ORIGINS=http://127.0.0.1:3910`; web Next en `http://127.0.0.1:3910`.
- `recovery` levanta y detiene su propia API (procesos hijos del escenario) sobre el puerto 3911, manteniendo PostgreSQL encendido; se registraron los PID anterior/nuevo en la evidencia (sin secretos).
- No se modificaron archivos `.env` ni se expusieron tokens, cookies, enlaces personales, passes o sesiones en la evidencia copiada a `docs/`.

## 4. Resultado de la fusión

`git merge codex/panel-organizador` sobre `68cfbc9` produjo un único conflicto en `docs/producto/CAMBIOS.md`; se resolvió conservando el registro de validación anterior y el registro del panel integrado. El merge se cerró con `f0d3713`. Comprobaciones posteriores a la fusión: `pnpm typecheck` 3/3, `pnpm --filter @freestyle/web lint` verde, suite del servidor 281/281 (antes de añadir las pruebas de la fase 2). El flujo principal se repitió además en la prueba exploratoria `main-f2-probe01` (PASA) antes de ampliar los escenarios.

## 5. Resultado del torneo principal

Ejecución `main-f2-probe06` (`--scenario main`): **PASA**. Siete cruces por interfaz/socket reales con 8 MC presenciales, 1 organizador, 1 host, 5 jueces y 1 espectador en contextos aislados: C1 3–2 A, C2 1–4 D, C3 2–2–1 → réplica 3–2 E, C4 0–5 H, S1 2–1 A, S2 1–2 H, F 3–2 A. Campeón único A, 7 cruces cerrados, 7 eliminados, 1 réplica; recarga del organizador y público conformes; sin violaciones de privacidad ni desbordamientos en los puntos comprobados. Se mantienen las observaciones previas G-01 (controles de configuración avanzados fijados por API) y FINAL-VISIBILIDAD (el cuadro clásico no rotula explícitamente «campeón», aunque el panel sí muestra el ganador final).

## 6. Resultado del panel (M01–M12)

Todos **PASA** dentro de la ejecución `main-f2-probe06`:

- M01 acceso del organizador al panel «Seguimiento del jurado» con fase, cruce y cinco plazas.
- M02 restricción: juez y público sin panel; `POST /jury/monitor` 403 sin token, con token falso y con pass de juez; 200 solo con token de organizador.
- M03 preparación observada con backend real: «Sin entrar» → «En línea» → «Sin conexión» (Eva desconectada) → «En línea» (reconexión con sesión) → «Sin preparar» → «Listo» 5/5 y «Mesa lista.».
- M04 progreso: C1 `0/5…5/5` y S1 `0/3…3/3`, esperando cada estado en el panel (consulta cada 3 s) antes de continuar.
- M05 privacidad: la respuesta de `POST /jury/monitor` en voto secreto (C1 5/5) solo contiene `id, stage, round, replica, liveVotes, host, seats{alias, connection, ready, voted}`; sin notas, planillas, voto individual, métodos, diseños, tokens ni sesiones. Mismo contrato comprobado en voto en vivo en E12.
- M06 fases: selector y plazas 5 (Cuartos) → 3 (Semifinal, excepción Alba/Cata/Eva) → 5 (Final).
- M07 anuncio manual pendiente: el panel muestra «Anuncio pendiente» y «El host debe anunciar.» antes del anuncio.
- M08 desconexión del host: panel «Host · Voz · Sin conexión», «Puedes anunciar desde la sala» y botón «Ir a la sala para anunciar»; el organizador abre la sala desde el panel, anuncia y continúa; el host reconectado ve el resultado; un único avance.
- M09 pérdida de actualización: al abortar temporalmente la ruta del monitor el panel muestra aviso de datos sin actualizar; al restaurarla vuelve a «Última consulta».
- M10 réplica: en C3 el panel muestra «Réplica 1» y reinicia el progreso a 0/5 con la mesa de 5.
- M11 finalización: el panel muestra «Victoria de A»/«Ganador · A» y «Finalizada» sin datos privados; el monitor responde lista vacía de salas activas.
- M12 responsive: 360×800, 390×844, 768×1024, 1366×768 y 1440×900 en estado activo (votación con anuncio pendiente): sin desplazamiento horizontal global, controles dentro del ancho y con altura utilizable, bloques sin solapamiento y texto visible ≥ 11 px; capturas en `evidencia/.../main-f2-probe06/screenshots/panel-*.png`.

## 7. Resultado de E01–E15

Ejecución `edges-f2-final01` (`--scenario edges`): **PASA** (14 PASA + E10 PENDIENTE DE DECISIÓN). Resumen:

| Caso | Resultado | Hecho comprobado |
|---|---|---|
| E01 | PASA | Mesas de 1, 3 y 5 aceptadas y persistidas; 15 configuraciones inválidas rechazadas conservando la mesa anterior |
| E02 | PASA | Solo el organizador autenticado edita; público/juez no ven editor; tras iniciar se rechazan PUT /jury y POST /winners; sin botón «Ganó» con mesa |
| E03 | PASA | Mismo enlace abierto en dos contextos: una plaza/identidad; segundo rechazado; sesión legítima operativa; juez excluido en Semifinal sin botón y rechazado por socket |
| E04 | PASA | Desconexión/reconexión antes y en batalla conserva FMS, diseño Compacta, notas parciales 3 y 2 persistidas en PostgreSQL y plaza única |
| E05 | PASA | Doble confirm y reconexión: un único voto, «Planilla cerrada», «Acción fuera de plazo» tras cierre, 1 resultado y 1 voto en PostgreSQL |
| E06 | PASA | 3 repeticiones con distinto orden/simultaneidad de los dos últimos votos: un veredicto, un avance, doble anuncio rechazado |
| E07 | PASA | Rechazadas ronda futura, ronda 11, FMS 4.5/5/−1, confirm fuera de fase, planilla incompleta y notas en votación; notas válidas 3, 0 y 4 intactas |
| E08 | PASA | Empate FMS sin réplica: sin elección → «Elige un MC»; elección explícita del juez → ganador único. Réplica máxima 1: 1–1–1 → réplica 2–1, revisión anterior rechazada, `@replica` rechazado al agotarse, sin bucle |
| E09 | PASA | Host desconectado con votos completos: el organizador recibe vista previa y anuncia; el host reconectado no duplica anuncio ni avance |
| E10 | PENDIENTE DE DECISIÓN | Ausencia antes de iniciar: «Faltan jueces de la mesa del torneo» (no inicia). Ausencia en batalla: votación 2/3 bloqueada sin reducir mayoría ni transferir votos. Falta política de sustitución/invalidación |
| E11 | PASA | Dos salas concurrentes: notas, votos, progreso y resultado aislados; preferencias individuales (método/diseño) recuperadas por juez sin afectar a otros |
| E12 | PASA | Anuncio automático resuelve sin acción manual (1 resultado/avance); voto en vivo: público ve planillas/votos, juez no votado solo se ve a sí mismo y tras votar ve las tres; nuevo torneo secreto sin filtración ni arrastre |
| E13 | PASA | FMS impuesto en Semifinal: automático Táctil/Compacta/Profesional según ancho, selección manual, «Usar automático», cambio de resolución conserva preferencia; en la Final vuelve el método personal «Rondas ganadas» y el diseño Compacta |
| E14 | PASA | Eliminación directa, tercer puesto (clásico y con mesa/excepción), doble eliminación (repesca, gran final, final de reinicio), excepciones por fase y exclusión de Rey de la pista |
| E15 | PASA | Vitest aislado (2 pruebas): fallo al guardar mesa no altera memoria/almacén y el reintento guarda una única mesa; fallo al guardar voto no deja confirmación/registro, reintento guarda un único voto, confirmación repetida «Planilla cerrada», resultado único sin duplicados |

## 8. Resultado de R1–R4 (reinicios reales)

Ejecución `recovery-probe06` (`--scenario recovery`): **PASA**. La API se detuvo y arrancó con `taskkill /PID <propio> /T /F` + nuevo proceso Node/tsx, manteniendo PostgreSQL y el puerto; PIDs registrados en `reinicios.json`:

- **R1**: reinicio con cuadro creado y sala sin abrir; torneo/cuadro/sala idénticos; organizador abre la sala desde el cuadro, juez entra por enlace, completa voto libre/UI, anuncio y fin; ganador avanza una sola vez.
- **R2**: reinicio durante batalla FMS con notas parciales 3 y 2 confirmadas; sesiones de juez/organizador/host reconectan; sala EN PAUSA, método/diseño/notas/fase/ronda conservados; organizador reanuda; se completa y valida ganador único.
- **R3**: reinicio con todos los votos y anuncio manual pendiente; sin avance previo; voto conservado; secreto y permisos respetados (juez sin vista previa ni avance, host con vista previa); organizador reanuda, host anuncia una sola vez, segundo anuncio rechazado, un único avance.
- **R4**: reinicio antes de la final; finalistas y final en lobby sin jueces/votos/resultados; preferencias individuales persistidas; al abrir la final los 5 jueces recuperan sus métodos/diseños (Alba FMS+Compacta, Bruno FMS+Profesional, Cata Rondas ganadas, Dante Puntaje acumulado, Eva Voto libre) sin votos ni preparación heredados; final 3–2 con A campeón único.

## 9. Defectos encontrados

| ID | Prioridad | Descripción | Estado |
|---|---|---|---|
| D-01 | P2 | En eliminación con tercer puesto **sin mesa**, al resolverse la final el torneo pasaba a `finished` con el tercer puesto creado pero sin resolver; `POST /winners` respondía 400 y el cruce quedaba inaccesible (campeón y final sí quedaban correctos). Reproducido en E14 antes de corregir | Corregido en `5bc4ae8` |
| E10 | Decisión de producto | No existe política aprobada para ausencia definitiva de un juez: la mesa incompleta bloquea el inicio o la votación; no se reduce la mayoría ni se transfieren votos. No es un defecto P0/P1, es un vacío de regla | PENDIENTE DE DECISIÓN |
| OBS-01 | P3 | Si el organizador mantiene otra pestaña conectada como admin a la misma sala individual, un segundo ingreso admin en otra pestaña recibe «El acceso inicial de admin ya fue utilizado»; el flujo normal de una sola pestaña/pestaña del panel funciona y está verificado en M08. No se cambió el modelo de acceso | Observación |
| G-01 | P2 | La pantalla de torneo no ofrece controles visuales para individual/secreto/anuncio manual/réplica; se configuraron por API antes de iniciar y se documenta como brecha de UI previa | Observación previa |
| FINAL-VISIBILIDAD | P2 | El cuadro clásico de eliminación directa no rotula explícitamente «campeón»; el panel del organizador sí muestra «Victoria de A»/«Ganador final» y la API `winnerId=A` | Observación previa |

## 10. Defectos corregidos

**D-01 (P2)**. Causa: `TournamentRoomManager.advanceWinner` solo dejaba el torneo en `in_progress` cuando existía `judgeTable`; sin mesa marcaba `finished` al resolver la final aunque el `thirdPlaceMatch` acababa de crearse sin ganador, impidiendo su registro posterior. Corrección mínima en `apps/server/src/rooms/tournamentRoom.ts`: el torneo permanece en curso mientras exista un `thirdPlaceMatch` con `battleId` y sin `winnerId` (con o sin mesa); al registrar el tercer puesto se cierra el torneo conservando el campeón. Regresión: `tournamentRoom.test.ts` («mantiene el torneo en curso hasta resolver el tercer puesto…»); antes de la corrección E14 fallaba al intentar registrar el tercer puesto (no se pudo ejecutar la aserción esperada) y tras la corrección E14 pasa con mesa y sin mesa. Commit `5bc4ae8`.

## 11. Defectos pendientes

- E10: decisión de producto sobre ausencia/sustitución de juez (ver [DECISIONES-PENDIENTES-JURADO.md](DECISIONES-PENDIENTES-JURADO.md)).
- G-01, FINAL-VISIBILIDAD y OBS-01 como observaciones P2/P3 sin bloqueo; no se implementaron cambios de UI/acceso fuera del alcance.

## 12. Resultados de compilación y verificaciones globales

| Verificación | Resultado | Evidencia |
|---|---|---|
| `pnpm lint` | PASA (3 tareas, 0 errores) | `verificaciones/lint.log` |
| `pnpm typecheck` | PASA (3 tareas) | `verificaciones/typecheck.log` |
| `pnpm --filter @freestyle/server test` | PASA (28 archivos, 284 pruebas) | `verificaciones/test.log` |
| `pnpm build` | PASA (servidor + web; 2 tareas) | `verificaciones/build.log` |
| `pnpm check` (TEMP/TMP en `.turbo/fase2/tmp`) | PASA (0 errores; sin EPERM) | `verificaciones/check.log` |

Los servicios aislados de API y web se detuvieron antes de build/check (solo procesos propios). No apareció el EPERM temporal de Vitest de la ejecución anterior.

## 13. Evidencias reproducibles

Todo en `docs/producto/evidencia/jurado-torneos/fase-2/`:

- `main-f2-probe06/`: `summary.json`, `results.jsonl`, `events.jsonl`, `checklist.md`, `screenshots/` (cuadro, planilla, público, panel por tamaño y finalizado).
- `edges-f2-final01/`: `summary.json`, `results.jsonl`, `events.jsonl`, `checklist.md`, `e15-vitest.txt`.
- `recovery-probe06/`: `summary.json`, `results.jsonl`, `events.jsonl`, `checklist.md`, `reinicios.json`.
- `verificaciones/`: `lint.log`, `typecheck.log`, `test.log`, `build.log`, `check.log`.
- No se copiaron logs de API/servidor completos ni archivos temporales sin depurar (permanecen en `.turbo/`, ignorado por Git).

Reproducción (con PostgreSQL descartable en 55433 y puerto 3911 libre):

```powershell
$env:DATABASE_URL = 'postgresql://freestyle_test:freestyle_test_local@127.0.0.1:55433/freestyle_test'
# Levantar API (tsx) en 3911 con WS_PORT/ALLOWED_ORIGINS y web Next en 3910 apuntando a 3911; luego:
node scripts/verify-tournament-jury-browser.cjs --scenario main --run-id main-<id>
node scripts/verify-tournament-jury-browser.cjs --scenario edges --run-id edges-<id>
node scripts/verify-jury-browser.cjs
# Para recovery detener la API propia (3911 libre) y ejecutar:
node scripts/verify-tournament-jury-browser.cjs --scenario recovery --run-id recovery-<id>
```

El script usa un torneo nuevo por ejecución, limpia solo sus torneos/salas al terminar con éxito y falla con código ≠ 0 ante aserciones incumplidas. `--scenario edges`/`recovery` implementados; `--until <caso>` permite ejecución parcial.

## 14. Decisiones de producto requeridas

1. **Ausencia definitiva de juez (E10)**: definir si se sustituye, se invalida la ronda o se espera; quién lo autoriza (organizador/host), qué ocurre con votos ya emitidos y qué auditoría se registra. El sistema actual bloquea con integridad (no inventa votos ni reduce la mayoría). Detalle en [DECISIONES-PENDIENTES-JURADO.md](DECISIONES-PENDIENTES-JURADO.md).
2. G-01 y FINAL-VISIBILIDAD: decidir si se exponen en UI los controles avanzados de torneo y el rótulo explícito de campeón (propuestas P2, no implementadas).

## 15. Dictamen de estabilidad

**Estable para lanzamiento en el alcance validado.** El recorrido principal de 8 MC, el panel (M01–M12), los casos extremos ejecutables (E01–E09, E11–E15) y los cuatro reinicios reales (R1–R4) pasan; no hay P0 ni P1 abiertos; build y `pnpm check` aprueban; privacidad y anti-duplicación verificadas con backend real y PostgreSQL descartable. E10 es una decisión de producto pendiente (no un defecto P0/P1) y las observaciones P2/P3 no bloquean.

## 16. Próximo paso recomendado

Producto debe resolver la política de ausencia/sustitución de juez (E10): opciones, autorización, efecto sobre votos ya emitidos y auditoría; con esa decisión se implementa y prueba (casos E03/E10/R) o se documenta que la ausencia bloquea hasta el retorno. Además, decidir G-01/FINAL-VISIBILIDAD antes de abrir rediseños de UI.
