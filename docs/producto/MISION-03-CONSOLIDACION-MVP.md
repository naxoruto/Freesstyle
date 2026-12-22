# Misión 03 · Consolidación y validación del MVP de Freestyle Arena

## Mandato para la IA ejecutora

Ejecuta esta misión completa en el repositorio. Integra las ramas, automatiza el recorrido de usuario, ejecuta las pruebas, corrige defectos reproducibles y entrega evidencias. Este documento es una especificación de trabajo pendiente. Ninguna fila empieza aprobada. Trabaja de forma autónoma y economiza contexto. No cierres la misión al acabar la fusión, la primera ejecución verde o la compilación.

**Exclusión absoluta de OBS.** No instalar, abrir, configurar, investigar, automatizar ni probar OBS o sus complementos. No exigir capturas ni certificación en ese software. La salida transparente en navegador sí pertenece al MVP. Verifícala directamente en Chrome. La ausencia de OBS no cuenta como fallo, bloqueo ni tarea pendiente de esta misión.

No desplegar, publicar eventos reales, contactar personas ni cambiar reglas de producto. Los commits y el push de la rama de trabajo están autorizados según AGENTS.md. Mantén E10 como decisión pendiente. No implementes sustitución de jueces, transferencia de notas, reducción de mesa, votos automáticos ni adjudicación manual de un cruce con jurado. No incorpores otras modalidades ni rediseños.

## 0 · Inicio y continuidad

1. Lee AGENTS.md, INDEX.md, docs/producto/CAMBIOS.md, docs/ENTORNO_LOCAL.md, docs/RECUPERACION_BATALLAS.md y, en docs/producto/, PLAN-VALIDACION-JURADO-TORNEOS.md, INFORME-JURADO-TORNEOS-FASE-2.md, MATRIZ-VALIDACION-JURADO.md y DECISIONES-PENDIENTES-JURADO.md. Prioriza instrucciones actuales y código real sobre comentarios históricos.
2. Revisa scripts/verify-tournament-jury-browser.cjs y scripts/verify-jury-browser.cjs. En la referencia inicial, edges y recovery están implementados aunque la cabecera del primer script aún diga «Pendientes». Corrige ese comentario. Preserva las comprobaciones y utilidades existentes. No copies un segundo script de miles de líneas.
3. Crea docs/producto/mision-03/ con PROGRESO.md, MATRIZ.md e INFORME.md. Inicializa la matriz con todos los IDs de este documento. Marca NO EJECUTADO hasta conseguir evidencia. Si ya existen, reanuda desde ellos. Nunca sobrescribas los informes o evidencias anteriores.
4. Actualiza PROGRESO.md al terminar cada bloque y antes de una interrupción. Incluye rama, SHA probado, cambios sin commit, casos terminados, fallos, procesos propios, siguiente caso y comando exacto. Guarda logs largos localmente y muestra solo extractos útiles. Si una prueba falla, continúa con las independientes. No reinicies toda la misión por un fallo puntual.

## A · Consolidación controlada

