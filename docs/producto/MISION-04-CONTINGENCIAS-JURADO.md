# Misión 04 · Validación multisesión de contingencias del jurado

## Mandato

Ejecuta la validación E10 completa en la aplicación local. Entrega pruebas reproducibles, una matriz y un dictamen. El encargo autoriza modificar automatización, informes y evidencia depurada. Si encuentras un fallo de producto, conserva una reproducción mínima, documenta la corrección propuesta y continúa los casos independientes. Las correcciones funcionales quedan para una tarea posterior. Excluye OBS, despliegues, eventos reales y fusiones a main.

## 1. Preparación obligatoria

1. Aplica AGENTS.md y la [ficha M04](../agentes/misiones/M04-CONTEXTO.md). Antes de usar la base consulta las secciones de pruebas de docs/ENTORNO_LOCAL.md. Consulta código e informes anteriores solo ante una necesidad concreta. La política aprobada de esta misión prevalece sobre el E10 pendiente de Misión 03.
2. Revisa git status -sb, git fetch origin y git log. Parte de origin/codex/mision-03-integracion actualizado, con este documento y el commit 5a59201. Verifica con git merge-base --is-ancestor 5a59201 HEAD. Trabaja en codex/mision-04-contingencias. Si existe, recupera su progreso. Si hay trabajo ajeno, usa otro worktree. No limpies ni sobrescribas cambios ajenos. Registra el SHA exacto del producto y del guion ejecutado.
3. En la primera ejecución crea docs/producto/mision-04/PROGRESO.md, MATRIZ.md e INFORME.md. Inicializa una fila por caso y perfil en NO EJECUTADO. Actualiza al final de cada bloque con último caso, ejecución, procesos propios, fallos y siguiente comando. Al reanudar verifica los SHA, lee el último resumen de progreso y consulta solo las filas pendientes o afectadas.
4. Usa PostgreSQL descartable exclusivo en 127.0.0.1 puerto 55433, base freestyle_test. Verifica destino antes de toda escritura, incluidas migraciones y pruebas. Carga DATABASE_URL por proceso según la guía. Si falla la comprobación, detén las escrituras. Nunca uses 5433, datos de desarrollo ni desactives las protecciones del runner. Comprueba migraciones y cliente Prisma.
5. Usa Node 22, pnpm del repositorio, Chrome y playwright-core. Levanta procesos propios en web 3910 y API 3911. Alinea FREESTYLE_WEB_URL, FREESTYLE_API_URL, SERVER_INTERNAL_URL, NEXT_PUBLIC_WS_URL, ALLOWED_ORIGINS y WS_PORT. Comprueba HTTP, WebSocket y el proxy de /emision.html a /api/screen. Registra versiones y PID. Detén solo tus procesos. Si Windows devuelve EPERM en Temp, usa TEMP y TMP de proceso apuntando a una carpeta local ignorada y reintenta.

## 2. Automatización y reglas de prueba

Crea scripts/mission04-contingencias.cjs o un módulo equivalente. Reutiliza la infraestructura anterior. El runner existente solo reconoce main, ui-public, edges y recovery. Implementa y documenta una entrada ejecutable con --profile, --case y --run-id únicos. Ejemplo de interfaz a construir:

    node scripts/mission04-contingencias.cjs --profile M --case C06 --run-id m04-m-c06-001

