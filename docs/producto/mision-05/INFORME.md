# Misión 05 · Informe de verificación de las correcciones de M04

## Dictamen

**APTO EN ALCANCE VALIDADO.** Las 20 filas obligatorias terminaron **PASA** (16 casos de perfil D/M y 4 regresiones globales G01–G04), sin defectos críticos ni altos y sin defectos nuevos de producto. Las tres correcciones de la Misión 04 quedan verificadas con navegador real, PostgreSQL descartable y controles visibles, en escritorio y en emulación móvil con contextos aislados.

## Versión, rama y entorno

- **Producto verificado:** `b794c826258943e8420c02a4f6935aa7bdfc1118` («Corrige plazas sustituidas, reapertura administrativa y avance de fases de M04»). Base `origin/codex/integracion-m05` = `1b6be73`; contiene `b794c82`, `63b3ca1`, `418994c` y la documentación de M05.
- **Rama de trabajo:** `codex/mision-05-regresiones`. No se modificó producto: solo automatización, documentación y evidencia depurada.
- **Guion:** `ee5f4d4baffbf7edbf76dfb5e4eafb38ead69f6f` (`scripts/mission05-regresiones.cjs`; reutiliza `scripts/mission04-harness.cjs` y los casos C07/C08/C12/R01/R03 de `mission04-contingencias.cjs` para G3/G4). Adaptación de expectativas de G2 y consolidación: `adc4d7736c7b469c2809cb3c16b801e47a50cc2a`; extracción del rechazo real de A2 y comprobación de que Alba no quede conectada: `92d12ac4073dacc59cae99ad64db125e915b1704`.
- **Entorno:** Node `v22.22.2`, pnpm `9.12.0`, Next `14.2.35`; Chromium Playwright con `channel: "chrome"` real y `headless`.
- **Servicios propios:** web en `3910` y API en `3911` sobre PostgreSQL descartable `freestyle-audit-postgres` (`127.0.0.1:55433`, base `freestyle_test`). No se tocaron los puertos `4010`, `4011` ni `55447` de la demostración ajena.
- **Evidencia depurada:** `docs/producto/evidencia/jurado-torneos/fase-5/` (20 directorios, 151 capturas PNG, ~19,6 MB). Trazas crudas solo en `.turbo/`.

## Método

- **11 contextos simultáneos** por corrida: organizador, host, Alba, Bruno, Cata, Dante, Eva, Diego suplente, espectador, proyección y streaming. B2 agrega dos contextos efímeros (intruso y organizador ajeno) → 13 contextos.
- **D** escritorio `1440×900`; **M** con emulación móvil: organizador `390×844`, Alba `360×800`, Diego `412×915`, `isMobile: true` y `hasTouch: true`; se auditó desplazamiento, foco, controles y rotación sin desbordamientos.
- Las acciones de negocio se ejecutaron **solo con controles visibles**. La red y WebSocket se observaron (sin emitir eventos); los conteos SQL fueron de solo lectura sobre la base descartable.
- Se comprobaron además ausencia de secretos en la evidencia publicada, `privacyViolations` vacío, `screenPrivacyErrors` vacío y cero enlaces privados en el DOM del público.

## Resultado por fila

La tabla completa con perfil, run-id, precondición, pasos, esperado, observado, duración, estado y enlace está en [MATRIZ.md](MATRIZ.md). Resumen:

| ID | D | M |
|---|---|---|
| A1 | PASA · 29,7 s | PASA · 29,2 s |
| A2 | PASA · 219,7 s | PASA · 226,1 s |
| B1 | PASA · 58,8 s | PASA · 55,6 s |
| B2 | PASA · 60,8 s | PASA · 56,7 s |
| C1 | PASA · 68,4 s | PASA · 64,7 s |
| C2 | PASA · 195,1 s | PASA · 192,1 s |
| C3 | PASA · 216,9 s | PASA · 213,0 s |
| C4 | PASA · 413,7 s | PASA · 412,4 s |

## Los tres defectos de M04: resultado individual

### D-M04-01 · «Juzgar como Alba» obsoleto tras la sustitución — **CORREGIDO**

