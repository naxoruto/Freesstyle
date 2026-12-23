# Índice del proyecto — Freestyle Arena

[Arena inmersiva V2](docs/producto/propuestas/arena-v2.html) · Portada interactiva autónoma para escritorio y móvil con formularios simulados.

[Comparador interactivo de tres portadas](docs/producto/propuestas/portadas-arena.html) · Propuesta visual con datos simulados.

[Misión 05 · Validación de correcciones de M04](docs/agentes/misiones/M05-CONTEXTO.md) · [Prompt para el agente](docs/agentes/misiones/M05-PROMPT.md)

[Auditoría visual de UX, estilo, navegación y móvil](docs/producto/AUDITORIA-VISUAL-2026-12-22.md) · Revisión aislada del producto.

[Contexto para agentes](docs/agentes/CONTEXTO.md) · [Estado actual](docs/agentes/ESTADO-ACTUAL.md) · [Prompt M04](docs/agentes/misiones/M04-PROMPT.md) · [Plantilla reutilizable](docs/agentes/misiones/PLANTILLA.md)

[Misión 04 · Validación multisesión de contingencias del jurado](docs/producto/MISION-04-CONTINGENCIAS-JURADO.md). Ejecutada en `codex/mision-04-contingencias` sobre producto `48a4d67`: [informe](docs/producto/mision-04/INFORME.md), [matriz](docs/producto/mision-04/MATRIZ.md), [defectos](docs/producto/mision-04/DEFECTOS.md), [progreso](docs/producto/mision-04/PROGRESO.md) y [evidencia depurada](docs/producto/evidencia/jurado-torneos/fase-4/README.md). Dictamen: **APTO EN EL ALCANCE VALIDADO**; 40/40 filas PASA y tres defectos P2 documentados, sin P0/P1.

[Misión 05 · Verificación de las correcciones de M04](docs/agentes/misiones/M05-CONTEXTO.md). Ejecutada en `codex/mision-05-regresiones` sobre producto `b794c82`: [informe](docs/producto/mision-05/INFORME.md), [matriz](docs/producto/mision-05/MATRIZ.md), [progreso](docs/producto/mision-05/PROGRESO.md) y [evidencia depurada](docs/producto/evidencia/jurado-torneos/fase-5/README.md). Dictamen: **APTO EN EL ALCANCE VALIDADO**; 20/20 filas PASA, cero defectos nuevos y las tres correcciones de M04 verificadas en escritorio y móvil emulado.

[Maqueta interactiva · Contingencias del jurado](docs/producto/propuestas/contingencia-jurado.html) · E10 implementado en la [mesa del organizador](apps/web/src/components/JuryMonitor.tsx).

Encargo para la IA ejecutora · [Misión 03 · Consolidación y validación del MVP desde la interfaz](docs/producto/MISION-03-CONSOLIDACION-MVP.md). Ejecutada en `codex/mision-03-integracion`: [informe](docs/producto/mision-03/INFORME.md), [matriz](docs/producto/mision-03/MATRIZ.md), [progreso](docs/producto/mision-03/PROGRESO.md) y evidencia en `docs/producto/evidencia/jurado-torneos/fase-3/`. Dictamen: APTO EN EL ALCANCE VALIDADO; 83/84 filas PASA y E10 pendiente de decisión de producto.

Este es el punto de entrada para personas y asistentes de IA. Leerlo antes de elegir tareas o tomar un plan antiguo como vigente.

## Orden de lectura

1. [README](README.md): qué contiene el proyecto y comandos principales.
2. [Cambios y prioridades](docs/producto/CAMBIOS.md): registro central de lo realizado, lo pendiente y lo propuesto.
3. [Brainstorming de estructura y perfil](docs/producto/brainstorming/00-estructura-y-perfil.md): conversación de producto actual; todavía no es una especificación aprobada.
4. [Entorno local](docs/ENTORNO_LOCAL.md): configuración, migraciones y pruebas.
5. [Recuperación de batallas](docs/RECUPERACION_BATALLAS.md): contrato técnico, verificaciones y límites.
6. [Plan de validación del jurado en torneos](docs/producto/PLAN-VALIDACION-JURADO-TORNEOS.md) para ejecutar la simulación, comprobar casos extremos y evaluar mejoras propuestas.
7. [Informe de validación del jurado en torneos](docs/producto/INFORME-JURADO-TORNEOS.md): antecedente de la ejecución `main-after-fix-02` (recorrido principal verde tras corregir réplicas); los casos extremos, reinicios reales y `pnpm check` se completaron en la Fase 2.
8. [Informe Fase 2 del jurado en torneos](docs/producto/INFORME-JURADO-TORNEOS-FASE-2.md): consolidación del panel, M01–M12, E01–E15, R1–R4 y verificaciones globales; [matriz de validación](docs/producto/MATRIZ-VALIDACION-JURADO.md), [decisiones pendientes](docs/producto/DECISIONES-PENDIENTES-JURADO.md) y [progreso](docs/producto/PROGRESO-VALIDACION-JURADO.md).

## Estado y prioridad actual

La Misión 03 (22/12/2026) integró `codex/pantalla-publica` en `codex/mision-03-integracion` y validó el recorrido completo desde la interfaz (`ui-public`), la pantalla pública, la regresión M01–M12, E01–E15, los reinicios R1–R6 y los controles globales. Se corrigió D-02 (P1, arranque de rondas por entradas con apertura fija) con regresión. E10 continúa pendiente de decisión de producto.

