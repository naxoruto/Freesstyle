# Orientación para agentes

## Lectura progresiva

- Misión identificada. Empieza por su ficha en `docs/agentes/misiones/`, por ejemplo [M04](docs/agentes/misiones/M04-CONTEXTO.md). Sigue el mandato por bloques. Si hay progreso, comprueba rama y SHA, lee el último bloque y recupera solo filas pendientes o afectadas por cambios.
- Tarea abierta. Lee [contexto](docs/agentes/CONTEXTO.md) y [estado](docs/agentes/ESTADO-ACTUAL.md). Para una consulta concreta ve directamente al archivo pertinente.
- Usa el [mapa](docs/agentes/MAPA-ARCHIVOS.md) si desconoces una ruta. Busca símbolos con rg y limita resultados y logs. Evita inventarios globales, lecturas repetidas y archivos completos por defecto. Amplía el alcance ante dependencias, contradicciones o fallos concretos.
- [Índice](INDEX.md), [historial](docs/producto/CAMBIOS.md) e informes previos son referencias opcionales. Si un resumen está desactualizado, contrasta los cambios de las rutas afectadas con Git y la implementación actual.
- Para nuevas misiones usa la [plantilla](docs/agentes/misiones/PLANTILLA.md). Al cerrar actualiza solo las fichas afectadas y el estado si cambió. Mantén un solo registro de progreso por misión.

## Reglas del proyecto

- La prioridad actual es el brainstorming de producto y la organización, no iniciar automáticamente el siguiente bloque técnico histórico.
- Separar decisiones confirmadas, propuestas y trabajo implementado. Las propuestas abiertas no autorizan cambios de comportamiento.
- Los planes de `docs/archivo/` son antecedentes y pueden contener estados desactualizados.
- Consultar `docs/ENTORNO_LOCAL.md` antes de ejecutar pruebas con base de datos. Utilizar una base descartable para pruebas que creen o eliminen registros.
- Preservar los cambios existentes del usuario. No exponer `.env`, respaldos o credenciales en respuestas o documentación.
- Mantener actualizado el índice si se mueven documentos o puntos de entrada.
- Al terminar cada tarea, revisar los cambios para confirmar que no se exponen secretos, commitear con un mensaje descriptivo y hacer `git push` cuando haya remoto configurado.
