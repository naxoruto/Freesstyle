# 1. Batalla individual

## Configuración guiada — decisión del 28 de noviembre de 2026

**Confirmado; pendiente de diseño completo e implementación.** Quien crea la batalla (administrador u organizador) configura mediante pasos con «Siguiente» y opciones preseleccionadas. Al terminar llega al lobby, donde puede volver a cambiar la configuración antes de iniciar. Este recorrido sustituye, para el nuevo diseño, la recomendación histórica de configurar solamente después de crear la sala.

El alcance solicitado incluye las reglas de batalla de 1vs1 y torneo. El usuario pide una interfaz ordenada, menos técnica y con más explicaciones. Quedan por definir los pasos, las opciones y las preselecciones restantes; los valores ya confirmados se detallan en esta sección y en la especificación. La elección del método de cada juez se mantiene aparte.

**Configuración por ronda, confirmada:** el organizador elige la cantidad de rondas, con un máximo de **5 por batalla** (confirmado el 29/11), y configura de forma independiente el formato y la cantidad de entradas de cada una. En el paso «Rondas» se muestra solo el resumen, sin botones «Editar» por ronda; se accede al diseño mediante «Siguiente». Se conserva la revisión y la edición posterior desde el lobby antes de iniciar. No imponer un único formato o número de entradas a todas las rondas. Se confirma que «formato» abarca tanto intercambio como contenido, separados en el configurador. Las opciones y restricciones se detallan a continuación; las preselecciones restantes siguen abiertas. El contrato y las tablas de puntuación deberán contemplar las diferencias entre rondas cuando se prepare la implementación.

El recorrido de creación del torneo conserva la inscripción guiada y la confirmación de titulares ya acordadas; este cambio no autoriza saltarlas. Compartir las piezas de configuración conforme al catálogo UI.

### Intercambio, patrones y contenido — ampliación del 28/11

**Confirmado por el usuario, sin implementación todavía.** Cada ronda tiene tres elecciones diferenciadas. El orden definitivo aprobado es Contenido → Intercambio → Cantidad de patrones, dentro de cada ronda. Sustituye la indicación anterior de elegir primero la cantidad de patrones.

| Elección | Opciones y reglas confirmadas |
|---|---|
| Contenido | Libre, Con concepto/temática, Easy Mode, Hard Mode y Deluxe; Random Mode como prueba variable de las plantillas FMS. Con imagen queda para el futuro. |
| Intercambio | 4x4, 8x8, 12x12 (30 segundos por intervención, alternando A → B → A → B…) y 16x16 (1 minuto por intervención). Se confirma que 16x16 recorre A → B → B → A, con un minuto en cada intervención: cuatro minutos de rap en total (dos por MC), sin contar pausas. En 12x12 no se impone la inversión B → A de la vuelta del 16x16; se mantiene la alternancia entre MC. |
| Cantidad de patrones | 1, 2, 3, 4 o 5, con restricciones según intercambio. En 4x4, solo 3, 4 o 5 como regla general, con la excepción confirmada de 7 entradas por MC en el Deluxe antiguo; en 16x16, obligatoriamente 1 y con ida y vuelta en orden A → B → B → A. No asumir que ese «1» elimina la vuelta. |

**Cómo se cuenta, confirmado:** en 4x4, 8x8 y 12x12, N patrones significa N intervenciones de cada MC, alternadas. Tres patrones producen A → B → A → B → A → B: tres intervenciones por MC y seis en total. Se conserva la excepción del 16x16: selector fijo en 1 con cuatro intervenciones A → B → B → A. Se confirma mostrar los formatos incompatibles con la cantidad seleccionada: visibles, deshabilitados y con una explicación del requisito. Ejemplos: «4x4 requiere al menos 3 patrones» y «16x16 requiere 1 patrón e incluye ida y vuelta». No sustituir esta regla por ocultarlos ni cambiar automáticamente la cantidad para habilitarlos.

Contenido definido por el usuario:

