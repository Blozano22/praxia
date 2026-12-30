# Editor de textos del recurso H5P: lo que el diseño debe respetar

Archivos: `plataforma-react/src/components/EditorRecurso.jsx` (comportamiento) y `editor-recurso.css` (estilos actuales, provisionales). El botón de entrada es `.mx4-ed` en `Fila` (`MatricesH5P.jsx`). Se puede cambiar todo el aspecto; estas son las reglas de funcionamiento.

## Piezas que tienen que existir
1. **Cabecera**: código y título del recurso; interruptor «Editar con clic»; «Guardar cambios»; «Descargar .h5p»; cerrar (×).
2. **Mensaje de estado** (un solo lugar, `role="status"`), con tres tonos: `ok`, `bad`, `warn`.
3. **Vista del recurso**: el `<iframe>` con la plantilla. Es la pieza principal; debe ocupar el mayor espacio posible.
4. **Lista de textos** (panel lateral en escritorio, debajo en móvil): por defecto solo los textos que NO se editan por clic; un enlace alterna «Ver todos (n)».

## Reglas que no se pueden cambiar
- El `<iframe>` lleva **`sandbox="allow-scripts"` y nada más** (sin `allow-same-origin`): aísla los scripts de la plantilla de la sesión de Praxia. No se estiliza desde fuera ni se le agregan permisos.
- El iframe se pinta con `srcDoc`. **No se debe recargar** salvo que el contenido cambie: la `key` es el token del pintado: cambia solo cuando se arma una página nueva (así «Atrás» no recorre la vista por dentro); nunca debe depender del estado de la pantalla.
- Dentro del iframe el módulo de edición pinta su propio cuadro de edición y el resalte (`#praxia-editor-caja`, `#praxia-editor-resalte`); su aspecto está en `src/lib/editor-campos.js` (viene del servicio de H5P; si se le cambia el estilo, avisar a esa sesión).
- **Nunca se pierde texto escrito.** Salir de la caja de la vista (otro clic, apagar «Editar con clic») **aplica**; solo Esc y «Cancelar» descartan. Antes de guardar, publicar, descargar, regenerar, cambiar de parte o de recurso, volver o deshacer se aplica lo que se esté escribiendo en la caja o en el panel (`confirmarBorradores`).
- Botones y pestañas de la plantilla funcionan con «Editar con clic»: su texto se edita con el **lápiz** que aparece encima.
- «Guardar cambios» aparece solo si hay cambios. «Descargar .h5p» siempre se puede, y si hay cambios sin guardar **guarda primero**.
- Con cambios, la barra inferior tiene «Deshacer» (también Ctrl/Cmd + Z, por parte) y «Descartar cambios» (vuelve a lo último guardado).
- Salir con cambios sin guardar **pregunta** (guardar, continuar sin guardar o cancelar). Escape cierra solo si no hay cambios ni ventanas encima. «Atrás» del navegador cierra el editor, no saca de Praxia.
- Los campos del panel se aplican **al salir del campo** (`onBlur`), no en cada tecla; mientras tanto Praxia conserva el borrador.
- La imagen principal elegida en un campo del contenido (`imagen_url`) **no cambia nada en el servidor hasta «Guardar cambios»**: la vista la muestra y al guardar se iguala la imagen del recurso. Sin campo, «Guardar» y «Quitar imagen» del diálogo guardan de una vez.
- Los enlaces internos (`#ancla`) de la plantilla solo desplazan la vista, nunca navegan.
- «Guardar y reemplazar» (sobre una versión nueva) manda los textos de la persona, pero las imágenes que ella no cambió son las de la versión nueva, también las que estaban vacías y ya se generaron (las anteriores ya se borraron del servidor).
- Al repintar la vista se conserva la posición (scroll y pestañas o acordeones abiertos); no se repinta debajo de una caja abierta.
- Un texto que la plantilla repite (la lista y el detalle) queda igual en todos los lugares: si tras el cambio sigue o reaparece el viejo, el módulo manda `repintar` y la vista se arma otra vez en la misma posición. Caso real: «Secuencias de fases» (pos-12), donde el título del detalle quedaba viejo y sin poderse editar.
- Un trozo de un texto (una frase, un resumen con «…», un párrafo con palabras resaltadas) abre el campo entero, si solo un campo lo contiene (`resolverTrozo`).
- La distribución (modo, orientación, lado, proporción y panel flotante) se recuerda en el navegador.
- Textos largos (`largo`) van en `textarea`; los demás en `input`.
- Solo se cambian textos: no mostrar controles para iconos, encabezado, tipo ni estructura. El servidor rechaza cambios de estructura.
- El mensaje `warn` de «sin campo» aparece cuando se hace clic en un texto que no se puede asociar: debe verse sin tapar el iframe.
- La descarga muestra, si vienen, los íconos que el servicio no pudo resolver (`warn`).
- Si la plantilla del recurso ya no existe (se eliminó en «Plantillas HTML»), la pantalla de error lo dice con su nombre y ofrece «Cambiar variante» a quien puede cambiarla. Mientras se regenera se ve «Este recurso se está generando» y al terminar se abre solo. Si solo falló la conexión, no se ofrece cambiarla: regenerar borraría lo editado.
- Imágenes en la vista previa: las **mismas reglas que la librería del .h5p** (`src/lib/imagenes-h5p.js`, copia de `h5p.mjs`/`imagenes_rutas.mjs` del servicio; si cambian allá, cambiarlas aquí). En una plantilla con imágenes propias (campos `*_url`, `imagen.src`, ilustraciones) la imagen principal **no** rellena los campos vacíos: salen «Imagen pendiente», como en el H5P publicado; en una mixta la principal va solo en las figuras que la usan. Clic en una «Imagen pendiente» = elegir la imagen de ese campo (si hay varios vacíos, el diálogo pregunta cuál), no la principal.
- Contenido generado **sin** los campos de foto que su plantilla tiene (U2-T1-R4, ACT-G-02): al abrir, el editor pide el esquema (`<plantilla>.schema.json`), prueba en un marco oculto qué campos dejan hoy un hueco y agrega vacíos solo esos (`camposQueFaltan`, `conHueco`). No cuenta como cambio sin guardar; se guardan con el siguiente guardado o antes de «Generar imágenes que faltan». Sin esquema o ante la duda, no se agrega nada.
- «Generar imágenes que faltan (n)» y la ventana de regenerar **no** cuentan ni piden los espacios de foto que la plantilla no lleva (`llevaFoto`): se compara con el contenido de ejemplo (`<plantilla>.schema.json?ejemplo=1`). No la lleva si ningún elemento del ejemplo tiene ese campo, o si la lista es de posiciones fijas (mismo largo) y el de esa posición no lo tiene. Caso real: U1-PRES con la G-13 nueva (8 → 3). Sin ejemplo se cuenta como siempre.

