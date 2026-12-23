# T01 · pnpm check

- **Producto:** `561e6471d6241777c102c6f3d372e10355700be2`
- **Rama:** `codex/qa-m06`
- **Comando:** `pnpm check` (lint + typecheck + test + build)
- **Resultado final:** PASA · exit `0` · 1 min 30 s
- **Pruebas servidor:** 295 passed de 295 · 30 archivos de 30.
- **Build web:** compilación correcta y 9/9 páginas estáticas.
- **Pruebas señaladas (M05 G01):** `tournamentRoom.test.ts` + `battleRecovery.test.ts` ejecutadas aparte: 55 pasaron (55 total).
- **Base:** PostgreSQL descartable propia en `127.0.0.1:55466/freestyle_qa06`.
- **Nota de entorno:** los dos primeros intentos fallaron antes de ejecutar pruebas por `EPERM` al crear el directorio temporal `ssr` de Vitest bajo `%TEMP%` del sistema. Se reejecutó el mismo `pnpm check` con `TEMP`/`TMP` apuntando a `.tmp` del worktree y terminó con exit 0 y los totales anteriores. No se modificó producto.
- **Evidencia cruda:** `.turbo/m06-evidence/T01-check.raw.log` (ignorada por Git).
