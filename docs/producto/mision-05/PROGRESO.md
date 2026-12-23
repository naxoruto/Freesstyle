# Misión 05 · Progreso

## Estado final

- Rama: `codex/mision-05-regresiones`, creada desde `origin/codex/integracion-m05` en `1b6be732b1367a55b9ea83e915b5e29a7def0f78`.
- Producto verificado sin cambios: `b794c826258943e8420c02a4f6935aa7bdfc1118`; `63b3ca1`, `418994c` y `1b6be73` son ancestros.
- Guion: `ee5f4d4baffbf7edbf76dfb5e4eafb38ead69f6f` (`scripts/mission05-regresiones.cjs`, con el harness y los casos C07/C08/C12/R01/R03 de M04), `adc4d7736c7b469c2809cb3c16b801e47a50cc2a` (adaptación de G2 y consolidación) y `92d12ac4073dacc59cae99ad64db125e915b1704` (extracción precisa del rechazo en A2 y comprobación de que Alba no quede conectada).
- PostgreSQL descartable: `freestyle-audit-postgres`, `127.0.0.1:55433`, base `freestyle_test` (contenedor preexistente; no se borró ni reinició datos).
- Servicios propios: web `3910` (build con `NEXT_PUBLIC_WS_URL=http://127.0.0.1:3911` y rewrite a `3911`) y API propia `3911` levantada/reiniciada por cada harness. Al cierre: web detenida y `3911` libre; puertos `4010`, `4011`, `55447` de la demo ajena intactos.
- Evidencia depurada: `docs/producto/evidencia/jurado-torneos/fase-5/` (20 directorios, 151 PNG, ~19,6 MB). Trazas crudas solo en `.turbo/`.
- Validación final: `node scripts/mission05-report.cjs --check` → **20 filas, 20 IDs únicos, 20 run-id únicos, 20 PASA, 0 problemas, 0 celdas vacías**.

## Bloques ejecutados

1. **Preparación (completado).** Lectura de `M05-CONTEXTO.md` y de la base independiente de `ENTORNO_LOCAL.md`; ancestros verificados; rama creada; PostgreSQL descartable confirmado; build web con la API en `3911`; smoke M04 C04-D `m05-smoke-c04-002` PASA (31,3 s) sin botón obsoleto ni hallazgos de privacidad. El intento previo `m05-smoke-c04-001` falló por arranque transitorio de la API/PostgreSQL; queda solo en `.turbo`.
2. **Automatización M05 (completado, `ee5f4d4`).** `scripts/mission05-regresiones.cjs` con A1, A2, B1, B2, C1, C2, C3 y C4 para D y M. Ensayos de desarrollo previos a la ejecución final (A1-D, B1-D, C2-D, C3-D, A1-M, etc.) solo en `.turbo`; no se presentan como filas. Ajustes de guion: foco/reapertura del enlace de Alba (A1), estado del organizador tras reinicio (B1), alias restaurado «Admin» del administrador titular (B1/B2) y texto en mayúsculas «GANADOR REGISTRADO» (C2/C3).
3. **Ejecución final D — 8/8 PASA (completado).** Runner propio en segundo plano (PID `150336`), logs en `.turbo/m05-runs/m05-d-*.log`:
   - A1-D `m05-d-a1-001` PASA (29,7 s; API `152604`)
   - A2-D `m05-d-a2-001` PASA (219,7 s; API `154240`; repetición con extracción precisa del rechazo)
   - B1-D `m05-d-b1-001` PASA (58,8 s; API `152840 → 145424`)
   - B2-D `m05-d-b2-001` PASA (60,8 s; API `157380 → 147964`)
   - C1-D `m05-d-c1-001` PASA (68,4 s; API `154080`)
   - C2-D `m05-d-c2-001` PASA (195,1 s; API `153104`)
   - C3-D `m05-d-c3-001` PASA (216,9 s; API `135920`)
   - C4-D `m05-d-c4-001` PASA (413,7 s; API `144156`)
