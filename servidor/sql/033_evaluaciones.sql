-- Etapa «Evaluaciones» del curso (entre Guiones y Matrices y H5P): una fila por unidad con el último pedido al flujo de n8n
-- «DIEPO - Banco de evaluaciones por unidad» y lo que n8n entregó (enlaces de los Google Docs de F1, F2, S y el informe).
-- Como las tablas del pipeline, no usa RLS: la actualiza el aviso de n8n (sin sesión; se autentica con un token de un solo uso
-- cuyo hash se guarda aquí) y la lectura la autoriza el servidor (pipelineCurso). Idempotente; se ejecuta con el usuario DUEÑO.
CREATE TABLE IF NOT EXISTS evaluaciones_unidad (
  propietario_id uuid        NOT NULL,
  proyecto_id    text        NOT NULL,
  unidad         integer     NOT NULL CHECK (unidad BETWEEN 1 AND 200),
  trabajo_id     uuid        NOT NULL,
  token_hash     text        NOT NULL,
  estado         text        NOT NULL CHECK (estado IN ('generando', 'listo', 'error')),
  evaluaciones   text[]      NOT NULL DEFAULT '{}',
  documentos     jsonb       NOT NULL DEFAULT '[]'::jsonb,
  carpeta_url    text,
  error          text,
  pedido_por     uuid,
  pedido_en      timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (propietario_id, proyecto_id, unidad),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES proyectos(propietario_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS evaluaciones_unidad_trabajo ON evaluaciones_unidad (trabajo_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON evaluaciones_unidad TO ova_app;
  END IF;
END $$;
