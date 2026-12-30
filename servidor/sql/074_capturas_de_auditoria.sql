-- Correcciones sobre capturas: el auditor pega capturas de un recurso, dibuja, comenta y se las devuelve al diseñador (src/auditoria-capturas.js).
-- auditoria_capturas: lo marcado, una fila por recurso y por auditor (nivel 1 = pedagógico, 2 = de calidad), separadas como las conversaciones. version sube con cada cambio: así dos personas no se pisan.
-- auditoria_capturas_img: las imágenes, privadas (solo se leen con la sesión y el permiso de la conversación).
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no cambia ni borra datos.
CREATE TABLE IF NOT EXISTS auditoria_capturas (
  propietario_id uuid NOT NULL,
  proyecto_id    text NOT NULL,
  recurso_id     text NOT NULL,
  nivel          int  NOT NULL CHECK (nivel IN (1, 2)),
  version        int  NOT NULL DEFAULT 0,
  capturas       jsonb NOT NULL DEFAULT '[]'::jsonb,
  cambiado_por   uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  cambiado_en    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (propietario_id, proyecto_id, recurso_id, nivel),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS auditoria_capturas_img (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  propietario_id uuid NOT NULL,
  proyecto_id    text NOT NULL,
  recurso_id     text NOT NULL,
  nivel          int  NOT NULL CHECK (nivel IN (1, 2)),
  imagen         bytea NOT NULL,
  subida_por     uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  subida_en      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS auditoria_capturas_img_idx ON auditoria_capturas_img (propietario_id, proyecto_id, recurso_id, nivel);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON auditoria_capturas, auditoria_capturas_img TO ova_app;
  END IF;
END $$;
