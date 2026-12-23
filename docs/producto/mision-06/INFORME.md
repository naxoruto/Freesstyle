# Misión 06 · Informe de regresión de la candidata M05 + Arena Inmersiva V2

## 1. Resultado ejecutivo

- **Candidata probada:** `561e6471d6241777c102c6f3d372e10355700be2`, rama `codex/qa-m06`, worktree aislado `.turbo/qa-06`. Es el merge sin conflictos de `ca2a149` (M05, 20/20 históricos) con `d8abd2d` (Arena Inmersiva V2): `git merge --no-ff d8abd2d -m "QA: candidata M05 con Arena V2"`.
- **Resultado:** **39 filas obligatorias, 39 IDs únicos y 39 run ID únicos · 37 PASA · 2 BLOQUEADO · 0 FALLA.**
- **Dictamen formal:** **INCONCLUSO**. No hay fallo funcional observado, pero faltan F01 y F02 en equipos físicos reales; sin esas filas no procede declarar «APTO EN ALCANCE».
- **Defectos funcionales:** **ninguno P0/P1/P2 detectado** en el alcance ejecutado. **Recomendación visual menor:** 5 controles de menos de 24 px (35 de menos de 44 px) en la vista de torneos a 390 px, detallada en §5; no bloqueó toques ni navegación.
- **Beta privada:** sí, la candidata es utilizable para beta privada en el alcance automatizado D/M y las regresiones ejecutadas, manteniendo F01/F02 como validación física pendiente antes de un cierre formal.

## 2. Entorno y método

- Worktree `.turbo/qa-06`, rama `codex/qa-m06`; ni el worktree original ni `main` fueron modificados. No se tocó código funcional, dependencias, pruebas históricas ni infraestructura compartida.
- Web propia en `http://127.0.0.1:4606` (build con `SERVER_INTERNAL_URL` y `NEXT_PUBLIC_WS_URL` dirigidos a `http://127.0.0.1:4706`). API propia en 4706, levantada y detenida por cada guion. PostgreSQL descartable propio: contenedor `freestyle-qa-m06-postgres`, volumen `freestyle-qa-m06-pgdata`, base `freestyle_qa06` en `127.0.0.1:55466`; sin `.env` de terceros y sin proxy de red.
- Evidencia nueva en `.turbo/m06-evidence/` (cruda, ignorada) y copia depurada en `docs/producto/mision-06/evidencias/`. No se reutilizaron evidencias históricas: cada fila tiene run ID, SHA de producto y SHA de guion nuevos.
- 39 filas = T01–T02 + U01–U08 × D/M (16) + 16 filas A–C × D/M + G02–G04 + F01–F02. Las 20 filas de M05 quedan cubiertas por esas 16 filas, G02, G03, G04 y **G01 = T01** (el mismo `pnpm check` no se contó dos veces para no exceder las 39).

## 3. Resultados por bloque

### T01–T02 · compuerta técnica

- **T01 PASA:** `pnpm check` con base aislada terminó con código 0 en 90,5 s. Lint/typecheck: 3 tareas correctas. Servidor: **30/30 archivos, 295/295 pruebas**. Web: compilación correcta y 9/9 páginas estáticas. Pruebas disjuntas señaladas por M05 G01 (`tournamentRoom.test.ts` y `battleRecovery.test.ts`): **55/55** pasaron en 5,8 s. Detalle en [T01/resultado.md](evidencias/T01/resultado.md).
- **T02 PASA:** `pnpm build` terminó con código 0 en 42,5 s; 2/2 tareas exitosas, web compilada correctamente y 9/9 páginas estáticas. Detalle en [T02/resultado.md](evidencias/T02/resultado.md).

### U01–U08 · experiencias de usuario (16/16 PASA)

