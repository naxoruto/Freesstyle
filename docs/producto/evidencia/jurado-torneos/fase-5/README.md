# Evidencia depurada · Misión 05 · Fase 5

Producto verificado: `b794c826258943e8420c02a4f6935aa7bdfc1118` (incluye las correcciones de M04 y la documentación `1b6be73`), rama `codex/mision-05-regresiones`.

Esta carpeta contiene **20 directorios de ejecución**: 8 casos por perfil D y M (A1, A2, B1, B2, C1, C2, C3, C4) y 4 regresiones globales (G01 `pnpm check`, G02 `ui-public`, G03 C07/C08/C12 en móvil, G04 R01/R03 con reinicio real). Cada directorio incluye `summary.json` saneado; los 16 casos de perfil incluyen también `events.jsonl`, `results.jsonl` y capturas PNG de la corrida vigente. G01–G04 incluyen su verificación depurada y los subcasos de G03/G04 con sus propios resúmenes, eventos, resultados y capturas.

La matriz completa con estado, duración y vínculo de cada fila está en [MATRIZ.md](../../../../mision-05/MATRIZ.md). El dictamen y las limitaciones están en [INFORME.md](../../../../mision-05/INFORME.md). La validación automática se hizo con `node scripts/mission05-report.cjs --check`: 20 IDs únicos, 20 run-id únicos, 20 filas PASA, 0 problemas y 0 celdas vacías.

## Depuración y privacidad

- Los `summary.json` publicados no versionan `mobileAudits` internos; el detalle de emulación (`dispositivos`, `contextosExtra`, etc.) se conserva y los agregados están en [manifiesto.json](manifiesto.json).
- No se copiaron logs crudos de API, `DATABASE_URL`, tokens, `pass`, `judgePass`, cookies ni sesiones. Las capturas usan la máscara del runner para entradas privadas y notas; los eventos y resultados se sanean antes de escribirse.
- Se escanearon los archivos de texto copiados contra credenciales, cadenas de conexión y tokens: 0 hallazgos. `privacyViolations` y `screenPrivacyErrors` quedaron vacíos en las 16 corridas de perfil y en las regresiones globales.
- Las capturas de los casos de perfil provienen únicamente de eventos `captura` de la corrida vigente; no se copiaron capturas `fallo-*`. Los intentos de depuración (incluidos los intentos previos de G02) permanecen solo en `.turbo/`.

## Reproducción

Con web propia en `3910`, API en `3911` y PostgreSQL descartable en `127.0.0.1:55433/freestyle_test`:

```powershell
$env:DATABASE_URL='<conexión a PostgreSQL descartable local, no versionada>'
$env:FREESTYLE_WEB_URL='http://127.0.0.1:3910'
$env:FREESTYLE_API_URL='http://127.0.0.1:3911'
node scripts/mission05-regresiones.cjs --profile D --case A1 --run-id m05-d-a1-001
node scripts/mission05-regresiones.cjs --profile M --case C4 --run-id m05-m-c4-001
node scripts/mission04-contingencias.cjs --profile M --case C07 --run-id m05-g3-c07-m
node scripts/mission04-contingencias.cjs --profile M --case R01 --run-id m05-g4-r01-m
node scripts/verify-tournament-jury-browser.cjs --scenario ui-public --run-id m05-ui-001
pnpm check
```

G02 `ui-public` requiere una API propia ya levantada en `3911` (el escenario no la inicia). Los intentos 1–3 de G02 fallaron por: API no levantada, 404 benigno de `/favicon.ico` en `/emision.html` (el filtro de consola de `mission03-ui-public.cjs` ahora comprueba también la URL de origen) y la expectativa antigua «C2: S1 con sala», adaptada a la provisión de salas por fase. El intento 4 completó 61/61 en 910 s.

Los hashes SHA-256 de los guiones finales están en [manifiesto.json](manifiesto.json). Los resúmenes registran además el SHA de producto `b794c82` y el SHA del guion de ejecución `ee5f4d4`.