- **Libre:** solo rapean.
- **Con concepto/temática:** se confirma un único concepto compartido por ambos MC durante toda la ronda de 4x4, 8x8 y 12x12, sin cambiarlo para cada nuevo par A → B ni para cada casilla FMS. El 29/11 se confirma mantener la excepción de 16x16: un concepto compartido durante la ida A → B y otro concepto compartido durante la vuelta B → A, con cambio en el corte entre ambas. Se mantienen las seis casillas FMS por minuto.
- **Easy Mode:** una palabra cada 10 segundos. Disponible en 4x4, 8x8, 12x12 y 16x16. El 29/11 se confirma que cada intervención comienza con una palabra nueva y reinicia el intervalo completo de 10 segundos; el MC no hereda el tiempo restante de la palabra anterior.
- **Hard Mode:** palabras cada 5 segundos. Disponible en 4x4, 8x8, 12x12 y 16x16. El 29/11 se confirma que cada intervención comienza con una palabra nueva y reinicia el intervalo completo de 5 segundos.
- **Random Mode:** nombre reservado desde el 29/11 para la prueba de estímulo variable de FMS, diferenciada del Easy de palabras cada diez segundos. Las pruebas disponibles y su selección se concretan con las plantillas.
- **Deluxe general y moderno:** 4x4; las primeras dos intervenciones de cada MC son a capella y todas las restantes continúan en 4x4 libre con base. Son dos intervenciones a capella por MC, no dos entre ambos. Se mantiene el rango de 3 a 5 por MC para esta variante. **Excepción confirmada el 29/11 — Deluxe antiguo:** 7 entradas por MC, las primeras 3 a capella y las 4 restantes con beat, en 4x4; 14 intervenciones entre ambos. Esta excepción debe representarse en el editor y los contratos, sin recortarla a cinco ni aplicar el reparto moderno de dos a capella. El máximo de 5 rondas por batalla se mantiene.
- **Con imagen:** funcionalidad futura; no habilitarla como si estuviera disponible.

**Corte entre ida y vuelta, confirmado:** en 16x16 hay una pausa entre A → B y B → A para cambiar el beat y el concepto antes de empezar la vuelta. Secuencia: A → B → corte → B → A. Los cuatro minutos de rap no incluyen ese corte. Se confirma que la app permanece en espera hasta que el host o el organizador pulse «Iniciar vuelta», una vez preparados el beat y el nuevo concepto. El reloj de la siguiente intervención empieza al iniciar la vuelta con B; el corte no avanza automáticamente por una duración fija. La integración de audio sigue sin diseñar.

**Nuevo sorteo de concepto, solicitado:** añadir un botón para seleccionar otro concepto cuando ninguno de los dos MC conozca el mostrado. Se confirma que solo el host y el organizador pueden accionar ese botón; el rol de MC por sí solo no lo permite. Se confirma que solo puede usarse antes de que el primer MC empiece a rapear con ese concepto. Una vez iniciado su uso, queda bloqueado también entre los turnos de los MC o durante una pausa. Para el concepto nuevo de la vuelta del 16x16, puede usarse durante el corte antes de que B comience. No reinicia intervenciones ni puntuaciones. Se aprueba que el host también pueda elegir el concepto mediante ambas opciones: buscar y seleccionar uno del catálogo o escribir un concepto propio. Mantener la elección antes de que el primer MC empiece a usar ese concepto, conforme a la regla de cambio ya acordada. Estas capacidades están aprobadas y pendientes de implementación.

**Orden aprobado:** elegir la cantidad de rondas y, dentro de cada ronda, Contenido → Intercambio → Cantidad de patrones. El contenido permite explicar las restricciones (por ejemplo, Deluxe requiere 4x4) y el intercambio determina las cantidades válidas (16x16 requiere 1 e incluye ida y vuelta). Mantener opciones incompatibles visibles, deshabilitadas y explicadas. El diseño completo y su implementación siguen pendientes.

**FMS siempre por patrón, confirmado:** la votación clásica FMS puntúa cada patrón con su propia casilla, también dentro de las intervenciones largas. En 16x16, cada minuto se divide en 6 casillas, cantidad confirmada por el usuario; no recibe una única nota global por minuto. Distinguir la cantidad configurada para organizar intervenciones de la cantidad de patrones puntuables que contienen. Se mantienen escala 0–4 en pasos de 0,5 y Escena/Flow por MC para toda la ronda. En el recorrido completo A → B → B → A son 12 casillas por MC (dos minutos de seis casillas) y 24 entre ambos, aparte de Escena y Flow. Por la suma ya aprobada, el máximo de esta ronda es 56 puntos por MC: 12 × 4 + 4 + 4. Se confirma 12x12 con 3 casillas por intervención de 30 segundos: con N intervenciones por MC, son 3 × N casillas por MC y ronda. Escena y Flow se mantienen una vez por MC para toda la ronda. Se confirma 8x8 con 2 casillas por intervención: con N intervenciones, cada MC tiene 2 × N casillas en la ronda, más Escena y Flow una vez. Se confirma 4x4 con 1 casilla por intervención: N intervenciones producen N casillas por MC y ronda.

