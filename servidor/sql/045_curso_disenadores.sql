-- Varios diseñadores por curso: todos los asignados ven y editan el curso completo. Reemplaza la columna única curso_diseno.disenador_id.
-- Se ejecuta con el usuario DUEÑO. Idempotente (db:migrar la reejecuta en cada despliegue).
CREATE TABLE IF NOT EXISTS curso_disenadores (
  propietario_id   uuid NOT NULL,
  proyecto_id      text NOT NULL,
  disenador_id     uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  asignado_en      timestamptz NOT NULL DEFAULT now(),
  -- resultado de compartir la carpeta de Drive con ESTE diseñador: 'ok' | 'error: …' | 'sin_configurar' (null = aún sin intentar)
  drive_compartido text,
  PRIMARY KEY (propietario_id, proyecto_id, disenador_id),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS curso_disenadores_disenador_idx ON curso_disenadores (disenador_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON curso_disenadores TO ova_app;
  END IF;
END $$;

-- Copia lo que había en la columna única y la VACÍA. Como esta migración se reejecuta en cada db:migrar, si no se vaciara
-- curso_diseno.disenador_id, un diseñador quitado volvería a aparecer al copiarlo otra vez. La columna (y curso_diseno.drive_compartido)
-- quedan obsoletas: el servidor ya no las lee ni las escribe.
INSERT INTO curso_disenadores (propietario_id, proyecto_id, disenador_id, asignado_en, drive_compartido)
  -- drive_compartido se lee con to_jsonb: esa columna la crea la 025 y así la copia no falla si no existe.
  SELECT d.propietario_id, d.proyecto_id, d.disenador_id, coalesce(d.asignado_en, now()), to_jsonb(d) ->> 'drive_compartido'
    FROM curso_diseno d WHERE d.disenador_id IS NOT NULL
  ON CONFLICT DO NOTHING;
UPDATE curso_diseno SET disenador_id = NULL WHERE disenador_id IS NOT NULL;
