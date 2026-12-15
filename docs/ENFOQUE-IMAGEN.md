# Encuadre de imágenes («enfoque»)

Casi todas las plantillas (607 de 611) muestran las imágenes con `object-fit: cover` centrado: en cuadros tipo banner se pierde la parte de arriba o de abajo. En el editor de recursos (diálogo de la imagen, sección «Encuadre») la persona arrastra la imagen dentro de un marco con la forma del cuadro real y elige qué parte se ve. No se toca la imagen ni la plantilla.

## Formato
El punto de enfoque va en el **fragmento** del enlace: `https://…/foto.jpg#enfoque=X,Y`

- `X`, `Y`: enteros 0-100 = porcentajes de `object-position` (0,0 arriba-izquierda; 100,100 abajo-derecha).
- `50,50` (centro) no deja fragmento.
- Puede convivir con otros fragmentos de la plantilla (`…#enfoque=50,30#escena`, `…#escena&enfoque=50,30`); en las URLs de Drive la query (`?id=…&sz=…`) no se toca.
- Código: `plataforma-react/src/lib/enfoque-imagen.js` (`leerEnfoque`, `quitarEnfoque`, `ponerEnfoque`). El servidor trata la imagen como la misma sin el fragmento (`servidor/src/pipeline/imagenes-publicadas.js`), así que cambiar solo el encuadre nunca borra imágenes del bucket.

## SCRIPT_ENFOQUE
Script ES5 autocontenido (texto exportado por el mismo módulo). Dentro de la página del recurso:
- A cada `<img>` cuyo `currentSrc`/`src` lleva `enfoque=` le pone `style.objectPosition = "X% Y%"`.
- A los elementos con `background-image` (en línea o calculado) cuya URL lleva `enfoque=` les pone `backgroundPosition`. Lo necesitan 17 plantillas que pintan la imagen como fondo.
- Corre al cargar y con un `MutationObserver` (con rebote de 50 ms), porque las plantillas pintan con JS.
- En fase de captura, al `pointerdown` sobre una imagen manda al padre `postMessage({ tipo: 'imagen_caja', ancho, alto }, '*')` con el tamaño en pantalla de su cuadro; el editor lo usa para dar al marco de encuadre la forma real. Fuera del editor (el padre no escucha) es inofensivo.

Praxia lo inyecta antes de `</body>` solo en la vista previa del editor (`armarPagina` en `EditorRecurso.jsx`).

## Lo que debe hacer el servicio H5P
Para que el `.h5p` publicado respete el encuadre:
1. Inyectar el mismo `SCRIPT_ENFOQUE` antes de `</body>` del HTML que arma.
2. Conservar el fragmento `#enfoque=X,Y` en las URLs de imagen. Si descarga la imagen y la incrusta en el paquete, copiar el fragmento a la URL local (`images/foto.jpg#enfoque=50,30`) o aplicar el `object-position` / `background-position` directamente al elemento.
