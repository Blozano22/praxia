-- Voz de ElevenLabs para la «indicación» de las actividades: se genera SOLO al publicar un recurso (servicio de plantillas, POST /voz).
--   pipeline_recursos.voz: { recurso?: P, actividad?: P }, P = { url, voz_id, modelo, caracteres, texto_huella, ruta?, generado_en, error?, error_en? }
--   plantilla_voz: REVISIÓN por comportamiento de cada variante (el servicio de plantillas la abre en Chrome, pulsa los botones y mira si
--   reproduce un mp3 interno o lee la indicación con la voz del navegador). Una revisión vale mientras html_huella coincida con el HTML actual.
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
  con_voz     boolean,                                 -- true: tiene botón de voz; false: no; NULL: la revisión falló
  conectable  boolean     NOT NULL DEFAULT false,      -- true: se puede conectar el audio automáticamente
  tipo        text,                                    -- 'mp3' | 'navegador'
  ruta        text,                                    -- ruta relativa exacta del mp3 en la plantilla (tipo mp3)
  boton       text,
  motivo      text,
  html_huella text,                                    -- sha256 (16 hex) del HTML revisado
  error       text,
  revisado_en timestamptz NOT NULL DEFAULT now()
);
-- Por si una base local ya creó la versión anterior (marcas manuales).
ALTER TABLE plantilla_voz ADD COLUMN IF NOT EXISTS conectable boolean NOT NULL DEFAULT false;
ALTER TABLE plantilla_voz ADD COLUMN IF NOT EXISTS tipo text;
ALTER TABLE plantilla_voz ADD COLUMN IF NOT EXISTS ruta text;
ALTER TABLE plantilla_voz ADD COLUMN IF NOT EXISTS boton text;
ALTER TABLE plantilla_voz ADD COLUMN IF NOT EXISTS motivo text;
ALTER TABLE plantilla_voz ADD COLUMN IF NOT EXISTS html_huella text;
ALTER TABLE plantilla_voz ADD COLUMN IF NOT EXISTS error text;
ALTER TABLE plantilla_voz ADD COLUMN IF NOT EXISTS revisado_en timestamptz NOT NULL DEFAULT now();
ALTER TABLE plantilla_voz ALTER COLUMN con_voz DROP NOT NULL;
ALTER TABLE plantilla_voz DROP COLUMN IF EXISTS marcado_por;
ALTER TABLE plantilla_voz DROP COLUMN IF EXISTS marcado_en;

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
