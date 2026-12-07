# Estructura de la web y perfil

Estado: brainstorming activo. Este documento registra la conversación; no autoriza todavía una implementación de la nueva experiencia.

## Lo solicitado ahora

- Cambiar o mejorar las secciones de batalla individual, torneos y Rey de la pista.
- Incorporar un perfil personal.
- Permitir registrarse con Google o con un correo.
- Poder añadir una foto al perfil.
- Permitir participar como invitado indicando un nombre, o con una cuenta que conserve perfil e historial.
- Afinar las ideas y documentarlas antes de implementar.

## Formatos propios guardados — solicitud del 29 de noviembre de 2026

Se confirma la solicitud de que una persona con cuenta pueda crear un formato de batalla, configurar rondas, contenido y entradas, guardarlo y reutilizarlo después. El guardado pertenece a la cuenta persistente; no identificarla mediante un nickname o token de sala. El sistema de cuentas y esta biblioteca están pendientes de implementación. Se confirma que los formatos guardados son privados por defecto, accesibles solo desde la cuenta de su creador. Se confirma aplicar una copia al preparar una batalla: los ajustes afectan solo a esa batalla y el formato guardado cambia únicamente mediante «Actualizar formato». Esa actualización no altera otras salas que ya lo aplicaron. Guardado de variantes confirmado el 29/11: al modificar un formato propio, ofrecer «Actualizar formato» para modificar el original y «Guardar como nuevo» para crear otro formato independiente en la biblioteca privada, conservando el original. El nuevo formato requiere nombre y guarda solo la composición de rondas, contenido, intercambio y entradas. Mantener los cambios de preparación limitados a esa batalla hasta una acción explícita de guardado; ninguna opción reconfigura otras salas que ya utilizaron el formato. Pendiente de implementación. Se confirma guardar solo rondas, contenido y entradas, incluido el intercambio de cada ronda. Visibilidad de votos, anuncio del ganador y réplicas quedan fuera del formato y se eligen por batalla. Compartir formatos sigue por definir. La privacidad de la biblioteca no modifica la visibilidad acordada de las reglas de una sala que utilice ese formato. Coordinar el editor común de 1vs1/torneo con las [plantillas y referencias FMS](../referencias/formatos-fms.md); esta petición no altera por sí sola el acceso como invitado ya acordado.

Acceso a «Mis formatos» confirmado el 29/11: si la persona no ha iniciado sesión, mostrar un mensaje y un botón «Iniciar sesión» para acceder a su biblioteca privada. La cuenta puede existir aunque la sesión no esté iniciada; no confundir este estado con una biblioteca vacía. Diseño registrado, pendiente de implementación. Los métodos de acceso se definieron después en «Cuenta y perfil — decisiones confirmadas»; la identidad persistente sigue pendiente de implementación.

Biblioteca vacía confirmada el 29/11: con sesión iniciada y sin formatos guardados, mostrar «Crear mi primer formato» para abrir el editor compartido de rondas, contenido y entradas. Diseño registrado, pendiente de implementación. El editor de la biblioteca reutiliza las reglas de composición de formatos; la identidad y la biblioteca siguen pendientes de implementación.

Nombre confirmado el 29/11: guardar un formato requiere un nombre obligatorio para reconocerlo en «Mis formatos», por ejemplo «Entrenamiento semanal». Rechazar un nombre vacío o formado solo por espacios. El nombre es una etiqueta de la biblioteca; la composición guardada sigue limitada a rondas, contenido, intercambio y entradas. Pendiente de implementación.

Gestión de «Mis formatos» confirmada el 29/11: la cuenta propietaria puede renombrar y eliminar sus formatos. Renombrar exige un nombre válido según la regla de nombre obligatorio. Eliminar requiere confirmación antes de efectuar el borrado y permite cancelar conservando el formato. Estas acciones solo afectan a la biblioteca propia; las batallas que ya aplicaron una copia conservan su configuración. Aplicar la propiedad del formato en interfaz y servidor. Decisión registrada, pendiente de implementación.

## Antecedentes

