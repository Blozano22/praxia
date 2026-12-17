-- «Sustento epistemológico»: lo generado se guarda por persona, syllabus y unidad, para volver a verlo sin gastar de nuevo las API.
-- Sin RLS (como plantilla_borradores): el servidor limita cada lectura y escritura a quien lo generó (propietario_id).
-- «proyecto» es la clave del syllabus (propietarioDelSyllabus~idProyecto). Idempotente; se ejecuta con el usuario DUEÑO.
CREATE TABLE IF NOT EXISTS sustentos (
  propietario_id uuid        NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  proyecto       text        NOT NULL CHECK (char_length(proyecto) BETWEEN 1 AND 140),
  unidad         int         NOT NULL CHECK (unidad BETWEEN 1 AND 50),
  curso          text        NOT NULL DEFAULT '',
  resultado      jsonb       NOT NULL,                    -- { n, nombre, enfoque, temas, referencias }
  avisos         jsonb       NOT NULL DEFAULT '[]'::jsonb,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (propietario_id, proyecto, unidad)
);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    BEGIN
      GRANT SELECT, INSERT, UPDATE, DELETE ON sustentos TO ova_app;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Sin permiso para dar permisos sobre sustentos (es de otro usuario); se dejan como están.';
    END;
  END IF;
END $$;
