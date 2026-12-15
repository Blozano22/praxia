# Plan de implementación: Matriz del aula

**Objetivo:** Añadir en Praxia el apartado «Matriz del aula» para seleccionar un syllabus por nombre y descargar su matriz «Arquitectura del aula» en Excel.

**Arquitectura:** Generación determinista en el servidor. Se cargan los datos guardados del syllabus por su `id`, se extrae la estructura disponible —unidades, temas, subtemas y recursos— y se modifica una copia de la plantilla oficial dentro del `.xlsx`, conservando estilos, combinaciones y rótulos originales. No se usará IA ni se inventará contenido.

**Restricciones globales:**

- UI, documentación y commits en español.
- Express ESM, PostgreSQL con RLS y consultas constantes parametrizadas en `servidor/src/consultas.js`.
- Validación con `zod`.
- Lecturas protegidas por sesión y permiso `proyectos.ver_propios`.
- Toda escritura futura deberá usar `x-ova`; esta funcionalidad solo requiere GET.
- No añadir librerías nuevas salvo justificar `jszip`.
- `npm test` requiere añadir explícitamente cada prueba nueva a `servidor/package.json`.

## 1. Hallazgos

- El syllabus se identifica actualmente por `proyectos.id`; el nombre visible es `proyectos.curso`, guardado también dentro de `datos`.
- La lista de syllabus del usuario sale de `GET /api/proyectos`, mediante `Q.proyectosListar`.
- Las unidades están en `datos.syllabus.documentos[]`, con `unidad`, `nombre`, `url` y, si n8n lo devuelve, `temas`.
- Los temas también pueden existir en `datos.temas[unidad]`, generados al aprobar guiones.
- Los guiones están en `datos.guionesUnidad[unidad].archivos[]`.
- Cada guion puede contener `nombre_tema`, `info`, `guion` y `estructurado`.
- `servidor/src/piloto/unidad.js` lee unidades, temas, recursos y actividades desde documentos de estructura.
- `servidor/src/piloto/guion.js` conserva recursos y actividades, pero `guionEstructurado()` no conserva una jerarquía explícita de subtemas.
- `plataforma-react/src/lib/syllabus.js` normaliza `doc.temas`, `doc.subtemas` y `doc.topics` como temas; actualmente no preserva una estructura explícita unidad → tema → subtema.
- Por tanto:

  - Se pueden llenar con seguridad: nivel cuando exista en `info`, programa, asignatura, nombres de unidades, nombres de temas, recursos y actividades que estén literalmente guardados, correo del usuario autenticado y etiquetas estructurales.
  - No se pueden completar de forma fiable: banners, enlaces de archivos, responsables de diseño, estados, observaciones, rúbricas, bancos de preguntas, formatos de preguntas, bibliografía y subtemas que no estén presentes explícitamente.
  - Los campos sin fuente literal se dejan vacíos y se reportan como «pendiente».
  - No se debe usar el nombre del syllabus para inferir la estructura.

## 2. Decisión de diseño

Se recomienda generación determinista sin IA:

- La estructura ya está guardada en el proyecto y debe reproducirse igual ante la misma entrada.
- La IA podría alterar nombres, inventar subtemas o romper la fidelidad requerida.
- La aplicación no debe depender de servicios externos para generar un archivo descargable.

Flujo:

```text
Nombre visible del syllabus
        ↓
id del proyecto
        ↓
Q.proyectoObtener con propietario_id + id
        ↓
adaptador de estructura
        ↓
copia de plantilla oficial
        ↓
reemplazo de filas, valores y combinaciones
        ↓
.xlsx descargable + informe de pendientes
```

Mapeo:

- Filas 1–4: conservar estructura y rótulos de la plantilla; reemplazar únicamente valores con datos disponibles.
- Presentación del curso: conservar las filas originales; completar solo valores presentes.
- Encabezado principal: copiar literalmente las diez columnas de la plantilla.
- Unidad: una fila estructural `Unidad N`, seguida de `Banner` y `Presentación de la unidad`.
- Tema: filas `Pantalla intro tema` y `Subtemas`.
- Subtema: crear un bloque solo cuando exista el nombre literal del subtema. Combinar A/B siguiendo el patrón de la plantilla.
- Recursos y actividades: usar únicamente nombres, tipos y formatos presentes en los datos.
- Evaluaciones y cierre: conservar sus rótulos exactos; dejar valores no disponibles vacíos.
- Las faltas ortográficas, espacios finales y rótulos como `Crapeta del curso `, `Rúbica`, `Ficha técnicas interactivas` se conservan sin corrección.