| Intercambio | Casillas FMS por intervención | Casillas por MC en toda la ronda |
|---|---|---|
| 4x4 | 1 | N |
| 8x8 | 2 | 2 × N |
| 12x12 | 3 por cada turno de 30 segundos | 3 × N |
| 16x16 | 6 por cada minuto | 12, con las dos intervenciones obligatorias por MC |

N corresponde a las intervenciones configuradas por MC en 4x4, 8x8 y 12x12. El 16x16 mantiene su excepción ya acordada. A las casillas se suman Escena y Flow una vez por MC para toda la ronda.

**Pendiente de precisar, una cuestión a la vez:** combinaciones restantes de contenido/intercambio; preselecciones restantes y presentación del recorrido guiado; tratamiento de un formato ya seleccionado que se vuelve incompatible al cambiar la cantidad de patrones. No deducir respuestas por el nombre del formato. Las nuevas definiciones deberán incorporarse a contratos por ronda, reloj, conceptos y puntuación antes de implementar el rediseño.

### Plantillas FMS y formatos personales — solicitud del 29/11

**Solicitado, pendiente de completar el diseño e implementar:** añadir plantillas denominadas «FMS antiguo» y «FMS moderno» y permitir que quien tenga cuenta cree, guarde y reutilice sus formatos con rondas, contenido y entradas. La propuesta previa de tres rondas libres como preselección no recibió aprobación y no se registra como valor inicial confirmado.

La [investigación con fuentes de Urban Roosters](../referencias/formatos-fms.md) documenta el bloque antiguo de minutos a sangre y la estructura moderna Random → ida → vuelta → Deluxe. El usuario confirma que «minutos a sangre» es el mismo bloque de minutos libres de ida y vuelta; no añadirlo como otro bloque independiente. Las composiciones base aprobadas para la app se detallan a continuación. Mantener identificada la referencia histórica sin presentar la adaptación como reproducción exacta de una edición oficial.

**Estructura de FMS antiguo confirmada el 29/11; pendiente de implementar:** conservar los seis bloques dentro del máximo de **5 rondas** agrupando Easy y Hard como dos fases de la primera ronda:

1. Easy Mode → Hard Mode, dos fases de una sola ronda.
2. Concepto/temática: un único tema compartido por ambos MC durante toda la ronda, confirmado el 29/11; no dividirla en dos fases temáticas. Base confirmada el 29/11: 4x4 con 4 entradas por MC, alternando hasta completar las cuatro de cada uno; abre quien corresponda según la alternancia entre rondas.
3. Random Mode: mismas reglas que el moderno, confirmado el 29/11.
4. Minutos a sangre (ida y vuelta).
5. Deluxe antiguo: 7 entradas por MC, primeras 3 a capella y 4 restantes con beat, en 4x4, confirmado el 29/11.

