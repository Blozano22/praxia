-- Auditoría de unidades: los auditores pueden corregir textos. auditor_editado_en: cuándo guardó un auditor su último cambio en el recurso.
-- Si es la edición más reciente, el recurso sigue en manos del auditor (no cuenta como «el diseñador lo está cambiando») y se publica cuando él lo aprueba.
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos.
ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS auditor_editado_en timestamptz;