Fidelidad:

- Leer `.claude/agents/referencia/Arquitectura del aula - plantilla.xlsx` como archivo fuente.
- Usar `jszip` para cargarlo y modificar solo `xl/worksheets/sheet1.xml`, `xl/sharedStrings.xml` y metadatos necesarios.
- No reconstruir el libro ni generar una hoja desde cero.
- Mantener intactos estilos, dibujos, relaciones, anchos, combinaciones y hojas no modificadas.
- Añadir una prueba que compare los rótulos y combinaciones contra la plantilla.

## 3. Cambios por capa

### Servidor

Crear:

- `servidor/src/matriz-aula/estructura.js`
  - Adaptar `datos.syllabus.documentos`, `datos.temas`, `datos.guionesUnidad` y `datos.recursos`.
  - Devolver una estructura normalizada con nombres literales.
  - Registrar campos no disponibles como pendientes.
  - No completar subtemas ausentes.

- `servidor/src/matriz-aula/xlsx.js`
  - Cargar la plantilla con `jszip`.
  - Clonar filas prototipo existentes.
  - Actualizar shared strings, filas, combinaciones y dimensión de la hoja.
  - Generar el `Buffer` final.
  - Exponer una función de auditoría que revise rótulos, columnas, combinaciones y partes intactas.

- `servidor/src/matriz-aula/generador.js`
  - Recibir proyecto, usuario y ruta de plantilla.
  - Ejecutar extracción, generación y auditoría.
  - Devolver `{ archivo, nombre, pendientes, conteo, auditoria }`.

- `servidor/src/matriz-aula/rutas.js`
  - Añadir `GET /api/matriz-aula/proyectos/:id`.
  - Validar `id` con `zod`.
  - Consultar exclusivamente con `Q.proyectoObtener` y `req.usuario.id`.
  - Responder `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`.
  - Usar nombre seguro basado en `curso`.
  - Devolver 404 si el proyecto no pertenece al usuario.
  - No guardar el archivo en disco ni en base de datos.

Modificar:

- `servidor/src/app.js`
  - Montar las rutas bajo `/api/matriz-aula` después de `exigirCabecera`.

- `servidor/src/consultas.js`
  - Reutilizar `Q.proyectoObtener`; no crear SQL duplicado.
  - Solo añadir una consulta constante si se demuestra que la ruta necesita una consulta distinta.

- `servidor/package.json`
  - Añadir la prueba nueva a la lista explícita de `npm test`.
  - Declarar `jszip` directamente si la implementación lo importa y actualmente solo llega como dependencia transitoria; justificarlo como dependencia necesaria para preservar el `.xlsx`.

Migración:

- No crear migración inicialmente: el proyecto ya almacena la estructura en `datos jsonb` y el archivo se genera bajo demanda.
- No crear tabla de matrices salvo que el usuario solicite historial, versionado o recuperación posterior.

### Plataforma

Crear:

- `plataforma-react/src/components/MatrizAula.jsx`
  - Recibir `lista` y `yo`.
  - Mostrar syllabus por `curso`, agrupando o mostrando también `programa` para distinguir nombres repetidos.
  - Enviar el `id`, nunca el nombre, al servidor.
  - Descargar el `Blob` recibido.
  - Mostrar conteo y pendientes devueltos por el servidor.
  - Mostrar errores de permisos, proyecto inexistente o estructura insuficiente.

- `plataforma-react/src/components/matriz-aula.css`
  - Estilos mínimos coherentes con los componentes existentes.

Modificar:

- `plataforma-react/src/App.jsx`
  - Importar `MatrizAula`.
  - Añadir la vista `matriz-aula`.
  - Registrar hash `#/matriz-aula`.
  - Exigir `proyectos.ver_propios`.
  - Añadir entrada «Matriz del aula» al menú lateral.
  - Mantener la vista accesible al recargar la página.

### Pruebas

Crear:

