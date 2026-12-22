# Decisiones pendientes · jurado de torneos (Fase 2)

## D1 · Ausencia definitiva de un juez (E10) — PENDIENTE DE DECISIÓN

**Comportamiento verificado (22/12/2026, `edges-f2-final01`):**

- Antes de iniciar: si una plaza de la mesa no está conectada (Cata desconectada), el servidor rechaza el inicio con «Faltan jueces de la mesa del torneo»; el torneo queda en lobby con la mesa completa (3 plazas) y 2 listos. No se reduce la mesa ni se sustituye automáticamente.
- Durante una batalla activa: con 2 de 3 votos confirmados y la tercera jueza ausente, la sala permanece en `voting` con progreso 2/3, sin resultado ni vista previa; un intento de avance no progresa; PostgreSQL conserva 2 votos y 0 resultados. No se inventa el voto ni se reduce la mayoría.

**Por qué es decisión de producto:** el plan de validación prohíbe inventar una política de sustitución y pide documentar el bloqueo. No existe hoy regla aprobada para ausencia definitiva de un juez.

**Opciones a decidir:**

1. **Esperar al juez** (estado actual): la sala queda bloqueada hasta que vuelva; simple y conserva integridad, pero puede bloquear el torneo indefinidamente.
2. **Invalidar/anular la ronda** y repetirla con la mesa completa: requiere autorización explícita (organizador/host), conservar auditoría y no reutilizar votos ya emitidos como si fueran válidos.
3. **Sustituir al juez** (suplente/otro juez de la mesa): requiere definir quién autoriza, si el sustituto ve las notas parciales (no se deben transferir notas privadas a otra persona), si se descartan las notas/votos del ausente y cómo se registra la auditoría.
4. **Declarar la mesa incompleta y no iniciar/cerrar el cruce** con regla explícita de campeonato (por ejemplo, reprogramación): decisión de negocio, no técnica.

**Recomendación:** definir primero si la ausencia definitiva invalida la ronda o permite sustituir; en ambos casos exigir confirmación del organizador, motivo, sello temporal y conservar en auditoría la identidad del ausente y del sustituto, sin transferir votos privados. Hasta entonces, mantener el bloqueo actual (no inventar votos ni reducir la mayoría).

## D2 · Controles visuales avanzados de torneo (G-01) — PENDIENTE DE DECISIÓN DE PRODUCTO

La pantalla de torneo no ofrece controles visuales para modo individual/mayoría, voto secreto/vivo, anuncio manual automático ni réplica. El recorrido principal los fijó por API antes de iniciar (documentado CONFIG-04/05) y quedó validado el comportamiento resultante. Decidir si se exponen en la UI (y con qué permisos) o se mantienen como configuración de organizador. Propuesta P2; no bloquea.

## D3 · Rótulo explícito de campeón en eliminación directa (FINAL-VISIBILIDAD) — PENDIENTE DE DECISIÓN DE PRODUCTO

El cuadro clásico muestra «Ganador registrado» por cruce y «No hay enfrentamientos pendientes», pero no un rótulo «Campeón»; el panel sí muestra «Victoria de A»/«Ganador · A» y la API `winnerId=A`. Decidir si se añade el rótulo en el cuadro (cambio visual mínimo, P2); no bloquea.

## Observación OBS-01 (P3, no bloqueante)

Si el organizador mantiene otra pestaña conectada como admin a la misma sala individual, un segundo ingreso admin desde otra pestaña recibe «El acceso inicial de admin ya fue utilizado». El flujo normal (organizador en el panel abre la sala) funciona y está verificado en M08; no se modificó el modelo de identidad admin de sala.

## Propuestas M1–M5 (sin cambio de estado)

Las propuestas de panel/historial/estadísticas/exportación/pantalla pública siguen sin aprobar; M1 (panel del organizador) ya está implementada en esta rama y verificada; M2–M5 no se implementan sin decisión de producto.