| ID | Acción y criterio de aceptación |
|---|---|
| A01 | Inspecciona estado, remotos, worktrees y cambios locales. Ejecuta git fetch origin. Registra los SHA reales antes de integrar. No imprimas URLs con credenciales. |
| A02 | Base validada conocida codex/t10-tournament-enrollment en d2911a9, con f0d3713 y 5bc4ae8. Entrada codex/pantalla-publica en 907df45, que incluye afe17b5 y 88f08ca. Comprueba ascendencia con git merge-base --is-ancestor y el ancestro común conocido f0d3713. Conserva commits posteriores, incluido este documento. Si las referencias divergieron, revisa la diferencia antes de fusionar. |
| A03 | Crea una rama codex/mision-03-integracion desde la punta actualizada de la base que incluya este documento. Usa un worktree independiente si hay cambios o procesos ajenos. Si la rama de misión ya existe, verifica y reanuda. No cambies las ramas de origen ni reutilices carpetas de otros agentes. |
| A04 | Integra una sola vez la punta verificada de codex/pantalla-publica mediante merge normal con commit de fusión. No vuelvas a fusionar las ramas ya contenidas. Si ya está integrada, demuestra ascendencia. |
| A05 | Resuelve el conflicto previsto en docs/producto/CAMBIOS.md conservando ambos registros. Revisa manualmente apps/server/src/rooms/tournamentRoom.ts aunque Git lo combine sin conflicto. Comprueba el arreglo D-01 de tercer puesto con y sin mesa, la propagación de réplicas, la validación de reglas de entradas, los métodos por fase y la recuperación. Revisa también battleRoom.ts, index.ts, screenRoute.ts, publicScreen.ts, TournamentEntries.tsx, TournamentJury.tsx, JuryMonitor.tsx, ScreenDesk.tsx, TournamentFinish.tsx y emision.html. |
| A06 | Verifica que ambas puntas estén en HEAD, que git ls-files -u esté vacío y que no queden marcadores de conflicto. Registra el SHA de fusión y ejecuta typecheck antes de iniciar navegador. |

Prohibido usar reset --hard, clean -fd, force push, borrar worktrees ajenos, descartar cambios locales o resolver archivos completos con ours/theirs sin revisar. Si una rama remota avanza durante la misión, informa de la divergencia y conserva la evidencia asociada al SHA probado. No fuerces la actualización de la rama fuente.

## B · Entorno y disciplina de prueba

- **B01.** Usa Node 22, pnpm 9.12.0, Chrome y playwright-core según la guía. Confirma que el worktree resuelve su propio @freestyle/shared. Verifica la instalación y el cliente Prisma. Antes de migrar o escribir, confirma host, puerto, nombre y exclusividad del PostgreSQL descartable. Referencia local 127.0.0.1, 55433, freestyle_test. Configura DATABASE_URL por proceso siguiendo la guía. Jamás apuntes al puerto habitual 5433 ni desactives las protecciones del script. Si la base está ocupada por otra ejecución, aísla una nueva con comprobaciones igual de estrictas.
- **B02.** Usa puertos libres y procesos propios. Referencia de web 3910 y API 3911. Alinea FREESTYLE_WEB_URL, FREESTYLE_API_URL, NEXT_PUBLIC_WS_URL, SERVER_INTERNAL_URL, WS_PORT y ALLOWED_ORIGINS. Comprueba que /emision.html y su POST relativo /api/screen llegan al mismo backend. Un socket conectado por sí solo no demuestra que funcione el proxy. No mates procesos por nombre ni reutilices un servidor de procedencia desconocida.
- **B03.** Ejecuta una línea base de pruebas automatizadas sobre la integración. Separa pruebas de persistencia y simulaciones de navegador en el tiempo. Inicia los servicios según docs/ENTORNO_LOCAL.md y el informe de fase 2. Registra versiones, puertos, estado de migraciones y PID propios sin credenciales.
- **B04.** Añade al script existente la opción ejecutable --scenario ui-public. Actualiza el parser, la ayuda, el despacho y la limpieza. Mantén main, edges y recovery. Implementa IDs de ejecución únicos y reintentos acotados. En una prueba completa no uses --until. Un fallo, excepción no gestionada o aserción obligatoria omitida debe producir salida distinta de cero. Un bloqueo documentado tampoco equivale a una ejecución verde.

## C · Contrato estricto del recorrido ui-public

El objetivo es demostrar que un usuario puede completar la competición sin herramientas de desarrollo. Desde la creación hasta la coronación usa exclusivamente interacciones visibles de Playwright con la aplicación real. Ejecuta Chrome, Next, backend y PostgreSQL descartable. Abre la aplicación desde su página inicial y usa su navegación. Registra cualquier paso que no esté disponible.

