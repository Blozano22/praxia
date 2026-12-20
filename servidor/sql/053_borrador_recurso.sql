-- Taller de plantillas: el borrador recuerda el recurso del curso desde el que se abrió (proyecto, fila y parte), para que al aprobar
-- Praxia guarde el contenido editado en ese recurso y lo mande a regenerar con la plantilla nueva. Idempotente.
ALTER TABLE plantilla_borradores ADD COLUMN IF NOT EXISTS proyecto_id text;
ALTER TABLE plantilla_borradores ADD COLUMN IF NOT EXISTS recurso_id  text;
ALTER TABLE plantilla_borradores ADD COLUMN IF NOT EXISTS parte       text;
-- Versión del recurso cuando se abrió el taller ({actualizadoEn, editadoEn, huella del contenido}): al aprobar solo se guarda el contenido si el recurso no cambió desde entonces.
ALTER TABLE plantilla_borradores ADD COLUMN IF NOT EXISTS recurso_version jsonb;
