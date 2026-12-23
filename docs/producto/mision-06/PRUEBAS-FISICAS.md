# M06 · F01–F02 · Guion manual en equipos físicos

**Estado en esta sesión: BLOQUEADO.** No hay equipo Android ni iPhone físicamente disponible ni acceso remoto a uno; por tanto no se registran modelo, sistema o navegador observados ni se simula un PASA. La ejecución Playwright con emulación móvil cubre U01–U08 y no sustituye estas filas.

## F01 · Android Chrome físico

1. Anotar **modelo**, versión de Android, versión de Chrome, fecha/hora y red. Abrir la URL pública de la candidata `561e647` en Chrome normal.
2. Repetir U01: portada visible; abrir Menú; ir a Torneos; usar «Volver al inicio»; confirmar regreso a portada.
3. Repetir U02: «Crear sala», 1vs1, alias de prueba, «Crear Sala de Batalla»; comprobar lobby «Cartel de batalla» y código de acceso visible.
4. Repetir U03: abrir una pestaña privada/nuevo perfil o segundo dispositivo; «Unirse a batalla» con código inválido `zzzzzzzz`; registrar el mensaje de error; volver a Inicio; unirse con el código correcto y el mismo alias; comprobar ambos MC en el lobby.
5. Voto y ciclo de vida: en una sala con jurado (3 jueces) el juez entra con código, elige método y queda listo; iniciar/turnos hasta votación; anotar puntaje o elección sin confirmar; girar a horizontal y volver a vertical; llevar Chrome a segundo plano ≥10 s y retornar; confirmar el voto una sola vez. Verificar voto confirmado, ausencia de duplicados y que no aparezca vista previa/notas ajenas; si la mesa lo permite, anunciar y comprobar un único resultado.
6. Guardar capturas de portada, error de código y voto confirmado (sin mostrar tokens, enlaces privados ni datos personales ajenos). Adjuntar modelo, SO y navegador al acta.

## F02 · iPhone Safari físico

1. Anotar **modelo de iPhone**, versión de iOS y versión de Safari (Ajustes → General → Información / Safari), fecha/hora y red. Abrir la URL pública de la candidata `561e647` en Safari.
2. Repetir U01: portada visible; abrir Menú; ir a Torneos; usar «Volver al inicio»; confirmar regreso a portada.
3. Repetir U02: «Crear sala», 1vs1, alias de prueba, crear; comprobar lobby y código visible.
4. Repetir U03: abrir pestaña privada o segundo dispositivo; «Unirse a batalla» con `zzzzzzzz`; registrar el error; volver a Inicio; unirse con el código real; comprobar ambos MC.
5. Voto y ciclo de vida: entrar como juez a una sala con jurado, elegir método, girar el iPhone a horizontal y volver a vertical; enviar Safari a segundo plano por ≥10 s (toque en Inicio o cambio de app) y retornar; confirmar el voto y verificar una única confirmación persistente, sin vista previa/notas ajenas ni duplicados; anunciar y comprobar el resultado cuando corresponda.
6. Guardar capturas de portada, error de código y voto confirmado. Adjuntar modelo, iOS y Safari al acta.

**Criterio de cierre:** ambas filas pasan solo con evidencia capturada en el equipo físico indicado; hasta entonces permanecen BLOQUEADAS por requisito faltante.