4. **Ejecución final M — 8/8 PASA (completado).** Runner propio (PID `154936`), logs en `.turbo/m05-runs/m05-m-*.log`; organizador `390×844`, Alba `360×800`, Diego `412×915` con `isMobile` y táctil; 29 auditorías móviles y 10 rotaciones sin desbordes.
   - A1-M `m05-m-a1-001` PASA (29,2 s; API `137184`)
   - A2-M `m05-m-a2-001` PASA (226,1 s; API `162272`; repetición con extracción precisa del rechazo)
   - B1-M `m05-m-b1-001` PASA (55,6 s; API `156432 → 149968`)
   - B2-M `m05-m-b2-001` PASA (56,7 s; API `133340 → 139284`)
   - C1-M `m05-m-c1-001` PASA (64,7 s; API `154048`)
   - C2-M `m05-m-c2-001` PASA (192,1 s; API `156680`)
   - C3-M `m05-m-c3-001` PASA (213,0 s; API `128296`)
   - C4-M `m05-m-c4-001` PASA (412,4 s; API `149100`)
5. **Globales G01–G04 — 4/4 PASA (completado).**
   - **G01** `pnpm check` (`m05-g01-check-001`): exit 0 en 57 s; Vitest 30/30 archivos y **295/295 pruebas**; incluye las pruebas M04-01/M04-02/M04-03 de `tournamentRoom.test.ts` y `battleRecovery.test.ts`; lint/typecheck 3/3 y builds 2/2; 0 en caché. `TEMP/TMP/TMPDIR` en `.turbo/m05-tmp`.
   - **G02** `ui-public` (`m05-ui-001`): intentos 1–3 fallidos por automatización/entorno (API ausente en 3911, 404 benigno de `/favicon.ico` no ignorado por el filtro de consola, expectativa antigua «C2: S1 con sala»). Adaptaciones en `adc4d77`: filtro de favicon por URL en `mission03-ui-public.cjs` y expectativa C2 sin sala de semifinal hasta cerrar cuartos en `verify-tournament-jury-browser.cjs`. Intento 4: exit 0, **61/61 PASA** (incluida LIMPIEZA), 7 cruces, campeón A, 0 `softFailures`/`privacyViolations`/`overflowViolations`, 910 s.
   - **G03** móvil (`m05-g3-mobile-001`): C07 `m05-g3-c07-m` PASA (199,7 s; API `149144`), C08 `m05-g3-c08-m` PASA (215,7 s; API `148456`), C12 `m05-g3-c12-m` PASA (51,3 s; API `152524`); total 466,7 s.
   - **G04** reinicio real (`m05-g4-recovery-001`): R01 `m05-g4-r01-m` PASA (191,9 s; API `147404 → 150696`), R03 `m05-g4-r03-m` PASA (205,5 s; API `151308 → 156008`); total 397,4 s.
6. **Cierre documental (completado).** `scripts/mission05-report.cjs` copió la evidencia depurada (151 PNG, 0 secretos detectados), generó `MATRIZ.md` y validó las 20 filas; `manifiesto.json` con hashes SHA-256 de guiones; actualización de `INDEX.md` y `ESTADO-ACTUAL.md`; revisión del diff; commit y push de la rama de validación.

## Defectos y observaciones

- **Defectos nuevos de producto:** ninguno. Las tres correcciones de M04 (D-M04-01, D-M04-02, D-M04-03) quedaron verificadas: ver [INFORME.md](INFORME.md).
- **O-M05-01 (P4, cosmética, preexistente):** `/emision.html` no declara icono; Chrome pide `/favicon.ico` y recibe 404. No afecta datos ni flujos; el filtro de `mission03-ui-public.cjs` ahora comprueba la URL de origen además del texto.
- **O-M05-02 (cosmética):** el administrador restaurado tras reinicio aparece como «Admin» (placeholder de `battlePersistence`), conservando `userId` y rol admin.
- **Método:** en A1 el evento `focus` de la vista ya abierta se despachó sobre la página (sin recarga) porque `bringToFront()` no lo disparó en Chromium headless.
- **O-M05-03 (UX, P4):** al intentar reconectar con la sesión revocada de Alba, la página muestra «No se pudo entrar a la sala» con el aviso «El servidor no respondió a tiempo. Verifica tu conexión.» en lugar de un rechazo explícito; la entrada no se concreta, Alba no queda como juez ni miembro conectado y la mesa sigue Diego/Bruno/Cata/Dante/Eva. Se registra como observación, no como defecto de las correcciones M04.

## Próximo comando

No queda ejecución pendiente. Para reproducir la validación de integridad:

```powershell
node scripts/mission05-report.cjs --check
```

La siguiente acción es de producto y está fuera de esta rama: revisar y fusionar `codex/mision-05-regresiones` según el proceso del equipo.
