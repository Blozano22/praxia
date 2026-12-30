-- «Seguimiento» muestra todo: lo que se hizo con los videos (cancelar, reintentar, pedir editables, eliminar), las descargas, lo quitado de la cola, la guía de la asignatura
-- y las presentaciones de tema solo estaban en el registro de actividad. Se pasan UNA vez a «curso_eventos» (datos.reconstruido = true); desde ahora los registra src/trazabilidad/registro.js.
-- El registro de actividad no guardaba de qué recurso era: eso no se inventa. Idempotente; se ejecuta con el usuario DUEÑO y no cambia ni borra nada.
DO $$
BEGIN
  IF to_regclass('curso_eventos') IS NULL OR to_regclass('trazabilidad_inicio') IS NULL THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('trazabilidad_inicio') AND attname = 'completado_en' AND NOT attisdropped) THEN RETURN; END IF;
  ALTER TABLE trazabilidad_inicio ADD COLUMN completado_en timestamptz NOT NULL DEFAULT now();

  -- «proyectos» tiene seguridad por filas también para el dueño: solo en esta transacción se leen todos.
  PERFORM set_config('app.ver_todos', 'on', true);
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, actor_id, actor_nombre, creado_en, datos)
    SELECT c.propietario_id, c.id, m.tipo, a.usuario_id, u.nombre, a.creado, m.datos::jsonb || '{"reconstruido":true}'::jsonb
      FROM auditoria a
      JOIN (SELECT id, min(propietario_id::text)::uuid AS propietario_id FROM proyectos GROUP BY id HAVING count(*) = 1) c ON c.id = a.entidad_id
      JOIN (VALUES ('videos.cancelar', 'video_cancelado', '{}'), ('videos.reintentar', 'video_reintentado', '{}'), ('videos.editables', 'video_editables', '{}'), ('videos.eliminar', 'video_eliminado', '{}'),
                   ('h5p.cola_quitar', 'cola_quitada', '{}'), ('guia_guardar_drive', 'guia_generada', '{"drive":true}'), ('presentacion_tema_drive', 'presentaciones_tema', '{"drive":true}')
           ) AS m(accion, tipo, datos) ON m.accion = a.accion
      LEFT JOIN usuarios u ON u.id = a.usuario_id
     WHERE a.entidad = 'proyecto';
  -- Las descargas, juntas por persona y día.
  INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, actor_id, actor_nombre, creado_en, datos)
    SELECT c.propietario_id, c.id, 'recurso_descargado', a.usuario_id, min(u.nombre), max(a.creado), jsonb_build_object('veces', count(*), 'reconstruido', true)
      FROM auditoria a
      JOIN (SELECT id, min(propietario_id::text)::uuid AS propietario_id FROM proyectos GROUP BY id HAVING count(*) = 1) c ON c.id = a.entidad_id
      LEFT JOIN usuarios u ON u.id = a.usuario_id
     WHERE a.entidad = 'proyecto' AND a.accion = 'recurso.h5p_descargar' GROUP BY c.propietario_id, c.id, a.usuario_id, date_trunc('day', a.creado);
  PERFORM set_config('app.ver_todos', '', true);
END $$;