**Permitido** leer respuestas y eventos de la aplicación, observar el DOM, esperar estados, comprobar la base en modo lectura, manipular la conectividad de un contexto para pruebas de caída y limpiar exclusivamente registros de la ejecución al terminar. Accede a las invitaciones que genere la interfaz sin escribirlas en evidencias. Los clientes de prueba solo deben conocer sus propias credenciales.

**Prohibido dentro de ui-public** crear, configurar o iniciar por llamadas directas, inyectar credenciales en sessionStorage/localStorage, cambiar estado React, invocar manejadores internos, emitir sockets manualmente, forzar clics sobre botones deshabilitados, rellenar respuestas con mocks, alterar el reloj o el DOM y adjudicar ganadores directamente. Tampoco aceleres turnos por socket. Los antiguos CONFIG-04/05 usaban PUT /rules y POST /start desde el script. Deben pasar por los controles web en esta nueva ejecución. Los POST legítimos que emite la aplicación se observan y se dejan actuar. Los casos negativos de permisos y regresiones de servicios se ejecutan por separado y se etiquetan como tales.

### Actores

Conserva ocho contextos independientes durante la copa. Organizador 1440×900, host Voz 1366×768, Alba 390×844 táctil, Bruno 900×1024 táctil, Cata 1366×900, Dante 390×844 táctil, Eva 1440×900 y público Grada 360×800. Los MC A–H son presenciales. Añade dos contextos sin sesión administrativa para proyección y streaming. Usa los enlaces generados por la consola. Mantén la consola en la pestaña de torneo original. Si debes abrir otra pestaña para la sala, usa el flujo normal del organizador y evita duplicar un administrador ya conectado a esa sala.

### Configuración obligatoria

| ID | Acción visible | Comprobación |
|---|---|---|
| U01 | Abrir Torneos, elegir Competitivo, eliminación directa, 8 MC, nombre único y orden manual. | Plantilla aplicada, campos editables y capacidad correcta. |
| U02 | Activar o mantener «Personalizar rondas por entradas». Configurar R1 4×4, 6 entradas, Primer MC. R2 Temática, «Ciudad del futuro», 2 entradas, Alternar. R3 8×8, 1 entrada, Segundo MC. | 9 intervenciones por MC y 18 por cruce sin réplica. Ningún cambio en R2 altera R1 o R3. |
| U03 | Configurar una réplica 4×4 de 3 entradas por MC con apertura por sorteo, voto secreto, anuncio manual y «Cada juez elige su método». | La réplica es voto libre. No hay contador de segundos como condición de fin de turno de MC. Se permiten pausas y cuentas previas del sistema. |
| U04 | Cargar titulares A a H y jueces Alba, Bruno, Cata, Dante y Eva. Crear torneo desde el botón. | La respuesta real conserva entradas, formato, apertura, consigna, límite, privacidad y anuncio. La mesa sugiere cantidades, verifica los nombres efectivos. |
| U05 | En «Configurar mesa» personalizar Semifinal con Alba, Cata y Eva y voto libre obligatorio. Mantener Final con cinco jueces y elección individual. Probar una excepción de rondas, restaurar base y guardar. | La excepción de integrantes y método se conserva. Verifica el método efectivo si coinciden una excepción de mesa y reglas de fase. Si el resumen contradice la sala, registra defecto. |
| U06 | Recargar, revisar inscripción pública, invitaciones y resumen. Confirmar titulares, sortear y reordenar mediante flechas hasta A–H. | Datos persistentes. La inscripción muestra entradas por ronda. Cada enlace abre su plaza. Cuatro cruces iniciales correctos. |
| U07 | Iniciar desde la interfaz y abrir la consola de emisión. | Sin atajos del script, sin errores de consola relevantes y con una sala por cruce de cuartos. |
| U08 | Abrir salas, asignar host y público, entrar como jueces y confirmar preparación. Probar una plaza ausente y otra sin preparar. | Inicio bloqueado hasta reunir la mesa completa. Cada cruce nuevo comienza sin notas ni votos. |
| U09 | J1 FMS Compacta, J2 FMS Profesional, J3 Rondas ganadas, J4 Puntaje acumulado, J5 Voto libre. | Métodos mixtos simultáneos, preferencias conservadas y voto de igual peso. En semifinales J2/J4 quedan fuera. En la final vuelven los cinco y se recuperan métodos y diseños. |
| U10 | Recorrer cada intervención mediante «Entrada completada» y los controles de fase. | Secuencia R1 AB×6, R2 BA×2, R3 BA×1, donde A y B representan las posiciones del cruce. Verificar en C1 todos los turnos y en cada cruce los totales, apertura y transición de ronda. |
| U11 | Completar las planillas antes de confirmar. | Con la referencia actual, FMS requiere 8, 4 y 4 casillas por MC respectivamente, incluidos Escena y Flow. Revisar cálculo independiente. Puntaje por ronda y rondas ganadas requieren una nota por MC por ronda. Un voto libre no pide planilla. |
| U12 | Confirmar de a uno y anunciar por el host con los controles reales. | Antes del anuncio no hay clasificado, ganador público ni planillas ajenas. Tras él existe una única transición. |

