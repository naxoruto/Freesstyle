# Auditoría visual de Freestyle Arena

Fecha 22 de diciembre de 2026. Rama aislada codex/auditoria-visual, base 48a4d67. La Misión 04 usa otro worktree. Esta revisión inspeccionó la web local en Chrome a 1440 × 900 y 390 × 844, el flujo de selección de 1vs1, el formulario de torneo y las rutas de juego, catálogo e inventario. Revisé además los componentes del jurado, sala y emisión en código. No se creó un torneo ni se usó la base de datos.

## Evaluación general

La identidad es reconocible y consistente. Rojo, negro, tipografía de exhibición y fotografía comunican bien el contexto competitivo. Los estados y roles complejos ya tienen componentes específicos. La principal brecha visual está en la claridad operativa del móvil y en la densidad del formulario de torneos.

| Prioridad | Hallazgo y evidencia | Recomendación |
|---|---|---|
| Alta | Portada móvil. El botón derecho llega a x=401,7 en un viewport de 390 px. El borde y parte de «Crear sala» quedan fuera. [Captura](../evidencia/auditoria-visual/portada-movil.png). | Restringir el ancho del par de tarjetas al contenedor real, usar columnas minmax(0,1fr) y comprobar 320, 360, 390 y 430 px. Mantener objetivos táctiles completos. |
| Alta | La portada depende de una entrada animada. Durante la primera captura solo se veían fondo y encabezado. Tras 1,4 s aparecieron los controles. | Mostrar etiquetas y acciones legibles desde el primer render. Usar animación solo para decoración. Verificar tiempo de aparición con red lenta y reducción de movimiento. |
| Media | Torneos expone plantillas, tipo, datos, capacidad, reglas generales y participantes en una sola página muy larga. [Captura](../evidencia/auditoria-visual/torneo-movil.png). | Dividir en pasos «Torneo», «Batallas», «Jurado», «Participantes» y «Resumen». Mantener indicador de progreso y resumen editable antes de crear. |
| Media | Tras elegir una plantilla se ven «Personalizar rondas por entradas» y controles clásicos de tiempo en el mismo bloque. Para una persona nueva no queda claro cuál manda. | Mostrar el modo vigente y una explicación breve de cómo cambia la configuración. Ocultar controles que ya no afecten el resultado. |
| Media | El panel de contingencia usa un diálogo nativo de confirmación y luego presenta el enlace del suplente en un campo de lectura. | Usar una confirmación dentro de la interfaz con consecuencias, juez, cruce y motivo. Añadir botón «Copiar invitación» y confirmación accesible. Validarlo con M04. |
| Media | En la captura histórica del panel móvil de la Misión 03, el organizador ve la mesa, la actividad, integrantes y luego el cuadro completo en una sola columna extensa. | Poner estado, acción siguiente e incidencias arriba. Comprimir el cuadro en móvil y permitir desplegar detalle. Revalidar con el componente E10 actual. |
| Baja | La coronación pública histórica usa una composición fuerte, pero «Campeón» y el nombre tienen poco contraste frente a las ilustraciones. | Aumentar contraste del rótulo central y comprobar lectura desde varios metros en proyector. |
| Media | El encabezado global solo muestra Inicio, Jugar y Torneos. Catálogo e Inventario quedan fuera de esa navegación. | Decidir si Catálogo es parte del producto público y darle acceso visible. Mantener Inventario como herramienta privada fuera de la navegación pública. |
| Media | En el juego Freestyler, Chrome reportó innerWidth de 433 px con viewport configurado a 390 px. [Captura](../evidencia/auditoria-visual/juego-movil.png). | Investigar el elemento que altera el ancho o la escala móvil. Repetir medición con página estable y comprobar desplazamiento horizontal real. |
| Baja | Las descripciones secundarias de la configuración usan gris tenue y tamaños pequeños. En móvil el texto se lee con esfuerzo. | Aumentar contraste y tamaño de las ayudas. Mantener la fuente de exhibición en títulos y usar texto regular en instrucciones. |
| Baja | El encabezado visual del juego Freestyler se lee como «¿Quién pisa la tarima?», pero algunos elementos muy decorativos se acercan a los bordes en móvil. | Comprobar recorte con texto ampliado y a 320 px, y aumentar márgenes si se pierde contenido. |

## Recorrido por rol

| Rol | Lo que funciona | Revisión recomendada |
|---|---|---|
| Organizador | Plantillas, resumen de reglas y panel del jurado reúnen las decisiones principales. | Reducir la longitud de la preparación. Destacar bloqueo, acción siguiente y reversibilidad de una contingencia. |
| Host | La conducción está separada de la administración. | Probar jerarquía de cronómetro, turno y anuncio bajo presión con una sola mano y zoom. |
| Juez | Métodos y diseños individuales están representados en componentes propios. | Comprobar contraste de casillas, foco y recuperación de planilla en móvil. |
| MC y público | Portada comunica entrada a batalla y emisión tiene superficie dedicada. | Clarificar cómo un MC encuentra su enlace y distinguir visualmente invitación privada de vista pública. |
| Pantalla pública | Tiene modo presencial y salida transparente. | Verificar legibilidad a distancia, nombres largos, pausa y privacidad durante M04. |

## Qué conservar

- Identidad visual fuerte y diferenciada.
- Dos acciones principales en la portada.
- Plantillas de torneo y posibilidad de editar rondas.
- Estados del jurado y pantalla pública separados por rol.
- Diseño oscuro adecuado para proyección.

## Orden propuesto

1. Corregir ancho y visibilidad inicial de la portada móvil.
2. Simplificar el formulario de torneos y aclarar el modo de reglas activo.
3. Mejorar la confirmación y el copiado de invitaciones del suplente.
4. Ajustar contraste, tamaños y foco de controles en móvil.
5. Revisar jerarquía operativa de host, juez y emisión con la evidencia real de M04.

## Cobertura y límites

Capturas en Chrome local tras cargar la página. Se inspeccionaron portada y selección 1vs1, torneo, juego, catálogo e inventario. No había API ni datos de torneo en este worktree. Para host, jurado, cuadro y emisión se consultó código y capturas históricas de docs/producto/evidencia/jurado-torneos/fase-3. La contingencia actual aún no tiene una revisión visual activa en esta auditoría. La Misión 04 aportará capturas y recorridos simultáneos para completar esa parte. Las capturas del catálogo muestran estados de carga y no sirven para concluir sobre sus datos finales. No se modificó código de producto.

## Evidencia

- [Portada móvil](../evidencia/auditoria-visual/portada-movil.png)
- [Selección 1vs1 móvil](../evidencia/auditoria-visual/seleccion-movil.png)
- [Torneo móvil](../evidencia/auditoria-visual/torneo-movil.png)
- [Juego móvil](../evidencia/auditoria-visual/juego-movil.png)
- [Inventario móvil](../evidencia/auditoria-visual/inventario-movil.png)
- [Portada escritorio](../evidencia/auditoria-visual/portada-escritorio.png)
