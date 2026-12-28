-- Auditoría de unidades: cada persona puede editar sus propios mensajes; se guarda cuándo, para mostrar «editado».
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos.
ALTER TABLE auditoria_mensajes ADD COLUMN IF NOT EXISTS editado_en timestamptz;
ALTER TABLE auditoria_chat ADD COLUMN IF NOT EXISTS editado_en timestamptz;
