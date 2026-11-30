-- Pantalla «Generar evaluaciones»: un docente pide al flujo de n8n «DIEPO - Banco de evaluaciones por unidad» los bancos de una unidad
-- que NO es de un curso suyo en Praxia (por ejemplo, la de un compañero), dando los enlaces del syllabus y de la carpeta de los guiones.
-- Una fila por pedido. Como evaluaciones_unidad (033), no usa RLS: la actualiza el aviso de n8n (sin sesión; se autentica con un token
-- de un solo uso cuyo hash se guarda aquí) y la lectura la limita el servidor a quien pidió. Idempotente; se ejecuta con el usuario DUEÑO.
CREATE TABLE IF NOT EXISTS evaluaciones_pedidos (
  trabajo_id     uuid        PRIMARY KEY,
  propietario_id uuid        NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  curso          text        NOT NULL CHECK (char_length(curso) BETWEEN 2 AND 200),
  unidad         integer     NOT NULL CHECK (unidad BETWEEN 1 AND 200),
  syllabus_url   text        NOT NULL,
  guiones_url    text        NOT NULL,
  estructura_url text,
  salida_url     text,
  token_hash     text        NOT NULL,
  estado         text        NOT NULL CHECK (estado IN ('generando', 'listo', 'error')),
  evaluaciones   text[]      NOT NULL DEFAULT '{}',
  documentos     jsonb       NOT NULL DEFAULT '[]'::jsonb,
  carpeta_url    text,
  error          text,
  pedido_en      timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS evaluaciones_pedidos_propietario ON evaluaciones_pedidos (propietario_id, pedido_en DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON evaluaciones_pedidos TO ova_app;
  END IF;
END $$;
