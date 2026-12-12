-- Formato del archivo publicado del entregable (H5P aparte de la actividad): 'h5p' | 'html'. NULL = desconocido (se trata como h5p).
-- Igual que formato_archivo (sql/040), pero para enlace_entregable.
ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS entregable_formato_archivo text;