La Misión 04 (22–23/12/2026) validó sobre `48a4d67` las 40 filas obligatorias en `codex/mision-04-contingencias`: 32 casos C en perfiles escritorio/móvil emulado, R01–R04 con reinicio real o espera de 5 min, y G01–G04. La política aprobada de sustitución con repetición y auditoría privada quedó verificada; se documentaron tres defectos P2 sin corregir producto. El historial de G02 conserva la etiqueta heredada de E10 y el informe distingue ambas aserciones. Evidencia nueva en `docs/producto/evidencia/jurado-torneos/fase-4/`.

La Misión 05 (22–23/12/2026) verificó sobre `b794c82` las correcciones de M04 en `codex/mision-05-regresiones`: 20/20 filas PASA (A1, A2, B1, B2, C1–C4 en escritorio y móvil emulado, más G01–G04). D-M04-01 (botón obsoleto), D-M04-02 (reabrir sala tras reinicio) y D-M04-03 (avance por fases) quedaron corregidos; sin defectos nuevos. Evidencia nueva en `docs/producto/evidencia/jurado-torneos/fase-5/`.

Las batallas activas se reconstruyen pausadas al arrancar y requieren reanudación explícita del organizador. El núcleo de torneos también se recupera al arrancar; T10/T10b cubren inscripción guiada y por enlace. T11 (sorteo revisable con auditoría), T12 (cuadro con actualización periódica) y T13 (sustitución web por suplente) están implementados y verificados en el recorrido principal. La Fase 2 (22/12/2026) consolidó el panel del organizador y validó M01–M12, E01–E15 y R1–R4 con API/PostgreSQL reales: dictamen APTO PARA LANZAMIENTO, con E10 (política de ausencia de juez) pendiente de decisión de producto.

La prioridad confirmada era completar el recorrido del torneo para organizadores, con fecha objetivo del 21 de diciembre de 2026. T11–T13 están implementados y verificados en el recorrido principal. Cerrar antes las decisiones abiertas que afecten comportamientos nuevos; no iniciar automáticamente otros frentes técnicos ni implementar propuestas como si estuvieran aprobadas.

## Mapa del código

| Área | Dónde empezar |
|---|---|
| Web y rutas | [apps/web/src/app](apps/web/src/app/) |
| Componentes de sala y votación | [apps/web/src/components](apps/web/src/components/) |
| HTTP, sockets y arranque | [apps/server/src/index.ts](apps/server/src/index.ts) |
| Batallas y torneos | [apps/server/src/rooms](apps/server/src/rooms/) |
| Reglas de puntuación | [apps/server/src/scoring](apps/server/src/scoring/) |
| Contratos y permisos compartidos | [packages/shared/src](packages/shared/src/) |
| Base de datos y migraciones | [apps/server/prisma](apps/server/prisma/) |
| Catálogo, inventario e importadores | [apps/server/src/importers](apps/server/src/importers/) |
| Juego diario | [apps/server/src/games](apps/server/src/games/) |
| Comprobadores manuales reproducibles | [scripts](scripts/) |
| Arranque local con doble clic (Windows) | [Iniciar Freestyle.cmd](Iniciar%20Freestyle.cmd), [guía local](docs/ENTORNO_LOCAL.md) |

Las pruebas están junto al código, en archivos `*.test.ts`. Las pruebas de integración necesitan PostgreSQL descartable; consultar la guía de entorno antes de ejecutarlas.

## Documentación por tema

| Tema | Referencia |
|---|---|
| Producto y cambios | [Registro central](docs/producto/CAMBIOS.md) |
| Ideas previas de experiencia y perfiles | [Brainstorming previo](docs/producto/brainstorming/README.md) |
| Diseño de juegos diarios | [Plan de juegos](docs/producto/GAMES_PLAN.md) — backlog especializado, no prioridad actual |
| Configuración guiada de rondas | [Propuesta visual](docs/producto/propuestas/configurar-rondas.html) — maqueta parcial; decisiones y trabajo pendiente consolidados en el plan §10.1, revisión integrada pendiente |
| Planillas durante la batalla | [Compacta, táctil y profesional](docs/producto/propuestas/planillas-juez.html) — comparación interactiva FMS |
| Recorrido completo del jurado | [Maqueta interactiva](docs/producto/propuestas/recorrido-jurado.html) — preparación, métodos, planilla, voto, réplica y anuncio simulados |
| Plantillas y formatos FMS | [Investigación de formatos FMS](docs/producto/referencias/formatos-fms.md) — antiguo/moderno y formatos personales; composiciones base confirmadas, integración pendiente |
| Política de fuentes del catálogo | [Fuentes](docs/datos/DATA_SOURCES.md) |
| Plan de trabajo consolidado | [Plan de trabajo](docs/PLAN_DE_TRABAJO.md) — producto + técnica, jerarquizado con dependencias |
| Sistema de diseño UI | [Guía de componentes UI](docs/producto/GUIA_COMPONENTES_UI.md) — inventario, catálogo compartido y regla de reutilización |
| Organización y limpieza | [Criterios de organización](docs/ORGANIZACION.md) |
| Planes y fotografías históricas | [Archivo](docs/archivo/) — consultar como antecedentes |

## Al actualizar el proyecto

- Actualizar el registro central cuando cambie el estado de una iniciativa.
- Mantener las decisiones de producto en su documento de brainstorming y pasar a especificación después de acordarlas.
- Los documentos de archivo conservan afirmaciones y cifras antiguas. Contrastar con el código y el contrato vigente.
- Las dependencias, cachés y respaldos locales no forman parte del mapa de código. No borrar secretos ni migraciones como si fueran residuos.