- **U01 D/M PASA:** portada con titular, CTAs visibles, navegación visible a Torneos y «Volver al inicio» regresó a la portada. En M se abrió el menú por toque.
- **U02 D/M PASA:** sala 1vs1 creada desde portada; lobby «Cartel de batalla», código de acceso visible y coincidente; creador como organizador en espera de completar el cartel.
- **U03 D/M PASA:** una segunda sesión independiente abrió «Unirse a batalla», recibió «Batalla no encontrada» con `zzzzzzzz`, volvió a Inicio por control visible y se unió con el código real; quedó como «En espera» y el organizador la vio en Personas y roles.
- **U04 D/M PASA:** sala con dos rondas distintas: **R1 Libre · 4×4 · 3 por MC** y **R2 Concepto · 12×12 · 2 por MC · 30 s**; resumen y estado persistieron tras recargar.
- **U05 D/M PASA:** 3 jueces con métodos mixtos (Alba FMS, Bruno Rondas ganadas, Cata Voto libre). El primer cierre quedó 1–1–1; la vista previa «Réplica» solo la recibió el organizador; jueces y público no recibieron planillas, votos ajenos ni vista previa. El anuncio manual produjo el empate, «Preparar réplica» abrió una réplica de voto libre con planillas limpias, los 3 jueces eligieron y el anuncio manual cerró con 2 actas (empate y ganadora), 0 hallazgos de privacidad.
- **U06 D/M PASA:** torneo creado desde la plantilla «Plaza» (8 MC, 2 rondas base, mesa Alba/Bruno/Cata), excepción **«Final · Alba, Bruno, Diego · Voto libre»** guardada, visible y persistente tras recargar, conservando las reglas base.
- **U07 D/M PASA:** panel del organizador y salidas públicas independientes (proyección opaca y streaming transparente) mostraron el mismo torneo y Cuartos de final; 0 claves/valores privados en lecturas públicas, 0 errores de consola/HTTP, 0 controles interactivos en las salidas.
- **U08 D/M PASA:** 10 paradas de Tab con nombre e indicador de foco visible; 0 controles sin nombre accesible; zoom visual 2× y reflujo de diseño al 200 % en D (720×450); toque real en menú, Torneos y Volver en M; 0 desbordes horizontales y 0 controles fuera de pantalla a 1440, 720, 390 y 320 px. Recomendación visual menor detallada en §5.

### M05 · 20/20 filas repetidas en la candidata

- **A1–C4 × D/M: 16/16 PASA** en ejecución nueva (`m06-a1-d-001` … `m06-c4-m-001`). Se repitieron sustitución, privacidad, recuperación tras reinicio real, doble administración, bloqueos y desbloqueos por fase, tercer puesto y doble eliminación con los guiones adaptados a 4606/4706 y 55466.
- **G01 = T01 PASA:** `pnpm check`, con las dos pruebas señaladas también ejecutadas aparte.
- **G02 PASA en `m06-g2-ui-002`:** recorrido `ui-public` completo, exit 0, **61 resultados PASA / 0 FALLA**, 0 violaciones de privacidad, 0 desbordes; siete cruces, pantalla pública, consola y regresiones de presentación. El primer intento `m06-g2-ui-001` falló de forma intermitente en C3 por una carrera de espera del guion histórico (ver §4); el segundo intento completo pasó.
- **G03 PASA (`m06-g3-mobile-001`):** subcasos móviles C07/C08/C12 nuevos: repetición limpia, voto confirmado protegido y rechazo de sustituciones obsoletas tras reconexión (3/3 subcasos PASA).
- **G04 PASA (`m06-g4-recovery-001`):** R01 y R03 con reinicio real de API y PID nuevo; 2/3 y 3/3 conservados, secreto y vista previa solo del host, anuncio único; ambos subcasos PASA.

### F01–F02 · dispositivos físicos

- **F01 Android Chrome físico: BLOQUEADO.** No hay equipo Android físico ni acceso remoto en la sesión; no se registra modelo, SO ni navegador observados. Pasos manuales en [PRUEBAS-FISICAS.md](PRUEBAS-FISICAS.md).
- **F02 iPhone Safari físico: BLOQUEADO.** No hay iPhone físico ni acceso remoto; no se registran modelo, iOS ni Safari observados. Pasos manuales en [PRUEBAS-FISICAS.md](PRUEBAS-FISICAS.md).
- La emulación móvil Playwright de U/M05 no se contabiliza como prueba en hardware real.