- `servidor/test/matriz-aula.test.js`

Debe cubrir:

- Extracción literal de unidades y temas.
- No invención de subtemas ni contenido.
- Pendientes para campos sin fuente.
- Generación de una matriz con estructura mínima.
- Rótulos exactos de la plantilla.
- Combinaciones A/B equivalentes al patrón esperado.
- Preservación de archivos no modificados del ZIP.
- Nombre seguro del archivo.
- Acceso autorizado al proyecto propio.
- Rechazo de proyecto ajeno o inexistente.
- Descarga con tipo MIME correcto.

Modificar:

- `servidor/package.json`
  - Añadir explícitamente `test/matriz-aula.test.js` a `npm test`.

### Documentación

Modificar solo si corresponde:

- `servidor/LEEME.md`
  - Añadir endpoint, permiso, formato de descarga y comportamiento de pendientes.

- `CLAUDE.md`
  - Actualizar la descripción de la nueva funcionalidad y aclarar que la matriz se genera determinísticamente desde la plantilla oficial.

No modificar `.claude/agents/praxia-matriz-aula.md`; es la fuente de verdad del esquema.

## 4. Reparto para subagentes ECC

### Fase 1 — análisis y contrato

1. **`ecc:planner`**
   - Archivos: ninguno.
   - Dependencias: ninguna.
   - Terminado cuando confirme alcance, rutas y ausencia de migración.

2. **`ecc:architect`**
   - Archivos: ninguno.
   - Dependencias: `ecc:planner`.
   - Terminado cuando valide el flujo completo y el uso de la plantilla como fuente de verdad.

3. **`ecc:database-reviewer`**
   - Archivos: ninguno.
   - Dependencias: análisis del arquitecto.
   - Terminado cuando confirme RLS, uso de `Q.proyectoObtener` y que no hace falta migración.

Estas tareas pueden ejecutarse en paralelo después de leer el repo.

### Fase 2 — pruebas y servidor

4. **`ecc:tdd-guide`**
   - Archivos: `servidor/test/matriz-aula.test.js`, `servidor/package.json`.
   - Dependencias: contrato de arquitectura.
   - Terminado cuando existan pruebas inicialmente fallidas y estén registradas en `npm test`.

5. **`ecc:code-architect`**
   - Archivos: `servidor/src/matriz-aula/estructura.js`, `servidor/src/matriz-aula/xlsx.js`, `servidor/src/matriz-aula/generador.js`.
   - Dependencias: contrato de estructura y prueba de fidelidad.
   - Terminado cuando el generador sea puro, determinista y use la plantilla oficial.

6. **Subagente servidor**
   - Archivos: `servidor/src/matriz-aula/rutas.js`, `servidor/src/app.js`, `servidor/src/consultas.js`.
   - Dependencias: interfaces exportadas por `estructura.js` y `generador.js`.
   - Terminado cuando el endpoint descargue el archivo con autorización, validación y RLS.

Las tareas 5 y 6 pueden ejecutarse en paralelo; no deben tocar los mismos archivos. La tarea 4 puede ejecutarse en paralelo con ambas.

### Fase 3 — plataforma

7. **Subagente React**
   - Archivos: `plataforma-react/src/components/MatrizAula.jsx`, `plataforma-react/src/components/matriz-aula.css`, `plataforma-react/src/App.jsx`.
   - Dependencias: contrato definitivo del endpoint.
   - Terminado cuando `#/matriz-aula` permita seleccionar un syllabus por nombre y descargar su matriz.

Debe ejecutarse después de acordar la forma final del endpoint para evitar cambios incompatibles.

### Fase 4 — documentación y revisión

8. **`ecc:doc-updater`**
   - Archivos: `servidor/LEEME.md`, `CLAUDE.md`, solo si la revisión confirma que requieren actualización.
   - Dependencias: servidor y frontend terminados.
   - Terminado cuando documente el endpoint, permiso, plantilla y pendientes.

9. **`ecc:security-reviewer`**
   - Archivos: ninguno.
   - Dependencias: rutas terminadas.
   - Terminado cuando verifique autorización por usuario, RLS, validación, escape del nombre y ausencia de SQL dinámico.

