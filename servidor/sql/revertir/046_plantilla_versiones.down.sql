-- Quita el historial de versiones de plantillas (las plantillas vigentes no se tocan).
ALTER TABLE plantilla_borradores DROP COLUMN IF EXISTS aplicada_en;
DROP TABLE IF EXISTS plantilla_versiones;
