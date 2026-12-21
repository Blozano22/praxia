DROP TRIGGER IF EXISTS pipeline_actividad_cambiada ON pipeline_recursos;
DROP FUNCTION IF EXISTS pipeline_actividad_cambiada();
ALTER TABLE pipeline_recursos DROP COLUMN IF EXISTS actividad_cambiada_en;
