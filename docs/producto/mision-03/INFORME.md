# Informe · Misión 03 · consolidación y validación integral del MVP

Fecha de ejecución: 22/12/2026 (America/Santiago). Rama: `codex/mision-03-integracion`. Documento maestro: [Misión 03](../MISION-03-CONSOLIDACION-MVP.md). Matriz reproducible: [MATRIZ.md](MATRIZ.md). Bitácora: [PROGRESO.md](PROGRESO.md).

## 1. Dictamen

**APTO EN EL ALCANCE VALIDADO.** Los 83 escenarios principales exigidos con veredicto ejecutable pasan sobre la versión integrada; **E10 (ausencia definitiva de un juez) permanece PENDIENTE DE DECISIÓN**. No quedan defectos P0 ni P1 abiertos. La compilación, el lint, el typecheck, las 289 pruebas del servidor y `pnpm check` están verdes, y el control 1vs1 pasa.

El dictamen se ajusta al criterio 3 del documento maestro. **Riesgo operativo explícito:** mientras Producto no defina E10, la ausencia definitiva de un juez puede dejar un cruce o el inicio de un torneo bloqueados sin una política aprobada de espera, invalidación, reprogramación o sustitución. No se inventó ninguna de esas reglas. No se evaluó ni se requiere OBS; la salida transparente se validó en Chrome.

Alcance validado: PostgreSQL descartable local, API y web locales, fila única de servidor y datos ficticios. No constituye una promesa de preparación, escalado ni operación de infraestructura de producción.

## 2. Recuento de la matriz

| Categoría | Filas principales | PASA | PENDIENTE DE DECISIÓN | FALLA | BLOQUEADO | NO EJECUTADO |
|---|---:|---:|---:|---:|---:|---:|
| Configuración técnica (A01–A06, B01–B04) | 10 | 10 | 0 | 0 | 0 | 0 |
| Funcionales (U01–U14, C1–C4, S1, S2, F, P01–P14) | 35 | 35 | 0 | 0 | 0 | 0 |
| Regresiones (M01–M12, E01–E15, R1–R6) | 33 | 32 | 1 (E10) | 0 | 0 | 0 |
| Controles globales (G01–G06) | 6 | 6 | 0 | 0 | 0 | 0 |
| **Total** | **84** | **83** | **1** | **0** | **0** | **0** |

La corrida `ui-public-f3-final02` registró además 61 filas de evidencia —incluyendo 28 checkpoints internos por cruce y fase—; los recuentos de esta tabla cuentan solo las 84 filas principales. Los resúmenes completos están en la evidencia versionada.

## 3. Integración y commits

| Hito | SHA | Verificación |
|---|---|---|
| Base `codex/t10-tournament-enrollment` | `345f750` | Incluye `d2911a9`, `5bc4ae8`, `f0d3713` y el documento maestro; origen remoto alineado al inicio. |
| Entrada `codex/pantalla-publica` | `907df45` | Incluye `afe17b5` y `88f08ca`; ancestro común `f0d3713`; `345f750` no era ancestro suyo. |
| Fusión normal | `ee83d3a` | Único merge de `codex/pantalla-publica`; conflicto solo en `docs/producto/CAMBIOS.md`, resuelto conservando ambos registros. |
| Corrección D-02 | `3ef98fa` | `index.ts`, `battleRoom.ts` y regresión en `tournamentEntries.test.ts`. |
| Automatización `ui-public` y recuperación | `93e92f5`, `c1a5598`, `1cd9d13` | Escenario visible, salidas públicas, R5/R6; sin cambiar reglas de producto. |
| Ajuste de guion R5/R6 | `b08466e` | Solo script de verificación; código de producto idéntico al de `1cd9d13`. |

`git ls-files -u` quedó vacío, sin marcadores de conflicto. No se modificaron las ramas de origen ni los worktrees ajenos. La rama no se fusionó a `main`.

SHA de código usado por las corridas `ui-public-f3-final02`, `main-f3-final01` y `edges-f3-final01`: `1cd9d13`. `recovery-f3-final03` se ejecutó inmediatamente antes de consolidar el ajuste de guion en `b08466e`; no cambió código de producto y su `summary.json` autorreporta `gitCommit=1cd9d13`.

