-- Notificaciones: cada persona puede silenciar un curso (src/notificaciones.js). Mientras esté aquí no se le crea ninguna de ese curso, salvo la de que se lo asignaron.
-- papel: con cuál lo silenció. Quien diseña y audita el mismo curso puede silenciar uno y seguir recibiendo el otro.
-- Sin RLS (se filtra por persona). Se ejecuta con el usuario DUEÑO. Es idempotente y no cambia ni borra datos.
CREATE TABLE IF NOT EXISTS notificaciones_silencio (
  usuario_id     uuid NOT NULL REFERENCES usuarios(id),
  propietario_id uuid NOT NULL,
  proyecto_id    text NOT NULL,
  papel          text NOT NULL CHECK (papel IN ('disenador','pedagogico','calidad')),
  desde          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (usuario_id, propietario_id, proyecto_id, papel),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON notificaciones_silencio TO ova_app;
  END IF;
END $$;
