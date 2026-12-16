-- Videos de los guiones (podcast, video académico, microlearning) que Praxia pide al servicio de videos DIEPO (https://proyectos.americana.edu.co/diepo).
-- Un pedido por video: el servicio genera, pasa por su revisión previa y deja el .html (o el .mp4/.zip) en <carpeta del curso>/Audiovisuales/Unidad N.
-- El servicio borra sus trabajos a los 3 días: aquí quedan el estado, el enlace de Drive y el del video. Sin RLS (como evaluaciones_pedidos): el servidor
-- limita cada lectura y escritura al curso (dueño + proyecto). Idempotente; se ejecuta con el usuario DUEÑO.
CREATE TABLE IF NOT EXISTS videos_trabajos (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),   -- también es la clave de idempotencia que se manda al servicio
  propietario_id uuid        NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  proyecto_id    text        NOT NULL,
  recurso_id     text        NOT NULL,   -- pipeline_recursos.id
  codigo         text,                   -- código del recurso (U1-T2-R3)
  titulo         text,
  lote_id        text,                   -- lote del servicio (lote-…)
  trabajo_id     text,                   -- trabajo del servicio (uno por video)
  estado         text        NOT NULL DEFAULT 'enviando',   -- enviando | en_cola | procesando | en_revision | subido | error | error_drive | cancelado | rechazada | borrada | fallo_envio
  progreso       integer,
  paso           text,
  mensaje        text,
  error          text,
  revision_token text,                   -- llave de la página de revisión del servicio (solo mientras está en revisión)
  archivos       jsonb       NOT NULL DEFAULT '[]'::jsonb,  -- archivos_drive del servicio: [{ tipo, nombre, enlace, video_url?, carpeta? }]
  pedido_por     uuid,
  pedido_en      timestamptz NOT NULL DEFAULT now(),
  consultado_en  timestamptz,            -- última vez que se preguntó al servicio
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
DO $$
BEGIN
  CREATE INDEX IF NOT EXISTS videos_trabajos_curso ON videos_trabajos (propietario_id, proyecto_id, recurso_id, pedido_en DESC);
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Sin permiso para crear el índice de videos_trabajos (es de otro usuario); se deja como está.';
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    BEGIN
      GRANT SELECT, INSERT, UPDATE, DELETE ON videos_trabajos TO ova_app;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Sin permiso para dar permisos sobre videos_trabajos (es de otro usuario); se dejan como están.';
    END;
  END IF;
END $$;
