-- Marca de «imagen del recurso elegida a mano»: un aviso de n8n no la pisa salvo que regenere las imágenes.
ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS imagen_editada_en timestamptz;
COMMENT ON COLUMN pipeline_recursos.imagen_editada_en IS 'Cuándo una persona eligió (o quitó) a mano la imagen del recurso; se limpia cuando un aviso regenera las imágenes.';
