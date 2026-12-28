# Servidor y base de datos de la plataforma

Node (Express) + PostgreSQL. La plataforma React habla con este servidor; ya no guarda nada en el navegador.

## Qué resuelve

| Necesidad | Cómo se resuelve |
|---|---|
| Usuarios, roles y permisos | Tablas `usuarios`, `roles`, `permisos`, `rol_permisos`. Roles: **admin**, **coordinador**, **docente**. Una persona puede tener **varios roles** (tabla `usuario_roles`) y sus permisos se suman. |
| Cada persona ve solo lo que crea | Cada syllabus y cada enlace tiene `propietario_id`. La clave es `(propietario, id)`: nadie puede pisar el de otra persona. Además, la base aplica **seguridad por fila (RLS)**: aunque una consulta olvidara el filtro, PostgreSQL no entrega ni deja escribir filas ajenas. |
| Guardar todas las URL generadas | Tabla `enlaces`: syllabus, carpeta, documento por unidad y guiones, con su propietario. Solo se aceptan `https://`. |
| Consultas seguras | Ver «Cómo evitamos la inyección SQL». |

### Permisos por rol (por defecto)

| Permiso | admin | coordinador | docente |
|---|:-:|:-:|:-:|
| proyectos.crear / ver_propios / editar / eliminar | | ✔ | ✔ |
| usuarios.gestionar (crear, cambiar rol, activar, clave) | ✔ | | |
| auditoria.ver | ✔ | | |
| proyectos.ver_todos | no se asigna a nadie | | |

El administrador gestiona cuentas pero **no ve el contenido de los demás**. Si algún día se quiere que lo vea:
`INSERT INTO rol_permisos VALUES (1, 5);` (rol admin, permiso `proyectos.ver_todos`).

## Cómo evitamos la inyección SQL

1. **Ninguna consulta se arma con texto del usuario.** Todas están escritas a mano en `src/consultas.js`, como constantes. Los datos viajan aparte (`$1`, `$2`…).
2. **No hay consultas genéricas.** No existe nada como `seleccionar(tabla, campo, valor)`: cada operación (login, listar mis syllabus, borrar el mío…) tiene su propia consulta con sus columnas y condiciones fijas. Nombres de tablas y columnas nunca vienen de fuera.
3. **Validación antes de la base de datos** (`zod`): correo, identificadores (`^[A-Za-z0-9_-]{1,64}$`), roles (lista cerrada), tamaños. Lo que no cumple se rechaza con 400.
4. **Restricciones en la propia base** (`CHECK`): formato de id, correo, `https://` en los enlaces, largos máximos.
5. **Usuario de la aplicación sin privilegios de dueño** (`ova_app`): sin `DROP`, sin crear tablas, sin saltarse RLS; solo puede modificar las columnas que necesita.
6. Una prueba automática verifica que `consultas.js` no use `${}` y que las rutas no escriban SQL.

Otras protecciones: claves con bcrypt (costo 12), sesión en cookie `httpOnly` + `SameSite=Strict`, cabecera `x-ova` obligatoria en escrituras (anti-CSRF), bloqueo tras 5 fallos (15 min), límite de intentos por IP, mismo mensaje de error exista o no el correo, sesión revocable al instante (desactivar usuario / cambiar rol / salir), cabeceras de `helmet`, errores internos sin detalle, registro de actividad en `auditoria`.

## Puesta en marcha

1. **Crear la base y los dos usuarios de PostgreSQL** (como administrador de PostgreSQL):
   ```sql
   CREATE DATABASE ova;
   CREATE ROLE ova_app LOGIN PASSWORD 'ELIGE_UNA_CLAVE_LARGA' NOSUPERUSER NOBYPASSRLS;
   ```
   (El dueño de la base puede ser `postgres` u otro usuario propio.)
2. `cd servidor && npm install`
3. Copiar `.env.ejemplo` a `.env` y completar `DATABASE_URL`, `DATABASE_URL_DUENO` y `JWT_SECRET`.
4. Crear las tablas: `npm run db:migrar`
5. Crear el primer administrador (la clave no se guarda en ningún archivo):
   ```bash
   ADMIN_CORREO=persona@dominio ADMIN_NOMBRE="Nombre" ADMIN_CLAVE='UnaClaveSegura123' npm run usuario:crear-admin
   ```
6. Compilar la plataforma (`cd ../plataforma-react && npm run build`) y arrancar: `cd ../servidor && npm start`.
   Se abre en `http://localhost:3001`. El servidor entrega la plataforma y la API desde el mismo origen.

En **desarrollo**: `npm run dev` en `servidor/` y `npm run dev` en `plataforma-react/` (Vite reenvía `/api` al servidor).

En **producción**: usar HTTPS y poner `COOKIE_SEGURA=true`.

## Probar sin instalar PostgreSQL

- `npm test`: levanta un PostgreSQL temporal y ejecuta 10 pruebas (permisos, propiedad de los datos, RLS, intentos de inyección, bloqueo de cuenta…).
- `npm run demo`: deja corriendo servidor y base temporales con tres usuarios de prueba (`admin@demo.co`, `ana@demo.co`, `beto@demo.co`, clave `ClaveDemo2026`). No es para producción; todo se borra al cerrar.

## Datos que ya existían en el navegador

Al iniciar sesión, si en ese navegador había syllabus guardados antes (IndexedDB), aparece un aviso para **importarlos a tu cuenta**.

## Archivos

- `sql/001_esquema.sql`: tablas, roles, permisos, RLS y privilegios.
- `src/consultas.js`: todas las consultas SQL, fijas y parametrizadas.
- `src/rutas.js`: endpoints, validación y permisos.
- `src/seguridad.js`: claves, sesión, permisos, anti-CSRF.
- `src/enlaces.js`: extrae los enlaces de un syllabus.
- `test/seguridad.test.js`: pruebas contra PostgreSQL real.

## Bibliografía (src/bibliografia)

Lee la bibliografía de un syllabus: busca cada fuente (DOI, página web o PDF), descarga el archivo, guarda **todo el texto página por página** y arma la cita y la referencia en **APA 7**. Sin IA: solo lectura de archivos, metadatos y reglas.

**Base de datos** (`sql/002_bibliografia.sql`): `bib_trabajos` (una corrida por syllabus) → `bib_fuentes` (una por referencia, con metadatos y cita APA) → `bib_autores` · `bib_documentos` (PDF/HTML/DOCX con huella sha256) → `bib_paginas` (texto por página, con búsqueda de texto completo). Cada fila tiene `propietario_id` y la misma política de filas que `proyectos`.

**Orden en que se resuelve cada fuente** (`orquestador.js`): texto del syllabus → Crossref (si hay DOI) → página o archivo → PDF que enlaza la página → texto a la base → cita. Los metadatos se funden por prioridad: Crossref > página web > metadatos del PDF > lo escrito en el syllabus.

**Seguridad:** las direcciones que escribe una persona pasan por `red.js`: solo http/https, puertos 80/443, nunca direcciones privadas o locales, cada redirección se revalida, tope de 40 MB y de tiempo.

**API** (`/api/bibliografia`, requiere sesión y permiso `proyectos.crear`):

| Método y ruta | Qué hace |
| --- | --- |
| `POST /trabajos` | Crea un trabajo con `{texto}`, `{entradas:[...]}` o `{syllabusUrl}` (Google Doc). Responde 202 y sigue en segundo plano. |
| `GET /trabajos/:id` | Avance, fuentes, autores y documentos. |
| `GET /trabajos/:id/referencias` | Bibliografía APA 7 ordenada, con la cita en el texto de cada fuente. |
| `GET /trabajos/:id/buscar?q=` | Búsqueda en todo el texto leído; cada resultado trae su cita con la página. |
| `GET /documentos/:id/paginas?desde=&hasta=` | Texto completo por páginas. |
| `GET /fuentes/:id/cita?pagina=12` | Cita en el texto con página, por ejemplo `(Pérez y Gómez, 2020, p. 12)`. |

**Aplicar la migración** (es idempotente): `DATABASE_URL_DUENO=postgres://postgres:CLAVE@localhost:5432/ova npm run db:migrar`. Pruebas: `npm test`.

**Límites conocidos:** los PDF escaneados (imágenes) se registran sin texto: no hay OCR. Páginas que exigen sesión o captcha quedan como `sin_acceso`. Las páginas web se numeran por bloques de ~3000 caracteres («bloque N»).

## Sesión y generación de guiones con n8n

**Sesión.** Se renueva sola mientras se usa la plataforma: vence tras `SESION_DIAS_INACTIVIDAD` días sin actividad (7 por defecto) y, en todo caso, a los `SESION_DIAS_MAXIMO` días de haber iniciado (30). Una sesión también termina al cerrar sesión, desactivar a la persona, cambiarle la clave o los roles. `HORAS_SESION` (de versiones anteriores) ya no se usa: si está en el `.env`, se puede borrar.

**Guiones con identificador.** La llamada al flujo de n8n que escribe los guiones la hace el **servidor**, no el navegador (`src/guiones/rutas.js`, tabla `guiones_trabajos`). Cada generación es un *trabajo* con identificador:

| Ruta (`/api/guiones`) | Qué hace |
| --- | --- |
| `POST /trabajos` | Lanza la generación de una unidad. Responde 202 con el id y sigue en segundo plano. Si ya hay una en curso para esa unidad, responde 409 con `ya: true` y el id de la que corre. |
| `GET /trabajos` | Los trabajos de la persona: `en_curso`, `listo` o `error`. |
| `GET /trabajos/:id/respuesta` | La respuesta de n8n de un trabajo `listo`. |
| `DELETE /trabajos/:id` | Lo quita (la página lo hace al guardar los guiones en el syllabus). |

Así, aunque se cierre la página o venza la sesión, la generación sigue; al volver, la plataforma sabe que está en curso (o ya terminó) y no deja lanzarla otra vez. Una sola por syllabus y unidad (índice único en la base). Si n8n falla o no responde en `N8N_MINUTOS_MAXIMO` (45), el trabajo queda con error; si el servidor se reinicia, lo que estaba en curso se marca como fallido al arrancar.

**Para el flujo de n8n:** el cuerpo que recibe trae ahora además `trabajo_id` (el identificador del trabajo). No hace falta usarlo; sirve para registrarlo o relacionar la ejecución. La dirección del flujo es la que guarda el administrador en «Conexión n8n» (o `N8N_GUIONES_URL`, por defecto la de siempre).

**Reiniciar sin perder trabajo.** Un reinicio del servidor SÍ corta las generaciones en curso: Praxia mantiene abierta la petición a n8n esperando el resultado, y al arrancar lo que seguía «en curso» se marca como fallido. Antes de reiniciar, comprueba que no haya ninguna (despliegue seguro; si hay, el comando falla y no reinicia):

```
cd /var/www/html/praxia/servidor && npm run puede-reiniciar && sudo -u proy3ctos pm2 restart praxia
```

`npm run puede-reiniciar` imprime «Se puede reiniciar» (código 0) o la lista de proyecto, unidad y hora con «NO reinicie todavía» (código 1). La administración ve lo mismo en `GET /api/admin/trabajos-en-curso` y como aviso en «Conexión n8n». Solo cuenta generaciones de guiones (no las lecturas de bibliografía). Los pedidos de video no cuentan: los ya enviados siguen en su servicio aunque Praxia se reinicie, y los que se estaban enviando se retoman solos al arrancar.

**Aplicar el cambio de esquema** (idempotente; crea `guiones_trabajos`): `sudo -u postgres psql -d ova -f servidor/sql/001_esquema.sql`.

### Crear las unidades también corre en el servidor

«Crear las unidades» (el flujo de n8n que genera un documento por unidad a partir del syllabus) usa el mismo esquema que los guiones: es un *trabajo* con identificador (`src/unidades/rutas.js`, tabla `unidades_trabajos`) y sigue aunque se cierre la página.

| Ruta (`/api/unidades`) | Qué hace |
| --- | --- |
| `POST /trabajos` | Lanza la creación con `{syllabusUrl, carpetaUrl, bibliografiaId, curso?, proyecto?}`. Responde 202 con el id; 409 con `ya: true` si ya hay una en curso para ese syllabus. `proyecto` solo se envía al volver a generar los documentos de un syllabus que ya existe. |
| `GET /trabajos` · `GET /trabajos/:id/respuesta` · `DELETE /trabajos/:id` | Igual que en los guiones. |

Cuando el trabajo termina, la página crea el syllabus con ese resultado (o actualiza el existente), aunque la persona estuviera en otra pantalla o haya vuelto a iniciar sesión. El identificador del syllabus nuevo sale del trabajo, así que reintentar no lo duplica. A n8n le llega además `trabajo_id`. La dirección es la que guarda el administrador en «Conexión n8n» (o `N8N_UNIDADES_URL`).

