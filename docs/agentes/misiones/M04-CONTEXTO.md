# M04 · Entrada única

Valida E10 en la aplicación real. Producto base 5a59201. Trabaja en codex/mision-04-contingencias desde origin/codex/mision-03-integracion actualizado. Autoriza automatización, evidencia e informes. Documenta defectos funcionales para corrección posterior.

1. Comprueba git status -sb. Si ya existe docs/producto/mision-04/PROGRESO.md, lee su último bloque y busca la fila pendiente en MATRIZ.md. No reinicialices entregables.
2. Abre el [mandato y matriz canónica](../../producto/MISION-04-CONTINGENCIAS-JURADO.md). Primera ejecución: lee las secciones 1–3 y 5, crea la matriz con los IDs de la sección 4. Consulta las filas del bloque que ejecutas. Al reanudar recupera solo las condiciones pertinentes, los casos pendientes y el cierre.
3. Aplica las [reglas E10](../DECISIONES.md). La guía de base descartable es obligatoria antes de escribir. Los informes anteriores son históricos.

Puntos de entrada si hacen falta:

- scripts/mission03-ui-public.cjs · runUiPublic, openPublicOutputs, waitScreen.
- scripts/verify-tournament-jury-browser.cjs · parseArgs, edgeE10, restartRecoveryApi, runRecoveryScenario. Verifica si existe ya el runner M04 antes de crearlo.
- [Mapa de implementación](../MAPA-ARCHIVOS.md) solo si necesitas localizar un flujo o investigar un fallo.

Control de cierre: 16 casos × 2 perfiles + 4 recuperaciones + 4 regresiones = 40 filas. Evidencia nueva, 11 contextos simultáneos como mínimo. Distingue emulación de móvil físico. El E10 histórico no acredita la política actual.
