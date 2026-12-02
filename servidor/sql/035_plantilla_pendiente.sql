-- «Cambiar variante» de un recurso: la hoja de la matriz (columna «Plantilla usada») sigue diciendo la variante vieja hasta que n8n regenera el recurso con la nueva.
-- plantilla_pendiente = la variante que la persona eligió y que n8n todavía no confirmó en un aviso h5p_recurso final con esa plantilla. Mientras exista, al regenerar el recurso
-- Praxia lo manda COMPLETO y con la plantilla ({codigo, plantilla}). Idempotente.
ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS plantilla_pendiente text;