### Guion fijo de las siete batallas

Asigna los primeros N jueces activos al primer MC y el resto al segundo según cada marcador. Para FMS usa 3 frente a 1 en las casillas válidas y para puntuación por ronda 8 frente a 4. Invierte los valores cuando corresponda. Comprueba la sugerencia antes de confirmar.

| ID | Cruce | Votación | Resultado exigido |
|---|---|---|---|
| C1 | A–B | 3–2 | A avanza a S1 |
| C2 | C–D | 1–4 | S1 queda A–D |
| C3 | E–F | J1/J2 E, J3/J4 F, Eva réplica | 2–2–1 sin avance. Anunciar réplica, sortear apertura y jugar seis entradas. Voto libre 3–2 para E. Un único avance. |
| C4 | G–H | 0–5 | S2 queda E–H |
| S1 | A–D | 2–1 | A finalista |
| S2 | E–H | 1–2 | H finalista |
| F | A–H | 3–2 | A campeón único, H segundo |

**U13.** En cierre comprueba desde organizador y público el nombre de A, subcampeón H, recorrido A contra B, D y H, siete cruces, siete eliminados y tres victorias de A. H suma dos victorias y una derrota. C3 sigue siendo un único cruce. Recarga el cuadro y vuelve a comprobar. Verifica la acción de impresión sin imprimir físicamente. Guarda capturas depuradas.

**U14.** En torneos de prueba adicionales, verifica plantillas Rápido, Plaza y Gran evento, configuración manual, 1 y 5 rondas, 1 y 24 entradas, formato Palabras, Personajes con consigna, ausencia de consigna y jueces repetidos. Verifica que las combinaciones inválidas no se guarden. Configura una final FMS obligatoria con cantidad de entradas diferente a la base. Comprueba en la sala real el número de casillas, el método bloqueado y la apertura. No cambies el guion de la copa de referencia para cubrir variantes.

## D · Pantalla pública en navegador

Ejecuta P01–P14 sobre las rutas de la aplicación integrada. La maqueta HTML de documentación y las capturas anteriores no son evidencia válida. Usa /emision.html desde la interfaz. No registres el fragmento del enlace, el cuerpo de autenticación ni datos privados. En acciones negativas usa solo sesiones ficticias propias en el entorno aislado.

