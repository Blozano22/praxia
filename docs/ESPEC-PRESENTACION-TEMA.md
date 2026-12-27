# Especificación · Presentación de tema (estructura nueva)

Fecha del análisis: 2026-12-27. Estado: **sin programar**. Salió de leer el código de los 12 HTML de Drive y del repositorio; no se probaron en un navegador.

## 1. Lo solicitado
- Automatizar la presentación de cada tema, para cada nivel, dentro de la generación de recursos del curso (puede ser un apartado aparte: se prevé una tercera pestaña en «Matrices y H5P»).
- Guardar el resultado en la carpeta del curso.
- Incluir las bibliografías epistemológicas y la guía de la asignatura.
- Usar la estructura nueva (ejemplos de Tecnología) en todos los niveles, con los colores y el diseño de la carpeta de diseños por nivel.

## 2. Inventario
Los 12 archivos abrieron. No hay subcarpetas ni otros documentos.

| Archivo | Tipo | Nivel |
|---|---|---|
| Tecnología.html | HTML (diseño) | Tecnología |
| " Profesional.html" (con espacio inicial) | HTML (diseño) | Profesional |
| Especializacion.html | HTML (diseño) | Especialización |
| Doctorado.html | HTML (diseño) | Doctorado |
| Unidad1 Tema1…Tema4 - Premium.html | HTML (estructura nueva) | Tecnología |
| Unidad2 Tema1…Tema4 - Premium.html | HTML (estructura nueva) | Tecnología |

Educación continua: **NO ENCONTRADO**.

## 3. Estructura nueva: 2 pantallas
Fragmento para pegar en Moodle (sin DOCTYPE, head ni body), CSS `.mp-*` y JS en línea, sin imágenes, Base64 ni fuentes externas.

### Pantalla 1
| # | Elemento | Texto fijo | Variable |
|---|---|---|---|
| 1 | Barra de título con icono animado (igual en los 8) | «Tema » | número y título |
| 2 | Introducción | «Introducción:» | párrafo |
| 3 | Rótulo con icono | «¿Qué aprenderás?» | |
| 4 | 3 tarjetas giratorias, frente | «Toque para ver más», «+» | icono y título (los subtemas) |
| 5 | Reverso | «↻» | texto de 136 a 166 caracteres |
| 6 | Línea opcional (solo U2T2, U2T3 y U2T4) | «Aplicación al servicio:» | texto |

### Pantalla 2
| # | Elemento | Texto fijo | Variable |
|---|---|---|---|
| 1 | Antetítulo | «02. Estrategia de aprendizaje» | |
| 2 | Título | «Cómo aprenderás» | |
| 3 | Párrafo (317 a 353 caracteres) | | metodología (ABC en la unidad 1, ABP en la 2) |
| 4 | Rótulo | «Ruta de aprendizaje» | |
| 5 | Lista numerada de 3 | arranques «Encontrarás…», «Luego…», «Finalmente…» | recursos de cada paso |

### Navegación e interacciones
- Barra de progreso, «Anterior» (deshabilitado en la primera), contador «01 / 02», 2 puntos y «Siguiente», que en la última pasa a «Volver al inicio» y desvoltea las tarjetas.
- Flechas izquierda y derecha; aviso para lector de pantalla «Diapositiva X de 2».
- Giro de tarjeta con `aria-pressed`, transición según dirección, partículas, orbes con paralaje, inclinación 3D, brillo que sigue el cursor, onda en botones y respeto de «reducir movimiento».
- Hay CSS y JS de pantalla completa, y el comentario dice que el botón está visible, pero **ningún archivo trae el botón**.

## 4. Comparación con el generador actual (3 pantallas)
| Acción | Detalle |
|---|---|
| Se mantiene | Número, título, introducción, tarjetas giratorias, iconos, Anterior/Siguiente/Volver al inicio, un HTML por tema |
| Cambia | 2 tarjetas → 3; reverso sin «Resultado N»; «¿Qué aprenderá?» → «¿Qué aprenderás?»; «Cómo aprenderá» → «Cómo aprenderás»; lima `#CCFF00` → `#CBFF01`; fondo JPEG → CSS |
| Se agrega | Aplicación al servicio, progreso, contador, puntos, teclado, animaciones |
| Se elimina | Pantalla 3 de subtemas, las 2 tarjetas de información, «Estrategias», «Conozca los subtemas…» |

Entrega: hoy sale además un `_Moodle.txt` (iframe con Base64). Los ejemplos nuevos se pegan directo.

## 5. Colores y diseño por nivel
Todos **exactos** (leídos del CSS). Los diseños de la carpeta por nivel tienen la estructura de **3 pantallas**: de ellos se toman solo los colores y el estilo.

| Uso | Tecnología | Profesional | Especialización | Doctorado |
|---|---|---|---|---|
| `--mp-navy` (inicio del degradado, texto del botón «+») | #142749 | #151B3B | #22335D | #151B3B |
| `--mp-teal` (fin del degradado, orbe) | #00665F | #1C45B4 | #08A6CB | #22335D |
| Fondo (110°) | #142749 0% → #00665F 100% | #151B3B 0% → #1C45B4 100% | #151B3B 0% → #22335D 42% → #08A6CB 125% | #151B3B 0% → #22335D 52% → #151B3B 100% |
| Acento (progreso, «Siguiente») | #CBFF01 | #FFFFFF | #FFFFFF | #FFFFFF |