La agrupación es una adaptación de la app; no elimina bloques ni aumenta el máximo. **Puntuación clásica FMS confirmada el 29/11:** Easy y Hard tienen cada una sus propias notas de Escena y Flow por MC, además de las casillas de patrones correspondientes a esa fase. Se conserva la escala 0–4 en pasos de 0,5 y la suma directa. Es una excepción a los agregados únicos por ronda: no reemplazar ambas valoraciones por una sola pareja de notas para la ronda conjunta. **Duración y turnos confirmados el 29/11:** Easy: A durante 1 minuto y después B durante 1 minuto; Hard: A durante 1 minuto y después B durante 1 minuto. Total: 4 minutos de rap, con una sola intervención por MC en cada fase, sin otra vuelta dentro de ellas. Esta secuencia específica no hereda la vuelta obligatoria del 16x16 común; no cambia la secuencia de los minutos a sangre. Con las 6 casillas por minuto ya acordadas, cada MC tiene 6 patrones puntuables por fase; máximo derivado FMS de 32 puntos por fase y 64 en la ronda conjunta, incluyendo Escena y Flow separados. Pausa entre Easy y Hard confirmada el 29/11: al terminar Easy se espera a que el host o el organizador pulse «Iniciar Hard», para preparar el cambio de beat. La pausa no consume tiempo de rap; Hard comienza con A y no arranca automáticamente. Las composiciones base de la plantilla antigua están confirmadas; quedan por revisar su presentación y las opciones adicionales de personalización. La configuración, el reloj y la planilla deberán representar las fases dentro de una ronda; la maqueta actual aún no lo hace. El Deluxe antiguo tiene su configuración propia de 7 entradas por MC (3 a capella + 4 con beat). Pausa del Deluxe antiguo confirmada el 29/11: cuando ambos MC completan sus 3 entradas a capella (6 intervenciones en total), se espera a que el host o el organizador pulse «Iniciar con beat». La pausa no consume tiempo de rap; después continúan las 4 entradas con beat de cada MC, sin arranque automático ni reiniciar la ronda. Otras opciones de personalización siguen por concretar.

**Random Mode compartido, confirmado el 29/11; pendiente de implementar:** Random Mode del antiguo reutiliza las reglas del moderno: Easy Mode, Hard Mode o concepto/temática; el organizador puede elegir la prueba o sortearla entre esas tres antes de que los jueces pulsen «Estoy listo». Se conserva un intercambio común para las pruebas, elegible entre 4x4, 8x8, 12x12 y 16x16, con sus restricciones de entradas. Imagen y personajes contrapuestos quedan para una ampliación. Base de Random Mode confirmada el 29/11 para ambas plantillas: 8x8 con 4 entradas por MC, editable por el organizador antes de empezar. Opción inicial confirmada el 29/11 para ambas plantillas: «Sortear prueba», conservando la selección manual de Easy Mode, Hard Mode o concepto/temática. Preseleccionar el modo de sorteo no equivale a ejecutarlo al cargar la pantalla; la prueba se resuelve antes de «Estoy listo». Reutilizar la misma definición y los controles compartidos en ambas plantillas.

**Estructura de FMS moderno confirmada el 29/11; pendiente de implementar:** la plantilla de la app tiene **3 rondas**, en este orden: **Random Mode → Minutos a sangre (ida y vuelta) → Deluxe**. Ida y vuelta forman una sola ronda bajo las reglas del 16x16 ya acordadas, con corte A → B → corte → B → A; no contarlas como dos rondas adicionales. **Random Mode, elección confirmada el 29/11:** el organizador puede elegir la prueba o sortearla entre las disponibles. **Pruebas iniciales confirmadas el 29/11:** Easy Mode, Hard Mode y concepto/temática, tanto para elección como para sorteo. Imagen y personajes contrapuestos quedan para una ampliación. **Momento confirmado el 29/11:** la prueba debe quedar elegida o sorteada antes de que los jueces pulsen «Estoy listo», para que puedan revisar su planilla. Se conserva la invalidación de las confirmaciones de todos los jueces si después cambia el formato antes de empezar. **Intercambio común confirmado el 29/11:** Easy Mode, Hard Mode y concepto/temática comparten el mismo intercambio en Random Mode; no se configura uno diferente por prueba. **Intercambios admitidos, confirmado el 29/11:** el organizador puede elegir cualquiera de los cuatro (4x4, 8x8, 12x12 o 16x16), manteniendo el mismo para las tres pruebas. Se conservan los límites de entradas de cada intercambio, incluido el mínimo de 3 en 4x4 y el bloque obligatorio de ida y vuelta en 16x16. La elección libre del intercambio no fija una preselección de la plantilla. **Deluxe moderno confirmado el 29/11:** base de 4 entradas por MC en 4x4: las primeras 2 a capella y las 2 restantes con beat. El organizador puede ajustar el total entre 3 y 5 entradas por MC; se mantienen siempre las primeras 2 a capella y las restantes con beat. Pausa del Deluxe moderno confirmada el 29/11: cuando ambos MC completan sus 2 entradas a capella (4 intervenciones en total), se espera a que el host o el organizador pulse «Iniciar con beat». La pausa no consume tiempo de rap; después continúa el 4x4 con las entradas restantes de cada MC, sin arranque automático ni reiniciar la ronda. La base común de Random Mode ya está confirmada en 8x8 con 4 entradas por MC, editable antes de empezar; se confirma «Sortear prueba» como opción inicial, con elección manual disponible. Esta base corresponde a la adaptación de la app y no se atribuye como cifra oficial a todas las ediciones de FMS. Esta decisión no autoriza cambiar la prueba durante la batalla ni amplía por sí sola los permisos del host. La estructura no habilita contenido futuro ni impone el método de votación de una edición oficial.

