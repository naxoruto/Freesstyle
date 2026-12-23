# Evidencia depurada · Misión 04 · Fase 4

Producto verificado: `48a4d672dd61f1588fe21147cfb4466a76884e5c`, rama `codex/mision-04-contingencias`.

Esta carpeta contiene **40 directorios de ejecución** (32 casos C en perfiles D/M, 4 recuperaciones R y 4 regresiones G) y el subdirectorio `defectos/` con la reproducción persistida D-M04-03. Cada ejecución incluye `summary.json` saneado; 36 casos C/R incluyen también `events.jsonl`, `results.jsonl` y hasta 287 capturas PNG de la corrida vigente. G01–G03 incluyen su verificación original (`*-verificacion.json` y `*-resultados.jsonl`); G04 incluye el log saneado de `pnpm check`.

La matriz completa con estado, duración y vínculo de cada fila está en [MATRIZ.md](../../../../mision-04/MATRIZ.md). La validación automática de la matriz se hizo con `node scripts/mission04-report.cjs --check`: 40 IDs únicos, 40 run-id únicos, 40 filas PASA, 0 problemas, 0 celdas vacías y todos los archivos de evidencia presentes.

## Depuración y privacidad

- Los `summary.json` de M no versionan `mobileAudits` internos; los conteos agregados se registran en [manifiesto.json](manifiesto.json) y en el informe.
- No se copiaron logs crudos de API, `DATABASE_URL`, tokens, `pass`, `judgePass`, cookies ni sesiones. Las capturas usan la máscara del runner para entradas privadas, notas y credenciales; los eventos y resultados se sanean antes de escribirse.
- Se escanearon los archivos de texto copiados contra credenciales, cadenas de conexión y tokens. `privacyViolations` y `screenPrivacyErrors` quedaron vacíos en las 36 corridas C/R y en las regresiones globales.
- Las capturas de C/R provienen únicamente de eventos `captura` de la corrida vigente; no se arrastraron capturas `fallo-*` de intentos de depuración. El defecto D-M04-03 se preserva como consulta SQL acotada y resultado JSON, no como volcado de base.

## Reproducción

Con web propia en `3910`, API en `3911` y PostgreSQL descartable en `55433`:

```powershell
$env:DATABASE_URL='<conexión a PostgreSQL descartable local, no versionada>'
$env:FREESTYLE_WEB_URL='http://127.0.0.1:3910'
$env:FREESTYLE_API_URL='http://127.0.0.1:3911'
node scripts/mission04-contingencias.cjs --profile D --case C01 --run-id m04-d-c01-001
node scripts/mission04-contingencias.cjs --profile M --case C01 --run-id m04-m-c01-001
node scripts/mission04-contingencias.cjs --profile M --case R01 --run-id m04-r01-001
```

Las regresiones globales usaron los comandos exactos de la ficha M04: `verify-tournament-jury-browser.cjs --scenario ui-public --run-id m04-ui-001`, `--scenario edges --run-id m04-edges-001`, `--scenario recovery --run-id m04-recovery-001` y `pnpm check`. Para G04 se redirigió `TEMP`/`TMP`/`TMPDIR` a un directorio temporal dentro del workspace porque Vitest recibía `EPERM` al crear su directorio `ssr` bajo `AppData\Local\Temp`; el comando y la suite no se modificaron.

Los hashes SHA-256 del guion congelado que produjo la evidencia final están en [manifiesto.json](manifiesto.json). Los hashes son los de la versión final de los scripts; los resúmenes registran además el SHA de producto `48a4d67`.
