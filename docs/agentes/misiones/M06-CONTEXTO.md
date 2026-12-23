# M06 · Regresión de la candidata

Aplica COMUN-RC.md. Base ca2a149 (M05, 20/20 históricos). Comprueba que origin/codex/mision-05-regresiones y origin/codex/arena-v2-app contienen ca2a149 y d8abd2d respectivamente. En el worktree nuevo ejecuta git merge --no-ff d8abd2d -m "QA: candidata M05 con Arena V2". Si hay conflicto, informa rutas sin resolverlo ni publicar la candidata. Si ya contiene ambos commits no repitas el merge. Registra el SHA resultante. Puertos sugeridos 4606/4706 y BD 55466.

## Bloques obligatorios · 39 filas

- T01 ejecuta pnpm check. T02 ejecuta pnpm build. Guarda códigos de salida y totales.
- U01–U08 por perfil D (1440×900) y M (390×844 táctil emulado). Playwright con contextos independientes y acciones visibles, sin inyectar datos ni navegar directamente a rutas internas. U01 portada y navegación de regreso. U02 crear sala 1vs1. U03 unirse desde otra sesión con código y recuperar un error de código inválido. U04 configurar dos rondas con formatos y entradas distintos y comprobar persistencia. U05 votar con métodos mixtos, provocar réplica y anunciar manualmente sin filtración previa. U06 crear torneo desde plantilla con excepción de fase y comprobar resumen. U07 abrir panel y pantalla pública, contrastar estado sin datos privados. U08 verificar foco, nombres accesibles, zoom, controles táctiles y ausencia de desbordes a 320 y 390 px. Adjunta capturas de portada y defectos.
- Repite las 20 filas de M05 en la candidata. Lee solo «Recorrido y perfiles» y «Matriz» de M05-CONTEXTO.md. Consulta argumentos y rutas de salida de scripts/mission05-regresiones.cjs, mission05-g-evidence.cjs y mission05-report.cjs. Adapta copias para puertos y salidas nuevas. No reutilices evidencias históricas ni aceptes un chequeo del informe anterior como ejecución.
- F01 Android Chrome y F02 iPhone Safari físicos. Repite U01–U03 y un voto con cambio de orientación y retorno desde segundo plano. Registra modelo, sistema y navegador. Sin equipo real marca BLOQUEADO y deja pasos manuales.

Separa defectos funcionales de recomendaciones visuales. Indica si la candidata sirve para beta privada y qué debe repetirse tras cambios de diseño.
