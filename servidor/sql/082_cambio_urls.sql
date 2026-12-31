-- «Cambio de URLs»: permiso «urls.cambiar» (solo Administración) y el registro de cada dirección cambiada en los guiones (quién, cuándo,
-- documento, antes, después y resultado), que además permite deshacer. La aplicación no puede borrar filas de este registro.
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos.

INSERT INTO permisos (id, codigo, detalle) VALUES
  (29, 'urls.cambiar', 'Ver las URL de los guiones de todos los syllabus y reemplazarlas (pantalla «Cambio de URLs»)')
  ON CONFLICT (id) DO UPDATE SET detalle = EXCLUDED.detalle;
INSERT INTO rol_permisos (rol_id, permiso_id) VALUES (1, 29) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS cambios_url (
  id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lote           uuid NOT NULL,                                                  -- lo que se pidió junto para un documento
  propietario_id uuid NOT NULL,                                                  -- curso (sin clave foránea: el registro sobrevive a lo que se borre)
  proyecto_id    text NOT NULL CHECK (char_length(proyecto_id) <= 64),
  documento_id   text NOT NULL CHECK (char_length(documento_id) <= 100),
  url_vieja      text NOT NULL CHECK (char_length(url_vieja) <= 2100),
  url_nueva      text NOT NULL CHECK (char_length(url_nueva) <= 2100),
  usuario_id     uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  creado         timestamptz NOT NULL DEFAULT now(),
  apariciones    integer NOT NULL,                                               -- veces que estaba la URL vieja en el documento
  reversible     boolean NOT NULL,                                               -- falso si la URL nueva ya estaba: deshacer tocaría otras
  deshace        integer REFERENCES cambios_url(id),
  resultado      text NOT NULL DEFAULT 'pendiente' CHECK (resultado IN ('pendiente','aplicado','sin_cambios','revisar','sin_verificar')),
  detalle        text NOT NULL DEFAULT '' CHECK (char_length(detalle) <= 500)
);
CREATE INDEX IF NOT EXISTS cambios_url_creado_ix ON cambios_url (creado DESC, id DESC);
CREATE INDEX IF NOT EXISTS cambios_url_deshace_ix ON cambios_url (deshace) WHERE deshace IS NOT NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    REVOKE DELETE ON cambios_url FROM ova_app;
    GRANT SELECT, INSERT, UPDATE ON cambios_url TO ova_app;
  END IF;
END $$;
