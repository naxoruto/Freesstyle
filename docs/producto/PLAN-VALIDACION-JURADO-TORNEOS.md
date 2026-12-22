# Freestyle Arena · Validación del jurado en torneos

Documento de entrega a otra IA. Referencia inicial `1b357e3`. Este plan describe trabajo pendiente. Ningún escenario figura como aprobado por el hecho de estar escrito aquí.

## Instrucción para la IA ejecutora

> Trabaja en el repositorio Freestyle Arena. Lee este documento completo y las instrucciones vigentes del proyecto. Ejecuta los bloques 0 a 4 en orden. Automatiza el recorrido, reproduce los fallos, corrige los defectos de comportamiento confirmado y vuelve a probarlos. Documenta qué comprobaste con navegador, API, sockets y base de datos. Entrega evidencias y un punto de reanudación. Para el bloque 5 prepara especificaciones y propuestas. Implementa solo las mejoras que el responsable haya aprobado expresamente. Si falta una decisión, explica sus opciones y continúa con los casos independientes. No publiques ni despliegues la aplicación.

**Meta verificable.** Completar siete enfrentamientos de ocho MC hasta un campeón único. Comprobar que una excepción temporal cambia la mesa y el método, que las preferencias vuelven después y que una interrupción conserva los datos confirmados sin adelantar el resultado.

**Reglas de trabajo.** Respeta AGENTS.md. Conserva cambios ajenos. Usa datos ficticios y servicios locales aislados. No adjuntes secretos, enlaces personales, cookies, sesiones, archivos de entorno ni trazas sin depurar. No modifiques la base habitual. Si el código cambió desde la referencia, registra la diferencia y adapta los selectores. Mantén los criterios de aceptación salvo decisión documentada.

## 0. Preparar un entorno reproducible

1. Lee `INDEX.md`, `docs/producto/CAMBIOS.md`, `docs/ENTORNO_LOCAL.md` y `docs/RECUPERACION_BATALLAS.md`. Revisa el estado de Git y registra rama, commit, sistema, Node, pnpm y Chrome. Identifica cambios previos. Usa el prefijo codex/ si creas rama.
2. Sigue la guía local para Node 22, pnpm 9.12.0 y dependencias bloqueadas. Verifica Docker y el PostgreSQL descartable del proyecto en 127.0.0.1, puerto 55433. Confirma también nombre de base y contenedor. Configura DATABASE_URL solo en los procesos de prueba según la guía. Si no puedes demostrar el aislamiento, detén las escrituras y sigue con revisión estática.
3. Aplica las migraciones a esa base siguiendo la guía. Con el entorno aislado, ejecuta `pnpm typecheck` y `pnpm --filter @freestyle/server test`. Guarda los fallos iniciales para distinguir regresiones. No ejecutes pruebas que borran registros a la vez que la simulación.
4. Inicia API y web en dos consolas PowerShell desde la raíz. La primera debe tener la conexión descartable ya configurada. Comprueba que los puertos estén disponibles y registra los procesos iniciados para detener solo esos procesos.

```powershell
# API
$env:WS_PORT='3911'
$env:ALLOWED_ORIGINS='http://127.0.0.1:3910'
apps/server/node_modules/.bin/tsx.cmd apps/server/src/index.ts
```

```powershell
# Web
$env:NEXT_PUBLIC_WS_URL='http://127.0.0.1:3911'
$env:SERVER_INTERNAL_URL=$env:NEXT_PUBLIC_WS_URL
apps/web/node_modules/.bin/next.cmd dev apps/web -H 127.0.0.1 -p 3910
```

5. Comprueba que la web carga, la API responde y un cliente recibe eventos. Revisa cómo `scripts/verify-jury-browser.cjs` resuelve playwright-core y Chrome. Si falta la dependencia, instálala localmente en el directorio temporal indicado por el script y registra su versión. Ejecuta `node scripts/verify-jury-browser.cjs` como control 1vs1. Si falla, aísla el problema antes de atribuirlo al torneo.
6. Crea un identificador de ejecución y una carpeta local ignorada por Git para capturas depuradas e informe de trabajo. Conserva un resumen versionable sin datos de sesión.

**Salida.** Versión y entorno registrados, base aislada verificada y línea base reproducible. Deja explícitos los bloqueos de infraestructura.

## 1. Construir la simulación

### 1.1 Puntos de entrada

