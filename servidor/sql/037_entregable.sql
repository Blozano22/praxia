-- Actividad entregable publicada como H5P aparte: su propio estado y enlace en Drive (el recurso conserva los suyos).
ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS entregable_estado text;
ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS enlace_entregable text;
ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS entregable_observaciones text;
ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS entregable_actualizado_en timestamptz;