## Estados a diseñar
Cargando · Error (mensaje) · Listo · Guardando · Armando el H5P (tarda unos 3 s, hasta 90 s) · Con cambios sin guardar · Guardado · Lista vacía («Todos los textos se pueden editar con un clic»).

## Responsive
En ≤ 860 px la lista pasa debajo del iframe. El iframe nunca debe quedar con altura 0.

## Distribución (cómo se ve)
- Encabezado de una fila y alto fijo (56 px): Volver, Recursos, ‹ ›, código con etiquetas, título en una línea (completo en `title`) y acciones. En ≤ 1100 px Volver, Recursos y «Más acciones» quedan solo con icono; en ≤ 620 px las acciones pasan a una segunda fila.
- Una sola barra de herramientas (`.er-herr`): partes, distribución, proporción (30 · 50 · 70), orientación, intercambiar, «Textos (n)» y «Editar con clic». El nombre de los modos aparece según el ancho (`@container`); en anchos chicos la barra puede partirse.
- Barra inferior de 34 px con «Deshacer», «Descartar cambios» y la ayuda (se recorta con puntos suspensivos).
- El rótulo «Guion del recurso» solo se ve en «Panel flotante» (de ahí se arrastra).
- En ≤ 860 px el recurso va arriba y el panel debajo; quedan «Dividida» y «Solo recurso». Con poco alto (≤ 480 px) el cuerpo se desplaza y cada panel conserva 220 px.
- Lista de recursos: código y estado en la primera línea; título en **una sola línea** (completo en `title`; pedido por Roger). El entregable lleva su código arriba y «Entregable · nombre» debajo. El elegido se marca con fondo suave y una marca a la izquierda, sin borde alrededor; en el entregable el fondo cubre solo su tarjeta y la línea que lo une queda por fuera.
- Actividad de un video (pedido por Roger): va en su tema como un recurso más, pero se reconoce por su cuadro de reproducir y su tercera línea en violeta. **Sin elegir, su fila es igual a las demás**, sin fondo ni borde propios (también en la lista de la unidad); **al elegirla** toma el fondo violeta, la cinta de película entra por la izquierda, de arriba abajo, y al terminar de entrar empieza a correr (sin movimiento si el equipo pide menos animaciones). **Mide lo mismo que los demás recursos**: en la lista son tres líneas y la tercera dice qué es y en qué va el **video** en una sola línea («Actividad · Video generado», «Entregable · Video al 45 %»…; completo en `title`); el estado de la primera línea es el de la **actividad**. La etiqueta «Actividad de video» (o «· Entregable») va arriba, junto al título, al abrirla. No enlaza al video ni lo abre. **Se publica y se descarga como `.h5p`; solo si es entregable, como `.html`** (y solo entonces queda también en el S3). Sale siempre en «Disponibles», también sin generar: al abrirla se ve cómo va y el botón «Generar la actividad».
- El aviso de versión nueva de Praxia se ve sobre el editor (arriba a la derecha) y bajo sus diálogos.

## Textos de la plantilla

Los letreros que pone la plantilla («Siguiente», «0 de 5 consultadas») se cambian con el mismo clic y valen solo para ese recurso. Las plantillas no se tocan.

- Se guardan en `contenido.textos_plantilla` = `{ texto original: texto nuevo }`; cada número del original es `#` y lo sigue poniendo la plantilla.
- Un texto del contenido siempre manda sobre uno de la plantilla. Los títulos animados palabra por palabra (`.w`) se editan como una frase.
- El código que los aplica es `plataforma-react/src/lib/textos-plantilla-pagina.js` y está copiado igual en el servicio (`src/textos_plantilla.mjs`): si cambia uno, cambia el otro.
- Al regenerar con la misma plantilla se conservan; con otra plantilla se quitan. Lo ya publicado se actualiza al publicarlo de nuevo.
