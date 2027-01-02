# Prueba de «Cambio de URL» con un solo curso

Guía para que Claude acompañe la prueba. Quien la ejecuta se la entrega a su Claude Code dentro del repositorio.

## Qué se prueba

En **Bibliografía → Cambio de URL**, Praxia lee los enlaces de los guiones de un curso, trae la matriz (qué enlace va en
lugar de cuál), muestra cada uno con el que lo reemplaza y, con confirmación, los cambia **en los mismos documentos de
Google** (texto visible y enlace). La escritura la hace un flujo de n8n. El primer cambio real se hizo el 1 de enero de
2027 en una copia de un curso: un enlace, en los seis lugares donde estaba, y nada más.

## Reglas para Claude

- Un solo curso. No elegir «Revisar los … cursos a la vez».
- En la primera vuelta, **un solo enlace**: «Cambiar solo este».
- Antes de cambiar o deshacer, decir a la persona qué guion y qué enlace se van a tocar y esperar su «sí».
- No cambiar un guion que se esté usando sin que la persona lo sepa y lo acepte. Mejor con una copia del curso.
- No leer ni mostrar claves o contraseñas de `servidor/.env`. No subir nada a `main`.

## Preparar

1. Instalar y compilar: `npm install` en `servidor/` y en `plataforma-react/`; `npm run build` en `plataforma-react/`.
2. Migrar la base **local** desde `servidor/`: `npm run db:migrar` (usa `DATABASE_URL_DUENO`). Incluye la 082.
3. Arrancar desde `servidor/`: `npm start` y abrir <http://localhost:3001>. Entrar con un usuario administrador (lo hace la persona).
4. En **Conexión n8n**, campo «Reemplazar URL en los guiones», pegar la dirección del webhook. Pedírsela a quien administra n8n;
   el flujo está en `n8n/reemplazar-urls.json` y necesita una credencial de Google Docs que pueda **editar** el guion.

## Requisitos

- Un curso que ya tenga guiones, compartidos como «cualquiera con el enlace» (lector): si no, Praxia avisa que no los pudo abrir.
- Los guiones pueden ser de varias versiones de un mismo curso: el cambio se ve en todas.
- La matriz en una hoja de Google compartida con «Cualquier persona con el enlace», o en un .xlsx o .csv. Columnas: «Syllabus (lectura)»
  (igual al nombre del curso en Praxia), «Enlace» y «DIEPO S3»; o `url_vieja` y `url_nueva`.

## Pasos

1. **Elija el curso.** Comprobar cuántos guiones leyó y si avisa de alguno que no se pudo abrir.
2. **Traiga la matriz.** Pegar el enlace de la hoja y pulsar «Leer la hoja», o elegir el archivo. Leerla no cambia nada.
3. **Revise.** Praxia mira sola si cada copia es el mismo archivo que abre hoy el guion. En los que no lo pueda confirmar, «Comparar»
   muestra los dos documentos lado a lado.
4. Abrir el guion y guardar cómo se ve el párrafo (captura).
5. Con el «sí» de la persona, **Cambiar solo este** en un enlace. Después, el botón de abajo cambia todos los marcados.
6. El enlace pasa a **Ya cambiados**: ahí está «Deshacer».

## Qué revisar

- El aviso verde dice cuántos enlaces y en cuántos lugares, y que Praxia volvió a abrir cada guion.
- En el guion: el texto y el enlace son los nuevos, el formato del párrafo sigue igual y no cambió nada más
  (**Archivo → Historial de versiones**).
- El **Historial de cambios** dice quién, cuándo, de qué curso, antes y después.
- **Deshacer** (con permiso de la persona) y comprobar que el guion vuelve al enlace anterior.

## Si falla

| Se ve | Probable causa |
|---|---|
| «Falta la dirección…» en la barra de abajo | Falta la dirección en «Conexión n8n» |
| «n8n respondió con el error …» o «no confirmó» | Flujo inactivo, sin credencial o sin permiso de edición |
| «Sin respuesta» | Se cortó la conexión: esperar un minuto y pulsar «Volver a leer». El historial dice si el cambio se hizo |
| «n8n no respondió» | Está ocupado o apagado. Esperar unos minutos y volver a leer el guion antes de repetir: podría cambiarlo tarde |
| «Este curso no está en la matriz» | El nombre de «Syllabus (lectura)» no es el del curso: ahí mismo se ve cuáles trae |
| «Los guiones no los usan» | El «Enlace» de la matriz no es exactamente el del guion |
| «El enlace nuevo no abre» | La copia no es pública o la dirección está mal escrita |
| «No se pudo abrir la hoja» | La hoja no está compartida con «Cualquier persona con el enlace» |
| «Revíselo» | El guion no quedó como se esperaba: restaurarlo desde el historial de Google Docs |

## Qué reportar

Curso usado, enlace de antes y nuevo, lo que mostró Praxia, capturas del guion antes y después, y si «Deshacer» funcionó.

## Límite conocido

Solo cambian los guiones. Los recursos ya generados o publicados conservan el enlace anterior.
