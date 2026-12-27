# Plan · Pestaña «3 · Presentación de tema» en Matrices y H5P

Fecha: 2026-12-27. Estado: **propuesta, sin código**. Requisitos en [ESPEC-PRESENTACION-TEMA.md](ESPEC-PRESENTACION-TEMA.md). Codex no participó (sin sesión iniciada).

## Alcance posible hoy
- **Se puede hacer ya:** fases 1 a 3, con descarga en ZIP y textos escritos a mano.
- **Bloqueado:** guardado automático en la carpeta del curso (falta un endpoint del servicio de plantillas), redacción automática, Educación continua, sustento y guía.

## Guardado en la carpeta del curso
`servidor/src/pipeline/html-s3.js` no sirve para HTML ya armado: envía plantilla y contenido a `POST /moodle`, y el servicio (fuera de este repositorio) arma la pieza.
- Pedir a quien mantiene el servicio `POST /almacen/subir` `{ruta, nombre, html}` → `{ok, url}`.
- Ruta: `Cursos/<Programa>/<Curso>/Unidad-N/Tema-M/HTML/U1_T1-Presentacion.html` (`carpetas-s3.js`), con nombre estable.
- Para S3 el fragmento se envuelve en un documento con `<!doctype html>` y UTF-8.
- Mientras no exista: ZIP con las carpetas `Unidad-N/Tema-M/HTML/`.

## Fases
1. **Generador.** Nuevos `servidor/src/presentaciones-moodle/plantilla-tema.html` y `generador-tema.js` a partir del ejemplo U1 T1 (copiarlo de Drive). Colores por nivel como variables. `validarTema`: título, introducción, 3 subtemas, 3 reversos, estrategia, 3 pasos; aplicación opcional. Reutiliza `parsearTemas`, `iconoPara` y el escapado. El generador actual no se toca.
2. **API** en `presentaciones-moodle/rutas.js`, bajo `/api/presentaciones-moodle/curso/:id`, con `zod`, `x-ova` y `pipelineCurso`: `POST analizar`, `vista-previa`, `zip` (lectura) y `guardar` (escritura). El nivel se sugiere con `nivelDe`.
3. **Interfaz.** Nuevo `PresentacionTemaCurso.jsx` (enlace del documento «Temas», nivel, lista por tema, campos editables, vista previa aislada, ZIP, guardar). Tercer botón en `mx3-fases` de `MatricesH5P.jsx`, sin depender de que haya matrices; en esa fase se oculta lo propio de matrices y H5P. Probar en `Workspace.jsx` y `DisenoCurso.jsx`.
4. **Subida** (`guardar.js`): de a un archivo, informando fallos parciales. Sin migración; por eso no habrá historial de lo guardado ni ediciones compartidas entre equipos.
5. **Sustento y guía** en `<curso>/HTML/`, si se confirma que son los de Praxia.
6. **Revisión** del código con Codex.

## Pruebas (añadir a `servidor/package.json`)
- `test/presentacion-tema.test.js`: 8 temas, 4 niveles, 2 pantallas, 3 tarjetas, escapado, faltantes y sin marcas sin reemplazar.
- `test/presentacion-tema-curso.test.js`: permisos (dueño, diseñador, seguimiento, ajeno), `x-ova`, ruta y nombre, servicio caído.
- A mano: navegador a 1000 y 640 px y pegado real en Moodle.

## Riesgos
- Moodle puede filtrar `<script>` al pegar el fragmento (sin probar).
- Dos presentaciones en una misma página podrían chocar por IDs o JS global.
- Un iframe desde S3 con altura fija puede recortar la pieza.

## Dudas y opción por defecto
| Duda | Por defecto | ¿Bloquea? |
|---|---|---|
| Origen del reverso, la estrategia, la ruta y la aplicación | Campos manuales, sin IA | La automatización completa |
| ¿Siempre 3 subtemas y 2 pantallas? | Sí; otro número queda incompleto | No |
| ¿Fragmento o `_Moodle.txt`? | Solo fragmento | No |
| ¿Botón de pantalla completa? | Sin botón, como los ejemplos | No |
| Educación continua | No ofrecerla | Ese nivel |
| ¿Drive o S3? | S3 | Confirmar antes de la fase 4 |
| Bibliografías y guía | Las que ya genera Praxia | Fase 5 |
| ¿«Tú» o «usted»? | Copiar los textos de los ejemplos | No |