**Nombres confirmados el 29/11:** Easy Mode corresponde a palabras cada diez segundos; Random Mode queda reservado para la ronda de estímulo variable. El usuario aprueba corregir la denominación anterior del diseño. La petición original incluye imagen, concepto, Easy, Hard y personajes contrapuestos. Se confirma después que la primera versión tendrá Easy, Hard y concepto/temática; imagen y personajes contrapuestos quedan para una ampliación y requieren diseño. No habilitar esos tipos solo por figurar en una plantilla ni cambiar las reglas aprobadas de los jueces a partir de las fuentes externas.

**Selector inicial confirmado el 29/11; pendiente de implementar:** antes del paso «Rondas», ofrecer tres opciones: **Formato rápido** (una base preseleccionada que se puede ajustar), **Plantillas FMS** (antiguo y moderno) y **Mis formatos** (los guardados en la cuenta). Continuar con el editor compartido por ronda y llegar al lobby editable. **Base rápida confirmada el 29/11:** 1 ronda libre, intercambio 4×4 y 4 entradas por MC, modificable antes de empezar. Las composiciones base de ambas plantillas FMS ya están confirmadas en los apartados anteriores. Acceso a «Mis formatos» confirmado el 29/11: si la persona no ha iniciado sesión, mostrar un mensaje y un botón «Iniciar sesión» para acceder a su biblioteca privada. La cuenta puede existir aunque la sesión no esté iniciada; no confundir este estado con una biblioteca vacía. Diseño registrado, pendiente de implementación. Biblioteca vacía confirmada el 29/11: con sesión iniciada y sin formatos guardados, mostrar «Crear mi primer formato» para abrir el editor compartido de rondas, contenido y entradas. Diseño registrado, pendiente de implementación. Nombre confirmado el 29/11: guardar un formato requiere un nombre obligatorio para reconocerlo en «Mis formatos», por ejemplo «Entrenamiento semanal». Rechazar un nombre vacío o formado solo por espacios. El nombre es una etiqueta de la biblioteca; la composición guardada sigue limitada a rondas, contenido, intercambio y entradas. Pendiente de implementación. Compartir formatos sigue abierto. El guardado depende de cuentas persistentes; no basta el nickname o la sesión de una sala.

**Alcance del guardado confirmado el 29/11:** guardar solo la composición de rondas: su contenido, intercambio y cantidad de entradas. Voto secreto/en vivo, forma de anuncio del ganador y límites/reglas de réplicas se configuran por batalla y quedan fuera de la plantilla. Cargar o actualizar un formato no cambia esos ajustes de la sala. La elección individual del método de cada juez se mantiene aparte.

**Uso y actualización confirmados el 29/11:** al aplicar un formato guardado, trabajar sobre una copia para la batalla que se prepara. Los ajustes de esa preparación afectan solo a esa batalla. El formato de la biblioteca se modifica únicamente al pulsar «Actualizar formato»; no guardar esos cambios automáticamente ni alterar otras salas que ya lo usaron. La actualización pertenece a la cuenta propietaria. Guardado de variantes confirmado el 29/11: al modificar un formato propio, ofrecer «Actualizar formato» para modificar el original y «Guardar como nuevo» para crear otro formato independiente en la biblioteca privada, conservando el original. El nuevo formato requiere nombre y guarda solo la composición de rondas, contenido, intercambio y entradas. Mantener los cambios de preparación limitados a esa batalla hasta una acción explícita de guardado; ninguna opción reconfigura otras salas que ya utilizaron el formato. Pendiente de implementación.