| ID | Acción y criterio |
|---|---|
| P01 | Abrir «Pantalla pública» desde el panel. Comprobar vista previa y salida limpia en ventana separada. Sin menú, botones, credenciales ni panel administrativo en la salida. |
| P02 | Abrir enlaces independientes de proyección y streaming simultáneamente. Verificar que no exigen inicio de sesión de administrador. Cada uno conserva su modo cuando la consola cambia de vista. |
| P03 | Presentación con identidad, fase y ambos MC. Cambiar patrocinador y confirmar que se muestra como texto. Probar nombres largos, acentos y espacios. |
| P04 | Seleccionar un cruce concreto y volver a «Seguir torneo». Comprobar que una sala distinta no contamina la seleccionada. En simultaneidad, verificar la selección explícita. |
| P05 | En C1 comprobar visualmente quién está al micro, apertura, formato, temática, entrada actual, total por MC, cambio de turno y reinicio del contador por ronda. Comparar ambas salidas con la sala real. |
| P06 | Procesar la réplica de C3. Comprobar ausencia de ganador prematuro, nueva ronda, 3 entradas por MC y progreso de votos reiniciado. |
| P07 | Verificar progreso 0/5 a 5/5 y 0/3 a 3/3. Tras el último voto detenerse antes de anunciar, esperar dos actualizaciones correctas y recargar una de las ventanas. Debe permanecer la espera del anuncio, sin ganador ni marcador anticipado. |
| P08 | Observar respuestas reales de lectura y DOM en voto secreto y en vivo. Verificar una lista permitida de campos por escena. Ningún voto individual, identificador privado de juez, planilla, nota, elección, vista previa, token de administrador, sesión o credencial en la respuesta pública. Distinguir ganadores ya publicados del resultado del cruce pendiente. |
| P09 | Activar «Pausa técnica» desde la consola. Confirmar que solo cambia la imagen. Avanzar una entrada desde la sala, volver a directo y comprobar sincronización con el estado vigente. |
| P10 | Desconectar solo un contexto de salida, conservar consola y otra ventana activas. Verificar aviso de reconexión. Avanzar la sala y restablecer red. Recuperar la escena vigente sin recargar manualmente ni repetir anuncios. |
| P11 | Mostrar cuadro antes y después de un anuncio, confirmar ganadores oficiales y cambiar a seguimiento automático antes de la final. Comprobar coronación de A en ambas salidas. Probar cuadro de 16 MC y paginación de repesca en un evento adicional. |
| P12 | Proyección en 1280×720 y 1920×1080, consola en 390×844 y 1366×768. Comprobar doble clic a pantalla completa en contexto compatible, legibilidad, ausencia de recortes y desbordamiento. En streaming comprobar fondo transparente real del documento y contenedor y zona central libre durante la batalla. Capturar PNG con transparencia o comprobar píxeles sobre fondo de contraste. Cuadro, pausa y coronación pueden cubrir la imagen. |
| P13 | Con el enlace de lectura desde un contexto limpio, comprobar en el entorno local que no concede abrir consola, dirigir, cambiar patrocinador ni cerrar. Comprobar denegación de lectura sin clave, enlace de otro evento y selección de cruce externo. Cerrar emisión, esperar revocación en ambas ventanas, reabrir y verificar que los enlaces antiguos siguen inválidos. |
| P14 | Abrir una batalla 1vs1 independiente con jurado desde la web. Verificar acceso del administrador, presentación, turno con reloj cuando corresponda, voto, anuncio, resultado y cierre. Comprobar que la consola de torneo no aparece como segunda consola dentro de un cruce. |

**Sincronización.** El panel consulta cada 3 s, el cuadro cada 5 s y la salida pública aproximadamente 750 ms después de recibir respuesta. Usa condiciones observables y tiempos máximos razonables. Mantén los estados intermedios hasta observarlos. Registra el tiempo real de propagación y los fallos. No confundas una consulta periódica con un registro exhaustivo de eventos. Evita esperas largas fijas y reintentos infinitos.

## E · Regresiones y recuperación