| Tarea | Archivos que revisar |
|---|---|
| Configuración, enlaces y acceso a cruces | `apps/web/src/app/tournament/page.tsx`, `apps/web/src/components/TournamentJury.tsx` |
| Sala, preparación, votos y diseños | `apps/web/src/app/battle/[id]/page.tsx`, componentes `BattleLobby.tsx`, `Jury.tsx`, `FmsSheet.tsx` |
| HTTP, sockets y avance de ganador | `apps/server/src/index.ts`, `apps/server/src/security/socketPayload.ts` |
| Preferencias, permisos y recuperación | En `apps/server/src/rooms/`, revisar `tournamentRoom.ts`, `tournamentPersistence.ts`, `battleRoom.ts`, `battlePersistence.ts` y `jury.ts` |
| Fases, métodos y criterios | `packages/shared/src/duel.ts`, `packages/shared/src/types.ts` y funciones importadas por el jurado |

### 1.2 Actores y datos

Crea ocho contextos de navegador aislados. Mantén cada contexto durante todo el torneo. Un contexto representa una identidad. Los ocho MC son inscripciones presenciales, sin sesiones digitales. Prueba el rol digital de MC por separado en el control 1vs1.

| Actor | Pantalla en píxeles CSS | Elección en cuartos |
|---|---|---|
| Organizador | 1440 × 900 | Crea el cuadro y abre las salas |
| Host | 1366 × 768 | Controla turnos y anuncia |
| J1 Alba | 390 × 844 táctil | FMS, primero automática táctil, luego compacta manual |
| J2 Bruno | 900 × 1024 táctil | FMS, primero automática compacta, luego profesional manual |
| J3 Cata | 1366 × 900 | Rondas ganadas |
| J4 Dante | 390 × 844 táctil | Puntaje acumulado |
| J5 Eva | 1440 × 900 | Voto libre |
| Público | 360 × 800 táctil | Observa cuadro y resultado |

Comprueba también FMS automática en escritorio con J2 antes de fijar su vista. Verifica 767/768 y 1199/1200 px, rotación y «Usar automático». En cada cambio conserva las notas. Identifica los dispositivos emulados como tales.

### 1.3 Automatización a entregar

1. Crea `scripts/verify-tournament-jury-browser.cjs` reutilizando patrones del comprobador 1vs1. Define opciones propuestas `--scenario main`, `--scenario recovery` y `--scenario edges`. Documenta prerrequisitos y comandos realmente implementados.
2. Divide el script en preparación, creación, entrada, preparación de jueces, puntuación, confirmación, anuncio, validación del cuadro y limpieza. Usa selectores por rol y nombre. Espera condiciones observables con límite y diagnóstico, evitando pausas fijas. Falla con código distinto de cero ante una aserción incumplida.
3. Haz el recorrido principal desde la interfaz. Si alguna opción solo existe por API, compruébala por esa vía en un escenario separado, registra la brecha y deja pendiente su validación visual. Puedes acelerar turnos por el socket autorizado del host indicando qué omitiste. Completa al menos una batalla con controles normales.
4. Comprueba el estado que recibe cada cliente, además del texto visible. Guarda solo indicadores permitidos, como cantidad de planillas recibidas y presencia de vista previa. Nunca copies el contenido privado de otra sesión al informe.
5. Usa un torneo nuevo por escenario destructivo. Los resultados esperados se fijan antes de ejecutar. No calcules el resultado de referencia llamando a la misma función que se prueba.

## 2. Ejecutar un torneo completo

### 2.1 Configurar

1. Crea una copa de eliminación simple con cupo ocho, orden manual y titulares A, B, C, D, E, F, G y H. Confirma la lista y comprueba los emparejamientos antes de iniciar. Si la interfaz exige sorteo, reordena y confirma el cuadro.
2. Define tres rondas, mayoría individual, voto secreto, anuncio manual y una réplica permitida. Comprueba qué opciones quedaron efectivamente guardadas en la sala. Registra cualquier diferencia entre configuración y ejecución.
3. Guarda la mesa base J1 a J5. Solo en semifinales asigna J1, J3 y J5 con voto libre obligatorio. Deja la final sin excepción. Recarga y compara los datos. Obtén un enlace individual por juez y ábrelo en su contexto correspondiente antes de comenzar.
4. Inicia el torneo. Verifica que solo aparecen cuatro cruces jugables. Entra desde el cuadro como organizador, asigna el host por el flujo de roles y conecta al público. Usa «Juzgar como» para cada plaza. Verifica los dos MC y su orden en cada sala.

