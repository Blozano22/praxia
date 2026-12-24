-- HTML de presentaciones y entregables guardado también en el S3 al publicar (src/pipeline/html-s3.js).
--   pipeline_recursos.html_s3: { recurso?: P, entregable?: P }, P = { url?, en?, error?, error_en? }
-- Idempotente; se ejecuta con el usuario DUEÑO.
ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS html_s3 jsonb;
COMMENT ON COLUMN pipeline_recursos.html_s3 IS 'Dirección en el S3 del HTML de la presentación y del entregable (la que se pone en Moodle).';
