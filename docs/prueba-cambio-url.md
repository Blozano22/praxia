# Prueba de «Cambio de URL» con un solo syllabus

Guía para que Claude acompañe la prueba. Quien la ejecuta se la entrega a su Claude Code dentro del repositorio.

## Qué se prueba

En **Bibliografía → Cambio de URL**, Praxia lee las direcciones de los guiones de un syllabus, recibe un archivo
`url_vieja` → `url_nueva`, muestra una vista previa y, con confirmación, cambia esas direcciones **en los mismos
documentos de Google** (texto visible y enlace). La escritura la hace un flujo de n8n. El cambio real todavía
**no se ha probado en ningún documento**: esta es la primera prueba.

## Reglas para Claude

- Un solo syllabus. No elegir «Todos».
- En la primera vuelta, **una sola fila** en el archivo.
- Antes de pulsar «Aplicar» o «Deshacer», decir a la persona qué documento y qué URL se van a cambiar y esperar su «sí».
- No aplicar sobre un guion que se esté usando sin que la persona lo sepa y lo acepte.
- No leer ni mostrar claves o contraseñas de `servidor/.env`. No subir nada a `main`.

## Preparar

1. Traer la rama: `git fetch origin` y `git switch cambio-urls`.
2. Instalar y compilar: `npm install` en `servidor/` y en `plataforma-react/`; `npm run build` en `plataforma-react/`.
3. Migrar la base **local** desde `servidor/`: `npm run db:migrar` (usa `DATABASE_URL_DUENO`). Incluye la 082.
4. Arrancar desde `servidor/`: `npm start` y abrir <http://localhost:3001>. Entrar con un usuario administrador (lo hace la persona).
5. En **Conexión n8n**, campo «Reemplazar URL en los guiones», pegar la dirección del webhook. Pedírsela a quien administra n8n;
   el flujo está en `n8n/reemplazar-urls.json` y necesita una credencial de Google Docs que pueda **editar** el guion.

## Requisitos del syllabus de prueba

- Un curso de la base local que ya tenga guiones generados.
- Los guiones compartidos como «cualquiera con el enlace» (lector), o aparecerán como ilegibles.
- Los guiones pueden ser compartidos entre versiones de un mismo syllabus: el cambio se ve en todas.

## Pasos

1. **Bibliografía → Cambio de URL** y elegir el syllabus (se puede filtrar antes por **Responsable**).

La comparativa puede ser un `.csv`/`.xlsx` con `url_vieja` y `url_nueva`, o el Excel de bibliografía de DIEPO (columnas «Enlace» y «DIEPO S3»).
2. Comprobar que aparecen direcciones y en qué guion está cada una. Anotar los guiones ilegibles.
3. **Descargar Excel de URL**. Llenar `url_nueva` en **una** sola fila, una referencia bibliográfica; dejar vacías las demás.
4. Antes de aplicar, abrir el guion y guardar cómo se ve el párrafo (captura).
5. **Cargar comparativa**. Debe decir 1 por cambiar y «El cambio se hará solo en este syllabus».
6. Con el «sí» de la persona, **Cambiar solo esta** (una fila) o **Aplicar** (todas las marcadas).
7. Volver a cargar el mismo archivo: esa fila debe decir **Ya cambiada** y no permitir repetirla.

## Qué revisar

- El resultado dice **Aplicado** («Comprobado en el documento»).
- En el guion: el texto y el enlace apuntan a la URL nueva, el formato del párrafo sigue igual y no cambió nada más
  (**Archivo → Historial de versiones**).
- El **Registro de cambios** muestra quién, cuándo, antes y después.
- Pulsar **Deshacer** (con permiso de la persona) y comprobar que el guion vuelve a la URL anterior.

## Si falla

| Se ve | Probable causa |
|---|---|
| «Aplicar» deshabilitado por n8n | Falta la dirección en «Conexión n8n» |
| «n8n respondió con HTTP …» o «no confirmó» | Flujo inactivo, sin credencial o sin permiso de edición |
| «No encontrada» | La `url_vieja` no es exactamente la del guion |
| «No responde» | La URL nueva no abre públicamente |
| «Revisar» | El documento no quedó como se esperaba: restaurarlo desde el historial de Google Docs |

## Qué reportar

Syllabus usado, URL vieja y nueva, resultado que mostró Praxia, capturas del guion antes y después, y si «Deshacer» funcionó.

## Límite conocido

Solo cambian los guiones. Los recursos ya generados o publicados conservan la URL anterior.
