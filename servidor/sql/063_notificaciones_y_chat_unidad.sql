-- Auditoría de unidades: chat general de cada unidad (con un enlace opcional) y notificaciones de quien diseña y quien audita.
-- Sin RLS (se filtra por persona en notificaciones.js y por curso en auditoria-unidades.js). Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos.
CREATE TABLE IF NOT EXISTS auditoria_chat (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  propietario_id uuid NOT NULL,
  proyecto_id    text NOT NULL,
  unidad         int  NOT NULL,
  autor_id       uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  rol            text NOT NULL CHECK (rol IN ('auditor','disenador')),
  texto          text NOT NULL DEFAULT '' CHECK (char_length(texto) <= 4000),
  enlace         text CHECK (enlace ~* '^https?://' AND char_length(enlace) <= 2000),
  creado_en      timestamptz NOT NULL DEFAULT now(),
  CHECK (texto <> '' OR enlace IS NOT NULL),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS auditoria_chat_idx ON auditoria_chat (propietario_id, proyecto_id, unidad, creado_en);

-- para: el papel con que la recibe (una persona puede diseñar y auditar): decide qué pestaña se abre al pulsarla.
-- veces: cuántos mensajes seguidos de la misma persona junta mientras no se lea.
CREATE TABLE IF NOT EXISTS notificaciones (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id     uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  para           text NOT NULL CHECK (para IN ('auditor','disenador')),
  tipo           text NOT NULL,
  propietario_id uuid NOT NULL,
  proyecto_id    text NOT NULL,
  unidad         int,
  recurso_id     text,
  codigo         text,
  autor_id       uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  texto          text NOT NULL DEFAULT '',
  veces          int  NOT NULL DEFAULT 1,
  creada_en      timestamptz NOT NULL DEFAULT now(),
  leida_en       timestamptz,
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS notificaciones_usuario_idx ON notificaciones (usuario_id, creada_en DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON auditoria_chat, notificaciones TO ova_app;
  END IF;
END $$;