## 4. Defectos

### D-02 (P1) · arranque bloqueado de rondas por entradas con apertura fija — CORREGIDO

- **Reproducción mínima:** crear por la interfaz un torneo con reglas por entradas cuya Ronda 1 usa apertura «Primer MC» (también «Segundo MC»/«Alternar»), iniciar la sala y observar el estado.
- **Esperado:** tras la cuenta previa, el primer MC recibe el turno y la sala puede recorrerse con «Entrada completada».
- **Obtenido antes del arreglo:** la sala quedaba en `countdown` con `phaseDeadline` persistido, sin temporizador activo ni botón visible para avanzar. No se podía completar el flujo normal desde la interfaz.
- **Causa raíz:** en `battle:start` de `apps/server/src/index.ts`, `if (battle.mode.plan) break;` salía antes de programar la fase cuando el plan ya tenía `coin.opener`. Solo la apertura «Sorteo» (sin `opener`) debe esperar la acción de moneda.
- **Corrección:** helper `needsOpeningCoin`: espera la moneda únicamente si falta la apertura; con apertura predefinida se programa la cuenta previa como en una batalla normal.
- **Regresión:** `apps/server/src/rooms/tournamentEntries.test.ts` comprueba plan sin moneda, apertura fijada y apertura pendiente. Suite final: 30 archivos, 289 pruebas.
- **Repetición:** todo `ui-public-f3-final02` (C1–C4, S1–S2, F), `main-f3-final01`, `edges-f3-final01` y `recovery-f3-final03` sobre la corrección. Los intentos de depuración anteriores no se usaron como evidencia final.
- **Otras observaciones:** no se encontraron P0 ni otros P1/P2/P3 de producto en esta misión. Los defectos de automatización detectados (localizadores de plantillas, textos con mayúsculas CSS, carrera de muestreo del voto en vivo y selección de sala tras finalizar) se corrigieron en el guion; no son defectos de producto. D-01 de la Fase 2 sigue conservado en `5bc4ae8`.

## 5. Decisiones de producto

- **E10 · ausencia definitiva de un juez — PENDIENTE DE DECISIÓN.** `edges-f3-final01` confirma el comportamiento actual: antes de iniciar con una plaza desconectada el servidor rechaza con «Faltan jueces de la mesa del torneo»; durante la votación con 2 de 3 votos la sala sigue bloqueada, sin resultado, sin reducir la mesa ni transferir votos. No se inventaron votos ni sustituciones. Producto debe elegir y autorizar una política; luego se implementa y se repiten E03/E10 y la recuperación relacionada.
- Las observaciones de Fase 2 G-01 (controles de método, privacidad, anuncio y réplica) y FINAL-VISIBILIDAD (rótulo de campeón) quedaron cubiertas funcionalmente por la interfaz integrada de la rama pública (`TournamentEntries`, `TournamentFinish`) sin que esta misión haya cambiado una regla de negocio. No se reabrió una decisión de producto para modificarlas.
- El alcance excluye OBS por mandato; no se instaló, probó ni exigió.

## 6. Validación ejecutada

### 6.1 Recorrido visible `ui-public` (`ui-public-f3-final02`, exit 0)

