-- «Seguimiento» como trazabilidad del curso: quién hizo cada paso y cuándo, de las unidades hasta la aprobación final.
-- Hasta aquí solo se guardaba el estado de cada cosa y un registro de actividad sin unidad ni recurso. Desde esta migración cada paso queda en «curso_eventos» (src/trazabilidad/registro.js).
-- Lo anterior se reconstruye UNA vez, al crear la tabla, con lo que sí estaba guardado (datos.reconstruido = true): lo que no tenía fecha o persona no se inventa.
-- Sin RLS (se filtra en src/trazabilidad/lectura.js). Se ejecuta con el usuario DUEÑO. Es idempotente y no cambia ni borra datos de otras tablas.

-- Los dos auditores cambian de nombre en pantalla: «Auditor pedagógico» (auditor_unidades) y «Auditor de calidad» (auditor_general). En la base siguen igual.
UPDATE permisos SET detalle = 'Auditor pedagógico: revisar los temas que los diseñadores envían en los cursos que le asignaron y aprobarlos o pedir correcciones por recurso H5P, sin editar' WHERE id = 22;
UPDATE permisos SET detalle = 'Auditor de calidad: segunda revisión de todos los cursos con temas que ya aprobó el auditor pedagógico, por recurso, por unidad y del curso completo, sin editar' WHERE id = 23;

-- Quién ve «Seguimiento»: administración, coordinación y el auditor de calidad.
INSERT INTO permisos (id, codigo, detalle) VALUES
  (24, 'cursos.trazabilidad', 'Ver «Seguimiento»: la trazabilidad completa de todos los cursos (quién hizo cada paso, cuándo, qué se aprobó y qué se conversó), solo lectura')
  ON CONFLICT (id) DO UPDATE SET detalle = EXCLUDED.detalle;
INSERT INTO rol_permisos (rol_id, permiso_id)
  SELECT r.id, 24 FROM roles r WHERE r.nombre IN ('admin', 'coordinador', 'auditor_general') ON CONFLICT DO NOTHING;

