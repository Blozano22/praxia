# Agente de teorías por estructura del syllabus (sin Opus)

Contexto para otro Claude. Idioma del proyecto: español.

## Qué hace

Dado un syllabus (unidades → temas → subtemas) y los guiones de cada tema, produce:
1. Un documento Word con **teorías de la administración por subtema**, en fichas profundas (contexto, conceptos clave, desarrollo, aplicación al servicio de Policía, críticas, relación con otras teorías, referencia APA, enlace).
2. Una comparación de cada teoría con el guion de su tema (nivel alta/media/baja/ninguna + cita literal) y un **cuadro comparativo**.

Se probó con «Fundamentos de Administración» (Tecnología en Gestión del Servicio de Policía, Colombia): 2 unidades, 8 temas, 24 subtemas, 8 guiones. No es un agente guardado en `.claude/agents/`: es un pipeline de varios agentes más scripts, orquestado desde la conversación.

## Pipeline (sin Opus)

| Fase | Quién | Entrada → salida |
|---|---|---|
| 1. Buscar | 8 agentes **Haiku** (uno por tema) y 8 corridas de **Codex CLI** (`gpt-5.6-luna`, búsqueda web), en paralelo | `prompt_U#_T#.txt` → `haiku_U#_T#.json` y `codex_U#_T#.json` |
| 2. Fusionar | **Script** `curar_sin_opus.py` | haiku + codex → `cand_U#_T#.json` (todas las candidatas fusionadas) y `juez_in.json` (lista compacta) |
| 3. Juzgar pertinencia | **1 agente Haiku** | `juez_in.json` → `juez_out.json` (3 a 4 elegidas por subtema, con motivo de cada descarte) |
| 4. Aplicar | **Script** `aplicar_juez.py` | `juez_out.json` + `cand_*` → `cur3_U#_T#.json` |
| 5. Comparar con guion | 8 agentes **Haiku** (uno por tema) | `cur*_U#_T#.json` + `Guion_U#_T#.txt` → `gui_U#_T#.json` |
| 6. Documento | **Script** `armar2.py` (python-docx) | cur + gui → `.docx` por unidad/tema/subtema |
| 7. Cuadro | **Script** `cuadro.py` | cur + gui → `.docx` con resumen por tema y detalle |

La versión original usaba **Opus** para curar (4 agentes) y redactar. Se reemplazó por el script de fusión más el juez Haiku. Con Opus coincidía en 89 teorías; sin Opus coincide en 70 de 89 (79 %): ver «Calidad».

## Esquema de una ficha

`{subtema, teoria, autores, anio_obra, contexto, conceptos_clave:[{termino, explicacion}], desarrollo, aplicacion_policia, criticas_limites, relacion_otras, referencia_apa, enlace, verificada_en_web, fuente:"ambas|haiku|codex", nota_curaduria}`

Comparación con guion (`gui_*.json`): `{subtema, teoria, nivel, nombra_autor_o_teoria, evidencia (cita LITERAL ≤200 car.), nota}`.

## Reglas de calidad que se mantienen

- Solo se citan obras vistas en una búsqueda; si no se confirmó, `verificada_en_web=false` y enlace vacío. No inventar DOI, páginas ni citas.
- Enlace secundario (Wikipedia, OpenStax, enciclopedias, Studylib, Scilit, Google Books, etc.) ⇒ `verificada_en_web=false`. El script lo aplica solo.
- Ante enlaces en conflicto, prefiere DOI > editorial/revista > resto.
- Una teoría vive en el tema donde puntúa más (puntaje: encontrada por ambas búsquedas +2, verificada +1, riqueza de la ficha hasta +1).
- La evidencia del guion se verifica por script: debe aparecer **literal** en el guion (los guiones son JSON de una línea; `armar2.py` los aplana antes de buscar). En la última corrida: 79 de 79.
- Los agentes leen los guiones (70–100 KB) por partes o con Grep, no volcados completos, para ahorrar tokens.

