# Misión 04 · Informe de validación

## Dictamen

**APTO EN EL ALCANCE VALIDADO.** Se ejecutaron las **40 filas obligatorias**: 32 casos de contingencia C01–C16 en perfiles D y M, 4 recuperaciones R01–R04 y 4 regresiones globales G01–G04. La matriz quedó **40/40 PASA**, con **exactamente 0 incidentes de privacidad** y **ningún defecto P0 ni P1**. Quedan tres defectos **P2** documentados con reproducción y propuesta; no se modificó producto. El alcance es Chromium real automatizado con emulación de móvil, no dispositivos físicos.

## Versión, rama y entorno

- Base de producto verificada: `48a4d672dd61f1588fe21147cfb4466a76884e5c` (`5a59201` es ancestro). Rama de trabajo y evidencia: `codex/mision-04-contingencias`.
- Node `v22.22.2`, pnpm `9.12.0`, Next `14.2.35`; web propia en `3910` y API propia en `3911`.
- PostgreSQL descartable en contenedor `freestyle-audit-postgres`, `127.0.0.1:55433`, base `freestyle_test`. Los datos de esta misión no son de producción.
- Se modificaron únicamente automatización (`scripts/mission04-*.cjs`), documentación y evidencia depurada. No hubo cambios de producto, migraciones ni despliegues.
- El guion final congelado tiene estos SHA-256: harness `1874e2058e22289667e9baa34cc3afd8c3b5ff6d4f2b0a4cafbc0f6a450a3011`; casos `e01f245830a5d6c539e2b93a5b2e832b80bb4bd13fdea5ec403597e04073400d`; consolidador `2c40e9cac94d70e5c63a5323be12d052b75facb0084469e3cb68e6ca47c6ec17`. El manifiesto está en [manifiesto.json](../evidencia/jurado-torneos/fase-4/manifiesto.json).

## Matriz y evidencia

La [MATRIZ.md](MATRIZ.md) contiene las 40 filas con SHA, `run-id`, perfil, roles, precondición, pasos, esperado, observado, duración, estado, vínculo de evidencia y defecto. La validación automática `node scripts/mission04-report.cjs --check` informa: **40 filas, 40 IDs únicos, 40 run-id únicos, 40 PASA, 0 problemas, 0 celdas vacías y todos los archivos enlazados existentes**.

- **32/32 casos C:** 16 casos D y 16 M; incluyen inicio, entradas, votos, salidas, sustitución, reemplazo, cancelación, reingreso, revocación, repetición, réplica y finalización del torneo.
- **4/4 recuperaciones R:** R01 y R03 reinician la API en votación con 2/3 y 3/3; R02 reinicia justo tras sustituir sin suplente; R04 mantiene a Alba desconectada **330543 ms reales** (umbral `DEFAULT_RECONNECT_WINDOW_MS=300000 ms`).
- **4/4 regresiones G:** ver detalle más abajo.
- Evidencia: 40 directorios de ejecución y un subdirectorio `defectos/`, **43 144 439 bytes aproximados**, **287 capturas PNG** de la corrida vigente y resúmenes JSON/JSONL saneados. No se copiaron logs crudos de API.
- Tiempo observado en las 36 corridas C/R: suma **3 824 994 ms** (63 min 45 s), por fila de 26.7 s a 6 min 0 s. G01–G04 suman además 1 104 351 ms (18 min 24 s) sin contar reintentos de ejecución.

## Sesiones y dispositivos

- Se abrieron **11 contextos/roles siempre**: organizador, host, Alba, Bruno, Cata, Dante, Eva, Diego en espera, espectador, proyección 1920×1080 y streaming 1280×720.
- **Máximo observado: 13 contextos simultáneos** (C11 D/M y C13 D/M: 12/13 al añadir la segunda vista del organizador o los contextos limpios de intruso y organizador ajeno). Distribución: 11 en 32 corridas, 12 en 2 y 13 en 2.
- **Dispositivos físicos: 0.** Todo fue Chromium de Playwright. El perfil D usó escritorio; el perfil M usó emulación móvil con `isMobile` y `hasTouch` (organizador 390×844, Alba 360×800, Diego 412×915, Bruno/Dante/espectador 390×844, Cata 1366×768, host/Eva escritorio). No se presenta como prueba en teléfono real.
- En las 20 corridas M/R se registraron **123 auditorías móviles** sobre organizador, Alba y Diego según el caso, con **43 ciclos de rotación ida y vuelta**. En las auditorías: `offX=0`, ningún control por debajo del umbral mínimo, foco y desplazamiento alcanzables; `tactilEmulado=true`. La accesibilidad de teclado/gestos se comprobó en el DOM emulado, no con hardware táctil.

## Reglas E10

La etiqueta histórica de G02 se conserva: su resultado E10 sigue siendo **PENDIENTE DE DECISIÓN** y no se convirtió en PASA. Ambas aserciones originales se contrastaron por separado con la política actual:

