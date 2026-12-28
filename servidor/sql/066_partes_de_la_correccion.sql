-- Auditoría de unidades: cada corrección dice qué parte del recurso hay que cambiar (recurso, actividad o bibliografía).
-- pedida_en: cuándo empezó la vuelta de correcciones en curso; las pedidas desde entonces son las que están abiertas.
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos. Las correcciones anteriores quedan sin parte.
ALTER TABLE auditoria_mensajes ADD COLUMN IF NOT EXISTS parte text CHECK (parte IN ('recurso','actividad','bibliografia'));
ALTER TABLE auditoria_recursos ADD COLUMN IF NOT EXISTS pedida_en timestamptz;
