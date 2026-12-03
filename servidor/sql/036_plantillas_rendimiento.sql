-- Carga más rápida de «Plantillas HTML»: el listado ya no lee el HTML completo (TOAST) de cada subida para saber si trae contenido de ejemplo.
-- es_ejemplo = html_crudo contiene /*FIN-CONTENIDO*/ (columna generada: se mantiene sola al crear o reemplazar). Idempotente.
ALTER TABLE plantilla_subidas ADD COLUMN IF NOT EXISTS es_ejemplo boolean GENERATED ALWAYS AS (coalesce(position('/*FIN-CONTENIDO*/' in html_crudo) > 0, false)) STORED;
-- Historial de revisiones: ORDER BY creado DESC, id DESC LIMIT 2000
CREATE INDEX IF NOT EXISTS plantilla_historial_creado_idx ON plantilla_historial (creado DESC, id DESC);
