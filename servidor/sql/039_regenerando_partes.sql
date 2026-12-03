-- Partes que se están regenerando de un recurso («regenerar» por partes: recurso, imagenes, actividad, bibliografia). NULL = todo el recurso.
-- Solo sirve para mostrar en pantalla qué se regenera (p. ej. solo la actividad entregable) mientras la fila está EN_PROCESO.
ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS regenerando_partes text[];