Gestión de «Mis formatos» confirmada el 29/11: la cuenta propietaria puede renombrar y eliminar sus formatos. Renombrar exige un nombre válido según la regla de nombre obligatorio. Eliminar requiere confirmación antes de efectuar el borrado y permite cancelar conservando el formato. Estas acciones solo afectan a la biblioteca propia; las batallas que ya aplicaron una copia conservan su configuración. Aplicar la propiedad del formato en interfaz y servidor. Decisión registrada, pendiente de implementación.

**Privacidad confirmada el 29/11:** los formatos propios guardados son privados por defecto y accesibles solo en la cuenta de su creador. Esa privacidad corresponde a la biblioteca personal; las reglas aplicadas en una batalla o torneo mantienen la visibilidad ya acordada para sus participantes.

**Propuesta visual para revisar el recorrido (29/11):** [configuración de rondas](../propuestas/configurar-rondas.html). Permite avanzar por rondas, ver restricciones con explicación, revisar reglas separadas, actualizar solo la composición de rondas y volver a editar desde un resumen de lobby. El paso «Rondas» no incluye «Editar» por ronda y permite hasta 5 rondas, según lo confirmado el 29/11. Sus cantidades iniciales son ilustrativas y no fijan preselecciones de producción. El selector FMS, la cuenta real y la edición modal en la aplicación no están integrados. La implementación deberá reutilizar las primitivas UI y `Dialog` para la edición desde el lobby. Verificada sintaxis y recorrido lógico con DOM simulado; la comprobación en navegador real no pudo ejecutarse en este entorno. Pendiente de revisión visual y aprobación del usuario.

### Moneda y apertura de rondas — confirmado el 29/11

Al inicio de la batalla se lanza una única moneda entre los dos MC. Quien gana el lanzamiento obtiene el derecho a elegir si empieza o contesta; ganar la moneda no obliga a empezar. Una vez elegido quién abre la primera ronda, la apertura se alterna entre rondas normales: si A abre la primera, B abre la segunda, A la tercera y así sucesivamente. No repetir la moneda en cada ronda normal. **Réplicas, corrección confirmada el 29/11:** al comenzar una réplica se realiza un nuevo sorteo de apertura; no continuar automáticamente la alternancia de las rondas normales. Se confirma el 29/11 que quien gana ese sorteo también elige empezar o contestar, igual que al inicio de la batalla.

Distinguir la identidad y el puesto de cada MC de su orden de intervención: no intercambiar sus identificadores ni sus puntuaciones para cambiar quién abre. Las secuencias A/B anteriores son ejemplos relativos al abridor y al respondedor de la ronda, no una obligación de que el puesto MC1 abra siempre. Si B abre una ronda de ida y vuelta, se juega B → A → corte → A → B. Easy y Hard siguen siendo dos fases de una misma ronda y mantienen el orden entre fases ya aprobado; no contarlas como dos rondas para alternar la apertura.

Decisión confirmada, pendiente de implementación. Registrar y recuperar la elección inicial y la apertura de cada ronda sin volver a lanzar la moneda tras una recarga o recuperación. **Moneda digital confirmada el 29/11:** el lanzamiento se realiza en la app y su resultado es visible para todos los participantes, incluidos MC, jueces, público, host y organizador. **Permiso confirmado el 29/11:** solo el host o el organizador pueden pulsar «Lanzar moneda». El permiso para lanzarla no transfiere el derecho del MC ganador a elegir empezar o contestar. Aplicar la autorización en interfaz y servidor, conservando un único lanzamiento inicial y evitando duplicados en cada sorteo autorizado de réplica. **MC presencial, confirmado el 29/11:** si el ganador de la moneda está presencial y sin dispositivo, el host o el organizador puede registrar en la app su decisión de empezar o contestar. La decisión sigue perteneciendo al MC ganador; el operador ingresa lo que este elige. Aplicar el permiso en interfaz y servidor. El sorteo de réplica conserva las mismas opciones de elección para su ganador y el registro asistido cuando ese MC es presencial sin dispositivo. Siguen pendientes los detalles visuales; estas decisiones aún no están implementadas.

## Decisiones del 23 de noviembre de 2026

Estado: cambios de producto confirmados, pendientes de especificación final e implementación. Esta sección prevalece sobre las recomendaciones anteriores de este documento.

### Acceso desde Inicio

1. Pulsar **Crear batalla**.
2. Elegir qué crear: **1vs1**, **torneo** o **Rey de la pista**.
3. Si se elige 1vs1, pedir el **nickname (nombre de MC)**.
4. Conservar el resto del recorrido actual: crear la sala, mostrar su código y confirmación, entrar al lobby, configurar, asignar roles e iniciar.