**Bibliografía recuperable.** Cada lectura guarda el documento de Google del que salió (`bib_trabajos.syllabus_doc`). `GET /api/bibliografia/trabajos/por-syllabus?url=` devuelve la lectura más reciente (de los últimos 14 días) de esa persona para ese enlace: así se retoma desde otra pestaña, tras cerrar la página o desde otro equipo (antes dependía de `sessionStorage`, que es por pestaña).

### Versión del syllabus (el último en guardar ya no pisa)

Cada syllabus guarda un número de versión (`proyectos.version`) que sube con cada guardado. `GET /api/proyectos` lo devuelve como `_v`; quien guarda (`PUT /api/proyectos/:id`) envía el `_v` que tenía. Si en el servidor ya es otro (alguien lo cambió en otra pestaña o equipo), responde **409** con `conflicto: true`, la versión vigente y el syllabus actual, y no escribe nada; la página lo muestra con dos opciones («Ver la versión más reciente» o «Guardar lo mío de todos modos»). Una página antigua que no envía `_v` sigue guardando como antes. Los guardados de un mismo syllabus se atienden de uno en uno.

### Bloqueo de cuenta e intentos de acceso

- A los **10 intentos fallidos seguidos** esa cuenta (solo esa) se bloquea **5 minutos**; pasado el bloqueo cuenta de cero. Un acceso correcto reinicia el contador.
- El límite por IP (`LIMITE_LOGIN`, 300 fallos cada 15 minutos) es solo un tope de seguridad contra quien pruebe muchas cuentas desde un mismo sitio; los accesos correctos no cuentan, así que varias personas en la misma red no se bloquean entre sí.
- Los demás límites de velocidad (bibliografía, guiones, unidades) son **por persona**, no por IP.

**Aplicar el cambio de esquema** (idempotente; crea `unidades_trabajos` y añade las columnas `proyectos.version` y `bib_trabajos.syllabus_doc`): `npm run db:migrar`.

## Avisos de n8n a Praxia (pipeline guiones → matrices → H5P)

n8n **avisa** a Praxia cuando ocurren los eventos de la cadena (matrices y H5P) y Praxia los guarda ligados al curso; Praxia **no consulta** a n8n. Un solo endpoint, sin sesión de persona, protegido por firma: `src/pipeline/eventos.js`.

**Activarlo.** Poner `N8N_EVENTOS_SECRETO` en el `.env` (mínimo 32 caracteres aleatorios; el mismo valor lo guarda n8n en su credencial; **nunca** en el repositorio ni en el frontend). Sin ese valor el endpoint responde 503 y queda desactivado. Para rotarlo sin cortes: poner el valor viejo en `N8N_EVENTOS_SECRETO_ANTERIOR`, el nuevo en `N8N_EVENTOS_SECRETO`, cambiarlo en n8n y, cuando ya no llegue nada firmado con el viejo, borrar el anterior.

**Petición.** `POST /api/n8n/eventos` (en el servidor publicado: `https://proyectos.americana.edu.co/praxia/api/n8n/eventos`), cuerpo JSON: un aviso, o `{ "eventos": [ … ] }` con hasta 50. Máximo 2 MB.

| Cabecera | Valor |
| --- | --- |
| `X-Praxia-Fecha` | Hora actual en **segundos** (Unix). Se rechaza si difiere más de 5 minutos de la del servidor |
| `X-Praxia-Firma` | **HMAC-SHA256 en hexadecimal** de `fecha + "." + cuerpo`, con el secreto. `cuerpo` son **exactamente los bytes que se envían** |

Vector de referencia (secreto de ejemplo, **no** el real; se imprime con `node scripts/emitir-aviso-prueba.js --vector`): con secreto `secreto-de-prueba`, fecha `1700000000` y cuerpo `{"evento_id":"prueba-0001"}`, la firma es `d0e2186090dde1bb100aaa47b5cff7c63bec6e4a3fdf4a044b031b18cde92c99`.

**Campos comunes de todo aviso:** `evento_id` (único por aviso; **el mismo en un reintento**; 8–100 caracteres `A-Z a-z 0-9 _ . : -`), `evento`, `etapa` (`guiones`, `matrices` o `h5p`), `trabajo_id` (uuid que Praxia le mandó a n8n; `null` si la etapa la inició n8n), `origen_trabajo_id` (uuid del trabajo de guiones del que viene la cadena), `ejecucion_id` (id de la corrida en n8n; obligatorio en matrices y H5P), `proyecto_id` (curso; solo comprobación), `carpeta_raiz`, `secuencia` (entero creciente por corrida), `fecha_evento` (ISO 8601 con zona horaria). Praxia identifica a la persona y al curso **solo** con `trabajo_id` u `origen_trabajo_id`; si `proyecto_id` no coincide, el aviso se rechaza.

| `evento` | Campos propios |
| --- | --- |
| `guiones_terminados` (opcional) | `unidad`, `formacion`, `resultado` (`ok` o `error`), `detalle`, `guiones: [{tema, nombre, url}]` |
| `matrices_inicio` | `unidades: [n]`, `forzar`, `conservar` (opcional) |
| `matrices_fin` | `resultados: [{unidad, formacion, resultado, matriz: {id, url, nombre}, anterior_id, detalle, filas: [...]}]`. `resultado` es `creada`, `omitida_ya_existe`, `reemplazada`, `actualizada` o `error`. `actualizada` (orden con `conservar:true`): n8n conservó la matriz y solo añadió «Actividad usada»; cuenta como matriz lista y sus filas no degradan recursos que Praxia ya tiene (no vuelven a PENDIENTE/EN_PROCESO). También requiere la migración `021`. Cada fila: `id, id_base, variante, alcance, tema, codigo, formato, titulo, con_actividad, generador, estado, observaciones, enlace_guion, enlace_recurso`. `omitida_ya_existe` debe traer también `matriz` y `filas` |
| `h5p_inicio` | `maximo`, `plan: {a_generar: [{id, codigo}], omitidas: [{id, codigo, motivo}]}`. El motivo va en minúsculas con `_` (`sin_plantilla`, `generador_no_h5p`, `estado_no_pendiente`, `tipo_inactivo`, `supera_maximo`…) |
| `h5p_recurso` | `unidad`, `id`, `codigo`, `estado` (`PENDIENTE`, `EN_PROCESO`, `GENERADO` o `ERROR`), `enlace_recurso`, `observaciones` |
| `h5p_fin` | `resumen: {generados, errores, omitidos, pendientes_restantes}` |

Los enlaces deben ser `https://docs.google.com/…` o `https://drive.google.com/…` (las hojas de cálculo están en docs.google.com); cualquier otro se rechaza.

**Respuestas y qué hace n8n con cada una**

| Código | Significado | ¿Reintentar? |
| --- | --- | --- |
| `200` con `{ok, aplicados, duplicados, ignorados, huerfanos, rechazados}` | Procesado y guardado de forma duradera | No |
| `202` con `{huerfano: true}` | El aviso es válido pero no se pudo atribuir a ningún curso (se guarda aparte) | No |
| `400` | Contrato mal armado (`problemas` dice qué campo); no se guarda nada del envío | No (corregir el aviso) |
| `401` | Firma o fecha inválida | No (revisar secreto y reloj) |
| `413`, `429`, `5xx` o sin respuesta | Demasiado grande, demasiados avisos, error o caída | `413` no; `429` y `5xx` **sí**, con espera creciente |
| `503` | Receptor sin secreto configurado | Avisar al administrador |

Praxia responde `200` solo **después** de guardar. **Idempotencia:** un `evento_id` ya recibido se responde `200` con `duplicados: 1` y no vuelve a aplicarse. **Orden:** un aviso más antiguo (por `fecha_evento` y, si empatan, `secuencia`) que lo ya guardado de esa unidad o fila no lo sobrescribe (queda registrado como `ignorado_antiguo`); una fecha más de 5 minutos adelantada se recorta a la hora del servidor.

**Qué se guarda** (tablas en `sql/001_esquema.sql`, ligadas a la persona y al curso): `pipeline_origen` (trabajo_id → persona y curso; se escribe al lanzar guiones y se conserva 180 días), `pipeline_ejecuciones` (cada corrida: plan, resumen, último aviso), `pipeline_matrices` (la matriz de cada unidad), `pipeline_recursos` (una fila por recurso), `pipeline_eventos` (registro de todo aviso y su resultado; 60 días).

**Qué ve la persona (paso «4 · Matrices y H5P» del curso).** La pantalla lee solo de Praxia con `GET /api/proyectos/:id/pipeline` (sesión y curso propios): las matrices de cada unidad, sus recursos con su estado, enlaces, errores y motivos de omisión, y las corridas de H5P con su plan y resumen. Mientras algo está en proceso se refresca sola cada 8 s (consulta a Praxia, no a n8n). Lo que lleva tiempo sin avisos se marca **«sin respuesta de n8n»** y deja de contar como en proceso: una corrida o una matriz «generando» sin avisos hace más de 15 minutos, un recurso `EN_PROCESO` sin avisos hace más de 30. Praxia no consulta a n8n para comprobarlo: es un reloj interno.

**Ver la pantalla sin n8n (demo local).** Con `npm run demo` en marcha (si el puerto está ocupado, `PG_PORT=<otro>`): `PG_PORT=<el mismo> node test/demo-pipeline-simulado.js` crea el curso «Curso de demostración del pipeline» para `ana@demo.co` y le manda avisos simulados y firmados (matriz creada, ya existente, con error, recursos generados, con error, en proceso y omitidos con su motivo). `--terminar` cierra la corrida de H5P y `--atascado` deja una matriz y una corrida sin avisos para ver «sin respuesta». Solo para el demo temporal.

**Probar** sin lanzar guiones de verdad: `node scripts/crear-origen-prueba.js <correo> <id del curso>` imprime un `trabajo_id` de prueba; luego `N8N_EVENTOS_SECRETO=… node scripts/emitir-aviso-prueba.js <url> <tipo> <trabajo_id>` envía un aviso de ejemplo firmado.

## Lectura de PDF escaneados (OCR)

Si un PDF no tiene texto seleccionable (es un escaneo), cada página sin texto se dibuja y se lee con Tesseract (español e inglés),
todo dentro de este servidor y sin servicios externos. Los idiomas vienen en las dependencias `@tesseract.js-data/*` y se copian
solos a `servidor/data/ocr` la primera vez. Variables opcionales: `OCR=0` lo apaga, `OCR_MAX_PAGINAS` (60 por defecto) limita las
páginas leídas por documento y `OCR_ESCALA` (2) la resolución. El texto leído así puede traer errores; la lectura queda con la nota
«Leído por OCR».

### Órdenes de Praxia a n8n (matrices y H5P)

Praxia entrega la orden y n8n responde enseguida; el resultado llega por los avisos firmados de arriba. Las direcciones se guardan en la pantalla «Conexión n8n» (administración; sin reiniciar). Si ahí no hay una, se usa la variable del `servidor/.env`. Sin ninguna, el botón queda desactivado:

| Variable | Webhook | Cuerpo que recibe | Respuesta esperada |
| --- | --- | --- | --- |
| `N8N_MATRICES_URL` | subflujo de matrices | `{ trabajo_id, proyecto_id, carpeta_raiz, unidades:[n], unidades_detalle:[{ numero, formacion, guiones:[{ tema, nombre, url }] }], forzar, conservar? }` (`POST .../pipeline/matrices` acepta `conservar:true`: Praxia manda `forzar:false`; n8n no reemplaza la matriz existente y solo agrega la columna de actividades) (Praxia no manda unidades sin guiones) | `200 {ok, ejecucion_id}` de inmediato; `400` con el motivo si falta algo; `409 {ya:true}` si ya hay una corrida en esa carpeta |
| `N8N_H5P_URL` | orquestador de H5P | `{ trabajo_id, proyecto_id, carpeta_raiz, unidades?:[n], reintentar_errores }` (Praxia ya no manda `maximo`: cuántos recursos se generan lo define n8n; si el pedido lo trae, se reenvía) | 2xx tras planificar, idealmente `{ ejecucion_id, plan }`; `409` si ya hay una corrida |

Rutas de Praxia (sesión y permiso `proyectos.crear`): `POST /api/proyectos/:id/pipeline/matrices` y `POST /api/proyectos/:id/pipeline/h5p`. Matrices: una generación a la vez **por unidad** (unidades distintas del mismo curso se piden por separado y corren en paralelo; la misma unidad responde 409 con `unidades`); el flujo de n8n también bloquea por carpeta + unidades. H5P: una por curso a la vez (409). Si n8n no acepta la orden, el curso no queda bloqueado. El flujo de guiones recibe además `proyecto_id` y `carpeta_raiz` (cambio 7.1a del plan).

