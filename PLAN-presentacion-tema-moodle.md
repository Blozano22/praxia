# Plan · Presentación de tema para Moodle (nuevo apartado de Praxia)

Estado: **propuesta, sin código**. Orquesta Opus; Codex (gpt-5.6-sol, solo lectura) revisó y propuso la arquitectura. Fecha: 2026-12-16.

## Qué es

Hoy, a mano: se duplica `U01_T01.html`, se editan textos, se corre `generar.py` y se pega el `_Moodle.txt` en una Etiqueta de Moodle 4.5.1.
Objetivo: Praxia lee el Google Doc «Temas» del curso y entrega, **por tema**, el HTML editable y su `_Moodle.txt`, con el fondo del nivel de formación.

### La pieza (3 pantallas, sin JS para navegar)
1. **Presentación**: título del tema, «Tema N», icono, introducción, «¿Qué aprenderá?» con 2 tarjetas giratorias (frente: frase · dorso: «Resultado N» + texto).
2. **Cómo aprenderá**: párrafo de estrategias + 2 tarjetas info (título variable: «Exploración conceptual», «Aprendizaje interactivo», «Análisis y aplicación»).
3. **Ruta de aprendizaje**: Subtemas 1–3.

Fondo `--textura` = JPEG en Base64 dentro del HTML (~259 KB por tema). Script final `diepo-altura-v1` informa la altura.

### El envoltorio Moodle (lo que hace `generar.py`)
`<div class="diepo-pieza-v1">` + script que decodifica el Base64, crea `iframe sandbox="allow-scripts"` con `srcdoc` y ajusta la altura solo si `e.source` es su propio iframe. Validaciones: exige `<title>`, exige `diepo-altura-v1`, prohíbe Google Fonts; título con `JSON.stringify` y `<` escapado.

> Ojo: `U1_Tema1_sin_marco.txt` es una variante vieja (clase `diepo-css-u1t1`, mensaje `diepo-u1t1-alto`, fondo transparente). **El estándar es `Generado_para_implementar.txt`** (`diepo-pieza-v1` / `diepo-altura-v1`), que ya aísla dos copias en la misma página por `e.source`.

## Decisiones

| Tema | Decisión |
|---|---|
| Dónde se genera | **API** (servidor), determinista. El cliente solo elige, previsualiza y descarga. |
| Persistencia | **Ninguna en v1**: sin migración ni tablas; HTML/TXT se regeneran desde el doc. |
| Lectura del doc | Reutilizar `descargarDocumento()` de `servidor/src/matriz-aula/documento-unidad.js` (export txt, hosts permitidos, caché). |
| Datos faltantes | No se inventan: el tema queda **Incompleto**, se muestra `[FALTA: …]` en la vista previa y no se descarga. |
| Fondos | 5 PNG (3316×2354) → JPEG ~1600 px, calidad ~80, sin metadatos, en `servidor/src/presentaciones-moodle/fondos/`. |
| Educación continua | Mapa propio del módulo (5 niveles). **No** tocar `FORMACIONES` global (el SQL solo acepta 4). |
| Iconos | Catálogo local de SVG; por palabras clave del título/subtemas, si no hay coincidencia un icono neutro fijo por hash. Determinista. |
| Fuente | `system-ui` (Poppins no se carga dentro del iframe). |

## Parser del doc «Temas»

El doc es irregular (verificado en el de Fundamentos de Administración):
- Falta `# Unidad 1` y `# Tema 1/2` al inicio; aparecen después.
- Botones «Siguiente →» y «← Anterior | Guía del tema | Volver al inicio ↻» a veces sí, a veces no → se ignoran (la plantilla pone su navegación).
- Tema 2, «Aprendizaje interactivo» viene **cortado** («…las galerías para ») → aviso «posiblemente cortado».

Por eso: máquina de estados guiada por los marcadores `01. Presentación` / `02. Ruta y estrategias`, `Tema N`, `Introducción`, `Tarjeta N`, `Cara frontal:`, `Cara posterior: Resultado N`, `Paso a paso`, `Subtema N`. `# Unidad N` cambia la unidad cuando aparece. Comparación sin acentos/mayúsculas, texto original intacto. Las líneas de navegación se quitan solo si coinciden completas.

## Fases

1. **Insumos**: `servidor/src/presentaciones-moodle/plantilla.html` (desde el HTML estándar, con marcas únicas), `fondos/*.jpg`, fixture del doc «Temas» en `servidor/test/fixtures/`.
2. **Parser**: `parser.js` → `{ unidad, tema, titulo, intro, tarjetas[2], estrategias, info[2], subtemas[], avisos[], estado }`.
3. **Generador**: `iconos.js`, `generador.js` (escape HTML, ids únicos `t1/t2` por pieza y `for` coincidentes, fondo), `moodle.js` (port de `generar.py` con sus validaciones).
4. **API**: `rutas.js` montado en `servidor/src/app.js` como `/api/presentaciones-moodle` con sesión, `proyectos.ver_propios`, zod y `x-ova`. Endpoints: `analizar`, `vista-previa`, `descargar` (HTML o TXT), `descargar-zip`. Sin SQL.
5. **UI**: `PresentacionesMoodle.jsx` + `.css`, entrada de menú en `App.jsx`. Curso (o URL del doc) → Analizar → lista por unidad/tema con estado y avisos → vista previa en `iframe sandbox="allow-scripts"` con `srcDoc` → descargas.
6. **Pruebas**: `servidor/test/presentaciones-moodle.test.js` (añadir a la lista de `package.json`): doc regular, encabezados ausentes, navegación presente/ausente, párrafo cortado, tema incompleto, escape `<>&"'` y `</script>`, Base64 reversible, sin Google Fonts, sandbox exacto. `npm test` + `npm run build`.
7. **Piloto en Moodle** (checklist del léame): docente/estudiante, PC/celular, 3 pantallas, giro de tarjetas, teclado, altura sin doble scroll, dos copias en la misma página, sin fuentes externas en Red.

Reparto: Codex implementa fases 2–3 y pruebas (lógica pura, aislada); Opus hace insumos, API, UI, integración y revisión final.

## Riesgos
- El export txt de Google pierde negritas: los marcadores textuales son el contrato editorial con quien escribe el doc.
- Tamaño: ~259 KB × temas → limitar el ZIP; medir el JPEG final antes de fijar límites.
- Formación ausente o ambigua → bloquear, no elegir fondo al azar.
- Sustituir en la plantilla con regex puede romper CSS: usar marcas únicas y validar el resultado.

## Preguntas abiertas
1. ¿De dónde sale el doc «Temas»: lo genera n8n por curso (y Praxia ya guarda su enlace) o se pega la URL a mano?
2. ¿El nivel sale del curso en Praxia o se elige en pantalla?
3. ¿Iconos automáticos por palabras clave están bien, o quieren elegirlos por tema?
4. ¿Hace falta el ZIP en la v1, o basta descargar por tema?
