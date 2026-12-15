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
-- Si las tablas son de otro usuario (las creó al desplegar la rama del taller), no se pueden tocar: se avisa y se sigue (como «configuracion» en 001).
DO $$
BEGIN
  CREATE INDEX IF NOT EXISTS plantilla_versiones_nombre ON plantilla_versiones (nombre, reemplazada_en DESC);
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Sin permiso para crear el índice de plantilla_versiones (es de otro usuario); se deja como está.';
END $$;
DO $$
BEGIN
  ALTER TABLE plantilla_borradores ADD COLUMN IF NOT EXISTS aplicada_en timestamptz; -- cuándo se reemplazó la plantilla con este borrador
EXCEPTION WHEN insufficient_privilege THEN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'plantilla_borradores'::regclass AND attname = 'aplicada_en' AND NOT attisdropped) THEN
    RAISE NOTICE 'Sin permiso para modificar plantilla_borradores (es de otro usuario) y FALTA la columna aplicada_en: su dueño debe agregarla.';
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    BEGIN
      GRANT SELECT, INSERT ON plantilla_versiones TO ova_app;
      GRANT USAGE ON SEQUENCE plantilla_versiones_id_seq TO ova_app;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Sin permiso para dar permisos sobre plantilla_versiones (es de otro usuario); se dejan como están.';
    END;
  END IF;
END $$;
