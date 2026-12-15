-- Historial de plantillas subidas: antes de reemplazar una por una versión aprobada en el «Taller de plantillas», la versión que se reemplaza queda guardada aquí
-- (no se elimina). Sin RLS; solo el servidor escribe. Idempotente; se ejecuta con el usuario DUEÑO.
CREATE TABLE IF NOT EXISTS plantilla_versiones (
  id                 bigserial   PRIMARY KEY,
  nombre             text        NOT NULL,                 -- plantilla subida (plantilla_subidas.nombre)
  html_crudo         text        NOT NULL,                 -- cómo estaba justo antes de reemplazarla
  reemplazada_en     timestamptz NOT NULL DEFAULT now(),
  reemplazada_por    uuid        REFERENCES usuarios(id) ON DELETE SET NULL,
  reemplazada_nombre text,
  borrador_id        uuid                                  -- borrador del taller que la reemplazó
);
CREATE INDEX IF NOT EXISTS plantilla_versiones_nombre ON plantilla_versiones (nombre, reemplazada_en DESC);
ALTER TABLE plantilla_borradores ADD COLUMN IF NOT EXISTS aplicada_en timestamptz; -- cuándo se reemplazó la plantilla con este borrador

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT ON plantilla_versiones TO ova_app;
    GRANT USAGE ON SEQUENCE plantilla_versiones_id_seq TO ova_app;
  END IF;
END $$;
