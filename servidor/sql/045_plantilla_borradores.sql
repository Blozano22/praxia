-- «Taller de plantillas»: borradores de plantilla que cada persona ajusta conversando con Claude. Viven SOLO aquí: no tocan plantilla_subidas ni las plantillas
-- que ya usan los recursos. Sin RLS (como evaluaciones_pedidos): el servidor limita cada lectura y escritura a la persona que creó el borrador.
-- Idempotente; se ejecuta con el usuario DUEÑO.
CREATE TABLE IF NOT EXISTS plantilla_borradores (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  propietario_id uuid        NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  nombre         text        NOT NULL CHECK (char_length(nombre) BETWEEN 1 AND 80),
  base           text,                                   -- plantilla subida de la que se partió (solo informativa)
  recurso_codigo text,                                   -- recurso cuyo contenido se usa en la vista previa (p. ej. U2-PRES), si se abrió desde «Regenerar»
  aprobada_en    timestamptz,                            -- la persona dio por buena esta versión
  html_crudo     text        NOT NULL CHECK (char_length(html_crudo) BETWEEN 1 AND 1572864),
  historial      jsonb       NOT NULL DEFAULT '[]'::jsonb,   -- [{ rol: 'usuario'|'claude', texto, hora }]
  creado_en      timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
-- La tabla pudo crearla otro usuario (p. ej. al desplegar la rama del taller): si quien migra no es su dueño, el índice y los permisos
-- no se pueden tocar, pero ya existen de cuando se creó. Se avisa y se sigue en vez de detener toda la migración (como «configuracion» en 001).
DO $$
BEGIN
  CREATE INDEX IF NOT EXISTS plantilla_borradores_propietario ON plantilla_borradores (propietario_id, actualizado_en DESC);
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Sin permiso para crear el índice de plantilla_borradores (es de otro usuario); se deja como está.';
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    BEGIN
      GRANT SELECT, INSERT, UPDATE, DELETE ON plantilla_borradores TO ova_app;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Sin permiso para dar permisos sobre plantilla_borradores (es de otro usuario); se dejan como están.';
    END;
  END IF;
END $$;
