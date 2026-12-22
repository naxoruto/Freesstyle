# Checklist de ejecución main-after-fix-02

Escenario: main. Inicio: 2026-12-22T15:31:10.855Z.
Estados: PASA / FALLA / BLOQUEADO / PENDIENTE DE DECISIÓN / OBSERVACIÓN.

- [x] CONFIG-01 — PASA: Copa de 8 creada desde la interfaz con lista A..H, orden manual, 3 rondas por entradas; torneo 1orjt96y
- [x] CONFIG-02 — PASA: Mesa de jueces configurada desde la interfaz: J1–J5 titulares; Semifinal solo Alba, Cata y Eva con voto libre obligatorio
- [x] CONFIG-03 — PASA: Titulares confirmados, sorteo realizado y reordenados por la interfaz a A,B,C,D,E,F,G,H; cruces A–B, C–D, E–F, G–H visibles
- [ ] CONFIG-04 — OBSERVACIÓN: Brecha de interfaz: anuncio manual, voto secreto, modo individual y réplica no tienen controles en la configuración del torneo; se configuraron por API antes de iniciar. Validación visual de esos controles queda pendiente.
- [ ] CONFIG-05 — OBSERVACIÓN: El botón «Iniciar torneo» no envía replicaConfig y la interfaz no tiene control para réplica; el inicio se hizo por API con réplica 1 y luego se recargó el cuadro. Validación visual pendiente.
- [x] CONFIG-06 — PASA: Los cinco enlaces personales se abrieron en contextos aislados; cada juez ve habilitados los 4 cruces de cuartos
- [x] CONFIG-07 — PASA: Cuadro recargado: 4 cruces jugables, sin botones de ganador manual, panel Ahora/Después A vs B → C vs D
- [x] C1 — PASA: C1 A vs B: A avanza; 5 jueces, A una sola plaza; controles normales de UI/reloj
- [x] C2 — PASA: C2 C vs D: D avanza; 5 jueces, D una sola plaza; turnos acelerados por socket del host
- [x] C3 — PASA: C3 E vs F: E avanza; 5 jueces, réplica 3–2 y E una sola plaza; turnos acelerados por socket del host
- [x] C4 — PASA: C4 G vs H: H avanza; 5 jueces, H una sola plaza; turnos acelerados por socket del host
- [x] S1 — PASA: S1 A vs D: A avanza; 3 jueces, A una sola plaza; turnos acelerados por socket del host
- [x] S2 — PASA: S2 E vs H: H avanza; 3 jueces, H una sola plaza; turnos acelerados por socket del host
- [x] F — PASA: F A vs H: A avanza; 5 jueces, A una sola plaza; turnos acelerados por socket del host
- [ ] FINAL-VISIBILIDAD — OBSERVACIÓN: P2/UX: en eliminación directa la vista del cuadro (organizador y público) no muestra el nombre del campeón; solo «Ganador registrado» por cruce. El ganador único A está en la API. No se cambia comportamiento en esta fase.
- [x] MAIN-FINAL — PASA: Torneo completo: 7 cruces, réplica en C3, 6 eliminados antes de la final, A campeón único. API, recarga del organizador y regreso del público al cuadro confirman el estado final.
- [x] LIMPIEZA — PASA: Eliminados solo los registros de la ejecución: torneo 1orjt96y y 7 salas de esta ejecución (PostgreSQL descartable)
