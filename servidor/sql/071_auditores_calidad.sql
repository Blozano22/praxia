-- Los auditores de calidad se reparten los cursos entre ellos: quién se encarga de la segunda revisión de cada uno (src/auditoria-unidades.js).
-- Solo organiza: todos siguen viendo y pudiendo revisar cualquier curso que les llegue. Sin RLS. Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos.
CREATE TABLE IF NOT EXISTS curso_auditores_calidad (
  propietario_id uuid NOT NULL,
  proyecto_id    text NOT NULL,
  auditor_id     uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  asignado_en    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (propietario_id, proyecto_id, auditor_id),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS curso_auditores_calidad_auditor_idx ON curso_auditores_calidad (auditor_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON curso_auditores_calidad TO ova_app;
  END IF;
END $$;