Antes de lanzar matrices (sin `conservar`), Praxia corre la preparación del curso para cada unidad pedida si le falta algo (`asegurarAsignacion`, la misma de «Crear los guiones»). Si no logra asignar plantillas, responde 409 con `preparacion: 'error'` y el motivo por categoría («No se generó la matriz: …»), y no manda la orden: así no salen matrices sin «Plantilla usada» (con ellas n8n no genera ningún H5P).
`regenerar` (opcional, array de hasta 200 códigos de posición como `["U1-T1-R2"]`): si viene, n8n solo toma esas filas (ya creadas: POR_REVISAR, GENERADO o ERROR, con plantilla) y la orden NO lleva `unidades`. Praxia las marca EN_PROCESO conservando enlace, imagen, consumo y contenido; n8n no toca «Enlace del recurso» y el aviso `h5p_recurso` POR_REVISAR nuevo reemplaza el contenido (descarta lo editado a mano). Un código que no esté en las matrices se omite con motivo `no_encontrado`.

### Vista global (coordinación)

`GET /api/pipeline/resumen` (permiso `proyectos.ver_todos`; el menú «Pipeline H5P» que lo mostraba se quitó en dic-2026 y hoy ninguna pantalla lo usa): una fila por curso de todas las personas (matrices listas o con error, recursos generados, en curso, sin respuesta, última actividad), el conteo de avisos de las últimas 24 h y los avisos huérfanos o rechazados para revisión. Solo lectura.

### Tope de tamaño del paquete

Antes de enviar guiones o unidades, Praxia mide el paquete (bibliografía incluida). Si pasa de `N8N_PAQUETE_MAX_MB` (12 por defecto; n8n acepta 16 MiB), responde `413` con el tamaño y el límite en vez de enviarlo y dejar que n8n falle con un error confuso.

### Identificador de fila

El «ID del recurso» de la matriz es el del catálogo (`G-11-A`…) y se repite entre temas; lo único único por fila es su `codigo` (`U1-T2-R3 · G-11-A`). Si una unidad trae ids repetidos en `matrices_fin`, Praxia guarda cada fila con su `codigo`. En los avisos `h5p_inicio` (plan) y `h5p_recurso` envíe siempre `codigo` junto con `id`: Praxia localiza la fila por `codigo` y, si no existe, por `id`.

### Categorías de las plantillas HTML (para n8n)

Cada tipo de recurso del catálogo (`G-09 · Acordeón`…) es una **categoría** con su ID y nombre, y reúne las **variantes** (plantillas publicadas). Se administran en la pantalla «Plantillas HTML → Categorías para n8n» (ver: quien ve las plantillas; crear, renombrar, borrar y asignar: quien las revisa). Rutas: `GET/POST /api/plantillas/categorias`, `PUT/DELETE /api/plantillas/categorias/:id`, `PUT /api/plantillas/asignacion/:plantilla` (`{categoria: "G-09" | null}`).

El índice público `GET /plantillas-html/plantillas.json` (sin sesión) conserva `marcas`, `total` y `plantillas[].nombre/archivo` y añade `plantillas[].id_catalogo`, `categorias[{id, nombre, variantes[{nombre, archivo}]}]` y `sin_categoria[]`. Si la base de datos no responde, entrega el archivo del build tal cual (sin lo nuevo). La primera vez se crean las categorías G-00…G-12 y se asignan las plantillas de nombre inequívoco; lo demás queda «sin categoría». No hace falta cambiar nombres de archivo ni el historial de revisiones.

#### Subir plantillas desde la pantalla

En «Plantillas HTML → Categorías para n8n», quien revisa plantillas puede **subir** un HTML (`POST /api/plantillas/subidas {nombre, html, categoria?}`, `PUT` para reemplazar, `DELETE` para quitar; solo las subidas, nunca las del sistema). Se arma y valida con las mismas reglas que el build (estilos y código comunes incrustados, tema DIEPO, **una** marca `{{TITULO}}` y **una** `/*CONTENIDO*/`, hasta 1,5 MB), se guarda en la tabla `plantilla_subidas` y queda publicada en `/plantillas-html/<nombre>.html` y en el índice (`subida: true`), sin compilar ni desplegar. Como la sube una persona y se sirve desde el mismo dominio, se entrega **aislada** (`Content-Security-Policy: sandbox allow-scripts…`, sin `allow-same-origin`): sus scripts corren, pero no pueden usar la sesión de Praxia.

Convención de nombre: n8n deduce la variante del nombre del archivo (`lineatiempo` = 1, `lineatiempo-2` = 2…); la pantalla propone sola el siguiente nombre de la categoría. Que una variante nueva **genere** depende además de que el servicio de H5P la tenga en su librería.

#### Recurso o actividad

Cada categoría es de un **tipo**: `recurso` (acordeón, línea de tiempo…) o `actividad` de autoaprendizaje (crucigrama…). Se elige al crearla (`POST /api/plantillas/categorias {id, nombre, tipo}`; por defecto `recurso`) y se cambia con `PUT /api/plantillas/categorias/:id {nombre?, tipo?}`. El índice público trae `tipo` en cada categoría y en cada plantilla (`null` si no tiene categoría). En la galería de diseños, «Recursos / Actividades» solo filtra lo que se ve.

#### Gestionar las variantes desde Praxia (sin tocar el código)

En cada categoría, «Gestionar variantes» lista todas sus plantillas. Las que **subió una persona** se reemplazan o se eliminan (`PUT`/`DELETE /api/plantillas/subidas/:nombre`). Las **del sistema** son archivos del código y no se borran, pero se pueden **quitar de n8n** y volver a mostrar (`PUT /api/plantillas/ocultas/:nombre {oculta: true|false}`): una plantilla quitada no sale en `/plantillas-html/plantillas.json` (ni en `plantillas`, ni en `categorias`, ni en `total`) y su archivo responde 404; la pantalla la sigue viendo para poder revertirlo. Así n8n solo usa lo que está activo en Praxia. «Eliminar» una del sistema (`DELETE /api/plantillas/sistema/:nombre`) hace lo mismo y además la saca de la pantalla (marca `eliminada` en `plantilla_ocultas`; el archivo sigue en el código y «Mostrar» ya no la trae de vuelta). Requiere `npm run db:migrar` (columna nueva).

El **nombre** de una plantilla subida sale solo del ID de su categoría y del orden de subida: `g-08-v01`, `g-08-v02`… (en una categoría compartida, que sirve a 2 o más formaciones, cada formación numera las suyas: `g-09-tec-v01`, `g-09-esp-v01`… con tec/pre/esp/doc y su contador en `plantilla_categoria_contador`; `POST /api/plantillas/subidas` con `categoria`, sin `nombre`; el número viene de `plantilla_categorias.siguiente_variante` y no se reutiliza al eliminar una variante mientras queden otras de su grupo; si el grupo —la categoría, o su formación y tipo— se queda sin ninguna subida, ya sea por eliminarlas o por moverlas a otra categoría, su numeración vuelve a empezar en 1, y la revisión que tuviera una variante eliminada con ese nombre se aparta para que la nueva no la herede). Requiere `npm run db:migrar` (columna nueva).

**Roles propios:** cada persona puede editar sus propios roles (`PATCH /api/usuarios/:id/roles`); su sesión se renueva en la misma respuesta. Nadie puede quitar el rol de administrador al único administrador activo (409).

**Quién ve las plantillas HTML:** solo los roles Diseñador y Editor HTML. Ni el docente, ni el coordinador, ni el administrador las ven por sí solos (el administrador o el coordinador que además tenga uno de esos roles, sí). El índice público para n8n no depende de la sesión.

**Formaciones por categoría:** cada categoría dice para qué formaciones sirve (`tecnologico`, `profesional`, `especializacion`, `doctorado`) y con qué prioridad (P prioritaria, C complementaria), según el catálogo de formatos por nivel. Sale en `GET /api/plantillas/categorias` (`formaciones`) y en el índice público (`categorias[].formaciones`); se edita con `PUT /api/plantillas/categorias/:id/formaciones` `{formaciones: [{formacion, prioridad}]}`. Requiere `npm run db:migrar` (tabla nueva, con los valores iniciales del catálogo). Las plantillas toman los colores de la formación de `nivel` en el JSON, de `?nivel=` o de `window.__NIVEL` (la vista previa lo inyecta).

**Ficha con categoría y formación:** el comentario de la ficha puede llevar «Categoría Praxia: G-12» y «Formación: especializacion» (tecnologico | profesional | especializacion | doctorado; «licenciatura» = profesional). `POST .../previa` devuelve `ficha`, `categoriaUsada` y `avisos`; sin categoría en la petición se usa la de la ficha; la formación se guarda por variante (`plantilla_subidas.formacion`), sale en el índice (`formacion` por variante) y en `GET /api/plantillas/categorias` (`subidas[n].formacion`). Requiere `npm run db:migrar`.

**Descarga masiva de plantillas subidas:** `GET /api/plantillas/subidas/descarga-masiva.zip` (sesión + `plantillas.ver`) entrega un ZIP con solo las plantillas subidas (no las del sistema), cada una tal cual se subió (`html_crudo`), en `<Recursos|Actividades|Bibliografía>/<ID categoría> <nombre>/[<formación>/]<plantilla>.html` (la carpeta de formación solo si la categoría tiene varias) y un `indice.csv` en la raíz (UTF-8 con BOM, separador `;`: nombre, categoría, nombre_categoria, tipo, formacion, estado, calificable). Incluye variantes de cualquier estado (las archivadas salen como «archivada»). Filtros opcionales `?tipo=recurso|actividad|bibliografia` y `?categoria=ID`. Los nombres se sanean y el ZIP se arma en memoria con `src/plantillas/zip.js` (sin dependencias); si pasa de ~200 MB responde 413. En la galería de Plantillas: «Descargar todas (ZIP)» (pestaña activa) y «Descargar todo». Prueba: `test/descarga-masiva.test.js`.

**Enlace para ver una plantilla (guiones):** `GET /plantillas-html/ver/<nombre>` (con o sin `.html`) es público, sin sesión y aislado: arma al pedirlo la plantilla con su contenido de ejemplo (el original guardado) y la formación de la variante, para poder ponerlo como enlace en un guion. No cambia lo guardado ni `/plantillas-html/<nombre>.html`, que sigue siendo el esqueleto sin ejemplo que descarga n8n. Si la variante no trae ejemplo, responde 404.

**Índice solo con lo subido:** `/plantillas-html/plantillas.json` lista únicamente las plantillas subidas desde la pantalla; las del sistema (archivos del código, que usa la propia plataforma) ya no salen. `PLANTILLAS_INDICE_SOLO_SUBIDAS=0` restablece el comportamiento anterior. Si la base de datos falla se entrega el índice del build.

**Mismos campos por categoría:** todas las variantes de una categoría usan los mismos campos de contenido (los del JSON de ejemplo; `nivel`/`meta.nivel` no cuentan); la categoría define los campos y la variante solo cambia el diseño. Al subir, reemplazar o mover, se compara con la variante subida más antigua de la categoría que tenga ejemplo; **si la categoría sirve a 2 o más formaciones (compartida), con la más antigua de la categoría Y la misma formación** (cada formación tiene sus propios campos; la variante debe decir su formación: `formacion` en el cuerpo, o `Formación:` en la ficha; sin ella, `400` con `requiereFormacion`; una formación que la categoría no sirve también se rechaza; las subidas sin formación no sirven de referencia a nadie). En una categoría de una sola formación se compara con toda la categoría, como antes. Si difiere, `409` con `faltan`, `sobran` y `referencia` (y `requiereConfirmacion: 'esquema'`); nadie puede forzarla (ya no existe `esquemaDistinto`). `POST .../previa` devuelve `esquema` con la comparación antes de subir. **Índice público:** cada plantilla/variante trae `estado` (`aprobada` | `en_revision` | `rechazada`; sin historial, `en_revision`), `fecha_estado` (ISO o null) y `esquema_ok` (true/false/null si no hay con qué comparar). Requiere `npm run db:migrar` (columna `esquema`).

**Lo propio:** quien solo sube (Editor HTML) puede reemplazar (`PUT /api/plantillas/subidas/:nombre`), mover (`POST /api/plantillas/subidas/:nombre/mover {categoria}`) y eliminar (`DELETE`) únicamente las plantillas que subió él (403 con las ajenas); quien revisa, cualquiera. Mover cambia también el nombre (g-09-v03 → g-10-v01, con el contador de la categoría nueva) y traslada la categoría y el historial de revisión. `GET /api/plantillas/categorias` marca cuáles son `propia`.

