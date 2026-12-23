-- Resultados de «Generar rúbrica» y «Guía de la asignatura»: se guardan por persona para volver a verlos sin generarlos de nuevo.
-- Sin RLS (como sustentos): el servidor limita cada lectura y escritura a quien lo generó (propietario_id).
-- Idempotente; se ejecuta con el usuario DUEÑO.
CREATE TABLE IF NOT EXISTS resultados (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  propietario_id uuid        NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo           text        NOT NULL CHECK (tipo IN ('rubrica', 'guia')),
  titulo         text        NOT NULL DEFAULT '',
  datos          jsonb       NOT NULL,
  creado_en      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS resultados_persona ON resultados (propietario_id, tipo, creado_en DESC);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    BEGIN
      GRANT SELECT, INSERT, UPDATE, DELETE ON resultados TO ova_app;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Sin permiso para dar permisos sobre resultados (es de otro usuario); se dejan como están.';
    END;
  END IF;
END $$;
