-- Versiones de plantillas (sql/046): ahora se guardan en todos los reemplazos y quedan las 10 últimas de cada una (DELETE); al mover o reutilizar un nombre
-- siguen a su plantilla o se apartan (UPDATE). Idempotente; se ejecuta con el usuario DUEÑO.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') AND to_regclass('plantilla_versiones') IS NOT NULL THEN
    BEGIN
      GRANT UPDATE, DELETE ON plantilla_versiones TO ova_app;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Sin permiso para dar permisos sobre plantilla_versiones (es de otro usuario); se dejan como están.';
    END;
  END IF;
END $$;
