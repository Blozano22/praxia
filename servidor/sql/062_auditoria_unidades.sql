-- «Auditoría de unidades»: el diseñador envía una unidad terminada y el auditor asignado al curso aprueba o manda a corregir cada recurso H5P. No edita nada.
-- Rol nuevo «auditor_unidades» con su único permiso «unidades.auditar» (no es el «Auditor de guiones», migración 023). Lo asigna quien tiene diseno.asignar.
-- Sin RLS (se filtra en auditoria-unidades.js). Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos.
INSERT INTO roles (id, nombre) VALUES (10, 'auditor_unidades') ON CONFLICT (id) DO NOTHING;
INSERT INTO permisos (id, codigo, detalle) VALUES
  (22, 'unidades.auditar', 'Revisar las unidades que los diseñadores envían en los cursos que le asignaron: aprobar o pedir correcciones por recurso H5P, sin editar')
  ON CONFLICT (id) DO UPDATE SET detalle = EXCLUDED.detalle;
INSERT INTO rol_permisos (rol_id, permiso_id) VALUES (10, 22) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS curso_auditores (
  propietario_id uuid NOT NULL,
  proyecto_id    text NOT NULL,
  auditor_id     uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  asignado_en    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (propietario_id, proyecto_id, auditor_id),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS curso_auditores_auditor_idx ON curso_auditores (auditor_id);

-- Sin fila = la unidad no se ha enviado.
CREATE TABLE IF NOT EXISTS auditoria_unidades (
  propietario_id uuid NOT NULL,
  proyecto_id    text NOT NULL,
  unidad         int  NOT NULL,
  estado         text NOT NULL DEFAULT 'en_auditoria' CHECK (estado IN ('en_auditoria','aprobada')),
  enviada_por    uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  enviada_en     timestamptz NOT NULL DEFAULT now(),
  aprobada_por   uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  aprobada_en    timestamptz,
  PRIMARY KEY (propietario_id, proyecto_id, unidad),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
);

-- Sin fila = sin revisar. correccion (la pidió el auditor) → corregido (el diseñador) → aprobado, o de nuevo correccion.
-- huella: la del contenido que se aprobó; si el recurso cambia después, se avisa y hay que revisarlo otra vez.
CREATE TABLE IF NOT EXISTS auditoria_recursos (
  propietario_id uuid NOT NULL,
  proyecto_id    text NOT NULL,
  recurso_id     text NOT NULL,
  estado         text NOT NULL CHECK (estado IN ('correccion','corregido','aprobado')),
  huella         text,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (propietario_id, proyecto_id, recurso_id),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS auditoria_mensajes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  propietario_id uuid NOT NULL,
  proyecto_id    text NOT NULL,
  recurso_id     text NOT NULL,
  autor_id       uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  rol            text NOT NULL CHECK (rol IN ('auditor','disenador')),
  tipo           text NOT NULL CHECK (tipo IN ('correccion','corregido','comentario')),
  texto          text NOT NULL CHECK (char_length(texto) BETWEEN 1 AND 4000),
  creado_en      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS auditoria_mensajes_idx ON auditoria_mensajes (propietario_id, proyecto_id, recurso_id, creado_en);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON curso_auditores, auditoria_unidades, auditoria_recursos, auditoria_mensajes TO ova_app;
  END IF;
END $$;
