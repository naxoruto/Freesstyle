# M07 · Capacidad y recuperación

Aplica COMUN-RC.md. BASE es el SHA aprobado explícitamente. Contrasta con el SHA probado en M06 y registra cualquier diferencia. Consulta solo docker-compose.prod.yml, «Producción y respaldo» de docs/ENTORNO_LOCAL.md y los scripts de inicio necesarios. Puertos sugeridos 4607/4707 y BD 55467. Prohibido apuntar a dominios externos o a la demo. No uses volúmenes reales.

## Bloques · 10 filas

- I01 verifica arranque limpio, migraciones, salud, reconexión WebSocket y registro de errores sin secretos. I02 verifica desde UI que público y MC no ven controles privados ni votos previos al anuncio en dos salas distintas.
- L01–L05 escalones de 20, 50, 100, 250 y 500 sesiones sintéticas concurrentes. L01–L03 obligatorios, L04–L05 exploratorios. Usa clientes reales del protocolo de la app y al menos un navegador observador. Por cada 20 sesiones incluye un host, cinco jueces y catorce espectadores en sala propia. Rampa de 60 s y 3 min estables por escalón. Mide concurrencia efectiva, errores, desconexiones, p50/p95 de acción a actualización visible o recibida, CPU y memoria de servidor y generador. Indica tamaño de muestra y hardware. No extrapoles desde conexiones inactivas.
- Criterios propuestos para el ensayo, sin valor de SLA contractual. Exige concurrencia objetivo, errores inferiores al 1 %, p95 inferior a 2 s y cero pérdidas o duplicados confirmados. Detén la escalada ante incumplimiento, saturación sostenida de recursos o destino dudoso. Registra el último escalón estable y los restantes bloqueados.
- R01 reinicia únicamente el servidor propio tras votos confirmados y verifica recuperación, pausa y reanudación sin duplicados. R02 respalda la BD sintética, restaura en otra BD vacía y compara conteos, estado y resultado desde UI. R03 ensaya reversión a versión previa aprobada en copia aislada, verifica compatibilidad y salud. Sin referencia previa marca bloqueo.

Entrega comandos reproducibles, métricas agregadas y límites del laboratorio. Excluye dumps del repositorio. No certifiques capacidad de producción con cifras locales.