- **Evidencia principal:** A1-D/M (vista ya abierta + reapertura del enlace personal) y A2-D/M; también B1-D/M y B2-D/M tras reinicio.
- Tras sustituir a Alba por Diego en C1, la vista ya abierta de Alba se actualizó al recuperar foco: la consulta `my-rooms` excluyó C1 e incluyó C2, y el botón «Juzgar como Alba» desapareció **solo de C1**; C2, C3 y C4 lo conservaron. Al reabrir su enlace personal y esperar **dos ciclos** de `my-rooms`, C1 quedó con 0 botones y C2 con 1.
- Al intentar recuperar la sesión anterior de Alba en C1, la página quedó en la pantalla «No se pudo entrar a la sala» con el aviso «El servidor no respondió a tiempo. Verifica tu conexión.»; Alba no quedó como juez ni como miembro conectado y la mesa siguió Diego/Bruno/Cata/Dante/Eva (5 asientos únicos en PostgreSQL, un solo Diego). El servidor mantiene la revocación. Ver O-M05-03.
- **Matiz de entorno:** en Chromium headless `bringToFront()` no disparó el evento `focus`; se despachó el evento `focus` de ventana sobre la página ya abierta (sin recargar), y la aplicación respondió refrescando `my-rooms`. Queda verificado el manejador de foco, no un cambio de pestaña del sistema operativo.

### D-M04-02 · «Abrir sala» tras reinicio del lobby restaurado — **CORREGIDO**

- **Evidencia:** B1-D/M (botón **«Abrir sala» del monitor del panel**) y B2-D/M (botón **«Abrir sala {id}» de la tarjeta del cuadro**).
- Tras sustituir Alba→Diego en preparación, reiniciar de verdad la API (PID nuevos: B1-D `152840→145424`, B1-M `156432→149968`; B2-D `157380→147964`, B2-M `133340→139284`), recargar el panel y reconectar con las sesiones persistidas, el clic de apertura respondió **HTTP 200** y el organizador obtuvo **rol admin efectivo**, entrando a un lobby en **ronda 0** sin resultados, votos, vista previa ni puntajes previos.
- No se usó URL directa, historial ni reingreso manual: B1 pulsó el monitor y B2 la tarjeta del cuadro. El cruce se jugó desde cero con Diego/Bruno/Cata/Dante/Eva y quedó **1 resultado oficial y 5 votos**.
- En B2, una segunda identidad limpia que entró como «Host» sin `battle_admin` no obtuvo rol admin y el administrador titular siguió como único admin; un organizador real de otro torneo no vio monitor ni botones del torneo objetivo y no alteró la administración.
- **Observación no bloqueante:** tras el reinicio, el administrador restaurado aparece con el alias «Admin» (placeholder de `battlePersistence` al reconstruir `adminIds`), conservando su `userId` y rol admin. No afecta a la reapertura, al rol efectivo ni a la unicidad de la administración.

### D-M04-03 · Avance de fases fuera de orden — **CORREGIDO**

- **Evidencia:** C1-D/M, C2-D/M, C3-D/M y C4-D/M.
- **C1:** tras resolver solo los dos primeros cuartos, la semifinal mostró ambos MC (A–D) pero **sin sala, sin botón «Abrir sala»/«Juzgar como» y sin ganador**; tarjeta y monitor indicaron «Completa la fase anterior para abrir este cruce.» y «Próxima fase». PostgreSQL solo tenía las cuatro salas de cuartos. Los cuartos 3 y 4 siguieron operativos (el 3 abrió en lobby limpio). Tras recargar, el bloqueo persistió.
- **C2:** al cerrar el cuarto cuarto se habilitaron **ambas semifinales**. La primera se jugó con mesa de tres y voto libre, se anunció y, tras recargar, el ganador persistió y el avance a la final fue único. La final volvió a la mesa de titulares y A fue campeón único (7 salas, 1 resultado oficial por cruce).
- **C3:** con tercer puesto configurado, el torneo siguió en curso tras cerrar la final; el tercer puesto quedó habilitado con los perdedores de semifinales y se jugó y anunció. Tras recargar persistieron campeón y tercero, y el torneo quedó finalizado.
- **C4:** en doble eliminación la restricción de fases no bloqueó los cruces habilitados: se jugaron repesca R1–R4, final de ganadores, gran final y final de reinicio con «Abrir sala» disponible en tarjeta y monitor. Resultado: 15 salas, 1 resultado oficial por cruce, campeón único A.

## Regresiones globales

| ID | Comando | Resultado |
|---|---|---|
| G01 | `pnpm check` | Exit 0 en 57 s; **Vitest 30/30 archivos, 295/295 pruebas** (incluye `tournamentRoom.test.ts` y `battleRecovery.test.ts`, con las pruebas M04-01/M04-02/M04-03); lint y typecheck 3/3 tareas, builds 2/2; 0 en caché. |
| G02 | `node scripts/verify-tournament-jury-browser.cjs --scenario ui-public --run-id m05-ui-001` | Exit 0; **61/61 PASA** (incluida LIMPIEZA); 7 cruces C1–C4, S1, S2, F; campeón A; `softFailures`, `privacyViolations`, `overflowViolations` vacíos; 910 s. |
| G03 | `mission04-contingencias.cjs --profile M` para C07, C08 y C12 con run-id nuevos | PASA: C07 199,7 s (repetición limpia); C08 215,7 s (voto confirmado protegido); C12 51,3 s (tres órdenes y rechazo de sustitución tras reconexión). |
| G04 | `mission04-contingencias.cjs --profile M` para R01 y R03 con reinicio real | PASA: R01 191,9 s (PID `147404→150696`, 2/3 y ausente sobreviven, anuncio único 2–1); R03 205,5 s (PID `151308→156008`, 3/3 antes del anuncio, solo host con vista previa, salidas revocadas y regeneradas, anuncio único 3–0). |

