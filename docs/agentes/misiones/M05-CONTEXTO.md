# M05 · Verificación de las correcciones de M04

## Inicio

- Base origin/codex/integracion-m05. Verifica con git merge-base --is-ancestor que contiene b794c82, 63b3ca1 y 418994c. Crea o reanuda codex/mision-05-regresiones desde la base actualizada. Respeta archivos y procesos ajenos. Guarda SHA de producto y guion.
- Solo automatización, documentación y evidencia. Excluye OBS, producción, main y cambios funcionales. Si falla el producto, documenta reproducción y sigue los casos independientes.
- Lee la sección de base independiente de [entorno](../../ENTORNO_LOCAL.md). Confirma PostgreSQL exclusivo 127.0.0.1:55433/freestyle_test antes de escribir. Usa procesos propios en 3910 y 3911. Reserva 4010, 4011 y 55447 para la demo ajena. Confirma proxy, API y WebSocket. Para EPERM usa TEMP y TMP del proceso en .turbo.
- Reutiliza scripts/mission04-contingencias.cjs y busca solo C04, C13, R02 y el caso activo. Ejemplo de partida: node scripts/mission04-contingencias.cjs --profile M --case C04 --run-id m05-m-c04-001. Adapta el guion en una entrada M05. Reemplaza observaciones estáticas por aserciones reales. El guion histórico toleraba los defectos y R02 usaba una URL directa. Esas alternativas invalidan la prueba. Conserva los informes M04.
- En docs/producto/mision-05/ crea MATRIZ.md, PROGRESO.md e INFORME.md. Al reanudar lee solo el último bloque y las filas pendientes. Al cerrar cada bloque registra comando siguiente, SHA, ID, PID y fallos. Evita volcar archivos completos o repetir pruebas válidas.

## Recorrido y perfiles

Chrome con Playwright. Torneo de ocho MC, eliminación directa, voto secreto y anuncio manual, cinco titulares, semifinal con tres, Diego suplente. Mantén 11 contextos aislados simultáneos contando organización, host, cinco jueces, suplente, espectador y dos emisiones. Los MC son presenciales. D usa escritorio 1440×900. M usa organizador 390×844, titular 360×800 y suplente 412×915 con tacto e isMobile. Identifica la emulación. Opera mediante controles visibles. No inyectes sesiones ni prepares resultados por API o SQL. Permite lectura de red y conteos en base de prueba. Espera condiciones con límite y conserva tiempos. No aceptes como ausencia de un botón el instante anterior a cargar los datos.

## Matriz · 8 casos por perfil y 4 globales

| ID | Acción y condición de aprobación |
|---|---|
| A1 | Sustituye a Alba por Diego en C1. Reabre el enlace personal de Alba. Tras dos ciclos de actualización, comprueba que falta Juzgar como Alba solo en C1 y que sigue disponible en C2. Verifica también la vista ya abierta al recuperar foco. |
| A2 | Diego entra desde la invitación del cruce, confirma su método y ocupa una sola plaza. Intenta recuperar la sesión anterior de Alba. Debe fallar en C1. Confirma que la final vuelve a los titulares y que el público no recibe notas, votos ni enlaces privados. |
| B1 | Reproduce R02. Tras sustituir en preparación, reinicia la API propia conservando PostgreSQL. Registra ambos PID. Pulsa Abrir sala en el panel original. Exige respuesta correcta, rol administrador efectivo y arranque desde cero. Prohíbe URL directa, historial y reingreso manual como atajo. |
| B2 | Repite desde la tarjeta del cuadro tras reinicio. Comprueba que una segunda identidad sin sesión de administrador de sala no desplaza al titular y que un organizador de otro torneo no recibe acceso. Verifica un único resultado al terminar. |
| C1 | Resuelve solo los primeros dos cuartos. Deben verse los dos MC de semifinal, sin abrir sala, juzgar ni declarar ganador. Revisa cuadro y monitor, recarga y vuelve a comprobar. Los otros dos cuartos siguen operativos. |
| C2 | Completa el cuarto restante tras cerrar tres. Comprueba apertura de ambas semifinales, juega la primera, anuncia, recarga y verifica ganador persistente y avance único. Termina hasta campeón sin duplicados. |
| C3 | Repite con tercer puesto. Comprueba que el cierre de la final no impide jugar el tercer puesto y que ambos resultados sobreviven a recarga. |
| C4 | Prueba doble eliminación. Verifica que la restricción de fases no bloquea cruces habilitados de repesca, gran final ni reinicio de final cuando corresponde. |

- G1. Ejecuta pnpm check con base aislada. Referencia 295 pruebas. Verifica en particular tournamentRoom.test.ts y battleRecovery.test.ts.
- G2. Ejecuta node scripts/verify-tournament-jury-browser.cjs --scenario ui-public --run-id m05-ui-001. Verifica siete cruces y pantalla pública.
- G3. Repite C07, C08 y C12 de M04 en móvil con identificadores nuevos. Exige repetición limpia, voto confirmado protegido y rechazo de sustitución tras reconexión. Consulta esas tres filas en [M04](../../producto/MISION-04-CONTINGENCIAS-JURADO.md).
- G4. Repite R01 y R03 de M04 con reinicio real. Verifica 2/3 y 3/3, conservación de privacidad y anuncio único. Libera 3911 cuando el guion gestione la API.

## Cierre

20 filas únicas. Cada una incluye perfil, run-id, esperado, observado, duración, estado y enlace. Conserva pruebas de los subcasos. Ningún fallo se compensa con otra fila. Documenta evidencia nueva en docs/producto/evidencia/jurado-torneos/fase-5/ y guarda trazas crudas solo en .turbo. Revisa capturas y logs para eliminar datos privados. Registra por defecto frecuencia, impacto y reproducción. Verifica enlaces y conteos. APTO EN ALCANCE VALIDADO requiere 20 PASA y cero defectos críticos o altos. NO APTO si falla una regla obligatoria. VALIDACIÓN INCOMPLETA si faltan pruebas sin fallo conocido. Indica el resultado individual de los tres defectos. Actualiza el índice, revisa el diff, haz commit y push solo de la rama de validación. Informa SHA remoto, rutas y limitaciones.