**Rol «Editor HTML»** (`editor_html`, permisos `plantillas.ver` y `plantillas.subir`): ve la galería de diseños y sube variantes, pero no ve «Categorías para n8n» (permiso `plantillas.categorias`, que tienen los demás roles) ni aprueba, rechaza, manda a revisión, cambia categorías, oculta, reemplaza o elimina. **Vista previa antes de subir:** `POST /api/plantillas/subidas/previa` `{html, categoria?}` valida y arma el archivo sin guardarlo y devuelve `{conEjemplo, html, nombre}` (o 400 con el motivo). Requiere `npm run db:migrar` (rol y permisos nuevos).

Una plantilla subida puede traer su **contenido de ejemplo** entre `/*CONTENIDO*/` y `/*FIN-CONTENIDO*/` (un objeto JSON válido): al subirla, n8n recibe la plantilla con la marca sola y `GET /api/plantillas/subidas/:nombre/ejemplo` devuelve el HTML con el ejemplo puesto (lo usa «Ver»). La guía para quien genera los HTML está en `guia-html/GUIA-HTML-PRAXIA.md` (un solo archivo: reglas + límites de las cuatro formaciones, generado de los Excel «Estructura RED»).

### Actividades (categorías `ACT-G-01`, `ACT-E-03-TEC`…)
Las categorías de tipo `actividad` siguen el plan de trabajo: `ACT-G-01` (general: sirve a varias formaciones, que se marcan en la categoría y se eligen al subir) y `ACT-E-03-TEC` (específica: número y, **al final**, la formación `TEC`/`PRO`/`ESP`/`DOC`; esa formación queda marcada sola, no admite otra y no hay que elegirla al subir). El orden anterior `ACT-E-TEC-03` se sigue aceptando. **La restricción de la base cambió: hay que `npm run db:migrar` antes de reiniciar**, o crear `ACT-E-03-TEC` da error. Cada variante de actividad es **calificable (`c`) o práctica (`p`)**: se elige al subirla (`calificable: true|false` en `POST /api/plantillas/subidas`, que también acepta `PUT` y `mover`) o con la línea de la ficha `Tipo de actividad: calificable` / `práctica`; sin tipo responde 400 (`requiereTipo`). El nombre sale del plan: categoría + formación (si el código de la categoría no la lleva ya) + tipo + `v` y el número **sin ceros**, y cada formación y tipo numera las suyas por orden de subida (tabla `plantilla_actividad_contador`, no se reutiliza al eliminar): `act-g-01-tec-c-v1`, `act-g-01-tec-p-v2`, `act-e-03-tec-p-v1`. Profesional se escribe `pro` en las actividades (en los recursos es `pre`). Los campos de contenido se comparan por categoría, formación (si es compartida) **y tipo** (la calificable puede llevar campos que la práctica no). El índice público trae `calificable` por variante. Requiere `npm run db:migrar` (columna `plantilla_subidas.calificable`, tabla nueva y restricción de códigos).

**Asignación de actividades al curso:** en `POST /api/n8n/asignaciones/pedir` cada recurso de una categoría de actividad debe traer `calificable` (`true` la calificable de la unidad, `false` práctica; lo lee n8n de la tabla de la unidad, Praxia no lo adivina: sin él, `resultado: error` con `motivo: falta_calificable`). Solo se dan variantes del tipo pedido (aprobadas y de la formación del curso), **al azar** entre las libres. Si ya se usaron todas las de ese tipo en el curso, se **repite** la menos usada y se avisa (`repetida: true`, `aviso`, `motivo: variante_repetida`) en vez de dejar el recurso sin variante; la calificable también puede repetirse. Si la categoría no tiene variantes de ese tipo: `pendiente` con `categoria_sin_calificables` / `categoria_sin_practicas`. Los recursos normales siguen sin repetir (`variantes_agotadas`). `sql/005` añade `asignacion_variantes.repetida` y cambia el índice único para que solo cuente las no repetidas.

### Revisión de plantillas: el Editor HTML responde, y avisos temporales
- **Ciclo:** el diseñador aprueba, rechaza o manda a revisión; quien subió la plantilla **responde** con «Notificar cambio y pedir revisión» (estado `corregida`, `POST /api/plantillas/revisiones`) y el diseñador vuelve a revisar. Se responde a una solicitud de cambios **o a un rechazo** (en el rechazo hay que contar qué cambió). Pueden responder la administración (permiso `plantillas.corregir`, cualquier plantilla) y el **Editor HTML que subió esa plantilla** (permiso `plantillas.subir`, solo la suya); no hace falta migrar nada, la regla está en el servidor.
- **Avisos temporales (`GET /api/plantillas/avisos`, `src/avisos.js`):** cuando alguien aprueba, rechaza, pide cambios o notifica un cambio, le llega un aviso a quien le importa: a quien subió la plantilla si decide el diseñador, y al diseñador que hizo la solicitud o el rechazo si le notifican el cambio. Nadie recibe aviso de lo que hizo él mismo. **No se guardan en la base de datos ni en archivos:** viven hasta 3 minutos en la memoria del servidor y se borran cuando la pantalla los recoge (cada 8 s, solo con la pestaña a la vista). Si el servidor se reinicia, los no recogidos se pierden; si hay más de un proceso del servidor (modo cluster de PM2), cada uno tiene su propia memoria y el aviso solo llegaría si la lectura cae en el mismo proceso: en producción debe correr una sola instancia.
- **En pantalla:** una tarjeta arriba a la derecha con quién hizo qué sobre qué plantilla, botón para quitarla, barra de 10 segundos (se detiene con el cursor encima) y, al pulsarla, abre la plantilla. Al llegar un aviso, la galería recarga los estados de revisión.

### Modo de pruebas de plantillas (solo mientras no estén aprobadas)
Interruptor de la administración en «Conexión n8n» (clave `n8n.pruebas_plantillas` en `configuracion`, `PUT /api/config/n8n` con `pruebas_plantillas: true|false`; queda en el registro de auditoría). **Encendido**, la preparación del curso asigna **cualquier plantilla subida**, aprobada o no y de cualquier formación (las de la formación del curso van primero; en actividades se prefieren las de la formación si hay libres), y un curso que no dice su formación **no se detiene** (usa Tecnológico solo como referencia de orden). Praxia aplica esto por su cuenta en `pedir`: el flujo de n8n no necesita cambiar. A n8n le llega `modo_pruebas: true` en la orden y la respuesta de `pedir` lo trae. Lo demás no cambia: siguen sin repetirse las variantes de los recursos y hay que tener todas las unidades aprobadas. **Hay que apagarlo antes de producción**: encendido, un curso real puede recibir plantillas sin aprobar.

### Asignación de variantes por curso (antes de generar los guiones)
Antes de generar los guiones, n8n pide a Praxia una variante de plantilla para cada recurso del curso; **Praxia las reparte** entre las variantes **aprobadas** de la **formación** del curso y la guarda (`asignacion_variantes`, `sql/005_asignacion_variantes.sql`). Regla: **dentro de una misma unidad** ninguna variante se repite dentro de su categoría; en otra unidad del mismo curso la misma variante sí puede volver a usarse (antes la regla era por curso). La garantiza la base (índice único por curso + unidad + categoría + variante, `sql/013_asignacion_por_unidad.sql`), no el flujo; lo ya asignado sigue siendo válido. Si en una unidad hay más recursos que variantes, el sobrante queda «sin variante» (actividades: se repite una y se avisa). La clave de cada recurso es su **código de posición** (`U1-T2-R3`, `U1-PRES`), único por curso; el id de catálogo (`G-12-A`) se guarda pero se repite entre temas.
- `POST /api/n8n/asignaciones/pedir` `{trabajo_id, formacion, recursos:[{codigo, categoria, unidad?, id_catalogo?, id_base?}], forzar?, solo_aprobadas?}` → por recurso `asignada` (con su `plantilla`), `ya_asignada` (no cambia al repetir), `pendiente` (con `motivo`: `variantes_agotadas`, `sin_variantes_aprobadas`, `sin_variantes_de_la_formacion`, `categoria_sin_variantes`, `categoria_no_es_de_la_formacion`), `conflicto` o `error` (`categoria_inexistente`, o `categoria_de_bibliografia` si piden una categoría de tipo `bibliografia`: esas son plantillas por formación para mostrar referencias, no se reparten por recurso y no se guarda nada). Las peticiones de un mismo curso se serializan (bloqueo por curso), así que unidades en paralelo no repiten variante. `forzar:true` recalcula desde cero lo pedido; `solo_aprobadas:false` (solo mientras no haya aprobadas) admite las que aún no lo están.
- **Actividad y bibliografía en `pedir` :** cada recurso puede traer `tipo_actividad` (texto crudo del guion) además de `calificable`. Se normaliza (sin mayúsculas, sin tildes, espacios colapsados) y se compara por **coincidencia exacta con el NOMBRE** de las categorías de tipo actividad marcadas para la formación del curso (pantalla Plantillas; sin tabla aparte, sin sinónimos). Con coincidencia se usa esa categoría (p.ej. `ACT-E-03-TEC`) y se asigna con las reglas de las actividades (clave `U1-T1-R2` → `U1-T1-A2`; `U#-PRES` nunca lleva actividad); la respuesta del recurso añade `actividad: {codigo, categoria, plantilla, resultado, motivo?}`. Sin coincidencia: `actividad: {codigo, resultado: 'omitida', motivo: 'tipo_actividad_sin_categoria', tipo}`, no se guarda asignación y, si la fila del recurso ya existe en `pipeline_recursos`, su `observaciones` queda con la ALERTA. Cada recurso añade además `bibliografia: {plantilla}` (la plantilla aprobada de la categoría de bibliografía de la formación del curso; sin ella `{plantilla: null, motivo: 'sin_plantilla_bibliografia'}`); es la misma para todos y no se guarda en `asignacion_variantes`.
- Los nombres exactos de las categorías (id, nombre, tipo, formaciones) salen en `categorias` de `GET /plantillas-html/plantillas.json` para que n8n compare contra ellos. Las rutas `/api/actividad-tipos` y la pantalla «Tipos de actividad» se quitaron (la tabla `actividad_tipos` queda sin uso). Prueba: `test/actividad-nombre.test.js`.
- `POST /api/n8n/asignaciones/consultar` `{trabajo_id, unidad?, codigos?}` → lo asignado (`estado`: `asignada`, `pendiente` o `invalida`).
- Misma protección que los avisos: sin sesión, cabeceras `X-Praxia-Fecha` y `X-Praxia-Firma` (HMAC-SHA256 de `fecha + "." + cuerpo`, mismo secreto `N8N_EVENTOS_SECRETO`); persona y curso salen de `pipeline_origen` por el `trabajo_id`. Son POST para que la firma cubra lo que se pide.
- **Si la plantilla asignada se elimina, se mueve de categoría o su categoría se elimina**, la asignación queda `invalida` (con `plantilla_anterior` y el `motivo`) en la misma transacción; no se reasigna sola: al volver a pedir se le da otra variante libre.
- **Cómo empieza:** el botón «Generar guiones» (`POST /api/guiones/trabajos`) exige TODAS las unidades aprobadas (409 si no) y, si hay flujo de preparación (`Conexión n8n`, o `N8N_PREPARACION_URL`), el trabajo en el servidor lo llama primero y **espera su respuesta** (`src/pipeline/preparacion.js`): el flujo lee las estructuras y pide las variantes a `pedir`. Luego Praxia lee las variantes de esa unidad (si a algún recurso no le tocó, el trabajo falla con el motivo) y las entrega al flujo de guiones en el campo `asignaciones`. Una sola preparación por curso aunque se pidan unidades a la vez; con lo ya asignado no se vuelve a llamar (salvo `reasignar:true`). Sin dirección configurada, todo es como antes.
- **Orden de despliegue:** `npm run db:migrar` ANTES de reiniciar el servidor (eliminar y mover plantillas ya consultan esa tabla). Volver atrás: **primero** volver al código anterior y reiniciar (pm2), y **después** correr `sql/revertir/005_asignacion_variantes.down.sql` (borra solo esa tabla); al revés, el código desplegado falla porque consulta esa tabla.

## Contenido final de cada recurso H5P