Las [notas anteriores](README.md) exploran flujos, perfiles, crew, nivel general y estadísticas por rol. Se conservan y se revisarán junto con estas decisiones nuevas. El detalle de cuentas todavía no está implementado por el hecho de haber sido propuesto.

## Decisiones aún por resolver

1. Crear y administrar eventos: definir si requiere cuenta y qué permisos necesita cada rol.
2. Navegación: está confirmado «Crear batalla» → elegir 1vs1, torneo o Rey de la pista; falta ubicar el acceso al perfil y detallar los recorridos de torneo y Rey de la pista.
3. Cada experiencia: cerrar los recorridos de creación, preparación, participación, seguimiento y finalización; las reglas de Rey de la pista siguen en definición.
4. Cuenta: definir cómo se vinculan Google y el acceso por correo, y cómo recuperar una cuenta.
5. Historial: definir si una persona puede asociar a su cuenta participaciones previas como invitado.

Las estadísticas y los niveles reconocen participación; no deben conceder automáticamente permisos de administrador, host o juez.

## Cuenta y perfil — decisiones confirmadas (7 de diciembre de 2026)

- Se puede jugar como invitado con nickname. Una cuenta persistente es necesaria para conservar perfil e historial.
- El acceso inicial estará disponible con Google o por correo mediante enlace o código. El correo de acceso es privado; no se guardarán otros datos personales en el MVP.
- El perfil puede mostrar públicamente el nickname y un avatar opcional. Cada persona puede elegir la visibilidad de sus estadísticas.
- La persona puede subir una foto como avatar, cambiarla o quitarla. Puede cambiar el nickname como máximo una vez cada 30 días.
- El historial inicial incluye resúmenes de 1vs1 y torneos. Rey de la pista se incorporará cuando sus reglas estén definidas.
- Estadísticas por rol: para MC, partidas y resultados; para juez, host y organizador, solo cantidad de participaciones, sin puntuar su desempeño. El nivel general queda fuera de la primera versión y se definirá después.
- Estas decisiones aclaran el producto; no significan que las cuentas, el historial o las estadísticas estén implementados.

## Método de trabajo

Resolver una decisión por vez, comparar alternativas y anotar la elegida. Después escribir el alcance de la primera entrega con recorridos y criterios de aceptación. La persistencia de torneos y el perfil deben coordinarse con el contrato de sesiones existente.

## Decisiones confirmadas

Está confirmado el acceso como invitado con nickname y el uso de cuenta para conservar perfil e historial. También están confirmados los métodos de acceso, los campos públicos del perfil, la edición del avatar y nickname, el alcance inicial del historial y las estadísticas por rol. La ubicación del acceso a la cuenta y la vinculación o recuperación de métodos siguen abiertas. Ver «Cuenta y perfil — decisiones confirmadas».

El 23 de noviembre de 2026 se confirmó que el problema principal del acceso a creación está en Inicio: «Crear batalla» debe abrir una elección entre **1vs1, torneo y Rey de la pista**. Después de elegir 1vs1 se pide el nickname o nombre de MC. No se ha solicitado adelantar la configuración ni eliminar la confirmación de sala creada; el usuario considera correcto el resto del recorrido descrito.

En el 1vs1, host y público son opcionales. Los puestos de MC y la administración siguen siendo necesarios. El lobby incluirá el selector **Batalla con jueces / Exhibición** junto al formato. Exhibición no requiere juez ni puntaje de jueces y termina sin ganador oficial; quedará seleccionada cuando solo estén los dos MC. Si entran más personas, se conserva la modalidad: solo el administrador puede cambiarla antes del inicio. La presentación visual del cierre se concretará en la especificación. Estas decisiones están documentadas y todavía no implementadas.

## Conversación siguiente

La revisión ha pasado a torneos. Se solicita añadir logo y organizador —persona o asociación— además del nombre. Rey de la pista queda como modalidad independiente, fuera de los tipos de torneo. Siguen por acordar la repesca cuando alguien no llega y la organización de la fila de participantes. Consultar las [decisiones de torneo](02-torneo.md).

Después se revisarán Rey de la pista y el detalle del perfil. El acceso de invitados queda como regla común de los tres modos.
