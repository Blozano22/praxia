-- Auditoría de los videos y rol «Videos» (src/videos/auditoria.js).
-- Un video con revisión previa ya no lo aprueba quien lo pidió: pasa por el auditor pedagógico (nivel 1) y después por el de calidad (nivel 2). Sin las dos aprobaciones no se genera.
-- Rol «videos» con el permiso «videos.generar»: solo esas personas y la administración generan videos. Ven todos los cursos enviados a diseño que tienen videos, sin asignación.
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no cambia ni borra datos.
INSERT INTO roles (id, nombre) VALUES (12, 'videos') ON CONFLICT (id) DO NOTHING;
INSERT INTO permisos (id, codigo, detalle) VALUES
  (27, 'videos.generar', 'Generar los videos de todos los cursos enviados a diseño, mandarlos a auditoría y corregirlos')
  ON CONFLICT (id) DO UPDATE SET detalle = EXCLUDED.detalle;
INSERT INTO rol_permisos (rol_id, permiso_id) VALUES (12, 27), (1, 27) ON CONFLICT DO NOTHING;

-- Una fila por pedido enviado a auditoría (videos_trabajos.id; sin clave foránea porque esa tabla puede ser de otro usuario). Si el servicio vuelve a hacer el borrador
-- cambia revision_token: lo aprobado de otro borrador no vale para el nuevo.
CREATE TABLE IF NOT EXISTS videos_auditoria (
  trabajo_id     uuid PRIMARY KEY,
  propietario_id uuid NOT NULL,
  proyecto_id    text NOT NULL,
  revision_token text NOT NULL,
  nivel          int  NOT NULL DEFAULT 1 CHECK (nivel IN (1, 2)),  -- quién lo tiene (o lo devolvió): 1 = pedagógico, 2 = de calidad
  estado         text NOT NULL DEFAULT 'con_auditor' CHECK (estado IN ('con_auditor', 'correccion', 'aprobado')),
  enviado_por    uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  enviado_en     timestamptz NOT NULL DEFAULT now(),
  aprobado1_por  uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  aprobado1_en   timestamptz,
  aprobado2_por  uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  aprobado2_en   timestamptz,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS videos_auditoria_curso_idx ON videos_auditoria (propietario_id, proyecto_id);

-- Lo que anota cada auditor: de una diapositiva (n = video del borrador, i = diapositiva) o general (sin ellas).
-- Estados, los mismos de las capturas: nuevo (sin enviar: solo lo ve el auditor) → pendiente → hecho → cerrado; «reabierto» = lo devuelve y aún no lo envía.
CREATE TABLE IF NOT EXISTS videos_auditoria_notas (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trabajo_id     uuid NOT NULL REFERENCES videos_auditoria(trabajo_id) ON DELETE CASCADE,
  nivel          int  NOT NULL CHECK (nivel IN (1, 2)),
  n              int,
  i              int,
  titulo         text NOT NULL DEFAULT '',
  texto          text NOT NULL CHECK (char_length(texto) BETWEEN 1 AND 2000),
  estado         text NOT NULL DEFAULT 'nuevo' CHECK (estado IN ('nuevo', 'pendiente', 'hecho', 'cerrado', 'reabierto')),
  hilo           jsonb NOT NULL DEFAULT '[]'::jsonb,                -- [{ autor: Auditor | Diseñador, texto, en }]
  autor_id       uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  creado_en      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS videos_auditoria_notas_idx ON videos_auditoria_notas (trabajo_id, nivel, creado_en);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON videos_auditoria, videos_auditoria_notas TO ova_app;
  END IF;
END $$;