El aviso `h5p_recurso` puede traer `contenido`: el JSON final con el que el flujo pintó la plantilla (objeto, o ese objeto como texto JSON; hasta 400 KB). Praxia lo guarda en `pipeline_recursos.contenido` (migración `008_pipeline_contenido.sql`: `npm run db:migrar` antes de reiniciar) y conserva el anterior si un aviso posterior no lo trae. Es tolerante: un contenido que no es objeto, no es JSON o es demasiado grande se ignora sin rechazar el aviso. El registro de avisos no guarda el JSON, solo cuántos campos traía.
- `GET /api/proyectos/:id/pipeline/recursos/:recurso/contenido` (con sesión, solo el propio curso) → `{ id, codigo, titulo, plantilla, enlaceRecurso, contenido, actualizadoEn }`; 404 si no hay.
- `GET /api/proyectos/:id/pipeline` marca cada recurso con `conContenido` (sin cargar el JSON).
- `h5p_recurso` también acepta `revision_pendiente` (entero ≥ 0: campos que quedaron para revisión humana; `0` = ninguno; lo no válido cuenta como «sin dato»). Se guarda en `pipeline_recursos.revision_pendiente` (misma migración 008), la lista del curso lo entrega como `revisionPendiente` y la pantalla muestra «REVISAR n campos» en los recursos generados.

## Editor de textos de un recurso H5P (pantalla «Matrices y H5P»)

En cada recurso generado que tiene contenido guardado aparece «Editar textos»: abre la plantilla pintada con ese contenido en un iframe aislado (`sandbox="allow-scripts"`, sin acceso a la sesión) con el módulo de edición del servicio de H5P (`plataforma-react/src/lib/editor-campos.js`, hablan por `postMessage`). Un clic en un texto lo edita; los textos que no se asocian a un elemento van en la lista de la derecha.
- `PUT /api/proyectos/:id/pipeline/recursos/:recurso/contenido` `{ contenido }` guarda lo editado. Solo textos: el servidor rechaza (400) cualquier cambio de estructura (campos o tipos distintos a los guardados), 413 si pasa de 400 KB. Un aviso posterior `h5p_recurso` con `contenido` (regeneración) lo reemplaza. Requiere migración `009_pipeline_contenido_editado.sql`. Excepción: se aceptan los campos de imagen (`…_url` y su descripción al lado) que están en el esquema de la plantilla y el contenido guardado no traía (`sobranSinImagenes`).
- `POST /api/proyectos/:id/pipeline/recursos/:recurso/h5p` arma el `.h5p` llamando al servicio de plantillas (`POST <SERVICIO_PLANTILLAS_URL>/h5p` con `X-API-Key`) y lo entrega como descarga; los íconos que el servicio no pudo resolver vienen en `X-Iconos-Sin-Resolver`. Variables de `.env`: `SERVICIO_PLANTILLAS_CLAVE` (la misma `SERVICIO_CLAVE` de n8n; sin ella responde 503) y, si cambia, `SERVICIO_PLANTILLAS_URL` (por defecto `https://proyectos.americana.edu.co/plantillas-diepo`). Subir el `.h5p` corregido a Drive/Moodle queda fuera de este paso.

### Partes del recurso: actividad y bibliografía dentro del mismo H5P (migración `017_partes_recurso.sql`)

Un recurso H5P puede llevar hasta 3 partes: el recurso (`contenido`, sin cambios), `actividad` y `bibliografia`. `h5p_recurso` acepta, todos opcionales:
- `tipo_actividad` (texto ≤ 200) y `actividad_guion` (objeto `{ tipo, nombre, instrucciones }`, ≤ 4000 caracteres).
- `actividad` `{ plantilla, contenido, imagen_url }` y `bibliografia` `{ plantilla, contenido }`: `plantilla` con la forma `^[a-z0-9-]{1,80}$`, `contenido` objeto (o texto JSON) de hasta 200000 caracteres, `imagen_url` https como la del recurso. Una parte inválida se ignora sin rechazar el aviso.
- Se guardan en `pipeline_recursos` (`tipo_actividad`, `actividad_guion`, `actividad`, `bibliografia`, `actividad_editado_en`, `bibliografia_editado_en`); un aviso posterior sin ellos no los borra, y una parte nueva descarta las ediciones a mano de esa parte. Regenerar (`regenerar` en `POST pipeline/h5p`) conserva las partes hasta que llegue el aviso nuevo.
- La lista del curso (`GET /proyectos/:id/pipeline`) devuelve `tipoActividad`, `actividadGuion`, `tieneActividad` y `tieneBibliografia`; el detalle (`GET .../recursos/:recurso/contenido`) añade `actividad` y `bibliografia` completas.
- `PUT .../recursos/:recurso/contenido` acepta `parte`: `'recurso'` (por defecto) | `'actividad'` | `'bibliografia'`. `contenido` se valida contra la estructura guardada de esa parte (solo cambian textos; 400 si no) y se marca su `*_editado_en`; 404 si el recurso es de otro propietario o no tiene esa parte.
- La orden de publicar suma `actividad` `{ plantilla, contenido, imagen_url }` y `bibliografia` `{ plantilla, contenido }` de primer nivel solo cuando la fila las tiene (con el contenido editado vigente); si no, no manda esas claves.

## Aprobar antes de publicar (H5P en dos etapas)

1. **Generar** (flujo de H5P): por cada recurso avisa `h5p_recurso` con `estado: 'POR_REVISAR'`, `contenido` y `revision_pendiente`; no arma el `.h5p` ni sube nada a Drive. `h5p_fin.resumen` puede traer `por_revisar`.
2. **Revisar** en «Matrices y H5P»: «Editar textos» abre el editor; «Aprobar y publicar» (en la fila o en el editor) llama a `POST /api/proyectos/:id/pipeline/recursos/:recurso/aprobar`. Praxia marca `aprobado_en` (mientras sea posterior al último aviso, el recurso figura «Publicando…»; sin respuesta a los 15 min) y entrega a n8n, en el webhook «Publicar un recurso H5P aprobado» (dirección en «Conexión n8n», clave `n8n.publicar`, respaldo `N8N_PUBLICAR_URL`; sin ella no aparece el botón), esta orden: `{ trabajo_id, proyecto_id, carpeta_raiz, id, codigo, unidad, plantilla, contenido, enlace_recurso, reemplazar }`. Si el recurso ya tenía archivo en Drive, `reemplazar: true` y `enlace_recurso` trae su enlace: n8n debe reemplazar el contenido de ESE archivo (sin duplicados, mismo enlace).
   - `h5p_recurso` también acepta `imagen_url` (opcional: solo https, sin espacios ni comillas, máx. 500; si no cumple se ignora y el aviso se acepta) y `consumo` (opcional, objeto: `texto` {modelo, entrada, salida, llamadas}, `imagenes` [{modelo, calidad, tamano, uso}], `costo_estimado_usd`, `costo_parcial`; máx. ~4000 caracteres). Se guardan en `pipeline_recursos.imagen_url` y `.consumo` (migración `015_imagen_consumo_recurso.sql`); un aviso posterior sin ellos no los borra. La lectura del curso los devuelve (`imagenUrl`, `consumo`). La persona puede cambiar la imagen en Praxia con `PUT /api/proyectos/:id/pipeline/recursos/imagen` `{ recursoId, imagenUrl }` (https; cadena vacía la quita; solo el dueño del curso). La orden de publicar suma `imagen_url` de primer nivel cuando la fila la tiene y es https válida (si no, no se manda el campo).
   - Tipos de categoría de plantillas: `recurso`, `actividad` y `bibliografia` (migración `014_tipo_bibliografia.sql`); `plantillas.json` expone `tipo`.
3. **Publicar** (n8n): arma el `.h5p` con el servicio, lo sube (o reemplaza) y avisa `h5p_recurso` `GENERADO` con `enlace_recurso` y `plantilla` (sin `contenido`: Praxia conserva el guardado), con el `trabajo_id` de la orden; si falla, `ERROR` con `observaciones` (el contenido se conserva y se puede reintentar). Un `POR_REVISAR` nuevo anula la aprobación anterior.
   - **Limpieza de imágenes en S3 al republicar** (migración `041_imagenes_publicadas.sql`: `npm run db:migrar` antes de reiniciar; código en `src/pipeline/imagenes-publicadas.js`). Al aplicarse un `h5p_recurso` `GENERADO` con `enlace_recurso`, Praxia toma todas las URLs de imagen del contenido vigente (`imagen_url`, `actividad.imagen_url` y toda cadena https con clave terminada en url/src/imagen/image en `contenido`, `actividad.contenido` y `bibliografia.contenido`), las guarda en `pipeline_recursos.imagenes_publicadas` y, si había una lista anterior, pide al servicio de plantillas `POST /imagenes/borrar` `{urls}` (lotes de 100, mismo `X-API-Key`) las del bucket (`*.digitaloceanspaces.com`, jpg/png/webp) que la publicación anterior usaba y la nueva ya no. La primera publicación solo guarda. Se hace fuera de la transacción del aviso; un error del servicio solo se registra en consola. **Solo se borra una URL si se cumplen las tres**: (a) no es del banco compartido de imágenes (ruta decodificada con «Banco Imagenes…»); (b) su ruta decodificada contiene la carpeta `/Imagenes/` (las que el servicio sube por recurso); (c) ninguna OTRA fila de `pipeline_recursos` (otro recurso o curso; consulta `pipeImagenesEnUso`) la tiene en `imagen_url`, `actividad`, `contenido`, `bibliografia` o `imagenes_publicadas`. La comprobación va en el mismo savepoint del aviso; sin la columna se ignora el borrado, no el aviso.
   - **Piezas para Moodle (.html)**: las presentaciones (`U#-PRES`) y los entregables también se descargan como **fragmento HTML para pegar en el editor de Moodle** (Parámetros HTML de DIEPO: sin DOCTYPE/html/head/body, sin Base64 ni iframe, estilos y scripts encerrados en la pieza): `POST /api/proyectos/:id/pipeline/recursos/:recurso/h5p?formato=moodle` (con `&parte=entregable` para el entregable) llama al servicio `POST /moodle` y entrega `<nombre>.html`. Para un recurso que no es HTML responde 409. En el editor: «Descargar para Moodle (.html)» y «Descargar entregable para Moodle (.html)». El flujo de publicación de n8n sube a Drive esta misma pieza.
   - **Actividades entregables** (`src/pipeline/entregables.js`): si la categoría de la actividad (`act-g-08-…` → `ACT-G-08`) está marcada «Entregable» en la columna «Actividad / Entregable» de la hoja ACTIVIDADES_AUTOAPRENDIZAJE (matriz «Matriz_IDs_recursos»), el recurso se publica y descarga sin ella (recurso + bibliografía) y la actividad sale aparte en HTML (orden con `parte: 'entregable'`, archivo `U#-T#-R#.1-ENTREGABLE`). Praxia lee la hoja en vivo (export CSV público; copia de 5 min; tras un fallo reintenta al minuto; `MATRIZ_ENTREGABLES_URL` la cambia, vacía la desactiva) y, si no responde, usa la última copia buena o la lista `CATEGORIAS_ENTREGABLES` de respaldo. **«Dividir actividad»** (menú del editor, recursos con actividad, cualquier estado): `POST /api/proyectos/:id/pipeline/recursos/:recurso/dividir` **ya no lee la hoja**: guarda `pipeline_recursos.actividad_separada = true` (sql/055) y responde `{ dividido: true, publicado, categoria, mensaje }` (404 si no existe el recurso, 409 si no tiene actividad generada). **«Unir actividad»** (`POST …/unir`) guarda `false` y responde `{ unido: true, publicado, mensaje }`. Ninguna publica: el cambio se ve en la lista y la descarga, y el archivo de Drive cambia solo con «Aprobar y (volver a) publicar». La columna manda sobre la hoja: `NULL` = sigue la matriz (valor por defecto; más adelante será por unidad), `true` = dividida a mano, `false` = unida a mano. La decisión se toma en un solo lugar, `actividadSeparada(separadaManual, plantillaActividad)` (`entregables.js`), usada por el listado del pipeline (`entregable` y `separadaManual` de cada recurso), republicar, la descarga `.h5p` y `lanzarPublicar`. Como la hoja sigue siendo el valor por defecto, un recurso con categoría marcada se ve dividido aunque nadie use el botón (se puede unir).
   - **Actividad de un video** (`src/pipeline/actividad-video.js`): si una fila de «Videos» de un tema lleva actividad (columna «Con actividad» o su `U#-T#-A#` asignada), `GET pipeline` la entrega con `actividadVideo: true` y el editor la muestra junto a los demás recursos del tema. Es la misma fila de `pipeline_recursos`: su `estado` es el de la **actividad** (el «Estado» que la hoja trae para el video no cuenta) y `video: { estado, progreso, en, reintenta?, pausa? }` dice cómo va el video según su último pedido en `videos_trabajos` (`sin` = nunca pedido; `pausa` = microlearning). Nunca se manda el enlace del video. Se pide como `regenerar` (también la primera vez, sin plantilla propia) con `solo_actividad: true` y `actividad_plantilla` (la asignada; sin ella, n8n usa la de la hoja): desde su botón, con «Completar» o con «Generar H5P», que las deja en la cola para cuando termine la corrida (`actividadesVideo: n` en la respuesta; si ya no queda ningún H5P salen de una vez y la respuesta trae `regenerar`). Se aprueba, publica y descarga solo su HTML (`U2-T1-R3.1-ENTREGABLE` o `-ACTIVIDAD`, según la matriz; la orden lleva `rotulo`). Si el guion no la trae queda en ERROR con el motivo; si n8n la omite (`generador_no_h5p`: su flujo aún no hace las de los videos) vuelve a pendiente con la nota. No necesita migración.
   - **Imagen elegida a mano** (migración `046_imagen_editada.sql`, columna `pipeline_recursos.imagen_editada_en`): `PUT /api/proyectos/:id/pipeline/recursos/imagen` (parte recurso) fija la marca (también al quitarla con cadena vacía; si la columna aún no existe se reintenta sin marca). Con la marca, el `imagen_url` de un aviso de n8n NO reemplaza la imagen, salvo que el aviso REGENERE las imágenes: estado `POR_REVISAR` y `partes_regeneradas` con `imagenes`, o sin `partes_regeneradas` y con `contenido` (generación completa). En ese caso se reemplaza y la marca se limpia (sentencia aparte en savepoint, tolerante a 42703); sin marca todo vuelve al comportamiento de siempre (`coalesce`). La imagen de la actividad (`actividad.imagen_url`, dentro del JSON) no lleva marca: un aviso con `actividad` nueva reemplaza todo el JSON, y eso es regenerarla.
   - **Voz de la «indicación» (ElevenLabs)** (migración `052_voz_indicacion.sql`: `npm run db:migrar` antes de reiniciar; código en `src/pipeline/voz.js`). Las variantes con botón para escuchar la indicación (su HTML tiene `new Audio('x.mp3')` propio o `speechSynthesis`, confirmado por la revisión de abajo) tienen voz **solo al publicar**: `lanzarPublicar` llama a `prepararVoces`, que pide al servicio de plantillas `POST /voz` `{ texto, voz_id?, almacenamiento: { ruta: 'Cursos/<Programa>/<Curso>/Unidad-N/Tema-M/Audios', nombre: '<codigo>-<parte>' } }` (mismo `X-API-Key`, 60 s) con `contenido.indicacion` normalizado (sin etiquetas, entidades ni «¶»). Resultado por parte (`recurso`/`actividad`) en `pipeline_recursos.voz` (`url`, `voz_id`, `modelo`, `caracteres`, `texto_huella`, `generado_en`, `error?`); se reusa el `voz_id` guardado para que el recurso conserve su voz. Si falta, se genera; si el texto no cambió, se reutiliza; si cambió, solo se regenera cuando `POST …/aprobar` trae `{ regenerar_voz: true }` (sin cuerpo = voz anterior). «Volver a publicar todo» solo genera las que faltan. Un fallo del servicio nunca impide publicar: queda en `error` y se sigue con la voz anterior. `cuerpoServicioH5p` (publicar y descargar) y el entregable mandan `contenido.voz_url` en una **copia** del contenido (el guardado no lo lleva; la vista previa de Praxia sigue con la voz del navegador).
   - **Revisión por comportamiento** (reemplaza las marcas manuales; tabla `plantilla_voz`): el servicio de plantillas abre la variante en Chrome (`POST /voz/revisar` `{ plantillas, forzar? }` → `resultados[nombre]` = `{ voz, conectable, tipo, ruta, boton, motivo, error? }`, 5–40 s por plantilla, timeout 150 s) y Praxia guarda cada resultado con `html_huella` (sha256 del HTML en `plantilla_subidas`); una revisión vale mientras coincida con el HTML actual (y no haya fallado). La lista y el estado NO llaman al servicio: con revisión vigente cuenta `voz && conectable`; sin ella, la detección por texto del HTML («probable»). Al publicar, `prepararVoces` revisa primero si no hay revisión vigente y solo genera con `voz && conectable`; si la revisión dice que no hay voz, no genera (sin error); si falla, no genera y anota `error` en `voz[parte]`. `voz[parte].ruta` (ruta del mp3 en la plantilla) viaja como `contenido.voz_ruta` junto a `voz_url`.
   - Endpoints: `GET …/recursos/:recurso/voz` (estado por parte: `aplica`, `generada`, `cambio`, `error`, `voz_id`, `plantilla`, `detectada_auto`, `revisada` y, con revisión vigente, `voz`, `conectable`, `boton`, `motivo`) y `POST …/recursos/:recurso/voz/revisar` `{ parte? }` (permiso `recursos.generar`; revisa con `forzar` y responde el estado más `revision`). `GET /api/proyectos/:id/pipeline` suma a cada recurso con voz `voz: { aplica, pendiente, cambio, error }` (una sola lectura).

