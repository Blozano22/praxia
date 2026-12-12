-- Imágenes (URLs) que usaba la última versión publicada del recurso: al republicar, las que ya no se usan se borran del bucket.
ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS imagenes_publicadas jsonb;
