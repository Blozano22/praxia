-- Los auditores aprueban cada parte del recurso por separado: el recurso, la actividad y la bibliografía. Con todas aprobadas, el recurso queda aprobado en auditoria_recursos, como siempre.
-- huella: la de esa parte al aprobarla. Si la parte cambia después deja de contar como aprobada; las otras no se tocan.
-- Es siempre la revisión de quien tiene el tema: al pasar al auditor de calidad se vacía. Quién aprobó cada parte y cuándo queda en curso_eventos (068).
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no cambia ni borra datos: lo que ya estaba aprobado completo sigue aprobado, con todas sus partes.
CREATE TABLE IF NOT EXISTS auditoria_partes (
  propietario_id uuid NOT NULL,
  proyecto_id    text NOT NULL,
  recurso_id     text NOT NULL,
  parte          text NOT NULL CHECK (parte IN ('recurso','actividad','bibliografia')),
  huella         text NOT NULL,
  aprobada_en    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (propietario_id, proyecto_id, recurso_id, parte),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON auditoria_partes TO ova_app;
  END IF;
END $$;