Migración `010_pipeline_aprobacion.sql` (columna `aprobado_en` y el estado `POR_REVISAR` en la restricción de `pipeline_recursos`): `npm run db:migrar` antes de reiniciar. Revisar, editar y aprobar tienen un tope propio de 90 por minuto por persona (`LIMITE_EDITAR_RECURSO`).

## Archivar plantillas subidas

Para reemplazar las plantillas sin borrarlas: `POST /api/plantillas/subidas/archivar-todas` (`{ categoria? }` limita a una categoría) y `PUT /api/plantillas/subidas/:nombre/archivo` (`{ archivada: true|false }`; restaurar). Requiere `plantillas.revisar`. Una plantilla **archivada**: queda guardada; **sigue entregándose** por su dirección (`/plantillas-html/<nombre>.html`, `/ver/…`, `.schema.json`) porque los recursos ya generados con ella la necesitan para editarse y volver a armarse; **sale** de las categorías de la pantalla (aparece en «Archivadas»), del índice `plantillas.json` para n8n, de la comparación de campos al subir otra variante y del reparto de variantes; y lo asignado con ella en los cursos pasa a `invalida` (motivo `plantilla_archivada`; se puede volver a asignar). La numeración de nombres continúa (no repite «g-09-doc-v01» mientras exista alguna subida del grupo). Columnas `archivada_en` / `archivada_por`: migración `011_plantilla_archivo.sql` (`npm run db:migrar` antes de reiniciar).

**Eliminar en bloque** (sin vuelta atrás): `POST /api/plantillas/subidas/eliminar-todas` con `{ confirmar: true, solo?: 'todas'|'archivadas', categoria? }` (solo administración, permiso `usuarios.gestionar`; quien solo revisa plantillas recibe 403; sin `confirmar: true` responde 400). Hace lo mismo que eliminar una por una: la saca de su categoría, invalida lo asignado con ella y, si un grupo de numeración se queda sin ninguna plantilla, su numeración vuelve a v01. En la pantalla: «Eliminar todas…» (pide escribir ELIMINAR) y, dentro de «Archivadas», «Eliminar las N archivadas…». Los recursos ya generados con esas plantillas ya no se podrán abrir en el editor.

## Banco de íconos

SVG reemplazables que el flujo de H5P coloca en los campos `icono` de las plantillas. Tabla `banco_iconos` (migración `012_banco_iconos.sql`: `npm run db:migrar` antes de reiniciar). Pantalla: «Plantillas HTML → Banco de íconos» (ver: quien ve plantillas; subir, editar y archivar: quien revisa o sube plantillas).

**Subir** (con sesión): `POST /api/iconos/paquete` con `{ version: 1, conjunto?, iconos: [ { id, svg, tipo, nombre_es, nombre_en, etiquetas_es, etiquetas_en, descripcion, prompt, estilo, tonos, categoria?, subcategoria?, conjunto? } ] }` (hasta 400 por paquete). Cada ícono se valida por separado: los buenos entran (un `id` repetido se actualiza) y los malos vuelven en `rechazados` con su motivo. `POST /api/iconos` (uno a mano), `PUT /api/iconos/:id` (datos y SVG), `PUT /api/iconos/:id/archivo` `{ archivado }`, `GET /api/iconos?tipo&estado=activos|archivados|todos&q&estilo&limite&desde`.
- `tipo` es `recurso` o `actividad`; `categoria` y `subcategoria` son texto libre informativo (no se busca por ellas). Mismo dibujo con otro `id` y el mismo `tipo` → rechazado como duplicado.
- **SVG** (normalizador `src/iconos/normalizar.js`): un solo `<svg>` con `viewBox` cuadrado, sin `width`/`height`, sin texto; solo formas y degradados (nada de script, image, use, foreignObject, style, class, on*, referencias externas). **Sin colores fijos**: `currentColor` (principal) y `var(--ico-2, currentColor)` (segundo tono); el blanco y el negro solo como capas semitransparentes (`fill-opacity`/`opacity` < 1); los degradados deben ser de `currentColor`. Los `id` internos se reescriben con el id del ícono como prefijo. Si no hay `fill` en el raíz, queda `currentColor`.

**Servicio de H5P** (cabecera `X-API-Key`; por defecto la misma `SERVICIO_PLANTILLAS_CLAVE`, o `ICONOS_CLAVE` si se quiere otra; sin clave responde 503): `GET /api/banco-iconos/lista?tipo&estilo` (activos, con `version`, cabecera `ETag` y 304 si no cambió), `GET /api/banco-iconos/buscar?q&tipo&estilo&limite` (por texto en nombres, etiquetas, descripción y prompt, sin tildes, con `puntaje`) y `GET /api/banco-iconos/:id` (también archivados, con `archivado`). Los archivados no salen en la lista ni en la búsqueda, pero se pueden pedir por id para regenerar recursos ya hechos.

### Regenerar ignorado por n8n (migración `018_estado_previo.sql`)
Al marcar una fila EN_PROCESO por «regenerar» se guarda `estado_previo`. Si `h5p_inicio` la lista en `omitidas` (y no en `a_generar`), o `h5p_fin` llega sin que se haya procesado, la fila vuelve a su estado previo con la observación «No se regeneró: …». Un `h5p_recurso` normal limpia `estado_previo`. Las filas EN_PROCESO vencidas (más de 30 min) se pueden volver a regenerar.

## Reemplazo en masa de variantes

`POST /api/plantillas/subidas/reemplazo-masivo` con `{ archivos: [{ nombre, html }], soloVerificar? }` (1 a 40 variantes subidas existentes). Se reemplazan todas en una transacción o ninguna (409 con `resultados` por archivo). Los campos se comparan entre las nuevas de cada grupo (categoría + formación + tipo) y contra las del grupo que no se reemplazan. Permisos como el reemplazo individual (quien solo sube, únicamente lo suyo). Audita cada archivo y `plantilla_reemplazo_masivo`. Prueba: `test/plantillas-reemplazo-masivo.test.js` (puerto 54500).

### alerta_actividad (h5p_recurso)
Campo opcional de primer nivel (texto, máx. 600): n8n avisa que el guion trae actividad y no se pudo asignar/generar. Se guarda en `pipeline_recursos.alerta_actividad` (migración 020). El aviso con el campo manda (cadena vacía = sin alerta); sin el campo se conserva, salvo que llegue un `POR_REVISAR` con `actividad`, que la limpia. Regenerar no la borra hasta el aviso nuevo. Se ve como chip «Alerta de actividad» en la lista y como banner en el editor; no bloquea «Aprobar y publicar».