### 2.2 Guion de resultados

Los marcadores son votos definitivos en el orden de los MC, no puntos de planilla. En cada fila, asigna al primer MC los primeros N jueces de la mesa activa y al segundo los restantes. En C3 usa primero el reparto especial indicado.

| Caso | Cruce | Mesa | Marcador | Efecto esperado |
|---|---|---|---|---|
| C1 | A contra B | Cinco | 3–2 | A ocupa su plaza en S1 |
| C2 | C contra D | Cinco | 1–4 | S1 queda A contra D |
| C3 | E contra F | Cinco | Réplica y 3–2 | E avanza una sola vez |
| C4 | G contra H | Cinco | 0–5 | S2 queda E contra H |
| S1 | A contra D | Tres | 2–1 | A pasa a la final |
| S2 | E contra H | Tres | 1–2 | H pasa a la final |
| F | A contra H | Cinco | 3–2 | A campeón, torneo terminado |

Para cada juez FMS completa todas las casillas requeridas con 3 para el MC elegido y 1 para el otro. Para rondas y suma usa 8 frente a 4 en cada ronda. Invierte los valores al elegir al segundo MC. Para voto libre selecciona directamente. Comprueba el veredicto sugerido antes de confirmar. En C3 reparte inicialmente J1 y J2 por E, J3 y J4 por F y J5 por réplica. Verifica que no hay mayoría ni avance. Anuncia la réplica y vota libremente 3–2 en la nueva instancia.

### 2.3 Repetir en cada cruce

1. Comprueba que la nueva sala arranca sin notas ni votos y exige preparación individual. Deja una plaza pendiente, intenta iniciar y verifica el bloqueo. Completa la mesa y comienza.
2. En C1 configura los métodos y vistas. Desde C2 comprueba las preferencias antes de tocar controles. En semifinales verifica que J2 y J4 quedan fuera y los tres integrantes activos tienen el método fijado. En la final verifica el retorno de los cinco, incluidos FMS y la vista compacta de J1, profesional de J2 y rondas de J3.
3. Puntúa por turno. Tras cada confirmación comprueba que el progreso aumenta una vez. Antes del último voto comprueba que nadie dispone del ganador. En secreto, ningún cliente debe recibir planillas ajenas. Al completar, solo quien puede anunciar recibe la vista previa.
4. Antes del anuncio verifica desde otra sesión que el cuadro no ha avanzado. Anuncia con el host. Compara marcador, ganador, identidad del clasificado y siguiente cruce. Actualiza el cuadro y vuelve desde la sala. Confirma que el mismo resultado no genera dos plazas.
5. Guarda captura móvil de la planilla y de la espera, captura del cuadro tras cada fase y registro depurado de eventos. Comprueba teclado, foco, etiquetas, controles táctiles y que se puede confirmar sin recorte ni desplazamiento horizontal de página.

**Salida.** Siete cruces resueltos, una réplica dentro de C3, seis eliminaciones previas a la final y A como campeón tras la séptima. Comprueba el estado final al recargar y desde el público. No uses el botón de ganador manual para salvar un avance fallido.

## 3. Casos extremos y recuperación

Parte de un torneo nuevo o de una preparación reproducible para cada fila. Guarda el estado anterior, aplica una sola interrupción y compara el resultado con un control sin interrupción. Repite los casos de concurrencia con distinto orden de llegada.

