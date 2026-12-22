# Informe · validación del jurado en torneos

## Estado ejecutivo

Fecha: 22/12/2026. Referencia del plan: `1b357e3`. Rama: `codex/t10-tournament-enrollment`. Commit de partida: `ef26db5` (respecto de la referencia solo añade el propio plan y su enlace en INDEX). Entorno: Windows, Node v22.22.2, pnpm 9.12.0, Chrome instalado, PostgreSQL 16 descartable `freestyle-audit-postgres` en `127.0.0.1:55433` base `freestyle_test`.

**Dictamen: validación incompleta.** El recorrido principal de ocho MC quedó automatizado y verde tras corregir un defecto P1 de réplicas. Los bloques de casos extremos y reinicios reales (E01–E15, R1–R4) **no se ejecutaron** en esta sesión; no hay base para recomendar lanzamiento. No se publicó ni desplegó nada.

## Resultados por etapa

| Etapa | Estado | Evidencia |
|---|---|---|
| 0. Entorno reproducible | Completa | Migraciones al día (20), typecheck 3/3, suite servidor inicial 277/277; control 1vs1 `verify-jury-browser.cjs` PASS; puertos 3910/3911 propios |
| 1. Construir simulación | Parcial | `scripts/verify-tournament-jury-browser.cjs --scenario main` implementado (preparación, creación, entrada, jueces, puntuación, confirmación, anuncio, cuadro, limpieza). Opciones `--scenario recovery` y `--scenario edges` existen pero **no están implementadas** (terminan en error explícito) |
| 2. Torneo completo | **PASA** | `main-after-fix-02`: C1–C4, S1, S2, F verdes; réplica C3; A campeón único; recarga y público conformes |
| 3. Casos extremos y recuperación | **PENDIENTE / NO EJECUTADA** | Solo se reprodujo el defecto de réplica dentro del principal. E01–E15 y R1–R4 sin evidencia |
| 4. Corregir, verificar y entregar | Parcial | Defecto de réplica corregido con prueba roja→verde; suite 278/278; typecheck y lint verdes; `pnpm check` incompleto por EPERM de entorno; informe y commit |
| 5. Mejoras posteriores | Fichas preparadas | M1–M5 abajo; ninguna implementada ni aprobada |

### Ejecución principal verificada (`main-after-fix-02`)

Resultados registrados en `results.jsonl`: CONFIG-01..07, C1, C2, C3, C4, S1, S2, F, MAIN-FINAL, LIMPIEZA. Hechos comprobados con UI, estado WebSocket por cliente, API y PostgreSQL descartable:

- Copa de 8 creada **desde la interfaz**: A..H, orden manual, tres rondas, avance por entradas (una por MC); sorteo y reorden por flechas hasta A,B,C,D,E,F,G,H; cruces A–B, C–D, E–F, G–H.
- Mesa configurada desde la interfaz: titulares Alba, Bruno, Cata, Dante, Eva; excepción `Semifinal` = Alba, Cata, Eva con voto libre obligatorio; cinco enlaces personales abiertos en contextos aislados.
- Anuncio manual, voto secreto y réplica se fijaron **por API** antes de iniciar (brecha G-01). La API confirmó `manualAnnouncement=true`, `liveVotes=false`, `rounds=3`, `votingSystem=free_vote`, mesa y excepción en cada sala; tras el arreglo, `replicaConfig.enabled=true, maxReplicas=1` en las siete salas.
- Contextos aislados todo el torneo: Organizador (1440×900), Host `Voz` (1366×768), J1 Alba (390×844 táctil), J2 Bruno (900×1024 táctil), J3 Cata (1366×900), J4 Dante (390×844 táctil), J5 Eva (1440×900), Público `Grada` (360×800 táctil). Los ocho MC son inscripciones presenciales (`local:*`), sin sesión digital.
- Cada sala nació en lobby, sin notas ni votos; con una plaza pendiente el botón de inicio está deshabilitado y el servidor rechazó el intento directo; con todos presentes pero sin preparar rechazó «Faltan jueces por confirmar». Roles Host/Público asignados por el organizador desde el diálogo de roles.
- FMS J1/J2 con 3 por MC elegido y 1 para el otro; J3/J4 con 8 frente a 4 por ronda; J5 voto libre. Veredicto sugerido comprobado en el botón antes de confirmar. El progreso de votos aumentó exactamente una vez por confirmación (1/5→5/5; 1/3→3/3 en semifinal). Antes del último voto ninguna sesión tenía vista previa ni resultado y el cuadro no había avanzado.
- Voto secreto: en cada `battle:state` recibido, un juez solo recibió su propia planilla y los no jueces ninguna; la vista previa solo la recibió el host habilitado y desapareció al anunciar. Sin violaciones de privacidad registradas.
- C1 con controles normales de UI y temporizadores reales de 4 s; C2–F aceleraron turnos por socket autorizado del host, registrado por cruce (no se omitió ningún voto ni anuncio). C1 incluyó comprobación de diseños: J1 Táctil automático 390×844, rotación 844×390→Compacta, vuelta, «Usar automático» y fijado Compacta conservando notas; J2 767/768 y 1199/1200, 1366 escritorio, 900×1024 y fijado Profesional. En semifinales J2 y J4 no ven «Juzgar como»; J1/J3/J5 tienen método forzado; en la final vuelven los cinco con sus preferencias (J1 FMS/preselección, J2 FMS+Profesional, J3 Rondas ganadas, J4 Puntaje acumulado, J5 Voto libre).
- C3: reparto E–E–F–F–Réplica = 2–2–1; sin ganador ni avance. Se anuncia la réplica: nueva revisión de jurado, ronda 1/1, voto libre, sin notas ni votos heredados, mesa de 5 conservada. Voto libre 3–2 para E; E avanza **una sola vez** a S2 (E–H). C4 deja S2 E–H. S1 A–D 2–1 → A; S2 E–H 1–2 → H; antes de la final hay seis eliminados; F A–H 3–2 → **A campeón único**, torneo `finished`, siete cruces con ganador.
- Tras recargar el organizador: 7 «Ganador registrado», «No hay enfrentamientos pendientes». El público vuelve desde la sala con «Volver al torneo»: ve el mismo cuadro final, sin botones de organizador. El estado de la API es idéntico antes y después de recargar. Sin desbordamiento horizontal de página en los puntos comprobados.
- Capturas locales (ignoradas por Git): `.turbo/jury-tournament/main-after-fix-02/screenshots/` (`cuadro-cuartos-inicio.png`, `j1-planilla-c1-r1.png`, `cuadro-tras-cuartos.png`, `publico-tras-cuartos.png`, `cuadro-tras-semifinales.png`, `cuadro-finalizado.png`, `publico-final.png`). No contienen tokens ni notas ajenas.
- Resumen versionable depurado: `docs/producto/evidencia/jurado-torneos/main-after-fix-02/` (`summary.json`, `checklist.md`, `results.jsonl`, `red-replica-test.txt`, `green-replica-test.txt`).

