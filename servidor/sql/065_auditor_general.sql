-- «Auditor general»: segunda revisión. El envío pasa a ser POR TEMA en los dos pasos: diseñador → auditor de unidades → auditor general.
-- El auditor general ve cualquier curso con temas que ya aprobó un auditor de unidades: aprueba recurso por recurso, luego la unidad y al final el curso, o pide correcciones.
-- Sin RLS (se filtra en auditoria-unidades.js). Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos: «auditoria_unidades» (062) queda como estaba, ya sin uso.
INSERT INTO roles (id, nombre) VALUES (11, 'auditor_general') ON CONFLICT (id) DO NOTHING;
INSERT INTO permisos (id, codigo, detalle) VALUES
  (23, 'unidades.auditar_general', 'Segunda revisión: ver todos los cursos con temas aprobados por los auditores pedagógicos y aprobarlos o pedir correcciones por recurso H5P, sin editar')
  ON CONFLICT (id) DO UPDATE SET detalle = EXCLUDED.detalle;
INSERT INTO rol_permisos (rol_id, permiso_id) VALUES (11, 23) ON CONFLICT DO NOTHING;

-- Sin fila = el tema no se ha enviado. con_auditor (primera revisión) → con_general (segunda) → aprobado. Nunca vuelve a la primera.
-- La presentación de la unidad y lo que no tiene tema van con el Tema 1. auditoria_recursos (062) guarda siempre la revisión de quien tiene el tema ahora.
-- Solo al crearla se llena con las unidades ya enviadas, repartidas por temas: los recursos aprobados siguen aprobados y nada pasa solo al auditor general.
DO $$
BEGIN
  IF to_regclass('auditoria_temas') IS NOT NULL THEN RETURN; END IF;
  CREATE TABLE auditoria_temas (
    propietario_id uuid NOT NULL,
    proyecto_id    text NOT NULL,
    unidad         int  NOT NULL,
    tema           int  NOT NULL,
    estado         text NOT NULL DEFAULT 'con_auditor' CHECK (estado IN ('con_auditor','con_general','aprobado')),
    enviada_por    uuid REFERENCES usuarios(id) ON DELETE SET NULL,
    enviada_en     timestamptz NOT NULL DEFAULT now(),
    general_por    uuid REFERENCES usuarios(id) ON DELETE SET NULL,
    general_en     timestamptz,
    aprobada_por   uuid REFERENCES usuarios(id) ON DELETE SET NULL,
    aprobada_en    timestamptz,
    PRIMARY KEY (propietario_id, proyecto_id, unidad, tema),
    FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
  );
  INSERT INTO auditoria_temas (propietario_id, proyecto_id, unidad, tema, enviada_por, enviada_en)
    SELECT DISTINCT a.propietario_id, a.proyecto_id, a.unidad, COALESCE(NULLIF(r.tema, 0), 1), a.enviada_por, a.enviada_en
      FROM auditoria_unidades a JOIN pipeline_recursos r ON r.propietario_id = a.propietario_id AND r.proyecto_id = a.proyecto_id AND r.unidad = a.unidad
     WHERE upper(coalesce(r.generador, '')) = 'H5P' OR (r.contenido IS NOT NULL AND r.contenido <> 'null'::jsonb);
END $$;
CREATE INDEX IF NOT EXISTS auditoria_temas_estado_idx ON auditoria_temas (estado);

-- El curso completo, aprobado por el auditor general. Se borra la fila si después pide un cambio o llega algo de nuevo.
CREATE TABLE IF NOT EXISTS auditoria_cursos (
  propietario_id uuid NOT NULL,
  proyecto_id    text NOT NULL,
  aprobado_por   uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  aprobado_en    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (propietario_id, proyecto_id),
  FOREIGN KEY (propietario_id, proyecto_id) REFERENCES curso_diseno(propietario_id, proyecto_id) ON DELETE CASCADE
);

-- nivel: con cuál auditor es la conversación (1 = de unidades, 2 = general). Son conversaciones separadas.
-- temas: los que se enviaron con esa nota.
ALTER TABLE auditoria_mensajes ADD COLUMN IF NOT EXISTS nivel smallint NOT NULL DEFAULT 1 CHECK (nivel IN (1, 2));
ALTER TABLE auditoria_chat ADD COLUMN IF NOT EXISTS nivel smallint NOT NULL DEFAULT 1 CHECK (nivel IN (1, 2));
ALTER TABLE auditoria_chat ADD COLUMN IF NOT EXISTS temas int[];
ALTER TABLE notificaciones ADD COLUMN IF NOT EXISTS nivel smallint NOT NULL DEFAULT 1 CHECK (nivel IN (1, 2));
ALTER TABLE notificaciones ADD COLUMN IF NOT EXISTS temas int[];

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON auditoria_temas, auditoria_cursos TO ova_app;
  END IF;
END $$;
