-- Carpeta de cada curso en el S3 (Cursos/<programa>/<curso>): se guarda la primera vez para que no cambie si renombran el curso
-- y para que dos cursos con el mismo nombre no compartan carpeta. La usa src/carpetas-s3.js.
-- Sin RLS (como resultados): solo la lee y escribe el servidor. Idempotente; se ejecuta con el usuario DUEÑO.
CREATE TABLE IF NOT EXISTS carpetas_s3 (
  propietario_id uuid        NOT NULL,
  proyecto_id    text        NOT NULL,
  programa       text        NOT NULL,
  curso          text        NOT NULL,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (propietario_id, proyecto_id),
  UNIQUE (programa, curso),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES proyectos (propietario_id, id) ON DELETE CASCADE
);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    BEGIN
      GRANT SELECT, INSERT, UPDATE, DELETE ON carpetas_s3 TO ova_app;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Sin permiso para dar permisos sobre carpetas_s3 (es de otro usuario); se dejan como están.';
    END;
  END IF;
END $$;