## Videos del curso (servicio de videos DIEPO; tabla `videos_trabajos`, migración 048)
Los videos de los guiones (podcast, video académico, microlearning: recursos de la matriz cuyo generador no es H5P y cuyo generador o formato dice video/podcast/microlearning) se piden al servicio de videos (repo `RogerOFG/MicroVideos---DIEPO`, `https://proyectos.americana.edu.co/diepo`) desde la sección «Videos del curso» de Matrices y H5P. Código: `src/videos/servicio.js` (cliente y reglas) y `src/videos/rutas.js`.
- **Microlearning en pausa** (falta el HTML de este recurso): se ve en la lista con el motivo y no se puede pedir (`enPausa` en `servicio.js`; el servicio de videos también lo rechaza).
- `GET /api/videos/proyectos/:id` → `{ activo, configurado, videos: [{ id, codigo, titulo, formato, unidad, noSePuede, trabajo }] }`. Antes de responder pregunta al servicio por los pedidos activos (como mucho cada 8 s cada uno). La pantalla consulta cada 5 s mientras hay alguno en curso. Aunque nadie la tenga abierta, `seguirPedidos` (lo llama `index.js` cada minuto) consulta los de todos los cursos y guarda su avance.
- `POST /api/videos/proyectos/:id/generar { recursos: [ids] }` (máx. 200; diseñador asignado o admin, como los H5P) → 202 `{ pedidos }`. Por cada video: `POST /plantillas/revisar` con el enlace del guion para saber qué posición ocupa (se compara el primer token del «Código del recurso»), y `POST /lotes/archivos` con ese solo video (`excluir` los demás del guion), `revision=true` (el flujo del servicio no cambia: revisión previa en su página), `destino` {unidad, tema, recurso} → `<carpeta del curso>/Audiovisuales/Unidad N/U1-T2-R3 - ….html`, `clave_idempotencia = praxia-<id del pedido>` y `referencia` {praxia, recurso, codigo}. El envío sigue en segundo plano tras responder, de a dos; si el servicio no responde (p. ej. se está reiniciando) se insiste a los 5, 20 y 60 s, sin riesgo de pedirlo dos veces por la clave de idempotencia. Si el servicio sigue caído, o Praxia se reinicia a mitad del envío, el pedido se queda `enviando` y `retomarEnvios` lo vuelve a mandar cada minuto hasta 12 h después, con los mismos datos y la misma clave: para eso se guardan (enlace del guion, carpeta y opciones) en una entrada `envio` de `archivos`, que se quita al enviarse y no sale al navegador. Dos personas que piden videos del mismo curso a la vez van una detrás de otra (`enTurno`), así que lo que marcaron ambas se genera, y se paga, una sola vez.
- **Subida que el servicio repite solo** (`error_drive` con `reintenta_subida`): el video ya está hecho. Praxia lo sigue consultando hasta que llega el enlace, la página lo dice, y `generar` no lo acepta mientras tanto (se pagaría otra vez).
- Una respuesta que no es del servicio (una página web, un JSON cortado, un 404 del servidor web) no cambia ningún pedido: se vuelve a preguntar.
- `POST /api/videos/proyectos/:id/trabajos/:t/cancelar` (lote; uno que todavía se está enviando se quita de la tanda) · `…/reintentar` (`error` → `/videos/{id}/regenerar`; `error_drive` → `/videos/{id}/drive`) · `…/editables` (→ `/videos/{id}/editables`: rehace solo el paquete de edición, sin repetir el video). Si la acción falla o su respuesta no llega, `accionar` mira cómo quedó el pedido antes de dar el error (subir puede tardar minutos, o el servicio ya lo había resuelto solo).
- Se guardan estado, progreso, enlace de revisión (solo mientras está en revisión) y `archivos_drive` (enlace de Drive y `video_url` de Spaces): el servicio borra los archivos de sus trabajos a los 3 días y su registro a los 30. Un video ya entregado no pierde sus enlaces porque el servicio olvide el pedido (`unir` en `servicio.js`). No se toca `pipeline_recursos` (es el espejo de la matriz de n8n).
- **Página «Generación de videos»** (`#/videos/<curso>[?p=<dueño>&l=1]`, `PaginaVideos.jsx`; el botón del curso es `VideosCurso.jsx`): lleva a Praxia el diseño del servicio de videos. Sin migración nueva. Además de lo anterior:
  - `GET /api/videos/proyectos/:id` trae también `curso`, `carpeta`, `voces` (catálogo de `/salud` del servicio, 10 min en memoria) y `pedidos` (los últimos 60 y el último de cada video, con `detalle` vivo de los activos: inicio, eventos, `delante` (cuántos hay antes en la fila)…, que no se guarda en la base; al entregarse, sus avisos, su tiempo, cuándo terminó (la fecha de la galería) y si la subida se reintenta se guardan en una entrada `resumen` de `archivos`, que no sale como archivo).
  - `POST …/generar` acepta `formato_video` (webm|mp4), `voz`, `revision` y `editables` (por defecto webm, que es el recomendado, voz automática según el guion, revisión previa y sin editables; la página, en cambio, los pide activos por defecto y cada quien los apaga).
  - **Editables** (`editables: true`, interruptor «Incluir editables para edición de video»): el servicio arma además un `.zip` para editar el video en Premiere, DaVinci Resolve o similar (clips por escena sin subtítulos, voz y música por separado, `.srt` y la secuencia en XML) y lo guarda en el Space, en la carpeta `Editables` junto a la del video. Praxia lo recibe en `editables` del lote y lo guarda como una entrada más de `archivos` (`tipo: 'editables'`, `editablesUrl`, `mb`; sin migración); la página muestra «Descargar .zip» y el enlace solo se entrega si es del Space de la DIEPO (`archivosPublicos`). Al eliminar el video, el servicio borra también el paquete. **El video se entrega primero**: el servicio deja el pedido «subido» (final) y arma el paquete después, cuando no hay videos generándose (con muchos en fila pueden ser horas), e informa `editables_estado` (`preparando` | `subido` | `error`, y `editables_error`). Mientras está `preparando` la entrada `editables` lleva `estado: 'preparando'` (sin enlace) y la página muestra el botón deshabilitado «Generando editables…»; Praxia sigue consultando ese pedido aunque ya sea final (tarde lo que tarde; si el servicio pasa un día sin responder se muestra como no generado) y, al llegar el enlace, la entrada pasa a `estado: 'listo'` y el botón a «Descargar .zip». Si falla, `estado: 'error'` con el motivo, se deja de consultar y la página ofrece «Generar los editables otra vez».
  - Solo los videos de los guiones del curso, en la carpeta de Drive del curso: Praxia ya los conoce, así que no hay subida de guiones sueltos ni campo de carpeta, ni se muestra costo (se quitaron `…/guiones/revisar`, `…/carpeta/revisar` y `…/pedido`). Si el curso no tiene carpeta, la página lo avisa; un recurso sin enlace a su guion sale con su aviso y no se puede pedir.
  - `POST …/trabajos/:t/aprobar` → `/revision/{trabajo}/{token}/aprobar` (el token sale de la base; el navegador solo recibe el enlace de revisión, que ya se mostraba antes).
  - La revisión previa del servicio se abre en un iframe dentro de Praxia: `app.js` agrega el origen del servicio (`SERVICIO_VIDEOS_URL`) a `frameSrc` de la política de seguridad. Si el servicio prohíbe ser embebido, el botón «Abrir aparte» sigue sirviendo.
- Variables: `SERVICIO_VIDEOS_CLAVE` (= `SERVICIO_CLAVE` del servicio; solo en el servidor) y `SERVICIO_VIDEOS_URL` (opcional). La cuenta de Drive del servicio debe ser editora de la carpeta del curso. Los videos de unidad sin tema (U1-VI: bienvenida, intro o cierre) no se listan: el servicio de videos no los genera.
## Seguimiento (coordinación, solo consulta; permiso `proyectos.ver_todos`)

(El módulo «Supervisión» de la migración 043 se integró aquí; la migración 044 quita su rol `supervisor` y el permiso `supervision.ver`.)
- `GET /api/seguimiento`: todos los cursos con `propietario_id`, docente (`responsable`, `correo`), diseñadores (`disenadores` [{id, nombre, correo}], `disenador_ids`, y `disenador`/`disenador_correo` unidos por «, » o null), `estado_diseno` (null = con el docente), cifras de avance y `correcciones_abiertas`. Consulta `seguimientoListar`.
- `GET /api/seguimiento/cursos/:propietario/:id`: el curso con `datos` completos + docente, diseñador y estado de diseño (400 uuid no válido, 404 si no existe). Consulta `seguimientoCurso`.
- Lectura del pipeline ajeno: `cursoPipeline` (diseno.js) deja pasar a quien tiene `proyectos.ver_todos` con `?propietario=` o `x-propietario` solo si la petición es GET/HEAD y `escritura` es false; cualquier otra cosa responde 403 «El seguimiento es solo de consulta» (salvo que además sea el diseñador asignado o admin). `correcciones.listar` ya lo permite por `diseno.asignar`. Prueba: `test/seguimiento-consulta.test.js`.

## Recursos desactualizados (GET /api/proyectos/:id/pipeline → `desactualizados`)