1. Reejecuta en la rama integrada el control 1vs1, main y M01–M12 de la fase 2. Reutiliza los criterios y nombres originales de MATRIZ-VALIDACION-JURADO.md. Importa cada fila a la nueva matriz con estado inicial NO EJECUTADO. Conserva una columna para diferenciar el control histórico asistido por API del nuevo recorrido ui-public. Si cambia un selector, ajusta su alcance al componente correcto y conserva la exigencia funcional.
2. Ejecuta edges y registra E01–E15 individualmente. En E10 reproduce la ausencia antes del inicio y con 2 de 3 votos. Confirma que no se inventan votos, no se revela el sentido y no se reduce la mesa. Registra E10 como PENDIENTE DE DECISIÓN si conserva el bloqueo previsto. Si se detecta pérdida o divulgación de datos, abre un defecto independiente. E10 no autoriza dejar otros casos sin ejecutar.
3. Ejecuta recovery y registra R1–R4 con procesos de API realmente distintos y PostgreSQL intacto. Confirma que cada PID corresponde al proceso propio. Verifica apertura tras reinicio, notas parciales, reanudación, votos pendientes de anuncio, preferencias en la final y avance único. No sustituyas reinicios por refrescos de página.
4. **R5 nuevo.** En una copa adicional con rondas de entradas, interrumpe la API durante la segunda ronda después de una entrada confirmada y con la salida abierta. Comprueba ronda, formato, orden de apertura, entradas restantes, juez y planilla tras reanudar. El enlace anterior debe caducar porque la dirección se mantiene en memoria. Reabre la consola desde la interfaz, genera una nueva salida, verifica el estado y termina el cruce.
5. **R6 nuevo.** Repite un reinicio con todos los votos confirmados y anuncio manual pendiente. Abre una emisión nueva tras reiniciar. Comprueba que no se filtra el resultado ni durante la pausa ni al reanudar. Solo después del anuncio debe aparecer un vencedor. Verifica una única clasificación.

### Orden operativo de comandos

Sustituye el identificador de ejemplo por uno nuevo en cada intento. Las instrucciones de la fase 2 son la referencia de arranque. Ejecuta primero los controles de proyecto con PostgreSQL descartable y sin servidores de desarrollo activos que interfieran. Después inicia web y API propias para las pruebas de navegador.

```powershell
pnpm lint
pnpm typecheck
pnpm --filter @freestyle/server test
pnpm build
pnpm check
```

Con web y API disponibles, ejecuta secuencialmente:

```powershell
node scripts/verify-jury-browser.cjs
node scripts/verify-tournament-jury-browser.cjs --scenario main --run-id m03-main-01
node scripts/verify-tournament-jury-browser.cjs --scenario ui-public --run-id m03-ui-01
node scripts/verify-tournament-jury-browser.cjs --scenario edges --run-id m03-edges-01
```

Detén exclusivamente tu API, deja la web y PostgreSQL disponibles y verifica que el puerto de API esté libre. recovery administra su propio proceso. Integra R5 y R6 en recovery o documenta el comando adicional si se ejecutan por separado.

```powershell
node scripts/verify-tournament-jury-browser.cjs --scenario recovery --run-id m03-recovery-01
```

Registra códigos de salida reales. Si utilizas tuberías, conserva el código del proceso original. Ante EPERM de Vitest usa TEMP y TMP de proceso en una carpeta aislada bajo .turbo. Si una regresión exige cambios, repite los casos afectados y deja una ejecución completa de ui-public y verificaciones globales sobre el código final. Conserva fallos originales y repeticiones por separado. Evita repetir bloques verdes sin cambios relevantes.

## F · Correcciones y evidencia