1. **Mesa incompleta o ausencia no habilita inicio ni mayoría:** C02-D y C02-M mostraron que con cuatro jueces de cinco el botón de inicio está deshabilitado, el clic real no cambia el estado y la mesa no se reduce ni se sustituye automáticamente. C06-D/M sostuvieron 2/3 sin ganador, vista previa, anuncio ni avance; C08-D/M anunciaron sólo con los votos válidos completos.
2. **Desconectar conserva plaza y evaluaciones; un voto confirmado cuenta y bloquea sustitución:** C08-D/M conservaron el voto confirmado de Alba al desconectarse, el panel indicó «Voto confirmado y conservado» y no ofreció sustituir esa plaza; el host pudo anunciar con el juez ausente. La segunda parte de C08 desconectó a la última votante tras 3/3 y antes del anuncio, sin duplicar resultado. C01/C03/C04/C06 y R01 rehabilitan la sesión original sin perder método, notas, voto ni plaza.
3. **Sustitución con auditoría:** con voto pendiente, C07/C09/C10/C14/C15/C16 y R01–R04 anulan el intento y exigen repetición desde el inicio; el suplente entra con planilla limpia, sólo a ese cruce. Los alias inválidos y duplicados, la concurrencia de dos vistas y las solicitudes obsoletas se rechazan sin pérdida ni duplicación (C11, C12, C13).

G02 (`edges`) devuelve exit 0 con **16 resultados: 15 PASA y 1 PENDIENTE DE DECISIÓN (E10 heredado)**. El bloqueo sin política antigua queda documentado en el log; la política nueva se acredita con C02 y C06–C08, no reemplazando el texto histórico. G01 y G03 devuelven exit 0 y E01–E09/E11–E15 pasan.

## Defectos documentados

El detalle de reproducción, impacto, hipótesis separada y propuesta está en [DEFECTOS.md](DEFECTOS.md).

| ID | Severidad | Resumen | Evidencia |
|---|---|---|---|
| D-M04-01 | P2 | La tarjeta global del torneo conserva «Juzgar como Alba» en el cruce sustituido; al pulsarlo el servidor rechaza la entrada y no ocupa la plaza. | C04-D/M, C13-D/M, R02 |
| D-M04-02 | P2 | Tras reiniciar la API, «Abrir sala» del panel del organizador responde HTTP 403 y «No se pudo abrir la sala» para un lobby restaurado. El organizador puede recuperar su sesión de sala guardada por URL directa e iniciar; el cruce se completó. | R02, captura `30-R02-organizador-no-puede-reabrir.png` |
| D-M04-03 | P2 condicional | Si se juega una semifinal ofrecida antes de cerrar todos los cuartos, la sala termina pero el cuadro descarta su ganador (`winnerId` vacío). Las corridas finales respetaron el orden activo y no lo reproducen. | `defectos/D-M04-03.json`, consulta SQL de sólo lectura sobre torneo `qohp6v7y` / sala `1fq42utf` |

No hay P0/P1 abiertos. Los tres P2 tienen alternativa funcional o condición de orden evitable; se recomienda corregirlos en una tarea posterior de producto, empezando por D-M04-02 y D-M04-01.

## Privacidad, salidas y espectador

- **0 incidentes de privacidad.** `privacyViolations=[]` y `screenPrivacyErrors=[]` en las 36 corridas C/R y en las salidas G. Se revisaron eventos y respuestas públicas contra notas, votos individuales, credenciales, incidencias y enlaces.
- C15-D/M observó DOM y respuestas `/api/screen`: con 2/5 no aparece identidad del voto, veredicto, notas ni ganador; tras la repetición un sondeo antiguo no mostró 2/5 y la nueva votación avanzó 0/5→5/5 sin ganador hasta el anuncio. Proyección y streaming fueron independientes; el público no recibió vista previa.
- C14 y C16 comprobaron que proyección, streaming y espectador no muestran registro de incidencias, motivo, reemplazo, controles de gestión ni datos privados. El historial fechado y la anulación quedaron sólo en panel privado y persistieron tras recarga.
- Los 403 observados en R01/R03 son revocación esperada de salidas en memoria; los errores HTTP 500 contabilizados en `outputErrors` durante R01/R02 corresponden al proxy mientras la API se detenía y no trasladaron datos. En C07-D hubo un sondeo de proyección HTTP 500 durante la repetición, no repetido en C07-M ni C15; se registra como incidente de ejecución, no como defecto confirmado ni fuga de privacidad.

## Recuperación real y persistencia