- Usa la portada, formularios, enlaces privados, botones y confirmaciones reales para crear, configurar, inscribir, iniciar, votar, sustituir, repetir, anunciar y finalizar. Prohibido preparar el recorrido con API directa, sockets manuales, inyección de credenciales, edición de almacenamiento, cambios de estado React o escrituras SQL. Acepta el diálogo nativo solo después de comprobar su texto. Prueba también Cancelar.
- Permite automatizar el navegador, cortar la red de un contexto, cerrar pestañas, reiniciar procesos propios y observar respuestas. Usa lecturas SQL acotadas a tus datos para contrastar conteos y persistencia. Separa las pruebas técnicas complementarias de las realizadas íntegramente por interfaz.
- Usa contextos independientes, no pestañas con sesión compartida. Mantén simultáneos al organizador, host, Alba, Bruno, Cata, Dante, Eva, Diego como suplente en espera, espectador, pantalla presencial y salida transparente. Son 11 contextos. Añade dos MC digitales si el flujo lo admite. Si los MC son presenciales, usa identidades locales y verifica ambos turnos desde el host. No los cuentes como conexiones. Registra el máximo concurrente real y acredita el solapamiento con marcas de tiempo y roles.
- Mantén al juez sustituido disponible para intentar volver desde su contexto original. Para la reconexión legítima conserva su perfil. Para el suplente usa un perfil limpio. Al simular un corte comprueba que solo el juez afectado perdió la conexión y que el servidor y el panel lo detectaron. No confundas una pestaña oculta con desconexión.
- Espera condiciones observables con límites explícitos. Para el panel con sondeo de unos 3 s registra tiempos y espera hasta 15 s en condiciones normales. Comprueba bloqueos durante al menos dos sondeos y mediante un intento real de avanzar. No apruebes por una espera fija. Conserva los fallos intermitentes aunque el reintento pase.
- Usa un torneo independiente por rama irreversible o reproduce el prefijo desde la interfaz. Identifica los datos por run-id. Mantén una corrida continua de principio a fin en cada perfil.

## 3. Configuración y perfiles

Torneo competitivo de eliminación directa con ocho MC, dos rondas diferentes por entradas, una con temática, apertura fija, voto secreto, anuncio manual y una réplica. Mesa base de cinco con métodos individuales, al menos un FMS y un voto libre. Semifinal con Alba, Bruno y Cata con voto libre obligatorio. Final con los cinco titulares y preferencias iniciales. Usa a Diego como suplente exclusivo del cruce. Registra el resumen real antes de iniciar.

| Perfil | Dispositivos simultáneos |
|---|---|
| D | Organizador y host a 1440×900, jueces en escritorio, salidas 1920×1080 y 1280×720. |
| M | Organizador a 390×844, juez afectado a 360×800, suplente a 412×915, host en escritorio y demás jueces con mezcla de móvil y escritorio. Activa tacto, isMobile y escala móvil en los contextos móviles. |

Ejecuta C01–C16 en D y M. En M rota durante la gestión y durante la recuperación. Comprueba foco, teclado, selector, confirmación, desplazamiento, legibilidad, acceso a botones y ausencia de desbordamiento horizontal. Si hay teléfono físico autorizado, repite C03, C06 y C08 y registra por separado modelo y navegador. Identifica explícitamente la emulación y las limitaciones de cobertura física.

## 4. Matriz obligatoria