- **P0** incluye ganador incorrecto, filtración privada, control sin permiso, pérdida de votos confirmados o clasificación duplicada.
- **P1** incluye imposibilidad de completar el flujo normal desde la interfaz, bloqueo no contemplado, recuperación incorrecta, entradas erróneas, fallo de anuncio o salida pública inutilizable.
- **P2/P3** cubren deficiencias visuales o mensajes que permiten completar el flujo. Eleva la prioridad si impiden operar.
- Para cada fallo, guarda la reproducción mínima, resultado esperado y obtenido, determina si pertenece al producto, a la automatización o al entorno, añade una regresión cuando proceda, aplica el arreglo mínimo y repite. No debilites comprobaciones ni sustituyas un fallo visual con éxito por API. Si falta una regla de negocio, registra la pregunta y sigue con trabajo independiente.
- Guarda material bruto en .turbo/jury-tournament/<run-id>/ ignorado. Versiona solo resúmenes depurados en docs/producto/evidencia/jurado-torneos/fase-3/<run-id>/. Excluye .env, respaldos, enlaces con fragmentos, portapapeles, cookies, tokens, identificadores de sesión, notas privadas, cuerpos de solicitudes sensibles y trazas sin revisión. Las capturas deben mostrar solo datos ficticios seguros.
- Mínimos de evidencia visual: R1 y R2 distintas en configuración, resumen previo, excepción de fase, panel de cinco y tres jueces, proyección, streaming transparente, espera de anuncio, réplica, pausa, cuadro, coronación y resultado en móvil. Incluye evidencia operativa de permisos, revocación y PID antes/después de R1–R6.
- En MATRIZ.md usa una fila por ID y, si hay variantes esenciales, subfilas identificadas. Columnas obligatorias: ID, ejecución, SHA probado, vía, estado, esperado, observado, evidencia relativa, defecto, prioridad, commit de arreglo y repetición. Estados únicos: PASA, FALLA, BLOQUEADO, NO EJECUTADO y PENDIENTE DE DECISIÓN. No asignes PASA a una fila con una variante obligatoria incompleta. Cuenta solo filas principales y separa configuración técnica, funcionales, regresiones y controles globales.
- Incluye A01–A06, B01–B04, U01–U14, C1–C4, S1, S2, F, P01–P14, M01–M12, E01–E15, R1–R6 y G01–G06. G01 lint, G02 typecheck, G03 suite servidor, G04 build, G05 check y G06 control 1vs1. Revisa que los IDs no se repitan, que todos tengan estado y que las rutas de evidencia existan. Corrige discrepancias antes de cerrar.
- INFORME.md debe indicar SHAs de ambas ramas y de la integración, entorno, comandos reproducibles, cobertura real por navegador/API/socket, diferencias con fase 2, defectos y repeticiones, limitaciones, decisiones pendientes y dictamen. Actualiza INDEX.md y CAMBIOS.md. No sustituyas los informes históricos.
- Revisa git diff --check, archivos preparados y ausencia de secretos. Crea commits descriptivos y sube únicamente la rama de integración al remoto configurado. Comprueba que el SHA remoto corresponde al final local. Deja la rama lista para revisión, sin despliegue ni fusión en producción. Limpia solo procesos y datos propios una vez guardada la evidencia.

## G · Cierre obligatorio

Aplica el primer criterio que corresponda.

1. **NO APTO** si queda cualquier P0 o P1 abierto, incluso si faltan pruebas.
2. **VALIDACIÓN INCOMPLETA** si faltan pruebas obligatorias o evidencia, hay bloqueos técnicos o falla alguna verificación global.
3. **APTO EN EL ALCANCE VALIDADO** solo si los recorridos obligatorios y verificaciones pasan, las dos ramas están contenidas, no hay P0/P1 abiertos y E10 como máximo permanece pendiente por la política descrita. Declara explícitamente el riesgo operativo de ausencia definitiva de juez. No prometas preparación de infraestructura de producción.

Responde al usuario en español, máximo 250 palabras. Indica dictamen, recuentos por categoría, defectos críticos y altos, resultado del build, verificación de privacidad pública, estado de E10, enlaces al informe y matriz, rama, commits y push, y siguiente acción concreta. No pegues logs ni repitas el plan. No declares éxito por el número de pruebas unitarias.

## Reanudación si se corta el contexto

Lee este documento, PROGRESO.md, MATRIZ.md y el estado Git actual. Recupera la rama de integración. Revisa qué casos cuentan con evidencia válida para ese código y continúa con el primer pendiente. No vuelvas a fusionar commits ya integrados ni uses IDs de ejecución anteriores. Si falta un archivo de progreso, reconstruye el estado desde Git y la evidencia local. Sigue hasta completar la misión o agotar las acciones independientes posibles.
