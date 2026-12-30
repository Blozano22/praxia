-- Quinta formación: «Educación continua» (educacion-continua, código corto EDC). Idempotente; se ejecuta con el usuario DUEÑO.
-- 1) Las reglas que listaban las cuatro formaciones la admiten (solo se cambian las que aún no la tienen).
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conname, c.conrelid::regclass AS tabla
      FROM pg_constraint c
     WHERE c.contype = 'c'
       AND c.conrelid IN (to_regclass('plantilla_categoria_contador'), to_regclass('plantilla_categoria_formacion'), to_regclass('plantilla_subidas'),
                          to_regclass('plantilla_actividad_contador'), to_regclass('asignacion_variantes'))
       AND pg_get_constraintdef(c.oid) LIKE '%tecnologico%'
       AND pg_get_constraintdef(c.oid) NOT LIKE '%educacion-continua%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tabla, r.conname);
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I CHECK (formacion IN (''tecnologico'', ''profesional'', ''especializacion'', ''doctorado'', ''educacion-continua''))', r.tabla, r.conname);
  END LOOP;
END $$;

-- 2) Las categorías que ya existen sirven también para Educación continua (son los mismos recursos). UNA sola vez: si ya hay alguna marcada no se repite,
--    para no volver a marcar lo que se desmarque en la pantalla. No se tocan las que llevan otra formación en su código (ACT-E-03-TEC) ni las que no tienen
--    ninguna formación marcada (esas valen para todas: marcarles una sola las cerraría a las demás).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM plantilla_categoria_formacion WHERE formacion = 'educacion-continua') THEN RETURN; END IF;

  -- Una variante sin formación solo se reparte si su categoría sirve a UNA formación. Antes de sumarle otra se le escribe la que ya tenía, para que no deje de repartirse.
  UPDATE plantilla_subidas s SET formacion = u.formacion
    FROM plantilla_categoria pc
    JOIN (SELECT categoria, min(formacion) AS formacion FROM plantilla_categoria_formacion GROUP BY categoria HAVING count(*) = 1) u ON u.categoria = pc.categoria
   WHERE pc.plantilla = s.nombre AND s.formacion IS NULL AND u.categoria !~ '^ACT-E-([0-9]{2,3}-)?(TEC|PRO|ESP|DOC)(-|$)';

  INSERT INTO plantilla_categoria_formacion (categoria, formacion, prioridad)
    SELECT DISTINCT categoria, 'educacion-continua', 'P' FROM plantilla_categoria_formacion
     WHERE categoria !~ '^ACT-E-([0-9]{2,3}-)?(TEC|PRO|ESP|DOC)(-|$)'
  ON CONFLICT DO NOTHING;
END $$;
