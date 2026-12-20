-- Voz de ElevenLabs para la «indicación» de las actividades: se genera SOLO al publicar un recurso (servicio de plantillas, POST /voz).
--   pipeline_recursos.voz: { recurso?: P, actividad?: P }, P = { url, voz_id, modelo, caracteres, texto_huella, generado_en, error?, error_en? }
--   plantilla_voz: marca manual por variante («esta plantilla tiene botón de voz» o «no la tiene»); gana sobre la detección automática del HTML.
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos. Sin seguridad por fila: solo la toca el servidor.
DO $$
BEGIN
  ALTER TABLE pipeline_recursos ADD COLUMN IF NOT EXISTS voz jsonb;
EXCEPTION WHEN insufficient_privilege THEN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'pipeline_recursos'::regclass AND attname = 'voz' AND NOT attisdropped) THEN
    RAISE NOTICE 'Sin permiso para modificar pipeline_recursos (es de otro usuario) y FALTA la columna voz: su dueño debe agregarla.';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS plantilla_voz (
  plantilla   text        PRIMARY KEY,                 -- plantilla_subidas.nombre (sin llave foránea: sobrevive a renombrar o archivar)
  con_voz     boolean     NOT NULL,
  marcado_por uuid        REFERENCES usuarios(id) ON DELETE SET NULL,
  marcado_en  timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    BEGIN
      GRANT SELECT, INSERT, UPDATE, DELETE ON plantilla_voz TO ova_app;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Sin permiso para dar permisos sobre plantilla_voz (es de otro usuario); se dejan como están.';
    END;
  END IF;
END $$;