- **R01 (M):** API `144632 → 140828`; con 2/3 y Alba ausente, tras reiniciar se conservaron 2 votos, 0 resultados oficiales y la ausencia; Alba reconectó con su sesión persistida, votó y el host anunció una vez: 3 votos y 1 resultado oficial. PASA en 3 min 30 s.
- **R02 (M):** API `144852 → 147128`; sustitución confirmada antes de que Diego entrara. Sobrevivieron mesa Diego/Bruno/Cata/Dante/Eva, 4 jueces presentes, historial fechado y revocación de Alba. Diego entró después con el enlace nuevo y planilla limpia; 5 votos y 1 resultado. El botón del panel devolvió 403 (D-M04-02), pero la sesión propia de sala del organizador recuperó el lobby por URL directa y el cruce se inició desde cero. PASA en 1 min 16 s.
- **R03 (M):** API `93564 → 147380`; nuevo intento con Diego/Bruno/Cata y 3/3 antes de anunciar. Las salidas anteriores quedaron en 403 y se regeneraron desde la interfaz; al reanudar sólo el host vio la vista previa, los jueces y el público no, y tras el anuncio hubo 3 votos y 1 resultado. PASA en 3 min 42 s.
- **R04 (M):** API `132996` sin reinicio; Alba cerrada en preparación **330 543 ms** reales, superior a 300 000 ms. Volvió con su sesión original, FMS, layout Compacta, preparación y rotación conservadas; el cruce se jugó y A ganó. PASA en 6 min 0 s. No se esperaron 24 h reales: el contrato de ventana larga de 24 h se cubre con las pruebas automatizadas de `battleRecovery.test.ts` ejecutadas por G04, no con esta espera.
- G03 (`recovery`) reinició de verdad la API seis veces con PIDs sucesivos `139692→122816→145332→135488→105236→141604→97112` y pasó R1–R6 + limpieza (7/7 PASA); cubrió cuadro creado, notas parciales, anuncio pendiente en secreto y en vivo, preferencias antes de final y salida revocada/regenerada.

## Regresiones globales

| Fila | Comando | Resultado real |
|---|---|---|
| G01 | `verify-tournament-jury-browser.cjs --scenario ui-public --run-id m04-ui-001` | Exit 0; **61/61 PASA**; 7 cruces, torneo A campeón, P06/P07/P10/P11/P13/P14 y limpieza; `softFailures`, `privacyViolations`, `overflowViolations` vacíos. Segundo intento: el primero agotó 16 s esperando streaming en la votación de réplica C3 y no estableció defecto reproducible; 15 min 28 s. |
| G02 | `... --scenario edges --run-id m04-edges-001` | Exit 0; **16 resultados: 15 PASA + 1 PENDIENTE DE DECISIÓN (E10 histórico)**; E15 Vitest aislado 2/2; limpieza de 27 torneos y 69 salas propias; 57.1 s. |
| G03 | `... --scenario recovery --run-id m04-recovery-001` | Exit 0; **7/7 PASA** (R1–R6 + limpieza), seis reinicios con PID nuevo, enlaces de emisión revocados y regenerados desde consola; 1 min 13 s. |
| G04 | `pnpm check` | Exit 0; lint 3/3 tareas, typecheck 3/3, Vitest **30/30 archivos y 292/292 pruebas** (coincide con la referencia de 292), build servidor+web 2/2 y Next 9/9 páginas; 45.9 s. Se ejecutó con `TEMP/TMP/TMPDIR` redirigidos a un directorio del workspace: con el Temp de usuario, Vitest devolvía EPERM al crear `ssr` antes de ejecutar pruebas en dos intentos previos; no es defecto de producto. El log final queda en `m04-check-001/` y los intentos fallidos sólo en crudo local. |

## Limitaciones y cambios

- No se probaron dispositivos físicos, OBS, despliegues ni eventos reales. La salida transparente se verificó en Chromium y la consola pública 1vs1 se incluyó en G01.
- La ventana activa de 24 h no se esperó en tiempo real; R04 prueba el umbral real de 5 min y G04 ejecuta la suite de recuperación que cubre 24 h.
- Los tres defectos P2 quedan abiertos por instrucción de no corregir producto. El incidente transitorio de G01 y el error de entorno Temp de G04 no se presentan como defectos de producto.
- Archivos versionados nuevos: tres scripts `mission04-*.cjs`, este informe, `DEFECTOS.md`, `PROGRESO.md`, `MATRIZ.md` y la evidencia de `fase-4/`. Se actualiza el `INDEX.md` raíz. El commit y el push de la rama se registran en la respuesta de cierre; no se fusionó a `main`.

## Siguiente acción concreta

Abrir una tarea posterior de producto para corregir **D-M04-02** (persistir/restaurar el admin de sala restaurada) y **D-M04-01** (sincronizar la tarjeta con la mesa efectiva del cruce), añadir sus regresiones UI y, si se aprueba, bloquear o corregir **D-M04-03**; después revisar y fusionar `codex/mision-04-contingencias` según el proceso del equipo.