## Fallos, correcciones y observaciones

### F-01 · P1 · La réplica configurada del torneo no llegaba a las salas (corregido y verificado)

- **Reproducción (pre-corrección, `main-before-fix-01`)**: CONFIG guardó `replicaConfig` en las fases, pero cada sala recibió `replicaConfig=null` (`REPLICA-C1/C2/C3`). En C3, con 2–2–1 y cuatro votos, Eva (voto libre) no veía el botón «Réplica» porque `canRequestTie` depende de `battle.replicaConfig.enabled`; el cruce quedaba bloqueado en `voting` y el torneo no podía seguir.
- **Causa**: `TournamentRoomManager.startTournament` guardaba `phase.replicaConfig`, pero `room()` nunca la entregaba a `BattleRoomManager.createBattle`, y `createBattle` no tenía forma de recibirla.
- **Corrección**: `createBattle(mode, participants, replicaConfig?)` aplica la réplica antes de persistir; `room(..., replicaConfig)` construye la réplica de cada sala con `mode`, `table` de la fase (incluidas excepciones y método), `individual=true`, `exhibition=false`, `liveVotes`/`manualAnnouncement` de la fase. Todas las llamadas (`start`, avance a siguiente fase, tercer puesto, repesca, gran final y final de reinicio) pasan la réplica de su fase.
- **Prueba de regresión**: `apps/server/src/rooms/tournamentRoom.test.ts`, caso «entrega la réplica configurada a las salas…». Ciclo comprobado: sin el arreglo la prueba falla (34/35; log rojo); con el arreglo pasa (35/35; log verde). La suite completa pasa 278/278.
- **Repetición**: `main-after-fix-02` completa C3 y el resto del torneo (ver arriba).

### G-01 · P2 · Brecha de interfaz en la configuración del torneo (sin cambios de comportamiento)

La pantalla de torneo no ofrece controles para modo individual/mayoría, voto secreto/en vivo, anuncio manual ni réplica; `normalizeConfig` descarta esos campos y el botón «Iniciar torneo» no envía `replicaConfig`. El principal fijó esas opciones por `PUT /rules` y `POST /start` **antes de iniciar** y luego recargó el cuadro. Queda pendiente la validación visual de esos controles si producto decide exponerlos (no se inventó UI). Observación registrada como CONFIG-04 y CONFIG-05.

### G-02 · P2 · Campeón no visible explícitamente en eliminación directa (sin cambios)

Organizador y público ven siete «Ganador registrado» y ningún pendiente, pero el cuadro de eliminación directa no muestra el nombre del campeón; el dato `winnerId=A` es correcto en la API y en el estado. Se registró FINAL-VISIBILIDAD; no se cambió UI en esta entrega.

### H-01 · Verificación global incompleta de `pnpm check` (entorno)

`pnpm check` ejecutó 3 tareas y falló en la tarea de tests del servidor con `EPERM: operation not permitted, mkdir 'C:\Users\mvergara\AppData\Local\Temp\...\ssr'` (Vitest, sin aserciones ejecutadas). Por separado y con la misma base: `pnpm --filter @freestyle/server test` → **278/278**, `pnpm typecheck` → **3/3**, `pnpm --filter @freestyle/web lint` → **0**. El build dentro de `pnpm check` no llegó a completarse; hay que repetirlo. No es un fallo funcional demostrado.

