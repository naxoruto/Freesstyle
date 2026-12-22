# Checklist de ejecución main-f2-probe06

Escenario: main. Inicio: 2026-12-22T17:44:45.900Z.
Estados: PASA / FALLA / BLOQUEADO / PENDIENTE DE DECISIÓN / OBSERVACIÓN.

- [x] CONFIG-01 — PASA: Copa de 8 creada desde la interfaz con lista A..H, orden manual, 3 rondas por entradas; torneo xyvu84qp
- [x] CONFIG-02 — PASA: Mesa de jueces configurada desde la interfaz: J1–J5 titulares; Semifinal solo Alba, Cata y Eva con voto libre obligatorio
- [x] CONFIG-03 — PASA: Titulares confirmados, sorteo realizado y reordenados por la interfaz a A,B,C,D,E,F,G,H; cruces A–B, C–D, E–F, G–H visibles
- [ ] CONFIG-04 — OBSERVACIÓN: Brecha de interfaz: anuncio manual, voto secreto, modo individual y réplica no tienen controles en la configuración del torneo; se configuraron por API antes de iniciar. Validación visual de esos controles queda pendiente.
- [ ] CONFIG-05 — OBSERVACIÓN: El botón «Iniciar torneo» no envía replicaConfig y la interfaz no tiene control para réplica; el inicio se hizo por API con réplica 1 y luego se recargó el cuadro. Validación visual pendiente.
- [x] CONFIG-06 — PASA: Los cinco enlaces personales se abrieron en contextos aislados; cada juez ve habilitados los 4 cruces de cuartos
- [x] CONFIG-07 — PASA: Cuadro recargado: 4 cruces jugables, sin botones de ganador manual, panel Ahora/Después A vs B → C vs D
- [x] M01 — PASA: El organizador visualiza en el cuadro el panel «Seguimiento del jurado» durante el torneo con mesa configurada: fase, cruce y plazas de los cinco jueces (Alba…Eva) visibles.
- [x] M02 — PASA: Un espectador y un juez no ven el panel en sus interfaces normales; POST /api/tournaments/:id/jury/monitor rechaza con 403 sin token, con token falso y con el pass del juez; con el token del organizador responde 200 solo con estado operativo.
- [x] M06 — PASA: El panel cambia de mesa por fase al seleccionar Cuartos de final (5 plazas: Alba, Bruno, Cata, Dante, Eva), Semifinal (3 plazas: Alba, Cata, Eva, excepción aplicada) y Final (5 plazas); el selector y la lista de asientos reflejan 5 → 3 → 5.
- [x] M09 — PASA: Al abortar temporalmente las consultas POST /jury/monitor, el panel muestra «Datos sin actualizar» y el aviso de reintento; al restaurar la ruta, la siguiente consulta limpia el aviso y muestra de nuevo la última consulta actualizada.
- [x] M03 — PASA: El panel refleja los estados de preparación con la sala real: «Sin entrar» antes de abrir, «En línea» y «Sin preparar» al entrar las plazas, «Sin conexión» al desconectar a Eva y «En línea» al reconectarla con su sesión, «Listo» y 5/5 con «Mesa lista.» cuando confirman los cinco jueces.
- [x] M05 — PASA: POST /api/tournaments/:id/jury/monitor con el token del organizador durante el voto secreto (C1, 5/5 confirmados) devuelve solo salas y asientos con id, stage, round, replica, liveVotes, host y alias/connection/ready/voted: sin notas individuales, planillas, destinatario del voto, métodos, diseños, preferencias, tokens ni sesiones. La consulta con voto en vivo se validó en E12 con el mismo contrato.
- [x] M07 — PASA: Con los 5 votos confirmados y anuncio manual pendiente, el panel muestra la etapa «Anuncio pendiente» y «El host debe anunciar.» antes de que el host pulse el anuncio; el cuadro sigue sin avance.
- [x] M12 — PASA: Panel del organizador en estado activo de votación con anuncio pendiente comprobado en 360×800, 390×844, 768×1024, 1366×768, 1440×900: sin desplazamiento horizontal global, controles (selector de fase, cruces, botón de sala) dentro del ancho y con altura utilizable, bloques del panel sin solapamiento y texto visible mínimo de 11px; capturas por tamaño en la evidencia local.
- [x] M08 — PASA: Con los 5 votos y el anuncio manual pendiente se desconecta el host: el panel muestra «Host · Voz · Sin conexión», «Puedes anunciar desde la sala» y el botón «Ir a la sala para anunciar». El organizador abre la sala desde el panel, recibe la vista previa, anuncia y continúa; el host reconectado ve la batalla finalizada y el cuadro avanza una sola vez.
- [x] C1 — PASA: C1 A vs B: A avanza; 5 jueces, A una sola plaza; controles normales de UI/reloj
- [x] C2 — PASA: C2 C vs D: D avanza; 5 jueces, D una sola plaza; turnos acelerados por socket del host
- [x] M10 — PASA: Al iniciarse la réplica de C3, el panel muestra «Réplica 1» y el progreso vuelve a 0/5 con la mesa de 5 jueces; las planillas de los jueces están vacías y en voto libre, sin notas ni votos heredados.
- [x] C3 — PASA: C3 E vs F: E avanza; 5 jueces, réplica 3–2 y E una sola plaza; turnos acelerados por socket del host
- [x] C4 — PASA: C4 G vs H: H avanza; 5 jueces, H una sola plaza; turnos acelerados por socket del host
- [x] S1 — PASA: S1 A vs D: A avanza; 3 jueces, A una sola plaza; turnos acelerados por socket del host
- [x] S2 — PASA: S2 E vs H: H avanza; 3 jueces, H una sola plaza; turnos acelerados por socket del host
- [x] F — PASA: F A vs H: A avanza; 5 jueces, A una sola plaza; turnos acelerados por socket del host
- [ ] FINAL-VISIBILIDAD — OBSERVACIÓN: P2/UX: en eliminación directa la vista del cuadro (organizador y público) no muestra el nombre del campeón; solo «Ganador registrado» por cruce. El ganador único A está en la API. No se cambia comportamiento en esta fase.
- [x] M04 — PASA: El panel mostró en C1 (5 jueces) el progreso 0/5, 1/5, 2/5, 3/5, 4/5 y 5/5 tras cada confirmación real (con espera condicionada a la consulta de 3 s), y en la semifinal S1 (3 jueces) 0/3, 1/3, 2/3 y 3/3; cada estado se mantuvo hasta observarse en el panel antes de continuar.
- [x] M11 — PASA: Finalizado el torneo, el panel muestra el cierre del cruce con «Victoria de A»/«Ganador · A» y «Finalizada» sin notas ni datos privados; POST /jury/monitor con el token del organizador responde una lista vacía de salas activas y solo campos operativos.
- [x] MAIN-FINAL — PASA: Torneo completo: 7 cruces, réplica en C3, 6 eliminados antes de la final, A campeón único. API, recarga del organizador y regreso del público al cuadro confirman el estado final.
- [x] LIMPIEZA — PASA: Eliminados solo los registros de la ejecución: 1 torneos y 7 salas (PostgreSQL descartable): xyvu84qp(7)