## 4. Fallos e incidencias de ejecución (sin conversión en PASA ficticio)

- **G02, primer intento (`m06-g2-ui-001`) — FALLA intermitente de guion, no defecto funcional confirmado.** En C3 el guion esperó `/Réplica 1/` en streaming después de que la pantalla pública ya hubiera cambiado a la escena de votación; esa etiqueta solo aparece en Preparación/turno, no en la escena de votación. El segundo intento íntegro `m06-g2-ui-002` pasó los 61 resultados. No se alteró la aserción histórica; se registran ambos intentos en la evidencia. M05 C3-D/M y U05-D/M cubren la réplica en la candidata y pasan.
- **T01, primeros dos intentos:** `EPERM` al crear el directorio temporal `ssr` de Vitest en `%TEMP%` del sistema, antes de ejecutar pruebas. El mismo `pnpm check` con `TEMP`/`TMP` en `.tmp` del worktree pasó con 295/295 pruebas. No se modificó producto.
- **Puesta a punto del entorno:** los primeros intentos de A1-D fallaron antes de abrir UI porque el proxy web apuntaba a 3001; se reconstruyó la web de QA con destino 4706 y se repitió. Los borradores de los guiones nuevos U03/U04/U05 también tuvieron intentos fallidos por selectores/tiempos/asignación de roles del propio guion; las filas finales usan únicamente ejecuciones PASA del SHA de guion vigente. Las trazas crudas permanecen en `.turbo/`.
- No se observó ningún P0 (pérdida/exposición), P1 (flujo esencial roto) ni defecto funcional menor reproducible en las filas finales.

## 5. Defectos funcionales frente a recomendaciones visuales

- **Funcionales:** ninguno en las 37 filas PASA. No hay filas FALLA en la matriz final.
- **Recomendación visual/accesibilidad táctil (menor, no bloqueo):** en `/tournament` a 390 px, 5 controles miden menos de 24 px (3 enlaces de cabecera de 28–42×16 px y 2 controles de 20×20 y 13×13 px) y 35 controles quedan por debajo de 44×44 px. No hubo desbordes, los nombres accesibles son correctos y la navegación táctil funcionó; se recomienda ampliar las áreas de toque. Captura: [U08-M-390-torneos.png](evidencias/U08-M/screenshots/U08-M-390-torneos.png). El dictamen de U08-M es PASA porque cumple foco, nombres, zoom, toque y reflujo; la recomendación queda separada.
- **Capturas adjuntas:** portadas D/M en U01 y U08, evidencia de foco/zoom/320/390 y la captura de la recomendación anterior. No se publican tokens, enlaces privados, cookies, secretos ni planillas individuales.

## 6. Beta privada y repetición tras cambios de diseño

- **Sí sirve para beta privada** con el alcance validado (portada, 1vs1, unión por código, plan personalizado, jurado mixto/réplica, torneo desde plantilla, panel y salida pública, además de las regresiones M05). El dictamen formal sigue **INCONCLUSO solo por F01/F02**.
- **Tras cualquier cambio de diseño (hero, CSS global, layout, panel o salidas) repetir:** U01, U08 y U07 en D/M; si afecta lobby/tarjetas de torneo, repetir U02–U06 y G02; si solo es portada/estilos, como mínimo U01/U08 + G02 + T01/T02. Para un cierre de release, repetir las 39 filas y resolver F01/F02 en hardware real. No hay evidencia suficiente para afirmar comportamiento en Android/iOS físicos hasta entonces.

## 7. Trazabilidad y publicación

- Matriz completa y links de evidencia: [MATRIZ.md](MATRIZ.md). Progreso: [PROGRESO.md](PROGRESO.md). Guion manual físico: [PRUEBAS-FISICAS.md](PRUEBAS-FISICAS.md).
- Evidencia cruda: `.turbo/m06-evidence/` (ignorada por Git); evidencia depurada: `docs/producto/mision-06/evidencias/`; guiones nuevos: `scripts/qa-m06/`.
- Publicación completada: rama `codex/qa-m06`, commit inicial `0fbdd91` y `git push -u origin codex/qa-m06`; sin force ni fusión a ramas compartidas.