### Intentos de G02 y adaptaciones de automatización

1. **Intento 1:** falló en preparación porque el escenario `ui-public` exige una API ya levantada en `3911` (se levantó una API propia persistente y se repitió).
2. **Intento 2:** falló en C1 porque `/emision.html` no declara icono y Chrome solicita `/favicon.ico`, que responde 404; el filtro de `mission03-ui-public.cjs` solo miraba `message.text()` (sin URL). Se ajustó el filtro para mirar también `message.location().url`. Es un 404 benigno y preexistente, ajeno a las correcciones de M04 (observación O-M05-01).
3. **Intento 3:** falló en C2 con la expectativa antigua «S1 queda A vs D con sala»; con la corrección, la semifinal se empareja pero la sala se crea al completar los cuartos. Se adaptó la aserción de `verify-tournament-jury-browser.cjs` a la nueva provisión por fase.
4. **Intento 4:** completo, 61/61 PASA.

Los tres intentos fallidos y los logs crudos quedan solo en `.turbo/`; la evidencia publicada corresponde al intento vigente.

## Defectos y observaciones

- **Defectos nuevos de producto:** ninguno (0 críticos, 0 altos, 0 medios).
- **O-M05-01 (P4, cosmética, preexistente):** Chrome pide `/favicon.ico` en `/emision.html` y recibe 404; no afecta a datos, flujos ni privacidad. Se ignoró en la consola de G02 mediante el filtro por URL ya descrito.
- **O-M05-02 (cosmética):** alias «Admin» del administrador restaurado tras reinicio; conserva identidad y rol.
- **O-M05-03 (UX, P4):** al intentar reconectar con la sesión revocada de Alba, la UI muestra «No se pudo entrar a la sala» con el aviso de tiempo agotado en lugar de un rechazo explícito. La entrada no se concreta: Alba no queda como juez ni miembro conectado y la mesa sigue intacta. No afecta a la revocación ni a las correcciones de M04.
- **Observación de método:** el foco de la vista abierta en A1 se provocó con un evento `focus` de ventana (sin recarga) porque `bringToFront` no lo disparó en headless.
- **Ensayos de desarrollo:** los ensayos previos a la ejecución final se conservaron solo en `.turbo`; no se presentan como filas. La evidencia publicada corresponde a los run-id `m05-d-*-001` y `m05-m-*-001`; A2 D/M se repitieron con extracción precisa del mensaje de rechazo.

## Limitaciones

- La emulación móvil es Chromium Playwright con `isMobile`/`hasTouch` y viewports definidos; no se usaron dispositivos físicos.
- Las duraciones dependen de esta máquina y de la carga del entorno; no son un criterio de aprobación.
- No se repitió R04 (espera real de más de 5 minutos) ni los escenarios `edges`/`recovery` de M03/M04: no forman parte de las 20 filas de M05.
- El alcance es el de las 20 filas de M05; no se tocaron OBS, producción ni `main`.

## Reproducción

```powershell
$env:DATABASE_URL='postgresql://…@127.0.0.1:55433/freestyle_test'   # conexión local descartable, no versionada
$env:FREESTYLE_WEB_URL='http://127.0.0.1:3910'
$env:FREESTYLE_API_URL='http://127.0.0.1:3911'
node scripts/mission05-regresiones.cjs --profile D --case A1 --run-id m05-d-a1-001
node scripts/mission05-regresiones.cjs --profile M --case A1 --run-id m05-m-a1-001
node scripts/mission04-contingencias.cjs --profile M --case C07 --run-id m05-g3-c07-m
node scripts/verify-tournament-jury-browser.cjs --scenario ui-public --run-id m05-ui-001
pnpm check
node scripts/mission05-report.cjs --check
```

G02 requiere la API propia ya levantada en `3911`; el resto de casos de perfil levantan y reinician su propia API en ese puerto.

## Cierre de rama

- Automatización: `ee5f4d4`, `adc4d77` y `92d12ac` (rama `codex/mision-05-regresiones`).
- Documentación y evidencia: commit de cierre de esta rama (ver `git log` y el SHA remoto informado al entregar).
- El push se hace únicamente a `origin/codex/mision-05-regresiones`.
