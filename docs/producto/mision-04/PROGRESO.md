# Misión 04 · Progreso

## Estado final

- Rama: `codex/mision-04-contingencias`, creada desde `origin/codex/mision-03-integracion` en `48a4d672dd61f1588fe21147cfb4466a76884e5c`.
- Producto verificado sin cambios: `48a4d672dd61f1588fe21147cfb4466a76884e5c`; `5a59201` es ancestro.
- PostgreSQL descartable: contenedor `freestyle-audit-postgres`, `127.0.0.1:55433`, base `freestyle_test`; 20 migraciones al día. No se limpió SQL de forma destructiva.
- Servicios propios: web 3910 y API 3911 detenidos al cierre; contenedor descartable permanece disponible para reproducir.
- Automatización nueva: `scripts/mission04-harness.cjs`, `scripts/mission04-contingencias.cjs`, `scripts/mission04-report.cjs`.
- Validación final: `node scripts/mission04-report.cjs --check` → 40 filas, 40 IDs/run-id únicos, 40 PASA, 0 problemas, 0 celdas vacías.

## Bloques ejecutados

1. **Preparación (completada):** entorno, rama, base descartable, servicios aislados y runner sólo con controles de interfaz, observación WebSocket/API y lecturas SQL acotadas.
2. **C01–C16 × D/M (32/32 PASA):** se depuraron progresivamente el reconocimiento de botones deshabilitados con clic de puntero real, la carga de diálogos nativos, la recuperación de pestañas y la selección de fase del monitor. Los 16 casos D y los 16 M tienen evidencia propia.
3. **R01–R04 en M (4/4 PASA):** reinicios reales de API con PID nuevo, reanudación y salidas revocadas/regeneradas; R04 esperó 330543 ms reales. R02 dejó documentado que el botón «Abrir sala» del panel devuelve 403 tras el reinicio y que la sesión de sala guardada en el perfil permite recuperar el lobby por URL directa.
4. **G01–G04 (4/4 filas PASA):**
   - G01 `ui-public`: exit 0, 61/61; el primer intento agotó 16 s esperando streaming en la réplica de C3 y el segundo completó sin cambios de producto.
   - G02 `edges`: exit 0, 15 PASA + E10 con etiqueta histórica «PENDIENTE DE DECISIÓN»; no se reescribió el resultado antiguo.
   - G03 `recovery`: exit 0, R1–R6 + limpieza (7/7), seis reinicios reales con PID nuevo.
   - G04 `pnpm check`: exit 0 con `TEMP/TMP/TMPDIR` en `.turbo/m04-vtmp`; lint y typecheck 3/3, Vitest 30/30 archivos y 292/292 pruebas, builds 2/2. Dos intentos previos con el Temp de usuario fallaron por EPERM de Vitest al crear `ssr` antes de ejecutar pruebas; se resolvió el entorno temporal, no se tocó producto.
5. **Depuración y cierre documental (completado):** 40 directorios de evidencia más `defectos/`, 287 capturas, manifiesto con hashes, matriz generada, informe, defectos y actualización del índice.

## Defectos y observaciones

- **D-M04-01 (P2, determinista):** botón obsoleto «Juzgar como Alba» en la tarjeta global tras sustituir; el servidor rechaza la entrada y no altera la plaza.
- **D-M04-02 (P2, determinista tras reinicio):** «Abrir sala» del panel devuelve HTTP 403 para lobby restaurado; la sesión propia de sala permite recuperarlo.
- **D-M04-03 (P2 condicional):** una semifinal iniciada antes de cerrar todos los cuartos finaliza, pero el cuadro no registra su ganador. Fue hallazgo de preparación; las corridas finales usaron el orden activo.
- **Incidentes de ejecución no establecidos como defectos:** timeout transitorio de G01 (corregido al reintentar), EPERM de G04 por el directorio temporal del entorno (resuelto redirigiendo TEMP al workspace) y un sondeo HTTP500 de proyección en C07-D durante la repetición, no reproducido en C07-M ni C15.
- **Privacidad:** 0 incidentes; `privacyViolations` y `screenPrivacyErrors` vacíos en todas las corridas. Los 403 de salidas revocadas son comportamiento esperado.

## Próximo comando

No queda ejecución pendiente. Para reproducir la validación de integridad:

```powershell
node scripts/mission04-report.cjs --check
```

La siguiente acción es de producto y está fuera de esta rama: corregir D-M04-02 y D-M04-01 con regresiones, evaluar D-M04-03, y después revisar/fusionar la rama según el proceso del equipo.