| ID | Acción y resultado exigido |
|---|---|
| C01 | Recorre un cruce sin incidencias como control. Comprueba métodos mixtos, planillas, progreso 0/5 a 5/5, anuncio manual y una única clasificación. |
| C02 | Antes de iniciar, deja una plaza sin entrar y luego desconecta a un juez preparado. Diferencia ambos estados. Obtén invitación privada para la plaza libre. El inicio se bloquea con la mesa incompleta. |
| C03 | Recupera la sesión original sin reemplazar, primero en preparación y después en batalla. Comprueba identidad única, método, diseño, preparación y notas propias. Verifica desconexión y recuperación en el registro. |
| C04 | Sustituye antes del inicio. Cancela primero y verifica que nada cambió. Confirma después con motivo. Conserva preparación de los demás. Copia el enlace nuevo, entra como Diego y confirma su método. La plaza anterior pierde acceso solo al cruce afectado. |
| C05 | Corta la red durante una entrada. Observa el reloj y el turno. Recupera al juez sin reemplazo. Comprueba avance coherente y sin entradas duplicadas. Documenta si hay pausa deportiva o solo de emisión. No presupongas una pausa automática. |
| C06 | En semifinal confirma dos votos de tres, uno por MC. Desconecta al tercero antes de votar. Verifica 2/3 sin ganador, avance ni reducción de mesa. Reconecta al titular, confirma su voto y anuncia una sola vez. |
| C07 | Reproduce 2/3. Cancela la repetición. Verifica mismos votos y planillas. Confirma después la sustitución con motivo. Exige retorno a preparación, 0/3, ronda inicial, sin resultado, notas, marcador o temporizador anterior. El suplente no hereda datos privados. |
| C08 | Desconecta a quien ya confirmó mientras faltan otros votos. Conserva su voto y bloquea su sustitución. Completa la mesa y anuncia con ese juez ausente. Repite desconectando al último votante tras 3/3 y antes del anuncio. |
| C09 | Sustituye durante la segunda ronda con datos FMS ya ingresados. Repite el cruce completo desde la primera ronda con reglas originales. Verifica ambos MC, orden de apertura, entradas, puntajes, métodos y confirmación nueva de todos. |
| C10 | Provoca réplica desde los votos. Sustituye a un juez que aún no votó en la réplica. La repetición excepcional reinicia la batalla original, con todas sus rondas y límite de réplicas restaurado. |
| C11 | Intenta alias vacío, espacios, duplicado con variación de mayúsculas y alias de MC. Comprueba rechazo sin cambios. Prueba doble confirmación y dos vistas del organizador. Debe quedar un cambio efectivo, una plaza y un registro de sustitución. |
| C12 | Abre la confirmación, recupera al titular desde otra sesión antes de aceptar y vuelve a intentar con voto recién confirmado. La solicitud desactualizada debe rechazarse sin pérdida de datos. Repite tres veces variando el orden de llegada y documenta el orden observado. |
| C13 | Tras sustituir, vuelve con la sesión y el enlace originales. Intenta reutilizar el enlace nuevo en otro contexto y en otro cruce propio. La plaza se ocupa una sola vez. Comprueba que host, juez, público y organizador de otro torneo carecen de gestión sobre este cruce. |
| C14 | Recarga el panel y verifica el historial con hora, identidad, motivo, reemplazo y anulación cuando corresponda. Revisa el cruce cerrado. El registro y los controles privados quedan fuera de ambas pantallas públicas. |
| C15 | Mantén abiertas ambas emisiones y el espectador durante ausencia, repetición, nueva votación y anuncio. Contrasta DOM y mensajes recibidos. Sin notas, sentido del voto secreto, credenciales ajenas, incidencias privadas ni ganador prematuro. Al repetir, elimina el estado obsoleto. |
| C16 | Finaliza el torneo desde la interfaz tras una sustitución en semifinal. Verifica regreso de los cinco titulares, preferencias y métodos, suplente fuera de la final, cuadro consistente, campeón único, historial y bloqueo de cambios retroactivos. |

### Recuperación y durabilidad

Ejecuta R01–R04 una vez cada uno en perfil M sobre PostgreSQL descartable. Mantén los navegadores abiertos. En R01–R03 reinicia realmente la API propia y verifica PID nuevo. Mantén la misma base y comprueba el estado recuperado desde cada rol. Si se revocan enlaces de emisión en memoria, genera otros desde la interfaz. No simules un reinicio con recarga de página.

| ID | Comprobación |
|---|---|
| R01 | Reinicia con 2/3 y un ausente. Recupera al titular con su sesión, comprueba que no se perdió ningún voto y termina el anuncio sin duplicados. |
| R02 | Reinicia justo después de la sustitución confirmada y antes del ingreso del suplente. Verifica revocación persistente, nueva mesa, historial, planillas limpias y posibilidad de iniciar desde cero. |
| R03 | Reinicia con nuevo intento y 3/3 antes del anuncio. Verifica que solo el host autorizado puede previsualizar mientras está conectado, que el público sigue esperando y que hay un único resultado tras anunciar. |
| R04 | En preparación deja desconectado al juez más allá de DEFAULT_RECONNECT_WINDOW_MS real. Registra duración y prueba el regreso. Complementa la ventana activa de 24 h con una prueba automatizada de reloj controlado en servidor si procede. No presentes esa simulación como 24 h reales. |

Añade una prueba técnica aislada de fallo de persistencia durante la sustitución o ejecuta y documenta la regresión equivalente de juryMonitor.test.ts. Exige que los votos y la plaza original sigan vigentes si falla la escritura. No cortes servicios compartidos.

### Regresión final

Ejecuta G01–G04 una vez sobre la misma versión. Usa un identificador único por comando. Para recovery libera 3911 deteniendo únicamente tu API y deja la web activa. Verifica que los mensajes históricos CONFIG-04/05 no sustituyan lo observado en ui-public.

