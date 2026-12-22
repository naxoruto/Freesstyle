# Evidencia depurada · jurado de torneos · Fase 2

Ejecuciones del 22/12/2026 sobre PostgreSQL descartable (`127.0.0.1:55433/freestyle_test`), API aislada en 3911 y web en 3910. Sin tokens, cookies, passes, sesiones ni notas privadas de otras personas.

- `main-f2-probe06/`: escenario `main` completo con panel (M01–M12), torneo C1–C4/S1/S2/F y MAIN-FINAL; capturas en `screenshots/` (incluye panel por tamaño y finalizado).
- `edges-f2-final01/`: escenario `edges` E01–E15 (E10 queda PENDIENTE DE DECISIÓN de producto; el resto PASA); `e15-vitest.txt` contiene la salida del vitest aislado.
- `recovery-probe06/`: escenario `recovery` R1–R4 con reinicios reales del proceso de API; `reinicios.json` lista PID anterior/nuevo y motivo (extraído de `events.jsonl`).
- `verificaciones/`: logs de `pnpm lint`, `pnpm typecheck`, `pnpm --filter @freestyle/server test`, `pnpm build` y `pnpm check`.

Los resúmenes (`summary.json`), resultados (`results.jsonl`), eventos depurados (`events.jsonl`) y checklist se copiaron desde `.turbo/jury-tournament/<run-id>/` (ignorado por Git). Los logs completos del servidor y los archivos temporales sin depurar no se versionan.
