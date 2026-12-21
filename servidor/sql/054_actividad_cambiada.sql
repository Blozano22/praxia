-- Cuándo cambió por última vez la actividad del recurso (regenerada, editada a mano o con otra imagen). Praxia la compara con la última
-- publicación del entregable: si la actividad cambió después, el entregable se ve «Por revisar» en vez de «Generado».
-- Lo pone un disparador (cubre avisos de n8n, ediciones y el taller sin tocar cada consulta). Idempotente.
ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS actividad_cambiada_en timestamptz;
COMMENT ON COLUMN pipeline_recursos.actividad_cambiada_en IS 'Cuándo cambió por última vez la actividad (JSON); lo pone el disparador pipeline_actividad_cambiada.';

CREATE OR REPLACE FUNCTION pipeline_actividad_cambiada() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.actividad IS NOT NULL THEN NEW.actividad_cambiada_en := now(); END IF;
  ELSIF NEW.actividad IS DISTINCT FROM OLD.actividad THEN
    NEW.actividad_cambiada_en := now();
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS pipeline_actividad_cambiada ON pipeline_recursos;
CREATE TRIGGER pipeline_actividad_cambiada BEFORE INSERT OR UPDATE OF actividad ON pipeline_recursos
  FOR EACH ROW EXECUTE FUNCTION pipeline_actividad_cambiada();