| ID | Acción | Criterio de aceptación |
|---|---|---|
| E01 | Guardar 1, 3 y 5 plazas. Intentar 0, 2, 4, 6, alias vacíos o duplicados, fase inexistente y método inválido | Solo persisten combinaciones válidas. Una petición rechazada conserva la mesa anterior |
| E02 | Intentar editar como público y cambiar la mesa tras el inicio. Intentar marcar ganador manual en torneo con mesa | Rechazo sin alteración de configuración ni cuadro |
| E03 | Abrir el mismo enlace en dos contextos simultáneos y probar el de J4 en S1 | Una plaza por juez. El excluido no vota. La sesión legítima sigue operativa |
| E04 | Desconectar a J1 antes de iniciar y después de guardar media planilla. Recargar en el contexto original | Sin inicio con mesa incompleta. Regresa con idénticas notas confirmadas y una sola plaza |
| E05 | Desconectar a J2 tras votar. Reconectar y hacer doble clic en confirmar | Un voto registrado y cerrado. Sin edición posterior ni segundo recuento |
| E06 | Enviar al mismo tiempo los dos votos finales. Repetir el anuncio y recargar el cuadro | Un veredicto, una transición y un único cruce sucesor |
| E07 | Dejar una casilla vacía, marcar ronda futura, probar FMS 4,5 y una nota de ronda 11. Intentar votar fuera de fase | Rechazo sin perder notas válidas. Comprobar que 0 válido se distingue de vacío |
| E08 | Probar empate con réplica desactivada, última réplica y confirmación de la ronda anterior | Verificar la regla vigente de desempate antes de ejecutar. Sin voto obsoleto, bucle ni campeón arbitrario. Si falta regla, documentar decisión |
| E09 | Desconectar al host con anuncio pendiente. Probar anuncio del organizador y regreso del host | Solo el responsable habilitado puede anunciar. Al regresar el host no se duplica el avance |
| E10 | Desconectar permanentemente a un juez antes de empezar y luego en mitad de otra batalla | Registrar qué permite hoy la aplicación. Nunca inventar voto ni reducir la mayoría. Si falta sustitución, describir el bloqueo y proponer una política |
| E11 | Abrir dos salas de cuartos y alternar contextos. Cambiar preferencia de J1 en una sala y revisar J2 | Sin mezcla de votos, notas, identidades o resultados. Documentar el orden efectivo de preferencias si hay escrituras simultáneas |
| E12 | Repetir con anuncio automático y luego con voto en vivo | Automático avanza una vez. Comparar la visibilidad por rol con la regla de `jury.view`. Volver a secreto en otro torneo y descartar filtraciones |
| E13 | Elegir «Usar automático» durante una fase con FMS impuesto. Entrar en otra sala con otro ancho | El diseño vuelve a adaptarse y la imposición no sobrescribe el método individual anterior |
| E14 | Probar una copa sin mesa, otra con tercer puesto y otra de doble eliminación | Flujo clásico intacto. Tercer puesto con perdedores de semifinal. Verificar repesca, gran final y reinicio si corresponde, con sus excepciones. Rey de la pista queda fuera |
| E15 | Simular fallo de guardado en una prueba aislada del repositorio de datos y reintentar | No mostrar éxito falso. Comparar memoria y datos tras recarga. La siguiente escritura válida debe poder completarse |

**Sustitución de jueces.** La sustitución de un MC inscrito y la excepción configurada antes del torneo son operaciones distintas de cambiar un juez en plena batalla. Si existe una política aprobada, prueba sustitución antes de puntuar, con notas parciales y después de votar. Si falta, presenta opciones para conservar o invalidar el voto, quién autoriza y qué queda auditado. No transfieras notas privadas a un suplente.

### Reinicios reales con PostgreSQL descartable

1. Repite en cuatro puntos independientes. R1 con el cuadro creado y una sala aún sin abrir. R2 a mitad de una ronda después de confirmar el guardado de notas. R3 con todos los votos y anuncio pendiente. R4 después de las semifinales, antes de entrar en la final.
2. Registra identificadores ficticios de cruce, fase, ronda, reloj, mesa, progreso y resultado público. Verifica las preferencias desde cada sesión autorizada. Mantén abiertos los contextos.
3. Detén solo la API de prueba. Reiníciala con la misma base y puerto, sin recrear torneo ni cargar semillas. Espera la reconexión. Contrasta los datos recuperados con los registrados.
4. En R1 comprueba que el organizador abre la sala y funcionan los enlaces. En R2 exige pausa y reanudación explícita del organizador conforme al contrato de recuperación. En R3 verifica secreto, permisos y anuncio único. En R4 comprueba que vuelven las preferencias y que no hay votos heredados.
5. Completa el cruce y verifica el avance. Separa las ediciones pendientes de las confirmadas por servidor. Una recarga del navegador por sí sola no demuestra recuperación del backend.

## 4. Corregir, verificar y entregar

