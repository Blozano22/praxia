-- Versiones publicadas del agente de los diseñadores (AGENTE-DIEPO): el Claude de cada persona compara la suya al empezar y se actualiza solo (src/agente/versiones.js).
-- paquete: los archivos ya revisados y comprimidos. Solo se conservan los de las últimas versiones; el registro de quién publicó qué se queda siempre.
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no cambia ni borra datos.
CREATE TABLE IF NOT EXISTS agente_versiones (
  numero           integer PRIMARY KEY CHECK (numero > 0),
  notas            text NOT NULL CHECK (char_length(notas) BETWEEN 5 AND 600),
  huella           text NOT NULL,
  manifiesto       jsonb NOT NULL,                                          -- { ruta: huella del archivo }
  paquete          bytea,
  publicada_por    uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  publicada_nombre text NOT NULL DEFAULT '',
  publicada_en     timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE ON agente_versiones TO ova_app; -- sin DELETE: nada se borra
  END IF;
END $$;