La selección del tipo de experiencia ocurre antes de pedir el nickname del 1vs1. Los detalles de los recorridos de torneo y Rey de la pista se definirán por separado. La propuesta anterior de entrar automáticamente al lobby no ha sido aprobada.

### Roles y modalidad de exhibición

| Rol o función | Regla acordada |
|---|---|
| MC | Dos participantes para el 1vs1 |
| Administración | Se conserva la administración de quien crea la sala |
| Juez | Necesario para la batalla juzgada; no se exige en exhibición |
| Host | Opcional |
| Público | Opcional |

Se podrá seleccionar **Exhibición**, una modalidad que no necesita juez ni puntaje de jueces. Los 1vs1 donde solo participan dos personas quedan como exhibición: pueden practicar, usar conceptos o batallar entre amigos sin que la ausencia de juez bloquee el inicio. La modalidad no cambia el formato de turnos, tiempos o conceptos por sí sola. El administrador puede ser también uno de los MC, como permite el modelo de roles actual; no se ha acordado asignarle ese puesto automáticamente.

**Confirmado:** nombre «Exhibición», selección de esa modalidad y ausencia de juez obligatorio y puntaje de jueces; los 1vs1 de solo dos personas son exhibiciones. El usuario confirmó que la exhibición termina **sin ganador oficial**. Conserva los turnos, tiempos y conceptos elegidos, sin una votación para decidir un vencedor.

El selector **«Batalla con jueces / Exhibición» estará dentro del lobby, junto al formato**. Si solo están los dos MC, quedará seleccionada Exhibición. Ubicación y selección confirmadas por el usuario el 23 de noviembre de 2026.

Si después se incorporan público, host o jueces, **se mantiene la modalidad elegida**. Solo el administrador puede cambiarla explícitamente antes de iniciar; la entrada de otra persona no transforma una exhibición en batalla juzgada. Regla confirmada por el usuario el 23 de noviembre de 2026.

La interfaz final de exhibición deberá comunicar que terminó sin presentar ganador, puntuación de jueces ni empate competitivo. El diseño visual de esa pantalla se concretará en la especificación.

Las recomendaciones que siguen documentan una revisión anterior; no son cambios aprobados por el usuario.

## Flujo observado

Inicio → Crear sala → escribir alias → crear con configuración predeterminada → ver/copiar código → entrar como admin → configurar formato y asignar roles en el lobby → iniciar → turnos y votación → resultado.

El acceso también puede hacerse con código desde Inicio o con una invitación que solicita el alias. El lobby explica que las personas quedan en espera hasta recibir un rol. Ya existen cartel previo y cartel de resultado, selección de primer turno, gestión de personas y roles, designación de host y edición del formato. Conviene aprovechar estas piezas.

## Hallazgos y mejoras propuestas

| Observado en el código | Implicación para la experiencia | Propuesta |
|---|---|---|
| La creación inicial pide «Tu alias de MC», aunque quien crea entra como admin. | El organizador puede creer que ocupa automáticamente un puesto de MC. | Usar «Tu AKA o nombre visible» y explicar que el rol se asigna dentro de la sala. |
| La sala se crea con valores predeterminados; el formato se edita después. | La persona comparte una sala antes de revisar sus reglas. | Mostrar un resumen de reglas antes de crear, con «Cambiar formato» opcional. Mantener la creación rápida. |
| Hay una pantalla intermedia de «Sala creada» antes del lobby. | Añade un paso para quien quiere organizar inmediatamente. | Entrar directo al lobby y mostrar allí código, enlace y confirmación de creación. |
| El código se copia en la pantalla de creación; el enlace reutilizable se genera dentro del lobby. | Las dos formas de invitar aparecen en momentos distintos. | Un bloque «Invitar» con copiar enlace, copiar código y, posteriormente, QR. Mantener la autorización vigente. |
| El lobby indica cuántos MC y jueces faltan, pero usa la misma comprobación de jueces para todos los sistemas. | La preparación puede contradecir las reglas de un modo, especialmente voto de sala. | Una lista de requisitos que cambie según la votación y el avance elegidos. |
| Con 2 o 4 jueces el mensaje reduce la situación a «falta 1 juez». | No explica que también se puede reducir la mesa a 1 o 3. | «Necesitas 1, 3 o 5 jueces; ahora hay 2. Agrega uno o quita uno». |
| Las personas pueden tener varios roles, mientras el selector dice «Cambiar a…». | No queda claro si se agrega, reemplaza o conserva un rol. | Distinguir «Rol en esta batalla» de «Permisos de organización» y explicar las combinaciones permitidas. |
| Réplica automática se resume como «Una ronda si el resultado termina empatado», mientras el contrato admite reglas propias, umbral y límite. | El resumen no comunica todas las reglas que pueden regir el desempate. | Mostrar «Hasta N réplicas · diferencia de X puntos · formato Y», según la configuración real. |
| El cierre permite crear una nueva batalla y compartir cartel. | Repetir un encuentro requiere volver al inicio. | Ofrecer «Revancha» y «Repetir formato» con una sala nueva y confirmación de quienes participarán. |