1. Clasifica cada caso como PASA, FALLA, BLOQUEADO o PENDIENTE DE DECISIÓN. Si una evidencia falta, indica qué parte quedó sin verificar. No mezcles la ejecución original con la posterior a una corrección.
2. Asigna prioridad. P0 para ganador incorrecto, divulgación de votos privados, permisos indebidos o pérdida de datos confirmados. P1 para torneo bloqueado, reconexión fallida o preferencias incorrectas. P2 para problemas visuales con alternativa funcional. Eleva a P1 si impiden votar.
3. Ante un fallo, conserva la reproducción mínima, documenta causa, añade una prueba que falle antes del arreglo, corrige la capa responsable y repite el caso, el cruce afectado y el principal si cambió la lógica común. No rebajes aserciones para obtener un pase.
4. En el entorno descartable ejecuta `pnpm check` con los servicios de desarrollo detenidos si interfieren con el build. Ejecuta por separado los escenarios de navegador con servicios activos. Informa los comandos reales y resultados. Repite el control 1vs1 si modificaste código compartido.
5. Entrega el script, instrucciones reproducibles, pruebas de regresión y un informe en `docs/producto/INFORME-JURADO-TORNEOS.md`. Incluye capturas depuradas o sus rutas, limitaciones, decisiones abiertas y el primer paso pendiente. Actualiza índice y cambios según corresponda. Revisa el diff y los archivos nuevos, confirma que no haya secretos, haz commit descriptivo y push conforme a AGENTS.md.
6. Cierra contextos, detén servicios iniciados para la prueba y limpia únicamente los registros de la ejecución identificada. Conserva evidencia depurada. No borres volúmenes ni datos compartidos.

**Criterio para recomendar el lanzamiento.** Recorrido principal y R1–R4 reproducibles, casos de secreto y duplicación aprobados, sin P0 ni P1 abiertos. Si un caso crítico está bloqueado, el dictamen es «validación incompleta». Informa por separado modalidades no probadas.

Plantilla para cada ejecución o para retomar el trabajo en otra sesión:

```text
Ejecución / fecha / commit / entorno / semilla u orden del cuadro
Caso / dispositivo / rol / vía de prueba / precondiciones
Acciones / resultado esperado / resultado observado / estado
Evidencia depurada / prioridad / causa / corrección y commit
Repetición y resultado / limitación / siguiente acción concreta
```

## 5. Mejoras posteriores propuestas

Prepara una ficha por mejora. Incluye problema observado, usuario afectado, flujo móvil y escritorio, datos necesarios, permisos, alternativas, esfuerzo, dependencia y prueba de aceptación. Registra la decisión de producto antes de cambiar el comportamiento. El orden recomendado prioriza la operación en directo y deja la publicación de datos para cuando estén definidos los permisos.

| Orden | Entrega propuesta | Pasos y comprobación |
|---|---|---|
| M1 | Panel del organizador | Diseñar vista de fase y cruces, estado de conexión, preparación, votos recibidos y anuncio pendiente. Añadir estados sin conexión y última actualización. Probar cinco jueces, caída y retorno del host. Los indicadores deben coincidir con la sala sin revelar votos secretos |
| M2 | Historial del juez | Definir identidad entre salas, acceso, plazo de conservación y alcance del secreto. Prototipar filtros por torneo, fase y réplica. Comprobar que J1 ve solo su historial permitido y J2 no puede consultarlo. No deducir identidad global por alias |
| M3 | Estadísticas por MC | Definir victorias, derrotas, réplicas y denominadores. Separar escalas FMS, rondas y voto libre. Contrastar con el cuadro de prueba. A tiene tres victorias, H dos victorias y una derrota. La réplica de C3 no suma una batalla adicional |
| M4 | Exportación de resultados y planillas | Acordar formatos y destinatarios. Proponer CSV de resultados y PDF de planillas autorizadas. Validar siete cruces, acentos, manejo de campos que una hoja de cálculo podría interpretar como fórmulas y exclusión de datos privados. Rechazar descargas sin permiso |
| M5 | Pantalla pública | Prototipar vista 16:9 de MC, fase, reloj, espera, réplica y campeón. Usar únicamente datos públicos. Probar reconexión y legibilidad a distancia. Durante R3 debe permanecer en espera hasta el anuncio |

**Secuencia para cada mejora aprobada.** Diseña una maqueta con datos ficticios, valida los estados críticos, define el contrato de datos y permisos, implementa el cambio mínimo, prueba en móvil y escritorio y repite los casos de regresión relacionados. Actualiza el informe con lo aprobado, lo entregado y lo pendiente. Si solo se autorizó la planificación, termina con las fichas y las decisiones necesarias.