10. **`ecc:react-reviewer`**
    - Archivos: ninguno.
    - Dependencias: frontend terminado.
    - Terminado cuando verifique hash, permiso, accesibilidad, descarga binaria y selección por `id`.

11. **`ecc:code-reviewer`**
    - Archivos: ninguno.
    - Dependencias: todas las implementaciones terminadas.
    - Terminado cuando no queden conflictos, duplicación innecesaria ni violaciones de las reglas del repo.

12. **`ecc:e2e-runner`**
    - Archivos: ninguno.
    - Dependencias: revisiones anteriores.
    - Terminado cuando pruebe selección, descarga, contenido, pendientes y recarga mediante hash.

13. **`verification-before-completion`**
    - Ejecutar `npm test` del servidor y `npm run build` de la plataforma.
    - Verificar que el `.xlsx` abre correctamente y que la auditoría de plantilla reporta cero diferencias estructurales no autorizadas.

## 5. Riesgos y preguntas abiertas

1. ¿Los documentos de unidad actualmente devueltos por n8n contienen subtemas explícitos o solo temas? El modelo guardado actual no conserva subtemas de forma inequívoca.
2. ¿La matriz debe generarse aunque falten subtemas, o debe bloquearse hasta que exista la estructura completa?
3. ¿El correo de E3 debe ser el del usuario que genera la matriz o un responsable académico almacenado en el syllabus?
4. ¿La plantilla debe estar disponible en producción mediante la ruta `.claude/...` o debe configurarse una ruta externa?
5. ¿Se necesita historial de matrices generadas o solo descarga bajo demanda?

## 6. Criterios de aceptación verificables

- La vista `#/matriz-aula` aparece únicamente a usuarios con `proyectos.ver_propios`.
- El usuario selecciona un syllabus por nombre, pero la petición usa su `id`.
- Un nombre duplicado se puede distinguir por programa u otro dato visible.
- La descarga produce un archivo `Arquitectura del aula - <Asignatura>.xlsx`.
- El archivo parte de la plantilla oficial y conserva `Hoja 1`, estilos, combinaciones y rótulos exactos.
- Las faltas y espacios finales de la plantilla permanecen intactos.
- Las unidades, temas y subtemas usados en la matriz coinciden literalmente con la estructura guardada.
- Ningún campo ausente se rellena con contenido inventado.
- La respuesta o la interfaz muestra el conteo de unidades, temas y subtemas y la lista de pendientes.
- Un usuario no puede descargar la matriz de otro proyecto.
- La prueba de fidelidad contra la plantilla pasa con cero diferencias de nombres y columnas.
- `npm test` incluye y ejecuta la prueba nueva.
- `npm run build` de React finaliza correctamente.
- Excel abre el archivo generado sin perder la hoja ni las combinaciones esperadas.
---

## 7. Decisiones tomadas para ejecutar (sobre las preguntas abiertas)

1. **Subtemas:** la matriz se genera aunque falten; lo que no esté en los datos queda vacío y se lista como «pendiente» (no se bloquea).
2. **Correo de E3:** el del usuario que genera la matriz.
3. **Ruta de la plantilla:** copia en `servidor/recursos/matriz-aula/plantilla.xlsx` (la ruta `.claude/` no viaja a producción). La de `.claude/agents/referencia/` sigue siendo la referencia del subagente; ambas deben ser idénticas (la prueba lo verifica).
4. **Historial:** no; descarga bajo demanda, sin migración.
5. **Contrato del endpoint (para trabajar en paralelo):**
   - `GET /api/matriz-aula/proyectos/:id/resumen` → JSON `{ nombre, conteo: { unidades, temas, subtemas }, pendientes: [string], auditoria: { diferencias: number, detalle: [string] } }`
   - `GET /api/matriz-aula/proyectos/:id/descargar` → `.xlsx` (`Content-Disposition` con `Arquitectura del aula - <curso>.xlsx`, nombre saneado).
   - Ambos con sesión y permiso `proyectos.ver_propios`; 404 si el proyecto no es del usuario.
6. **Agentes con escritura:** `ecc:code-architect`, `ecc:planner`, `ecc:architect` y los revisores son de solo lectura; la implementación la hacen `ecc:tdd-guide` (servidor) y `ecc:react-build-resolver` (plataforma), y los revisores ECC auditan después.