- Ocho contextos aislados de Chrome con los tamaños y rasgos indicados: organizador 1440×900, host 1366×768, Alba 390×844 táctil, Bruno 900×1024 táctil, Cata 1366×900, Dante 390×844 táctil, Eva 1440×900 y público 360×800. Dos contextos limpios adicionales para proyección y streaming. Otro recorrido independiente 1vs1 con jurado al final.
- Creación, reglas, mesa, excepción de Semifinal, invitaciones, confirmación, sorteo, flechas, inicio, apertura de salas, asignación de roles, métodos, preparación, todas las 18 entradas de los siete cruces (y 6 de la réplica), planillas, votos, anuncios, réplica, cierre y campeón mediante **controles visibles**. No se usaron llamadas directas, sockets manuales, inyección de sesión ni aceleración en `ui-public`.
- U01–U14: configuración R1/R2/R3 + réplica, mesa, excepción, sorteo, planillas FMS 8/4/4 con Escena y Flow, sugerencias independientes, resultados 3–2/1–4/2–2–1→réplica 3–2/0–5/2–1/1–2/3–2, cierre y variantes. En U14 se verificaron plantillas, rangos válidos (1/5 rondas, 1/24 entradas), Palabras, Personajes con consigna, rechazo sin POST de Temática sin consigna y jueces repetidos, evento de 16 con repesca y Final FMS obligatoria de 3 entradas (5 casillas por MC, 10 en escritorio, Escena y Flow, método bloqueado, apertura Sorteo con «Lanzar moneda»).
- P01–P14: vista previa y salida limpia, dos salidas independientes, patrocinador literal, selección de cruce, C1 en ambas salidas, réplica de C3, progreso 0/5→5/5 y 0/3→3/3, privacidad por lista permitida en secreto y vivo, pausa técnica, desconexión de una salida, cuadro antes/después, seguimiento automático antes de la final, coronación de A, 16 MC paginado, responsive, pantalla completa, transparencia real y centro libre, permisos/revocación y 1vs1 independiente. El PNG `p12-streaming-transparente.png` es RGBA 1280×720, con 84,33 % de píxeles totalmente transparentes, alfa mínimo 0 y esquinas transparentes.
- Evidencia visual: 49 capturas versionadas en `../evidencia/jurado-torneos/fase-3/ui-public-f3-final02/screenshots/`, incluidas configuración, resumen, excepción, proyección, streaming transparente, espera de anuncio (panel de la corrida `main`), réplica, pausa, cuadro, coronación y resultado móvil.

### 6.2 Regresión `main` (`main-f3-final01`, exit 0)

Cubre M01–M12 sobre la rama integrada y el control histórico asistido de la Fase 2 con siete cruces, mesa de 5, excepción de semifinal de 3, C3 con réplica y campeón único A. Este control acelera transiciones por sockets autorizados del host; **no se presenta como ui-public**. Incluye panel privado, cambio 5→3→5, preparación, progreso, privacidad, desconexión de host, recuperación de red, cierre responsive y evidencia visual de los paneles de 5 y 3 jueces.

### 6.3 Regresiones `edges` (`edges-f3-final01`, exit 0)

E01–E15 individuales: validaciones de mesa, permisos, enlaces, desconexión, duplicados, concurrencia, puntuaciones, empates, anuncio, privacidad, formatos, preferencias y fallos aislados de persistencia. E10 queda PENDIENTE DE DECISIÓN; los demás pasan. La suite aislada de Vitest ejecutada dentro del escenario dio 2/2.

### 6.4 Recuperación (`recovery-f3-final03`, exit 0)

R1–R6 con **procesos de API realmente distintos** y PostgreSQL intacto (PIDs en el summary; API de recovery propia sobre 3911, web 3910). R1–R4 conservan sus criterios: cuadro/lobby, notas FMS y diseño, anuncio pendiente, preferencias y finalistas. R5 y R6 nuevos:

- **R5:** reinicio durante la pausa posterior a la primera entrada de R2 en una copa por entradas, con salida abierta. Se conservaron ronda 2, 4×4, dos entradas, apertura Alternar (B), restantes A=2/B=1, Alba, FMS y notas 3,3,1. El enlace anterior respondió 403; la consola reabierta desde la interfaz generó clave nueva y tras reanudar mostró R2. Se completó el cruce y avanzó una vez.
- **R6:** reinicio con todos los votos y anuncio pendiente. La emisión nueva, abierta tras el reinicio, mostró pausa y luego espera 1/1 sin vencedor. Solo tras el anuncio y cierre mostró A con marcador; una única clasificación de A a la final, un resultado y un voto en PostgreSQL.

### 6.5 Controles globales

| ID | Comando | Resultado | Evidencia |
|---|---|---|---|
| G01 | `pnpm lint` | 3/3 tareas OK | `verificaciones/lint.log` |
| G02 | `pnpm typecheck` | 3/3 tareas OK | `verificaciones/typecheck.log` |
| G03 | `pnpm --filter @freestyle/server test` | 30 archivos, 289 pruebas | `verificaciones/test.log` |
| G04 | `pnpm build` | 2 tareas OK (servidor y web) | `verificaciones/build.log` |
| G05 | `pnpm check` | lint+typecheck+test+build, exit 0 | `verificaciones/check.log` |
| G06 | `node scripts/verify-jury-browser.cjs` | PASS, exit 0 | `verificaciones/g06-1vs1.log` |