## Cómo reutilizarlo con otro syllabus

1. Escribir `temas.json`: `[{u, t, tema, sub:[...]}]` (ver el incluido).
2. Generar un `prompt_U#_T#.txt` por tema (modelo en `prompt_U1_T1.txt`: indicadores de logro de la unidad, tema, subtemas y esquema JSON con las reglas de arriba).
3. Lanzar 1 Haiku por tema (que lea el prompt, busque con WebSearch/WebFetch y escriba `haiku_U#_T#.json`) y 1 Codex por tema:
   `codex exec --skip-git-repo-check -s read-only -m gpt-5.6-luna -c web_search=live -o <salida> - < prompt.txt`, ejecutado desde una carpeta temporal **fuera del proyecto** (solo se le envía contenido público). El modelo por defecto no funciona con la cuenta; usar `gpt-5.6-luna`. En Git Bash, `/tmp` de bash y `C:\tmp` de node son carpetas distintas.
4. Convertir la salida de Codex a JSON (`codex_U#_T#.json`, extrayendo el primer `[ ... ]`).
5. `python curar_sin_opus.py <carpeta>`, lanzar el juez Haiku sobre `juez_in.json`, luego `python aplicar_juez.py <carpeta>`.
6. Un Haiku por tema para `gui_*.json`; después `armar2.py` y `cuadro.py` (tienen **rutas absolutas fijas** en `D`, `SALIDA`/`OUT` y `TEMAS`; ajustarlas, y apuntar `armar2.py` a `cur3_*` en vez de `cur_*`).

## Consumo medido (corrida completa, con Opus)

~3,6 M de tokens: búsqueda Haiku 1,09 M, Codex ~0,42 M (cuenta aparte), curaduría Opus 0,68 M, comparación con guiones 1,45 M. Sin Opus, el juez Haiku gastó ~0,16 M. La comparación con guiones es la fase más cara; se abarata buscando con Grep en vez de leer el guion completo.

## Calidad y límites (honestidad)

- Sin Opus, la selección coincide con la de Opus en 70 de 89 teorías (79 %). El script acerca la pertinencia con puntajes y el juez Haiku es más flojo que Opus para decidir si una teoría aterriza en un subtema: dejó pasar Niskanen, Lindblom, Hackman-Oldham, Perrow y Galbraith, que Opus descartó por pertinencia, y quitó Lipsky, Moore, Moynihan y Lewin, que Opus conservó. Tres subtemas quedaron con 2 teorías y el juez repitió Lipsky, Porter y Barney en más de un subtema.
- La profundidad de las fichas no cambia: Opus también las armó con un script de fusión, no las reescribió.
- Contexto histórico, críticas y ejemplos de Policía son síntesis de los modelos, sin fuente por afirmación. Casi ningún agente abrió las obras completas: confirmaron título, año y editorial en búsquedas.
- Los niveles frente al guion son juicio de modelo (Haiku). Casi ningún guion nombra autores o teorías: el cruce es por contenido.
- **Codex quedó sin créditos** durante la corrida. Falta el paso de contrastación final de referencias (veredictos Coincide / Corregir / No puedo confirmar), que la versión original sí tenía.

## Pendiente

- Regenerar el Word y el cuadro con la selección sin Opus (`cur3_*`) y comparar con guion las ~13 teorías nuevas.
- Verificar DOI y año con Crossref (sin IA; el módulo `servidor/src/bibliografia/` del repo ya consulta Crossref y OpenAlex).
- Recuperar créditos de Codex y volver a correr la contrastación de referencias.
- Decidir si el juez de pertinencia pasa a Codex o a Sonnet para los casos dudosos.

## Archivos de esta carpeta

`curar_sin_opus.py`, `aplicar_juez.py`, `armar2.py`, `cuadro.py`, `temas.json`, `prompt_U1_T1.txt` (modelo de prompt). Los JSON intermedios y los guiones de la corrida están en la carpeta temporal de la sesión y pueden desaparecer.