## Casos no ejecutados (pendientes, sin estado de PASA)

E01–E15 (validaciones de mesa, permisos, enlaces duplicados, desconexiones, doble voto/anuncio, empates límite, host caído, baja de juez, salas concurrentes, automático/en vivo, «Usar automático» con FMS impuesto, tercer puesto/doble eliminación, fallo de guardado) y R1–R4 (reinicios reales de la API con PostgreSQL en cuatro puntos) **no fueron implementados ni ejecutados**. Tampoco se probaron sustituciones de jueces, límites de reloj ni una segunda ejecución independiente del principal. El dictamen de lanzamiento debe ser «validación incompleta» hasta cubrirlos.

## Propuestas posteriores · fichas (no aprobadas, no implementadas)

| Orden | Problema observado / usuario | Flujo móvil y escritorio; datos y permisos | Alternativas, esfuerzo, dependencia | Prueba de aceptación y decisión |
|---|---|---|---|---|
| M1 Panel del organizador | El organizador debe entrar sala por sala; no ve fase, conexión, preparación ni anuncio pendiente de un vistazo | Tarjetas por cruce en móvil y tablero en escritorio; fase, conexión, listos/votados y anuncio pendiente **sin votos secretos**; solo organizador/host del torneo | Panel nuevo (esfuerzo medio) sobre estado ya existente; depende de decidir alcance de datos y refresco | Con 5 jueces muestra lo mismo que la sala; caída/retorno del host no filtra notas; decisión: aprobar vista y permisos |
| M2 Historial del juez | El juez no puede revisar cruces anteriores; riesgo de deducir identidad por alias | Lista filtrable por torneo/fase/réplica en móvil y escritorio; requiere identidad persistente entre salas, acceso solo propio, plazo y alcance de secreto | Contra «sin historial» vs «solo al cerrar torneo»; esfuerzo alto; depende de cuentas/identidad | J1 ve solo su historial permitido; J2 no puede consultarlo; decisión: identidad y retención |
| M3 Estadísticas por MC | No hay lecturas comparables entre métodos | Tabla móvil/escritorio con victorias, derrotas, réplicas; separar escalas FMS, rondas y voto libre; datos derivados de cruces | Calcular solo cerrados (bajo) vs exposición pública (medio); depende de permisos de datos | A=3 victorias; H=2 victorias y 1 derrota; réplica C3 no suma batalla extra; decisión: definiciones y visibilidad |
| M4 Exportación de resultados/planillas | Organizador necesita difusión; riesgo de exponer notas privadas | CSV de resultados y PDF de planillas autorizadas; exportar solo con permiso; escapar fórmulas y acentos | Solo resultados (bajo) vs planillas por permiso (alto); depende de M1/identidad/permisos | CSV con 7 cruces, acentos y campos tipo fórmula neutralizados; descarga sin permiso rechazada; decisión: formatos y destinatarios |
| M5 Pantalla pública 16:9 | Falta vista de sala para pantalla grande | MC, fase, reloj, espera, réplica y campeón con datos públicos en 16:9 y su equivalente móvil; solo API pública | Extensión de M1 (medio) vs pantalla independiente (medio); depende de decidir datos públicos | En R3 permanece en espera hasta el anuncio; reconexión y legibilidad a distancia; decisión: ubicación y datos |

## Próximos pasos concretos

1. Implementar y ejecutar E01–E15 y R1–R4 (empezar por E01–E03 en `--scenario edges` y R1 en `--scenario recovery`; usar torneos nuevos por caso destructivo). Mantener el dictamen «validación incompleta» hasta tenerlos.
2. Repetir `pnpm check` cuando el entorno temporal de Vitest lo permita y conservar el log; si persiste, documentar el bloqueo de infraestructura y ejecutar build por separado.
3. Producto: decidir si se exponen en la UI los ajustes G-01 (individual/secreto/anuncio/réplica) y si se muestra el campeón (G-02).
4. Aprobar o rechazar M1–M5 antes de implementarlas; M1 es la prioridad operativa sugerida.

## Cómo reproducir

Con API en 3911 (base descartable) y web en 3910 (ver `docs/ENTORNO_LOCAL.md`):

```powershell
$env:DATABASE_URL = 'postgresql://freestyle_test:freestyle_test_local@127.0.0.1:55433/freestyle_test'
node scripts/verify-tournament-jury-browser.cjs --scenario main --run-id <id-nuevo>
```

El script exige la base descartable, crea un torneo nuevo por ejecución, guarda evidencia en `.turbo/jury-tournament/<run-id>/` (ignorado), limpia al final solo su torneo y sus siete salas (antes deja `db-before-cleanup.json`), y devuelve código distinto de cero ante cualquier aserción. `--scenario recovery` y `--scenario edges` aún no están implementados. Los logs de entorno, la suite y la prueba roja→verde están en `.turbo/jury-tournament/`.

**Punto de reanudación:** implementar `--scenario edges`/`recovery` en el mismo script (helpers de actores, estado y evidences ya disponibles) y ejecutar desde E01 y R1.