## Dos formas de simplificar la creación

**Recomendada: creación rápida con resumen editable.** AKA precargado si hay perfil, reglas legibles, enlace y código al llegar al lobby. Ocultar los ajustes detallados hasta que se soliciten. Evita añadir un asistente largo a una actividad pequeña.

**Alternativa: asistente de varios pasos.** Identidad → formato → personas → revisión. Enseña más a quien organiza por primera vez, pero añade pasos en cada batalla. Podría reservarse para una ayuda inicial opcional.

## Recorrido propuesto en la revisión anterior

1. Elegir «Batalla individual».
2. Ver identidad y reglas predeterminadas. Poder cambiarlas antes de crear.
3. Crear y llegar al lobby con confirmación, código y enlace disponibles.
4. Ver los dos puestos de MC, la votación elegida y quién controla los turnos.
5. Asignar los roles; cada persona ve «En espera», «MC», «Juez», «Host» o «Público» y una explicación breve de su siguiente acción.
6. Iniciar cuando se cumplan los requisitos de ese formato.
7. Mostrar durante la batalla quién participa ahora, qué viene después y qué acción corresponde a cada rol.
8. Cerrar con ganador o empate, desglose comprensible y las acciones compartir/revancha. Cuando existan perfiles y XP, añadir el aporte de esta batalla al progreso.

## Ajustes de formato que merecen atención

- El selector muestra 1 y 2 minutos, pero la validación también contempla 30, 45 y 90 segundos. Alinear las opciones visibles con las que se decida ofrecer.
- Las opciones de entradas visibles son compartidas; los rangos del contrato cambian entre formatos. Mostrar opciones válidas para el formato seleccionado.
- Al personalizar entradas o avance, indicar «Formato personalizado» si la configuración deja de corresponder al preset visible.
- Explicar con un ejemplo la relación entre «ronda», «turno», «entrada» e «ida y vuelta». Validar el lenguaje con usuarios de la comunidad.
- Ofrecer presets con nombres por validar: «Rápida», «Con conceptos» y «Por entradas». Cada tarjeta debe decir duración, votación y control, sin obligar a entender los campos internos.

## Cómo evaluar la propuesta

En una prueba con alguien que no conozca la aplicación, observar si puede crear, compartir y completar el cartel sin ayuda. Registrar tiempo hasta compartir invitación, tiempo hasta empezar y motivos que bloquean el inicio. No fijar una meta de segundos sin medir primero el flujo actual.

Casos para validar más adelante: creador que solo organiza; creador que también juzga; mesa de 2 jueces; invitado esperando rol; reconexión; configuración manual sin controlador; revancha sin duplicar historial.

## Fuentes locales

- `apps/web/src/app/page.tsx`: creación, código y acceso.
- `apps/web/src/app/unirse_batalla/[id]/page.tsx`: entrada por invitación.
- `apps/web/src/components/BattleLobby.tsx`: preparación y asignación de roles.
- `apps/web/src/components/BattleModeSelector.tsx`: opciones visibles.
- `apps/web/src/app/battle/[id]/page.tsx`: experiencia en vivo y cierre.
- `packages/shared/src/battleConfig.ts`: formatos, compatibilidad y réplicas.
- `apps/server/src/rooms/battleRoom.ts`, método `startBattle`: requisitos efectivos del inicio.
