-- «Dividir / Unir actividad» a mano: NULL = la actividad sigue la matriz (entregable o no); true = dividida (HTML/H5P aparte); false = unida al recurso.
-- Idempotente.
ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS actividad_separada boolean;
COMMENT ON COLUMN pipeline_recursos.actividad_separada IS 'NULL = sigue la matriz; true = actividad dividida a mano; false = unida a mano.';
