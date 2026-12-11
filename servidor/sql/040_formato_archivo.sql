-- Formato del archivo publicado de un recurso: 'h5p' | 'html' (las presentaciones U#-PRES se publican como .html). NULL = desconocido (se trata como h5p).
-- No confundir con la columna «formato», que es el tipo de recurso.
ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS formato_archivo text;