Los comandos globales se ejecutaron con servicios propios detenidos y `TEMP`/`TMP` en `.turbo/m03-final-tmp`, contra la base descartable. `git diff --check` y la revisión de secretos se realizaron antes de los commits documentales. No se incluyeron `.env`, tokens, sesiones, cookies, fragmentos de lectura ni contenido de planillas en la evidencia versionada.

## 7. Entorno, reproducibilidad y límites

- Windows, Node v22.22.2, pnpm 9.12.0, Chrome 159.0.8154.113 al cierre (la sesión comenzó con 8154.110), playwright-core 1.66.1; PostgreSQL 16.14 descartable en `127.0.0.1:55433`, base/usuario `freestyle_test`, contenedor `freestyle-audit-postgres`, 20 migraciones. Prisma validate/generate y `docs/ENTORNO_LOCAL.md` respetados. Detalle en `verificaciones/entorno.txt`.
- Los servicios propios se iniciaron solo en 3910/3911, se verificó que `/emision.html` y `/api/screen` pasaran por el mismo backend a través del proxy, y se detuvieron al cerrar; ambos puertos quedan libres. La recuperación levantó y detuvo su propia API; no se mataron procesos ajenos.
- Comandos de navegador reproducibles (con la API/web aisladas y la base descartable): `node scripts/verify-jury-browser.cjs`; `node scripts/verify-tournament-jury-browser.cjs --scenario main|ui-public|edges|recovery --run-id <id>`. Para recovery, el puerto 3911 debe estar libre porque el escenario administra su propio proceso.
- Diferencia con Fase 2: el nuevo `ui-public` parte de la portada y configura/inicia/avanza todo por controles visibles; no reutiliza los resultados previos ni los atajos de API/socket del control histórico `main`. La suite creció de 284 a 289 pruebas (cuatro de la integración pública y una regresión D-02). La evidencia y la matriz anteriores se conservaron sin sobrescribirse.
- Limitaciones: entorno local de una sola instancia; los enlaces de emisión y la recuperación de feed son en memoria por diseño y se revocan al reiniciar (verificado en R5/R6). No se probó escalado horizontal, carga masiva, producción, OBS ni prestaciones de infraestructura. Los fallos de guion encontrados durante el desarrollo están documentados en la bitácora y no se usaron como evidencia final.

## 8. Evidencia versionada

- `../evidencia/jurado-torneos/fase-3/ui-public-f3-final02/` — `summary.json`, `results.jsonl`, `events.jsonl`, `checklist.md` y 49 capturas.
- `../evidencia/jurado-torneos/fase-3/main-f3-final01/` — resumen, eventos, checklist y 15 capturas del panel/control main.
- `../evidencia/jurado-torneos/fase-3/edges-f3-final01/` — resumen, eventos, checklist y `e15-vitest.txt`.
- `../evidencia/jurado-torneos/fase-3/recovery-f3-final03/` — resumen, resultados, eventos y checklist con PIDs de reinicio.
- `../evidencia/jurado-torneos/fase-3/verificaciones/` — `lint.log`, `typecheck.log`, `test.log`, `build.log`, `check.log`, `g06-1vs1.log`, `entorno.txt`, `exit-codes.txt`, `transparencia-png.txt` y logs de controles.
- Evidencia bruta local (ignorada por Git): `.turbo/jury-tournament/<run-id>/`; intentos de depuración conservados aparte y no citados como resultado final.

## 9. Riesgo residual y próximo paso

**Próximo paso exacto recomendado:** llevar E10 a Producto para decidir la política de ausencia definitiva de juez (espera con bloqueo, invalidación/reprogramación, sustitución con auditoría o mesa incompleta). Con la decisión autorizada, implementar la regla mínima y repetir E03/E10 y los escenarios de recuperación afectados. Hasta entonces, el riesgo operativo es el bloqueo indefinido previsto por el comportamiento actual. Después de esa decisión, revisar y fusionar `codex/mision-03-integracion` según el proceso del equipo; esta misión no la fusionó a `main` ni desplegó nada.
