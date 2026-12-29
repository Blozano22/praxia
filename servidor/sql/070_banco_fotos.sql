-- «Galería → Imágenes»: los diseñadores suben fotos al banco de la DIEPO, revisan la descripción que propone la IA y las guardan (src/banco-fotos-subir.js).
-- Las fotos y sus descripciones viven en el S3 (Banco-Imagenes-DIEPO/catalogo.json, público); aquí queda QUIÉN subió cada una y las que siguen por revisar.
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos.
INSERT INTO permisos (id, codigo, detalle) VALUES
  (25, 'banco_fotos.subir', 'Añadir fotos al banco de imágenes de la DIEPO (Galería → Imágenes) y corregir o quitar las que subió'),
  (26, 'banco_fotos.administrar', 'Corregir, quitar o reponer cualquier foto del banco de imágenes, la haya subido quien la haya subido')
  ON CONFLICT (id) DO UPDATE SET codigo = EXCLUDED.codigo, detalle = EXCLUDED.detalle;
INSERT INTO rol_permisos (rol_id, permiso_id)
  SELECT r.id, p.id FROM roles r CROSS JOIN permisos p
   WHERE (r.nombre IN ('admin', 'disenador') AND p.id = 25) OR (r.nombre = 'admin' AND p.id = 26) ON CONFLICT DO NOTHING;

-- Una fila por foto subida; no se borra: si la cuenta se elimina queda el nombre. «id» es también el número de envío al servicio de plantillas.
--   analizando → lista (por revisar) → guardada (foto_id = IMG-0533) · repetida · error · descartada
CREATE TABLE IF NOT EXISTS banco_fotos (
  id             uuid PRIMARY KEY,
  usuario_id     uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  usuario_nombre text NOT NULL DEFAULT '',
  origen         text NOT NULL CHECK (origen IN ('archivo', 'drive')),
  drive_id       text,
  nombre         text NOT NULL DEFAULT '',
  estado         text NOT NULL DEFAULT 'analizando' CHECK (estado IN ('analizando', 'lista', 'repetida', 'error', 'guardada', 'descartada')),
  error          text,
  datos          jsonb NOT NULL DEFAULT '{}'::jsonb,
  foto_id        text,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  guardado_en    timestamptz
);
CREATE INDEX IF NOT EXISTS banco_fotos_usuario_idx ON banco_fotos (usuario_id, estado);
CREATE UNIQUE INDEX IF NOT EXISTS banco_fotos_foto_idx ON banco_fotos (foto_id) WHERE foto_id IS NOT NULL;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE ON banco_fotos TO ova_app;
  END IF;
END $$;
