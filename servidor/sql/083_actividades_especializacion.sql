-- Actividades de autoaprendizaje que pide el primer curso por módulos de Especialización (Diplomado en Gerencia de la Supervisión Contractual) y que no existían para
-- esa formación: nueve propias (ACT-E-14-ESP a ACT-E-22-ESP) y dos generales que no la tenían marcada (ACT-G-01 y ACT-G-03).
-- UNA sola vez: si la mayoría de las nueve ya existe no se repite nada, para no volver a crear ni a marcar lo que alguien quite después en la pantalla.
-- Una que ya se hubiera creado a mano con el mismo código se respeta tal como está.
DO $$
DECLARE nuevas CONSTANT text[][] := ARRAY[
  ['ACT-E-14-ESP', 'Completar espacios'],
  ['ACT-E-15-ESP', 'Identificación de conceptos'],
  ['ACT-E-16-ESP', 'Análisis de incidente'],
  ['ACT-E-17-ESP', 'Actuación ante escenarios críticos'],
  ['ACT-E-18-ESP', 'Crucigrama técnico'],
  ['ACT-E-19-ESP', 'Análisis de una noticia'],
  ['ACT-E-20-ESP', 'Verdadero o falso'],
  ['ACT-E-21-ESP', 'Emparejar normas con situaciones'],
  ['ACT-E-22-ESP', 'Juego de roles']
];
i int;
BEGIN
  IF (SELECT count(*) FROM plantilla_categorias WHERE id = ANY(nuevas[:][1:1])) >= 5 THEN RETURN; END IF;

  FOR i IN 1 .. array_length(nuevas, 1) LOOP
    INSERT INTO plantilla_categorias (id, nombre, tipo) VALUES (nuevas[i][1], nuevas[i][2], 'actividad') ON CONFLICT (id) DO NOTHING;
    INSERT INTO plantilla_categoria_formacion (categoria, formacion, prioridad) VALUES (nuevas[i][1], 'especializacion', 'P') ON CONFLICT DO NOTHING;
  END LOOP;

  -- Una variante sin formación solo se reparte si su categoría sirve a UNA formación. Antes de sumarle otra se le escribe la que ya tenía, para que no deje de repartirse.
  UPDATE plantilla_subidas s SET formacion = u.formacion
    FROM plantilla_categoria pc
    JOIN (SELECT categoria, min(formacion) AS formacion FROM plantilla_categoria_formacion WHERE categoria IN ('ACT-G-01', 'ACT-G-03') GROUP BY categoria HAVING count(*) = 1) u ON u.categoria = pc.categoria
   WHERE pc.plantilla = s.nombre AND s.formacion IS NULL AND u.formacion <> 'especializacion';

  -- Las generales: solo si la categoría existe y ya dice para qué formaciones es (sin ninguna marcada vale para todas, y marcar una sola la cerraría a las demás).
  INSERT INTO plantilla_categoria_formacion (categoria, formacion, prioridad)
    SELECT DISTINCT f.categoria, 'especializacion', 'C' FROM plantilla_categoria_formacion f WHERE f.categoria IN ('ACT-G-01', 'ACT-G-03')
  ON CONFLICT DO NOTHING;
END $$;