Comunes: títulos, texto, botón «+», punto activo y foco en #FFFFFF; texto secundario `rgba(255,255,255,.78)`; párrafos con opacidad .92–.93; vidrio blanco 4–13%; líneas blanco 16%; botón «Anterior» blanco 10%; icono de «¿Qué aprenderá?» #C8C8C8; `--mp-ink` #161616 declarado sin uso. La variable `--mp-lime` vale blanco pese a su nombre.

Diferencias frente a Tecnología: HTML, textos y JS idénticos en los cuatro diseños. Especialización añade `.mp-glass, .mp-card-front { background-color: rgba(21,27,59,.34) }`.

### Tipografía (igual en todos)
`Montserrat, "Segoe UI", system-ui, -apple-system, Arial, sans-serif`, sin carga externa: Montserrat solo se ve si el equipo o Moodle la tienen.

| Elemento (escritorio) | Tamaño | Peso |
|---|---|---|
| Título (h1) | 20–38 px | 800 |
| Introducción | 16–25 px | 400 |
| Rótulo de sección | 15–21 px | 700 |
| Título de tarjeta | 18–27 px | 700 |
| Reverso | 19–26 px | heredado |
| Pista de tarjeta | 13 px | 600 |
| Antetítulo | 12 px | 700 |
| Botones de navegación | 15 px | 700 |

Cortes responsive en 1000 y 640 px.

### Imágenes, iconos y logos
Sin imágenes ni Base64: el fondo es CSS más un canvas de partículas. Los iconos son SVG en línea, sin nombre de archivo, iguales entre niveles. Logos: **NO ENCONTRADO**.

## 6. Datos variables y su fuente
| Dato | Fuente actual o posible | Estado |
|---|---|---|
| Curso, unidad, número y título | Documento «Temas» (`parser.js`); syllabus | Claro |
| Títulos de las 3 tarjetas | Subtemas (coinciden las 24 con el fixture de prueba) | Claro |
| Nivel | Syllabus (`nivelDe` en `sustento/html.js`); hoy se elige en pantalla | Claro |
| Introducción | Documento «Temas» | Los 8 textos nuevos no coinciden con el fixture |
| Reverso de las tarjetas | | **Sin fuente clara** |
| Párrafo de estrategia | Metodología ABC/ABP del syllabus | Redacción sin fuente |
| 3 pasos de la ruta | Recursos de la matriz y Evaluaciones | Redacción sin fuente |
| Aplicación al servicio | | **Sin fuente ni regla** |
| Icono de cada tarjeta | `iconos.js` | Sin regla en los ejemplos |

La comparación de textos se hizo contra `servidor/test/fixtures/temas-fundamentos-administracion.txt`, no contra el documento vivo.

**Actualización:** el documento de Drive «Pantalla de temas» (formato nuevo) sí trae el reverso de las tarjetas, la estrategia, la ruta y «Aplicación al servicio», y el lector ya lo entiende. Esto responde la duda 1 para los cursos que usen ese formato; el nivel sigue saliendo del curso.

## 7. Bibliografías epistemológicas y guía de la asignatura
En las dos carpetas: **NO ENCONTRADO** (ni estructura ni requisitos). El repositorio ya tiene `servidor/src/sustento/` (sustento epistemológico con APA, HTML y Word) y `servidor/src/guia/` (guía desde syllabus y unidades). Falta confirmar que sean lo que se pide.

## 8. Puntos de partida en el código
- `servidor/src/presentaciones-moodle/`: `plantilla.html`, `parser.js` (exige 2 tarjetas y 2 informaciones), `generador.js`, `rutas.js` (limita a 2 tarjetas), `iconos.js`, `fondos/`.
- `servidor/test/presentaciones-moodle.test.js` y su fixture.
- `plataforma-react/src/components/PresentacionesMoodle.jsx` y `presentaciones-moodle.css` (también lo usa `SustentoEpistemologico.jsx`).
- `plataforma-react/src/components/MatricesH5P.jsx`: fases «1 Matrices / 2 Recursos H5P»; lo usan `Workspace.jsx` y `DisenoCurso.jsx`.
- `servidor/src/carpetas-s3.js`: `Cursos/<Programa>/<Curso>/Unidad-N/Tema-M`, más `/HTML`. `pipeline/html-s3.js` sube HTML por el servicio de plantillas, que no está en este repositorio.
- El módulo actual solo recibe la dirección de un documento: no conoce el curso ni guarda nada.

## 9. Dudas para quien lo pidió
1. ¿De dónde salen el reverso, la estrategia, la ruta y «Aplicación al servicio»? ¿Un documento «Temas» nuevo o redacción con IA?
2. ¿Siempre 3 subtemas y 2 pantallas?
3. ¿Se entrega como fragmento directo o también con `_Moodle.txt`?
4. ¿Debe llevar el botón de pantalla completa?
5. ¿Qué diseño tiene Educación continua?
6. ¿«Carpeta del curso» es Drive, S3 o ambos?
7. ¿Qué deben tener las bibliografías epistemológicas y la guía? ¿Sirven las que Praxia ya genera?
8. Los textos mezclan «tú» («aprenderás») y «usted» («Toque»): ¿cuál va?