`{total, codigos, motivos, costoEstimadoUsd, sinCosto}`. Cuenta los recursos GENERADO/POR_REVISAR con contenido y sin parte `actividad` cuando (a) su unidad tiene la actividad asignada (U1-T2-A3 en `asignacion_variantes` ↔ recurso U1-T2-R3) o (b) la matriz de su unidad quedó `reemplazada` después del último aviso del recurso y no tiene actividad ni bibliografía (el U#-PRES no cuenta). La pantalla de H5P muestra un aviso con «Regenerar todo el curso», que usa `POST .../pipeline/h5p` con `regenerar`. Consulta: `pipeDesactualizados`. Prueba: `test/desactualizados.test.js`.

## Enviar el curso a diseño (tabla `curso_diseno`, migración 024)

Sin fila = el curso está con el docente. `POST /api/proyectos/:id/enviar-diseno` (dueño, `proyectos.editar`) exige todas las unidades aprobadas y todos los guiones de cada unidad generados y aprobados (409 con la lista de faltantes; 409 «ya fue enviado» si repite) y crea la fila `en_diseno`. `GET /api/proyectos/:id/diseno` da estado, diseñador y fechas (más el chequeo de envío si aún no se envió); `GET /api/diseno` da los estados de los cursos de la persona. Bloqueo en el servidor (`src/diseno.js`, 409 `bloqueado`): en `en_diseno`/`asignado` el docente no guarda el curso ni lanza guiones ni usa el pipeline; en `en_revision_docente` puede guardar y lanzar guiones, pero no matrices/H5P/recursos. Los administradores no se bloquean; las lecturas (GET) siempre se permiten. Devolver el curso al docente aún no tiene ruta (fase siguiente).

### Asignación a diseño (migración 025, permiso `diseno.asignar`: coordinador y admin)

`GET /api/diseno/bandeja` (cursos enviados, todos los estados, con docente y diseñador), `GET /api/diseno/disenadores` (diseñadores activos con su carga = cursos en `asignado` o `en_revision_docente`), `POST /api/diseno/asignar { propietarioId, proyectoId, disenadorIds: [uuid] }` (0 a 10 ids sin repetir; vacía = el curso queda sin diseñador: si estaba `asignado` vuelve a `en_diseno` con `asignado_en` NULL, y al terminar una revisión sin diseñadores también vuelve a `en_diseno`; el acceso a Drive de los quitados no se retira solo, va en `drive_quitar_a_mano`; 400 si alguno no es diseñador activo; 409 si el curso no fue enviado). **Un curso puede tener varios diseñadores** (tabla `curso_disenadores`, migración 045; la columna vieja `curso_diseno.disenador_id` y `curso_diseno.drive_compartido` quedaron obsoletas y la 045 las vacía/copia en cada `db:migrar`): todos los asignados ven y editan todo el curso (pipeline, correcciones, `/diseno/cursos`); la edición concurrente se protege con el 409 de versión del PUT de contenido, sin bloqueos. `asignar` deja al curso con EXACTAMENTE esa lista (borra a los quitados, agrega a los nuevos, en una transacción con `FOR UPDATE`); si estaba `en_diseno` pasa a `asignado`, si ya estaba asignado o en revisión conserva el estado, y `asignado_en` solo se renueva si cambió el conjunto. Si la lista queda igual responde 200 sin tocar Drive. Respuesta: `{ ok, reasignado, estado, disenadores: [{id, nombre, drive_compartido}], agregados: [nombres], quitados: [nombres], drive_quitar_a_mano: [{nombre, correo}], carpeta }`. `POST /api/diseno/asignar-rapido { propietarioId, proyectoId }` asigna al de menor carga (empate: asignación más antigua o ninguna, luego nombre) solo si el curso NO tiene diseñadores (si no, 409 «El curso ya tiene diseñador: usa «Guardar» para cambiarlos.»); `POST /api/diseno/asignar-rapido-todos` (solo pendientes sin diseñadores). `GET /api/diseno/mios`: cursos de los que el diseñador que consulta es uno de los asignados. Las filas de bandeja, seguimiento y `GET /proyectos/:id/diseno` traen `disenador_ids`, `disenadores` (`[{id, nombre, correo, …}]`), y `disenador`/`disenador_correo` con los nombres/correos unidos por «, ». La carga cuenta el curso para cada uno de sus diseñadores. Auditoría `diseno.asignar` (entidad_id: `curso +ids_agregados -ids_quitados`, 8 caracteres de cada id, máx. 120). Los datos del curso se leen con la política de filas de `ver_todos` solo en estas consultas.
La bandeja (`GET /api/diseno/bandeja`) trae por curso `avance: { unidades, matrices: { total, listas, generando, error }, h5p: { total, generados, en_proceso, error, aprobados }, correcciones }` (solo recursos con generador H5P; `correcciones` = abiertas). La pantalla lo muestra en la columna «Avance»: Matrices → H5P → Aprobación → Revisión docente.

En masa: `POST /api/diseno/asignar-masivo` `{ cursos: [{ propietarioId, proyectoId }] (1–200), accion, disenadorIds? }` con `accion` = `agregar` (suma `disenadorIds` a los de cada curso), `quitar` (los quita; si no queda nadie vuelve a `en_diseno`), `vaciar` (deja cada curso sin diseñador) o `rapido` (menor carga, solo a los cursos sin diseñador). Curso a curso con la misma lógica de `asignar` (auditoría y Drive incluidos); un fallo no detiene al resto. Responde `{ cambiados, hechos, sin_cambio, fallos, drive_quitar_a_mano: [{ proyecto_id, nombre, correo }] }`. En la pantalla: casillas por curso y barra «Asignar / Quitar diseñadores · Asignación rápida · Dejar sin diseñador».

Fase 3 (el diseñador genera matrices y H5P): las rutas del pipeline (`GET /proyectos/:id/pipeline`, `PUT recursos/imagen`, `GET/PUT recursos/:recurso/contenido`, `POST recursos/:recurso/aprobar`, `POST recursos/:recurso/h5p`, `POST matrices`, `POST h5p`) aceptan `?propietario=<uuid>` (o cabecera `x-propietario`). Se permite solo si hay `curso_diseno` de ese dueño y curso en cuyo `curso_disenadores` está quien llama (o es admin); la autorización es la asignación, no `proyectos.*`. Los datos siguen siendo del dueño (`propietario_id`, avisos de n8n y origen), y la auditoría guarda al diseñador como actor. En `en_revision_docente` el diseñador lee (200) pero lanzar da 409 «El curso está en revisión del docente». Sin `propietario` rige lo de siempre (el docente, con el bloqueo de la fase 1): el docente dueño no escribe en el pipeline, salvo las matrices (`POST …/pipeline/matrices` y `…/actualizar-actividades`, con `pipelineCurso(permiso, true, { matrices: true })`), que sí puede generar mientras tenga el curso: sin enviar a diseño o en `en_revision_docente` (`docentePuedeMatrices`); con el curso `en_diseno` o `asignado` recibe 409 «El curso está con el diseñador…». `GET /api/diseno/cursos/:propietario/:id`: el curso con datos, solo lectura, para el diseñador asignado o el admin. Código: `cursoPipeline`/`pipelineCurso` en `src/diseno.js`.

Drive: si «Conexión n8n» tiene la dirección «Compartir la carpeta» (`n8n.compartir_carpeta`), al asignar se envía una llamada por cada diseñador AGREGADO `{ proyecto_id, carpeta_raiz, correo_disenador, rol: 'writer', anterior_correo? }` (timeout ~9 s) y el resultado queda en `curso_disenadores.drive_compartido` de ese diseñador (`ok`, `error: …` o `sin_configurar`); nunca bloquea la asignación y la respuesta trae `disenadores[].drive_compartido` y `carpeta` para avisar «Comparta la carpeta manualmente». El i-ésimo agregado lleva `anterior_correo` del i-ésimo quitado (reemplazo). Los quitados que sobran NO pierden el acceso en Drive solos: vienen en `drive_quitar_a_mano` para quitarlos a mano.


### Correcciones docente ↔ diseñador (migración 026, módulo `src/correcciones.js`)

Tablas `correcciones` (por recurso: `abierta` → `corregida` → `cerrada`) y `correccion_mensajes` (hilo, rol `disenador`|`docente`). Rutas: `POST /api/diseno/correcciones {propietario, proyecto, recursoId, mensaje}` (diseñador asignado o admin, curso `asignado`; el curso pasa a `en_revision_docente`), `GET /api/diseno/correcciones[?propietario=&proyecto=]` (sin parámetros: las abiertas/corregidas del propio docente), `POST …/:id/mensajes {texto}`, `POST …/:id/corregida` (solo el docente dueño), `POST …/:id/cerrar` y `POST …/:id/reabrir {mensaje}` (diseñador), `POST /api/proyectos/:id/devolver-diseno` (docente; sin solicitudes abiertas → `asignado`). Mientras un recurso tenga una corrección abierta o corregida no se aprueba/publica (409 «Este recurso tiene una corrección pendiente»); regenerarlo solo se permite si está corregida. `GET /proyectos/:id/pipeline` añade `correccion: {id, estado}` a cada recurso afectado y `/diseno/mios` trae `correcciones_listas`. Cada acción queda en auditoría (`correccion.*`). Sin correos.

### Auditoría de unidades (migración 062, módulo `src/auditoria-unidades.js`)

Paso posterior al diseño: el diseñador envía una unidad terminada y un **auditor de unidades** (rol `auditor_unidades`, permiso `unidades.auditar`) la revisa recurso por recurso. No confundir con el auditor de guiones (`auditor_guiones`) ni con el registro de actividad (`auditoria`).

- Tablas: `curso_auditores` (quién audita cada curso), `auditoria_unidades` (`en_auditoria` | `aprobada`), `auditoria_recursos` (`correccion` | `corregido` | `aprobado`, con la `huella` del recurso que se aprobó) y `auditoria_mensajes` (hilo). Dependen de `curso_diseno`: solo hay auditoría en cursos enviados a diseño.
- Coordinación (`diseno.asignar`): `GET /api/auditoria-unidades/asignacion`, `POST …/asignar {propietarioId, proyectoId, auditorIds}`. El docente o el diseñador del curso también puede ser su auditor (con el rol): cada papel tiene su pestaña en «Cursos asignados».
- Diseñador asignado o admin (`?propietario=`): `POST …/proyectos/:id/unidades/:unidad/enviar`, `POST …/proyectos/:id/recursos/:recurso/corregida` y `/comentar`. Una unidad se envía solo si todos sus H5P (y las actividades de sus videos) están aprobados y publicados.
- Auditor: `GET …/mias`, `GET …/cursos/:propietario/:id` (solo las unidades enviadas), `POST …/recursos/:recurso/{aprobar|corregir|comentar}` y `POST …/unidades/:unidad/aprobar`. No edita: ve el recurso en la vista del editor, con el guion al lado en solo lectura, y de las rutas del curso solo puede leer el contenido de los recursos enviados.
- Pedir una corrección en una unidad aprobada la devuelve a auditoría. Si un recurso cambia después de aprobado (otra huella), deja de contar como aprobado.
- `GET /proyectos/:id/pipeline` trae `auditoria: { unidades, auditores, puede }` y `/diseno/mios`, `correcciones_auditor`. Sin la migración, `auditoria` es `null` y todo lo demás funciona igual. No bloquea la publicación ni la entrega a Moodle. Sin correos.

- Matriz del aula: se arma leyendo los documentos de unidad (Google Docs compartidos con enlace, `syllabus.documentos[].url`), no los guiones; ver `src/matriz-aula/documento-unidad.js`.

## Arreglos de la auditoría (dic-2026)

Antes de reiniciar: `npm run db:migrar` (`058_resultados.sql` y `059_plantilla_versiones_permisos.sql`).

- **Volver a publicar** deja por fuera lo editado después de aprobarlo (texto, actividad, bibliografía o imagen; la voz no deja huella de edición) y devuelve sus códigos en `sinAprobar`. `GET …/pipeline` marca esos recursos con `cambiosSinAprobar`.
- **Cursos:** `GET /api/proyectos?ligera=1` (sin `archivos[].guion`; `_v`, `_avance`, `_parcial`), `GET /api/proyectos/:id` y `PATCH /api/proyectos/:id` `{ _v, cambios: [{ ruta, valor } | { ruta, quitar: true }] }` Si el curso no existe, el 404 de esas dos rutas trae `noExiste: true` (sin la marca no se debe dar por eliminado) (`src/cambios.js`, pareja de `plataforma-react/src/lib/cambios.js`). Las claves raíz que empiezan por `_` nunca se guardan y un `PUT` con `_parcial: true` responde 400.
- **Compresión:** las respuestas JSON de más de 2 KB salen con gzip (`src/comprimir.js`).
- **Videos:** `generar` rechaza uno ya listo (`yaListo: true`) salvo `repetir: true`.
- **Reemplazar plantillas** (uno, en masa, restaurar y taller): 409 `{ conflicto, por, en }` si otra persona la reemplazó después de `vista` (`forzar: true` para pasar por encima); guarda la versión anterior (quedan 10) y, si estaba aprobada y no se pide `mantenerAprobada` (solo quien revisa), queda «corregida». `GET …/subidas/:nombre/versiones`, `POST …/versiones/:id/restaurar`, `GET …/uso`, y `GET /api/plantillas/subidas-uso?categoria=&solo=activas|archivadas|todas` para el total de un grupo.
- **Resultados guardados:** `/api/resultados` (rúbricas y guías, 30 por persona y tipo) y `GET /api/rubricas/mias`.

## Imágenes que ya no abren

Un campo de imagen con dirección pero sin imagen (las viejas de Drive sin acceso público, un archivo borrado) cuenta como imagen que falta. `GET /api/proyectos/:id/pipeline/recursos/:recurso/imagenes-rotas` (`src/imagenes-rotas.js`) dice cuáles; el editor las suma a «Generar imágenes que faltan» y el servicio de plantillas aplica la misma regla en «Solo las que faltan». Solo se revisan Drive y el S3 de la DIEPO, y una falla de red no cuenta como rota. `npm run imagenes:rotas [-- --curso <id>]` informa los recursos afectados de todos los cursos, sin cambiar nada.

## Carpetas del S3 (una sola estructura)

`Cursos/<Programa>/<Curso>/Unidad-N/Tema-M/{Imagenes|Audios|Videos|Editables}/archivo`, sin espacios, tildes ni signos (ñ → n). El banco de fotos va aparte: `Banco-Imagenes-DIEPO/`.

- **La carpeta del curso la decide solo Praxia** (`src/carpetas-s3.js`): el programa y el nombre salen del plan de estudio (`plataforma-react/src/lib/planEstudio.js`) aunque el curso se haya creado como «7. Syllabus - …» y sin programa. Se guarda en `carpetas_s3` (`sql/060`: migrar antes de reiniciar): no cambia si renombran el curso, y dos cursos iguales quedan como `Curso` y `Curso-2`. Sin programa conocido: `Cursos/Sin-programa/…`, y se corrige sola cuando se sepa.
- **Imágenes nuevas:** la orden H5P lleva `programa` y `curso` de esa carpeta; n8n arma `programa/curso/Imagenes/Unidad N/Tema M - …` como siempre y el servicio de plantillas la pasa a la estructura (`rutaOrdenada`). **Audios:** `pipeline/voz.js`. **Videos:** el pedido lleva `carpeta_s3`; mientras el servicio de videos no la use, los guarda donde siempre.
- **Lo que ya estaba:** al publicar un recurso (uno solo o con «Volver a publicar lo aprobado»), `ordenarAntesDePublicar` (`src/orden-s3.js`) pide al servicio de plantillas (`POST /almacen/ordenar`, el que tiene las claves) copiar sus imágenes, audios y fotos del banco, cambia las direcciones en Praxia y publica con las nuevas. Si algo falla, sale con las de siempre y queda en el registro (`[orden-s3]`).
- **No se borra nada** ni se cambia `imagenes_publicadas` (lo montado en Moodle usa los archivos viejos). `moodle`, `syllabus`, `Bienvenida_Fundamentos`, `Recursos Bancos de preguntas`, `Tecnologia_en_Gestion_…` y `Videos` no se tocan. Quien tenga el recurso abierto en el editor recibe «cambió desde que lo abrió».
- **`npm run ordenar:s3`** informa qué se movería por curso, sin cambiar nada. `--curso <id>` limita a uno; `--aplicar` lo hace por fuera de la pantalla y guarda un respaldo en `servidor/data/`; `--deshacer <respaldo>` lo devuelve; `--banco` pasa el banco de fotos completo con su catálogo.
- **Videos ya hechos:** `npm run ordenar:s3 -- --videos [--curso <id>] [--aplicar]` (`src/orden-videos.js`). El servicio de videos (`POST /publicados/ordenar`) copia el video y sus editables, rehace la página y actualiza la de Drive con el mismo enlace, sin volver a producirlo; Praxia guarda las direcciones en `videos_trabajos` solo si la fila no cambió mientras tanto. Los que se están regenerando o preparando se dejan para la siguiente vez.
