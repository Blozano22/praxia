-- Cursos que pasan SIN PLANTILLAS (src/pipeline/sin-plantillas.js). Una formación que todavía no tiene diseños no puede repartir variantes, y sin ellas no se armaban las
-- matrices: el curso se quedaba ahí. Con una fila aquí, el curso se salta ese reparto, sus matrices se arman igual y cada recurso espera a que se le elija su diseño.
-- formacion: la de esos diseños. La pone y la quita solo la administración; quién y cuándo queda en el historial del curso (curso_eventos).
-- Sin RLS (se filtra por curso). Se ejecuta con el usuario DUEÑO. Es idempotente y no cambia ni borra datos.
CREATE TABLE IF NOT EXISTS curso_sin_plantillas (
  propietario_id uuid NOT NULL,
  proyecto_id    text NOT NULL,
  formacion      text NOT NULL,
  puesta_por     uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  puesta_en      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (propietario_id, proyecto_id),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES proyectos(propietario_id, id) ON DELETE CASCADE
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, DELETE ON curso_sin_plantillas TO ova_app;
  END IF;
END $$;