DO $$
BEGIN
  IF to_regclass('curso_eventos') IS NOT NULL THEN RETURN; END IF;
  -- nivel: 1 = auditoría pedagógica, 2 = auditoría de calidad. temas: los del envío o el del recurso. datos: lo propio de cada tipo (ver src/trazabilidad/registro.js).
  CREATE TABLE curso_eventos (
    id             bigserial PRIMARY KEY,
    propietario_id uuid NOT NULL,
    proyecto_id    text NOT NULL,
    tipo           text NOT NULL CHECK (char_length(tipo) <= 40),
    nivel          smallint CHECK (nivel IN (1, 2)),
    unidad         int,
    temas          int[],
    recurso_id     text,
    codigo         text,
    actor_id       uuid REFERENCES usuarios(id) ON DELETE SET NULL,
    actor_nombre   text,
    datos          jsonb NOT NULL DEFAULT '{}'::jsonb,
    creado_en      timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (propietario_id, proyecto_id) REFERENCES proyectos(propietario_id, id) ON DELETE CASCADE
  );
  CREATE INDEX curso_eventos_curso_idx ON curso_eventos (propietario_id, proyecto_id, creado_en DESC);

  -- «proyectos» tiene seguridad por filas también para el dueño: solo en esta transacción se leen todos.
  PERFORM set_config('app.ver_todos', 'on', true);

  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, actor_id, creado_en)
    SELECT propietario_id, id, 'curso_creado', propietario_id, creado FROM proyectos;

  -- Los guiones guardan la fecha en que se generaron (milisegundos); quién y cuándo los aprobó no se guardaba.
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, unidad, actor_id, creado_en, datos)
    SELECT p.propietario_id, p.id, 'guiones_generados', g.key::int, p.propietario_id, to_timestamp((g.value ->> 'fecha')::numeric / 1000), jsonb_build_object('cuantos', jsonb_array_length(g.value -> 'archivos'))
      FROM proyectos p CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(p.datos -> 'guionesUnidad') = 'object' THEN p.datos -> 'guionesUnidad' ELSE '{}'::jsonb END) g
     WHERE g.key ~ '^\d{1,3}$' AND jsonb_typeof(g.value -> 'archivos') = 'array' AND (g.value ->> 'fecha') ~ '^1\d{12}$';

  -- Registro de actividad: guarda el id del curso, no de quién es. Solo se usa si ese id es de una sola persona.
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, actor_id, creado_en, datos)
    SELECT c.propietario_id, c.id, m.tipo, a.usuario_id, a.creado, m.datos::jsonb
      FROM auditoria a
      JOIN (SELECT id, min(propietario_id::text)::uuid AS propietario_id FROM proyectos GROUP BY id HAVING count(*) = 1) c ON c.id = a.entidad_id
      JOIN (VALUES ('matrices.generar', 'matrices_pedidas', '{}'), ('matrices.regenerar', 'matrices_pedidas', '{"modo":"regenerar"}'), ('matrices.actualizar', 'matrices_pedidas', '{"modo":"actualizar"}'),
                   ('matrices.actualizar_actividades', 'actividades_actualizadas', '{}'),
                   ('recursos.generar', 'recursos_pedidos', '{}'), ('h5p.regenerar', 'recursos_pedidos', '{"modo":"regenerar"}'), ('h5p.reintentar', 'recursos_pedidos', '{"modo":"reintentar"}'), ('h5p.completar', 'recursos_pedidos', '{"modo":"completar"}'),
                   ('recurso.republicar_curso', 'curso_republicado', '{}'), ('recurso.variante_cambiar', 'variante_cambiada', '{}'), ('recurso.variantes_guiones', 'variantes_guiones', '{}'),
                   ('recurso.dividir_actividad', 'actividad_separada', '{}'), ('recurso.unir_actividad', 'actividad_unida', '{}'),
                   ('videos.generar', 'videos_pedidos', '{}'), ('videos.aprobar', 'video_aprobado', '{}'), ('evaluaciones.generar', 'evaluaciones_pedidas', '{}'), ('proyecto.enviar_diseno', 'enviado_diseno', '{}')
           ) AS m(accion, tipo, datos) ON m.accion = a.accion
     WHERE a.entidad = 'proyecto';
  -- Las ediciones, juntas por persona y día (no se guardaba en qué recurso).
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, actor_id, creado_en, datos)
    SELECT c.propietario_id, c.id, 'recurso_editado', a.usuario_id, max(a.creado), jsonb_build_object('veces', count(*))
      FROM auditoria a JOIN (SELECT id, min(propietario_id::text)::uuid AS propietario_id FROM proyectos GROUP BY id HAVING count(*) = 1) c ON c.id = a.entidad_id
     WHERE a.entidad = 'proyecto' AND a.accion = 'recurso.contenido_editar' GROUP BY c.propietario_id, c.id, a.usuario_id, date_trunc('day', a.creado);
  -- Aprobar y publicar: el recurso es el que quedó aprobado justo antes (si después se volvió a publicar, ya no se sabe cuál fue).
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, unidad, temas, recurso_id, codigo, actor_id, creado_en)
    SELECT c.propietario_id, c.id, 'recurso_aprobado', r.unidad, CASE WHEN r.unidad IS NOT NULL THEN ARRAY[COALESCE(NULLIF(r.tema, 0), 1)] END, r.id, r.codigo, a.usuario_id, a.creado
      FROM auditoria a JOIN (SELECT id, min(propietario_id::text)::uuid AS propietario_id FROM proyectos GROUP BY id HAVING count(*) = 1) c ON c.id = a.entidad_id
      LEFT JOIN LATERAL (SELECT x.id, x.codigo, x.unidad, x.tema FROM pipeline_recursos x WHERE x.propietario_id = c.propietario_id AND x.proyecto_id = c.id
                            AND x.aprobado_en BETWEEN a.creado - interval '2 minutes' AND a.creado + interval '5 seconds' ORDER BY x.aprobado_en DESC LIMIT 1) r ON true
     WHERE a.entidad = 'proyecto' AND a.accion = 'recurso.aprobar_publicar';

  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, actor_id, creado_en)
    SELECT d.propietario_id, d.proyecto_id, 'enviado_diseno', d.enviado_por, d.enviado_en FROM curso_diseno d
     WHERE NOT EXISTS (SELECT 1 FROM curso_eventos e WHERE e.propietario_id = d.propietario_id AND e.proyecto_id = d.proyecto_id AND e.tipo = 'enviado_diseno');

  -- «diseno.asignar» guarda «<curso, 30 letras> +<8 letras de cada persona>,… -<…>».
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, actor_id, creado_en, datos)
    SELECT c.propietario_id, c.id, CASE m.partes[1] WHEN '+' THEN 'disenador_asignado' ELSE 'disenador_quitado' END, a.usuario_id, a.creado, jsonb_build_object('persona_id', u.id, 'persona', u.nombre)
      FROM auditoria a
      JOIN (SELECT left(id, 30) AS corto, min(id) AS id, min(propietario_id::text)::uuid AS propietario_id FROM proyectos GROUP BY left(id, 30) HAVING count(*) = 1) c ON c.corto = split_part(a.entidad_id, ' ', 1)
      CROSS JOIN LATERAL regexp_matches(a.entidad_id, ' ([+-])([0-9a-f,]{8,})', 'g') AS m(partes)
      CROSS JOIN LATERAL regexp_split_to_table(m.partes[2], ',') AS k(corto)
      JOIN usuarios u ON left(u.id::text, 8) = k.corto
     WHERE a.accion = 'diseno.asignar';
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, creado_en, datos)
    SELECT x.propietario_id, x.proyecto_id, 'disenador_asignado', x.asignado_en, jsonb_build_object('persona_id', u.id, 'persona', u.nombre)
      FROM curso_disenadores x JOIN usuarios u ON u.id = x.disenador_id
     WHERE NOT EXISTS (SELECT 1 FROM curso_eventos e WHERE e.propietario_id = x.propietario_id AND e.proyecto_id = x.proyecto_id AND e.tipo = 'disenador_asignado' AND e.datos ->> 'persona_id' = u.id::text);

  -- Correcciones entre el docente y el diseñador (los mensajes ya están completos en correccion_mensajes).
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, unidad, temas, recurso_id, codigo, actor_id, creado_en, datos)
    SELECT c.propietario_id, c.proyecto_id, CASE a.accion WHEN 'correccion.pedir' THEN 'correccion_pedida' WHEN 'correccion.corregida' THEN 'correccion_corregida' WHEN 'correccion.cerrar' THEN 'correccion_cerrada' ELSE 'correccion_reabierta' END,
           r.unidad, CASE WHEN r.unidad IS NOT NULL THEN ARRAY[COALESCE(NULLIF(r.tema, 0), 1)] END, c.recurso_id, c.codigo, a.usuario_id, a.creado, jsonb_build_object('correccion_id', c.id)
      FROM auditoria a JOIN correcciones c ON c.id::text = a.entidad_id
      LEFT JOIN pipeline_recursos r ON r.propietario_id = c.propietario_id AND r.proyecto_id = c.proyecto_id AND r.id = c.recurso_id
     WHERE a.entidad = 'correccion' AND a.accion IN ('correccion.pedir', 'correccion.corregida', 'correccion.cerrar', 'correccion.reabrir');

  -- Auditoría: quién asignó a cada auditor (el registro de actividad de ese momento) y los envíos que siguen vigentes.
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, nivel, actor_id, creado_en, datos)
    SELECT x.propietario_id, x.proyecto_id, 'auditor_asignado', 1, a.usuario_id, x.asignado_en, jsonb_build_object('persona_id', u.id, 'persona', u.nombre)
      FROM curso_auditores x JOIN usuarios u ON u.id = x.auditor_id
      LEFT JOIN LATERAL (SELECT y.usuario_id FROM auditoria y WHERE y.accion = 'auditoria.asignar' AND y.entidad_id = x.proyecto_id AND y.creado BETWEEN x.asignado_en - interval '5 seconds' AND x.asignado_en + interval '15 seconds' ORDER BY y.creado LIMIT 1) a ON true;
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, nivel, unidad, temas, actor_id, creado_en)
    SELECT propietario_id, proyecto_id, 'temas_enviados', 1, unidad, array_agg(tema ORDER BY tema), enviada_por, enviada_en
      FROM auditoria_temas WHERE enviada_en IS DISTINCT FROM general_en GROUP BY propietario_id, proyecto_id, unidad, enviada_por, enviada_en;
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, nivel, unidad, temas, actor_id, creado_en)
    SELECT propietario_id, proyecto_id, CASE WHEN enviada_en = general_en THEN 'temas_reenviados' ELSE 'temas_a_calidad' END, 2, unidad, array_agg(tema ORDER BY tema), general_por, general_en
      FROM auditoria_temas WHERE general_en IS NOT NULL GROUP BY propietario_id, proyecto_id, unidad, general_por, general_en, (enviada_en = general_en);
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, nivel, unidad, temas, actor_id, creado_en)
    SELECT propietario_id, proyecto_id, 'unidad_calidad', 2, unidad, array_agg(tema ORDER BY tema), aprobada_por, aprobada_en
      FROM auditoria_temas WHERE aprobada_en IS NOT NULL GROUP BY propietario_id, proyecto_id, unidad, aprobada_por, aprobada_en;
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, nivel, actor_id, creado_en)
    SELECT propietario_id, proyecto_id, 'curso_aprobado', 2, aprobado_por, aprobado_en FROM auditoria_cursos;
  -- Recursos aprobados por un auditor: juntos por persona y día (no se guardaba cuáles).
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, nivel, actor_id, creado_en, datos)
    SELECT c.propietario_id, c.id, 'auditoria_aprobado', CASE WHEN EXISTS (SELECT 1 FROM curso_auditores x WHERE x.propietario_id = c.propietario_id AND x.proyecto_id = c.id AND x.auditor_id = a.usuario_id) THEN 1 ELSE 2 END,
           a.usuario_id, max(a.creado), jsonb_build_object('veces', count(*))
      FROM auditoria a JOIN (SELECT id, min(propietario_id::text)::uuid AS propietario_id FROM proyectos GROUP BY id HAVING count(*) = 1) c ON c.id = a.entidad_id
     WHERE a.entidad = 'curso_diseno' AND a.accion = 'auditoria.recurso_aprobar' GROUP BY c.propietario_id, c.id, a.usuario_id, date_trunc('day', a.creado);

  -- Lo que avisó n8n en los últimos 60 días (después se borra de pipeline_eventos).
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, creado_en, datos)
    SELECT e.propietario_id, e.proyecto_id, 'matrices_listas', e.fecha_evento, jsonb_build_object(
             'unidades', coalesce((SELECT jsonb_agg(x -> 'unidad' ORDER BY x -> 'unidad') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.carga -> 'resultados') = 'array' THEN e.carga -> 'resultados' ELSE '[]'::jsonb END) x WHERE x ->> 'resultado' <> 'error'), '[]'::jsonb),
             'errores', coalesce((SELECT jsonb_agg(x -> 'unidad' ORDER BY x -> 'unidad') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.carga -> 'resultados') = 'array' THEN e.carga -> 'resultados' ELSE '[]'::jsonb END) x WHERE x ->> 'resultado' = 'error'), '[]'::jsonb))
      FROM pipeline_eventos e JOIN proyectos p ON p.propietario_id = e.propietario_id AND p.id = e.proyecto_id WHERE e.tipo = 'matrices_fin' AND e.resultado = 'aplicado';
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, creado_en, datos)
    SELECT e.propietario_id, e.proyecto_id, 'recursos_listos', e.fecha_evento, jsonb_build_object('generados', coalesce(e.carga -> 'resumen' -> 'generados', '0'), 'errores', coalesce(e.carga -> 'resumen' -> 'errores', '0'))
      FROM pipeline_eventos e JOIN proyectos p ON p.propietario_id = e.propietario_id AND p.id = e.proyecto_id WHERE e.tipo = 'h5p_fin' AND e.resultado = 'aplicado';

  UPDATE curso_eventos SET datos = datos || '{"reconstruido":true}'::jsonb;
  UPDATE curso_eventos e SET actor_nombre = u.nombre FROM usuarios u WHERE u.id = e.actor_id;
  -- Desde cuándo hay detalle completo. En tabla propia: «configuracion» puede ser de otro usuario y quien migra no podría escribirla.
  CREATE TABLE trazabilidad_inicio (desde timestamptz NOT NULL);
  INSERT INTO trazabilidad_inicio VALUES (now());
  PERFORM set_config('app.ver_todos', '', true);
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON curso_eventos TO ova_app;
    GRANT SELECT ON trazabilidad_inicio TO ova_app;
    GRANT USAGE, SELECT ON SEQUENCE curso_eventos_id_seq TO ova_app;
  END IF;
END $$;