| ID | Comando desde la raíz |
|---|---|
| G01 | node scripts/verify-tournament-jury-browser.cjs --scenario ui-public --run-id m04-ui-001 |
| G02 | node scripts/verify-tournament-jury-browser.cjs --scenario edges --run-id m04-edges-001 |
| G03 | node scripts/verify-tournament-jury-browser.cjs --scenario recovery --run-id m04-recovery-001 |
| G04 | pnpm check |

El antiguo edgeE10 solo comprueba el bloqueo mientras falta un juez. Conserva su evidencia histórica. Si devuelve PENDIENTE DE DECISIÓN, verifica por separado ambas aserciones originales y referencia C02 y C06–C08. G02 exige que el resto de E01–E15 pase y que esas aserciones coincidan. Explica la etiqueta heredada en el informe. No conviertas por sustitución de texto un resultado antiguo en PASA. Registra conteos reales de la suite y explica cualquier variación respecto a las 292 pruebas de referencia.

## 5. Evidencia, incidencias y cierre

- La matriz debe tener **40 filas obligatorias**. Son 16 casos por 2 perfiles, 4 recuperaciones y 4 verificaciones globales. Identifica cada fila como C01-D, C01-M, R01 o G01 según proceda. Los controles físicos opcionales y pruebas técnicas adicionales se informan aparte. Verifica automáticamente IDs únicos, totales, archivos existentes y ausencia de filas vacías.
- Cada fila incluye SHA, run-id, perfil, roles concurrentes, precondición, pasos, esperado, observado, duración, estado, evidencia relativa y defecto asociado. Estados permitidos NO EJECUTADO, PASA, FALLA, BLOQUEADO. Una subcomprobación fallida impide aprobar la fila. Si falta un control necesario en la aplicación, registra FALLA. Reserva BLOQUEADO para impedimentos externos demostrados.
- Conserva resultados estructurados JSONL, cronología de eventos por rol, comandos y capturas identificables antes y después de los cambios críticos. Para C07, C08 y C12 incluye evidencia simultánea de organizador, juez y público. Para R01–R03 aporta PIDs y conteos antes y después. Registra solo comprobaciones de privacidad y conteos, sin copiar contenido privado.
- Material bruto en .turbo/jury-tournament/<run-id>/ ignorado por Git. Evidencia revisada en docs/producto/evidencia/jurado-torneos/fase-4/. Oculta enlaces de invitación, fragmentos, notas, votos, sesiones, tokens, cookies, cadenas de conexión y credenciales antes de guardar capturas. No publiques HAR, trazas completas ni archivos de entorno. Usa alias ficticios.
- Para cada defecto registra severidad, frecuencia, reproducción mínima, impacto, evidencia, hipótesis diferenciada de causa comprobada y propuesta de corrección. P0 para divulgación de voto secreto, pérdida irreversible o alteración indebida del ganador. P1 para bloqueo del torneo, sustitución indebida, duplicación de votos, acceso revocado todavía válido o repetición incorrecta. P2 para problemas con alternativa funcional y P3 para detalles visuales. Si falla el guion, corrígelo y repite los casos afectados sin relajar expectativas.
- Dictamen NO APTO con cualquier P0/P1 abierto o fallo funcional obligatorio. VALIDACIÓN INCOMPLETA si faltan pruebas o evidencias y no corresponde NO APTO. APTO EN EL ALCANCE VALIDADO solo con las 40 filas aprobadas, evidencia comprobada y ningún P0/P1 abierto. Declara por separado límites de dispositivos físicos, carga e infraestructura.
- Comprueba el diff, los archivos nuevos y la ausencia de datos privados. Actualiza INDEX.md con los entregables. Registra commits descriptivos y sube solo codex/mision-04-contingencias. Verifica el SHA remoto y el estado de Git. No borres datos ajenos ni informes previos.
- Responde en español con dictamen, conteos, sesiones máximas, dispositivos reales y emulados, resultado de ambas reglas E10, defectos, incidentes de privacidad, recuperación, regresiones, rutas de evidencia, commits, push y siguiente acción concreta. No finalices con otro plan.
