// Cada operación de la aplicación tiene SU PROPIA consulta fija, escrita aquí a mano.
//  - El texto SQL es una constante: nunca se arma con datos del usuario.
//  - Los datos viajan siempre aparte, como parámetros ($1, $2…), nunca dentro del texto.
//  - No existe ninguna función genérica del tipo «seleccionar(tabla, campo, valor)».
//  - Las consultas de proyectos y enlaces filtran por propietario Y además la base de datos
//    aplica su política de seguridad por fila.

// Fragmento FIJO (sin datos del usuario) que comparten la bandeja de diseño y «Cursos asignados a mí»: avance del curso por pasos.
// «generados» = ya generados (por revisar o aprobados); «aprobados» = con aprobado_en.
const AVANCE_CURSO = `-- Avance del curso para la columna «Avance»: unidades del syllabus, matrices por estado, recursos H5P (generados / aprobados) y correcciones abiertas.
           json_build_object(
             'unidades', CASE WHEN jsonb_typeof(p.datos::jsonb -> 'syllabus' -> 'documentos') = 'array' THEN jsonb_array_length(p.datos::jsonb -> 'syllabus' -> 'documentos') ELSE 0 END,
             'matrices', (SELECT json_build_object('total', count(*), 'listas', count(*) FILTER (WHERE m.estado IN ('creada', 'reemplazada', 'omitida')),
                                                   'generando', count(*) FILTER (WHERE m.estado = 'generando'), 'error', count(*) FILTER (WHERE m.estado = 'error'))
                            FROM pipeline_matrices m WHERE m.propietario_id = d.propietario_id AND m.proyecto_id = d.proyecto_id),
             'h5p', (SELECT json_build_object('total', count(*), 'generados', count(*) FILTER (WHERE r.estado IN ('GENERADO', 'POR_REVISAR')), 'en_proceso', count(*) FILTER (WHERE r.estado = 'EN_PROCESO'),
                                              'error', count(*) FILTER (WHERE r.estado = 'ERROR'), 'aprobados', count(*) FILTER (WHERE r.aprobado_en IS NOT NULL))
                       FROM pipeline_recursos r WHERE r.propietario_id = d.propietario_id AND r.proyecto_id = d.proyecto_id AND upper(coalesce(r.generador, '')) = 'H5P'),
             'correcciones', (SELECT count(*) FROM correcciones c WHERE c.propietario_id = d.propietario_id AND c.proyecto_id = d.proyecto_id AND c.estado = 'abierta')
           ) AS avance`

// Fragmentos FIJOS: ¿está publicado (GENERADO) y alguien lo editó después sin aprobarlo? Lo usan la lista del curso y «Volver a publicar».
// La huella de edición es la del texto, la actividad, la bibliografía o la imagen elegida a mano. actividad_cambiada_en (sql/054) además cubre la imagen de la
// actividad; sin aprobación previa solo cuenta si el entregable quedó atrás (si no, sería la fecha en que n8n la generó, no una edición).
const ACTIVIDAD_SIN_PUBLICAR = `COALESCE(actividad_cambiada_en > entregable_actualizado_en, false)`
const CAMBIOS_SIN_APROBAR = `(estado = 'GENERADO' AND COALESCE(greatest(contenido_editado_en, actividad_editado_en, bibliografia_editado_en, imagen_editada_en,
              CASE WHEN aprobado_en IS NOT NULL OR ` + ACTIVIDAD_SIN_PUBLICAR + ` THEN actividad_cambiada_en END) > coalesce(aprobado_en, '-infinity'), false))`

// Fragmento FIJO: ¿se mandó a publicar hace más de 15 minutos y n8n no contestó? Lo usan la lista del curso y las cuentas de la auditoría.
const SIN_RESPUESTA = `COALESCE(aprobado_en > actualizado_en AND aprobado_en < now() - interval '15 minutes', false)`

// Fragmento FIJO: de dónde sale la formación del curso «p»: la que se eligió en su ficha y, para los cursos que no la guardan, la de las variantes que ya se le asignaron. Y si va por
// módulos (datos.agrupacion; ver plataforma-react/src/lib/agrupacion.js).
const DE_FORMACION = `p.datos->>'agrupacion' AS agrupacion, p.datos->'info'->>'nivel' AS info_nivel, p.datos->'info'->>'nivel_de_formacion' AS info_nivel_formacion,
           (SELECT av1.formacion FROM asignacion_variantes av1 WHERE av1.propietario_id = p.propietario_id AND av1.proyecto_id = p.id GROUP BY av1.formacion ORDER BY count(*) DESC, av1.formacion LIMIT 1) AS formacion_variantes`
// Fragmento FIJO: la plantilla de actividad que la preparación asignó al recurso «r» (U1-T2-R3 ↔ U1-T2-A3 en asignacion_variantes), o NULL.
const ACTIVIDAD_ASIGNADA = `(SELECT a.plantilla FROM asignacion_variantes a WHERE a.propietario_id = r.propietario_id AND a.proyecto_id = r.proyecto_id AND a.estado = 'asignada' AND a.plantilla IS NOT NULL
              AND r.codigo ~ '-T[0-9]+-R[0-9]+$' AND a.codigo ~ '-A[0-9]+$' AND a.codigo = regexp_replace(r.codigo, '-R([0-9]+)$', '-A\\1') LIMIT 1)`

// Fragmentos FIJOS de la auditoría por temas (migración 065). La presentación de la unidad y lo que no tiene tema van con el Tema 1 (la misma regla de auditoria-unidades.js).
const TEMA_DE = 'COALESCE(NULLIF(r.tema, 0), 1)'
// Huella de lo que ve el auditor en un recurso «r»: si cambia después de aprobarlo, hay que revisarlo de nuevo.
const HUELLA_AUDITADA = "md5(concat_ws('|', r.plantilla, r.contenido::text, r.actividad::text, r.bibliografia::text, r.imagen_url))"
// La de cada parte por separado (sql/072): una parte aprobada deja de estarlo solo si cambia ella.
const HUELLAS_PARTES = "jsonb_build_object('recurso', md5(concat_ws('|', r.plantilla, r.contenido::text, r.imagen_url)), 'actividad', md5(coalesce(r.actividad::text, '')), 'bibliografia', md5(coalesce(r.bibliografia::text, '')))"
// Cómo va la auditoría del curso «d», contada en temas (uno aprobado que cambió después cuenta en «cambiados», no en «aprobados»): con quién están, cuántas unidades quedaron aprobadas completas y las correcciones abiertas de cada revisión.
const JUNTA_AUDITORIA = `LEFT JOIN LATERAL (
        SELECT coalesce(sum(y.temas), 0)::int AS temas, coalesce(sum(y.con_auditor), 0)::int AS con_auditor, coalesce(sum(y.con_general), 0)::int AS con_general, coalesce(sum(y.aprobados), 0)::int AS aprobados, coalesce(sum(y.cerrados - y.aprobados), 0)::int AS cambiados,
               count(*) FILTER (WHERE y.temas = y.aprobados)::int AS unidades_aprobadas
          FROM (SELECT x.unidad, count(*) AS temas, count(*) FILTER (WHERE t.estado = 'con_auditor') AS con_auditor, count(*) FILTER (WHERE t.estado = 'con_general') AS con_general, count(*) FILTER (WHERE t.estado = 'aprobado') AS cerrados, count(*) FILTER (WHERE t.estado = 'aprobado' AND NOT EXISTS (
                         SELECT 1 FROM auditoria_recursos a JOIN pipeline_recursos r ON r.propietario_id = a.propietario_id AND r.proyecto_id = a.proyecto_id AND r.id = a.recurso_id
                          WHERE a.propietario_id = d.propietario_id AND a.proyecto_id = d.proyecto_id AND r.unidad = x.unidad AND ` + TEMA_DE + ` = x.tema AND a.estado = 'aprobado' AND a.huella IS DISTINCT FROM ` + HUELLA_AUDITADA + `)) AS aprobados
                  FROM (SELECT DISTINCT r.unidad, ` + TEMA_DE + ` AS tema FROM pipeline_recursos r WHERE r.propietario_id = d.propietario_id AND r.proyecto_id = d.proyecto_id AND r.unidad IS NOT NULL
                           AND (upper(coalesce(r.generador, '')) = 'H5P' OR (r.contenido IS NOT NULL AND r.contenido <> 'null'::jsonb))) x
                  LEFT JOIN auditoria_temas t ON t.propietario_id = d.propietario_id AND t.proyecto_id = d.proyecto_id AND t.unidad = x.unidad AND t.tema = x.tema GROUP BY x.unidad) y) av ON true
      LEFT JOIN LATERAL (
        SELECT count(DISTINCT (t.unidad, t.tema)) FILTER (WHERE a.estado = 'correccion')::int AS devueltos,
               count(*) FILTER (WHERE a.estado = 'correccion' AND t.estado = 'con_auditor')::int AS correcciones, count(*) FILTER (WHERE a.estado = 'corregido' AND t.estado = 'con_auditor')::int AS corregidos,
               count(*) FILTER (WHERE a.estado = 'correccion' AND t.estado <> 'con_auditor')::int AS general_correcciones, count(*) FILTER (WHERE a.estado = 'corregido' AND t.estado <> 'con_auditor')::int AS general_corregidos
          FROM auditoria_recursos a JOIN pipeline_recursos r ON r.propietario_id = a.propietario_id AND r.proyecto_id = a.proyecto_id AND r.id = a.recurso_id
          JOIN auditoria_temas t ON t.propietario_id = a.propietario_id AND t.proyecto_id = a.proyecto_id AND t.unidad = r.unidad AND t.tema = ` + TEMA_DE + `
         WHERE a.propietario_id = d.propietario_id AND a.proyecto_id = d.proyecto_id) co ON true
      LEFT JOIN LATERAL ( -- lo que el auditor no puede abrir de los temas enviados porque lo tiene el diseñador: sin aprobar otra vez, en cola, editado (lo que edita un auditor no cuenta, sql/067) o publicado sin respuesta.
                          -- por_publicar: de eso, lo que solo espera a que lo publique («Falta publicar», estado-diseno.js); corregidos: los que ya dio por corregidos, que se restan porque todavía no se pueden revisar
        SELECT count(*)::int AS modificando, count(*) FILTER (WHERE t.estado <> 'con_auditor')::int AS general_modificando,
               count(*) FILTER (WHERE x.publicado AND x.aud IS DISTINCT FROM 'correccion')::int AS por_publicar, count(*) FILTER (WHERE x.publicado AND x.aud IS DISTINCT FROM 'correccion' AND t.estado <> 'con_auditor')::int AS general_por_publicar,
               count(*) FILTER (WHERE x.aud = 'corregido' AND t.estado = 'con_auditor')::int AS corregidos, count(*) FILTER (WHERE x.aud = 'corregido' AND t.estado <> 'con_auditor')::int AS general_corregidos
          FROM (SELECT r.unidad, ` + TEMA_DE + ` AS tema, (SELECT a.estado FROM auditoria_recursos a WHERE a.propietario_id = r.propietario_id AND a.proyecto_id = r.proyecto_id AND a.recurso_id = r.id) AS aud,
                       r.estado = 'GENERADO' AND NOT EXISTS (SELECT 1 FROM regenerar_cola q WHERE q.propietario_id = r.propietario_id AND q.proyecto_id = r.proyecto_id AND q.codigo = coalesce(r.codigo, r.id))
                       AND NOT EXISTS (SELECT 1 FROM correcciones c WHERE c.propietario_id = r.propietario_id AND c.proyecto_id = r.proyecto_id AND c.recurso_id = r.id AND c.estado <> 'cerrada') AS publicado
                  FROM pipeline_recursos r
                 WHERE r.propietario_id = d.propietario_id AND r.proyecto_id = d.proyecto_id AND (upper(coalesce(r.generador, '')) = 'H5P' OR r.actividad IS NOT NULL)
                   AND (estado <> 'GENERADO' OR EXISTS (SELECT 1 FROM regenerar_cola q WHERE q.propietario_id = r.propietario_id AND q.proyecto_id = r.proyecto_id AND q.codigo = coalesce(r.codigo, r.id)) OR ` + SIN_RESPUESTA + `
                        OR CASE WHEN ` + CAMBIOS_SIN_APROBAR + ` THEN NOT coalesce((to_jsonb(r) ->> 'auditor_editado_en')::timestamptz >= greatest(contenido_editado_en, actividad_editado_en, bibliografia_editado_en, imagen_editada_en, actividad_cambiada_en), false) ELSE false END)) x
          JOIN auditoria_temas t ON t.propietario_id = d.propietario_id AND t.proyecto_id = d.proyecto_id AND t.unidad = x.unidad AND t.tema = x.tema) mo ON true`
const CUENTAS_AUDITORIA = `av.temas, av.con_auditor, av.con_general, av.aprobados, av.cambiados, av.unidades_aprobadas, co.devueltos, co.correcciones, co.corregidos - mo.corregidos AS corregidos, co.general_correcciones, co.general_corregidos - mo.general_corregidos AS general_corregidos, mo.modificando, mo.general_modificando, mo.por_publicar, mo.general_por_publicar,
           av.temas = av.aprobados AND EXISTS (SELECT 1 FROM auditoria_cursos z WHERE z.propietario_id = d.propietario_id AND z.proyecto_id = d.proyecto_id) AS curso_aprobado,
           CASE WHEN jsonb_typeof(p.datos::jsonb -> 'syllabus' -> 'documentos') = 'array' THEN jsonb_array_length(p.datos::jsonb -> 'syllabus' -> 'documentos') ELSE 0 END AS unidades`

// Una cuenta eliminada no se borra de la base: se cierra y suelta su correo (le queda esta terminación), pero su nombre y todo lo que hizo en los cursos se conservan.
const ELIMINADA = `LIKE '%.eliminado.invalid'`
const correoDe = (u) => 'CASE WHEN ' + u + '.correo ' + ELIMINADA + ' THEN NULL ELSE ' + u + '.correo END'

// Una notificación (alias n) de diseñador solo cuenta si la persona todavía diseña ese curso, o si es de administración y envió temas.
const NOTA_VIGENTE = `(n.para <> 'disenador' OR EXISTS (SELECT 1 FROM curso_disenadores cd WHERE cd.propietario_id = n.propietario_id AND cd.proyecto_id = n.proyecto_id AND cd.disenador_id = n.usuario_id)
       OR (EXISTS (SELECT 1 FROM auditoria_temas te WHERE te.propietario_id = n.propietario_id AND te.proyecto_id = n.proyecto_id AND te.enviada_por = n.usuario_id) AND EXISTS (SELECT 1 FROM usuario_roles ur JOIN roles r ON r.id = ur.rol_id WHERE ur.usuario_id = n.usuario_id AND r.nombre = 'admin'))
       OR (n.tipo LIKE 'video%' AND EXISTS (SELECT 1 FROM usuario_roles ur JOIN roles r ON r.id = ur.rol_id WHERE ur.usuario_id = n.usuario_id AND r.nombre IN ('admin', 'videos')))
       OR (n.tipo IN ('curso_devuelto', 'temas_devueltos') AND EXISTS (SELECT 1 FROM usuario_roles ur JOIN roles r ON r.id = ur.rol_id WHERE ur.usuario_id = n.usuario_id AND r.nombre = 'admin')))` // la auditoría de un video le avisa a quien lo pidió; al devolver el curso ya no queda guardado quién envió sus temas
// Los videos en auditoría (de los borradores que siguen esperando), con su curso y quién se encarga de la segunda revisión.
const VIDEOS_EN_AUDITORIA = `
    SELECT a.trabajo_id AS id, a.propietario_id, a.proyecto_id, a.estado, a.nivel, a.enviado_en, a.aprobado1_en, v.codigo, v.titulo, r.formato, r.unidad, r.tema, p.curso, p.programa, up.nombre AS docente, ue.nombre AS enviado_por,
           coalesce((SELECT json_agg(json_build_object('id', u.id, 'nombre', u.nombre) ORDER BY x.asignado_en) FROM curso_auditores_calidad x JOIN usuarios u ON u.id = x.auditor_id WHERE x.propietario_id = a.propietario_id AND x.proyecto_id = a.proyecto_id), '[]'::json) AS auditores
      FROM videos_auditoria a JOIN videos_trabajos v ON v.id = a.trabajo_id AND v.revision_token = a.revision_token AND v.estado = 'en_revision'
      JOIN usuarios up ON up.id = a.propietario_id LEFT JOIN usuarios ue ON ue.id = a.enviado_por
      LEFT JOIN proyectos p ON p.propietario_id = a.propietario_id AND p.id = a.proyecto_id
      LEFT JOIN pipeline_recursos r ON r.propietario_id = a.propietario_id AND r.proyecto_id = a.proyecto_id AND r.id = v.recurso_id`
export const Q = Object.freeze({
  // ---- sesión y acceso
  usuarioParaLogin: `
    SELECT id, nombre, correo, clave_hash, activo, intentos_fallidos, bloqueado_hasta
      FROM usuarios WHERE lower(correo) = lower($1)`,
  usuarioParaSesion: `
    SELECT u.id, u.nombre, u.correo, u.activo, u.version_token,
           coalesce(array_agg(r.nombre ORDER BY r.id) FILTER (WHERE r.id IS NOT NULL), '{}') AS roles
      FROM usuarios u
      LEFT JOIN usuario_roles ur ON ur.usuario_id = u.id
      LEFT JOIN roles r ON r.id = ur.rol_id
     WHERE u.id = $1
     GROUP BY u.id`,
  permisosDelUsuario: `
    SELECT DISTINCT p.codigo
      FROM usuario_roles ur
      JOIN rol_permisos rp ON rp.rol_id = ur.rol_id
      JOIN permisos p ON p.id = rp.permiso_id
     WHERE ur.usuario_id = $1`,
  // Bloqueo solo de esa cuenta: a los 10 fallos seguidos, 5 minutos. Pasado el bloqueo la cuenta cuenta de cero (antes, un solo fallo más la volvía a bloquear).
  registrarFallo: `
    UPDATE usuarios SET
           intentos_fallidos = CASE WHEN bloqueado_hasta IS NOT NULL AND bloqueado_hasta <= now() THEN 1 ELSE intentos_fallidos + 1 END,
           bloqueado_hasta = CASE
             WHEN (CASE WHEN bloqueado_hasta IS NOT NULL AND bloqueado_hasta <= now() THEN 1 ELSE intentos_fallidos + 1 END) >= 10 THEN now() + interval '5 minutes'
             WHEN bloqueado_hasta IS NOT NULL AND bloqueado_hasta <= now() THEN NULL
             ELSE bloqueado_hasta END
     WHERE id = $1`,
  registrarAcceso: `
    UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL, ultimo_acceso = now() WHERE id = $1`,
  // Cerrar sesión (sql/069): solo la de ese equipo. Desactivar, cambiar la clave o los roles sí termina todas (version_token).
  sesionCerrada: `SELECT 1 FROM sesiones_cerradas WHERE sesion = $1`,
  sesionCerrar: `INSERT INTO sesiones_cerradas (sesion, vence) VALUES ($1, to_timestamp($2)) ON CONFLICT DO NOTHING`,
  sesionesCerradasLimpiar: `DELETE FROM sesiones_cerradas WHERE vence < now()`,

  // ---- administración de usuarios (permiso usuarios.gestionar)
  usuariosListar: `
    SELECT u.id, u.nombre, u.correo, u.activo, u.ultimo_acceso, u.creado,
           coalesce(array_agg(r.nombre ORDER BY r.id) FILTER (WHERE r.id IS NOT NULL), '{}') AS roles
      FROM usuarios u
      LEFT JOIN usuario_roles ur ON ur.usuario_id = u.id
      LEFT JOIN roles r ON r.id = ur.rol_id
     WHERE u.correo NOT ` + ELIMINADA + `
     GROUP BY u.id ORDER BY u.creado DESC LIMIT 500`,
  usuarioCrear: `
    WITH nuevo AS (
      INSERT INTO usuarios (nombre, correo, clave_hash) VALUES ($1, $2, $3)
      RETURNING id, nombre, correo, activo, creado
    ), asignados AS (
      INSERT INTO usuario_roles (usuario_id, rol_id)
      SELECT nuevo.id, r.id FROM nuevo CROSS JOIN roles r WHERE r.nombre = ANY($4::text[])
      RETURNING 1
    )
    SELECT * FROM nuevo`,
  rolesDelUsuarioBorrar: `DELETE FROM usuario_roles WHERE usuario_id = $1`,
  rolDelUsuarioAsignar: `
    INSERT INTO usuario_roles (usuario_id, rol_id) SELECT $1, id FROM roles WHERE nombre = ANY($2::text[])
    ON CONFLICT DO NOTHING`,
  usuarioCambiarActivo: `
    UPDATE usuarios SET activo = $2, version_token = version_token + 1 WHERE id = $1 RETURNING id`,
  usuarioCambiarClave: `
    UPDATE usuarios SET clave_hash = $2, intentos_fallidos = 0, bloqueado_hasta = NULL, version_token = version_token + 1
     WHERE id = $1 RETURNING id`,
  usuarioCambiarDatos: `UPDATE usuarios SET nombre = $2, correo = $3 WHERE id = $1 RETURNING id, nombre, correo`,
  // Un punto de retorno para que un paso opcional no tumbe la transacción
  puntoMarcar: 'SAVEPOINT version',
  puntoSoltar: 'RELEASE SAVEPOINT version',
  puntoVolver: 'ROLLBACK TO SAVEPOINT version',
  verTodos: `SELECT set_config('app.ver_todos', 'on', true)`,
  configLeer: `SELECT clave, valor FROM configuracion WHERE clave = ANY($1::text[])`,
  configGuardar: `INSERT INTO configuracion (clave, valor) VALUES ($1, $2) ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, actualizado = now()`,
  configBorrar: `DELETE FROM configuracion WHERE clave = $1`,
  usuarioVivo: `SELECT 1 FROM usuarios WHERE id = $1 AND correo NOT ` + ELIMINADA,
  usuarioEliminar: `
    UPDATE usuarios SET activo = false, clave_hash = '-', version_token = version_token + 1, correo = left(lower(correo), 150) || '.' || left(id::text, 8) || '.eliminado.invalid'
     WHERE id = $1 AND correo NOT ` + ELIMINADA + ` RETURNING id, nombre`,
  usuarioDejarDisenos: `DELETE FROM curso_disenadores WHERE disenador_id = $1 RETURNING propietario_id, proyecto_id`,
  usuarioDejarAuditorias: `DELETE FROM curso_auditores WHERE auditor_id = $1 RETURNING propietario_id, proyecto_id`,
  usuarioDejarCalidad: `DELETE FROM curso_auditores_calidad WHERE auditor_id = $1 RETURNING propietario_id, proyecto_id`,
  usuariosEliminados: `SELECT id FROM usuarios WHERE id = ANY($1::uuid[]) AND correo ` + ELIMINADA + ``,
  historialListar: `
    SELECT id, plantilla, estado, observacion, doc_url AS "docUrl", usuario_id AS "usuarioId", usuario_nombre AS usuario, rol, referencia,
           creado, editado_en AS "editadoEn", editado_por AS "editadoPor"
      FROM plantilla_historial ORDER BY creado DESC, id DESC LIMIT 2000`,
  // Un paso a la vez por plantilla: dos personas decidiendo a la vez se atienden una tras otra.
  historialBloquear: `SELECT pg_advisory_xact_lock(hashtext($1))`,
  historialUltimo: `
    SELECT id, plantilla, estado, observacion, doc_url AS "docUrl", usuario_id AS "usuarioId", usuario_nombre AS usuario, rol, referencia,
           creado, editado_en AS "editadoEn", editado_por AS "editadoPor"
      FROM plantilla_historial WHERE plantilla = $1 ORDER BY creado DESC, id DESC LIMIT 1`,
  historialObtener: `
    SELECT id, plantilla, estado, observacion, doc_url AS "docUrl", usuario_id AS "usuarioId", usuario_nombre AS usuario, rol, referencia,
           creado, editado_en AS "editadoEn", editado_por AS "editadoPor"
      FROM plantilla_historial WHERE id = $1`,
  historialCrear: `
    INSERT INTO plantilla_historial (plantilla, estado, observacion, doc_url, usuario_id, usuario_nombre, rol, referencia)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    RETURNING id, plantilla, estado, observacion, doc_url AS "docUrl", usuario_id AS "usuarioId", usuario_nombre AS usuario, rol, referencia,
              creado, editado_en AS "editadoEn", editado_por AS "editadoPor"`,
  historialEditar: `
    UPDATE plantilla_historial SET observacion = $2, doc_url = $3, editado_en = now(), editado_por = $4 WHERE id = $1
    RETURNING id, plantilla, estado, observacion, doc_url AS "docUrl", usuario_id AS "usuarioId", usuario_nombre AS usuario, rol, referencia,
              creado, editado_en AS "editadoEn", editado_por AS "editadoPor"`,
  // ---- trabajos de guiones (la llamada a n8n la hace el servidor). Todo va filtrado por propietario.
  guionTrabajoCrear: `
    INSERT INTO guiones_trabajos (propietario_id, proyecto_id, unidad, estado) VALUES ($1, $2, $3, 'en_curso')
    ON CONFLICT (propietario_id, proyecto_id, unidad) WHERE estado = 'en_curso' DO NOTHING
    RETURNING id, creado`,
  guionTrabajoEnCurso: `SELECT id, creado FROM guiones_trabajos WHERE propietario_id = $1 AND proyecto_id = $2 AND unidad = $3 AND estado = 'en_curso'`,
  guionTrabajoListo: `UPDATE guiones_trabajos SET estado = 'listo', respuesta = $2, terminado = now() WHERE id = $1 AND estado = 'en_curso'`,
  guionTrabajoFallo: `UPDATE guiones_trabajos SET estado = 'error', error = $2, terminado = now() WHERE id = $1 AND estado = 'en_curso'`,
  // Lo que un reinicio cortaría ahora (sin filtrar por persona: lo usan el script de despliegue y la administración).
  guionTrabajosEnCursoTodos: `
    SELECT id, proyecto_id AS proyecto, unidad, creado FROM guiones_trabajos WHERE estado = 'en_curso' ORDER BY creado`,
  guionTrabajosListar: `
    SELECT id, proyecto_id AS proyecto, unidad, estado, creado, terminado, error
      FROM guiones_trabajos WHERE propietario_id = $1 ORDER BY creado DESC LIMIT 200`,
  guionTrabajoRespuesta: `SELECT respuesta FROM guiones_trabajos WHERE id = $1 AND propietario_id = $2 AND estado = 'listo'`,
  guionTrabajoBorrar: `DELETE FROM guiones_trabajos WHERE id = $1 AND propietario_id = $2 AND estado <> 'en_curso' RETURNING id`,
  // Mantenimiento: lo que quedó «en curso» demasiado tiempo (el servidor se reinició o n8n no respondió) se da por fallido; lo terminado hace más de 7 días se borra.
  guionTrabajosCaducar: `
    UPDATE guiones_trabajos SET estado = 'error', error = $1, terminado = now()
     WHERE estado = 'en_curso' AND creado < now() - ($2::int * interval '1 minute')`,
  guionTrabajosLimpiar: `DELETE FROM guiones_trabajos WHERE estado <> 'en_curso' AND coalesce(terminado, creado) < now() - interval '7 days'`,
  // ---- trabajos de creación de unidades (la llamada a n8n la hace el servidor). Todo va filtrado por propietario.
  unidadTrabajoCrear: `
    INSERT INTO unidades_trabajos (propietario_id, syllabus_doc, syllabus_url, carpeta_url, curso, proyecto_id, bibliografia_id, estado)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 'en_curso')
    ON CONFLICT (propietario_id, syllabus_doc) WHERE estado = 'en_curso' DO NOTHING
    RETURNING id, creado`,
  unidadTrabajoEnCurso: `SELECT id, creado FROM unidades_trabajos WHERE propietario_id = $1 AND syllabus_doc = $2 AND estado = 'en_curso'`,
  unidadTrabajoListo: `UPDATE unidades_trabajos SET estado = 'listo', respuesta = $2, terminado = now() WHERE id = $1 AND estado = 'en_curso'`,
  unidadTrabajoFallo: `UPDATE unidades_trabajos SET estado = 'error', error = $2, terminado = now() WHERE id = $1 AND estado = 'en_curso'`,
  unidadTrabajosListar: `
    SELECT id, syllabus_doc AS "syllabusDoc", syllabus_url AS "syllabusUrl", carpeta_url AS "carpetaUrl", curso, proyecto_id AS proyecto,
           bibliografia_id AS "bibliografiaId", estado, creado, terminado, error
      FROM unidades_trabajos WHERE propietario_id = $1 ORDER BY creado DESC LIMIT 200`,
  unidadTrabajoRespuesta: `SELECT respuesta FROM unidades_trabajos WHERE id = $1 AND propietario_id = $2 AND estado = 'listo'`,
  unidadTrabajoBorrar: `DELETE FROM unidades_trabajos WHERE id = $1 AND propietario_id = $2 AND estado <> 'en_curso' RETURNING id`,
  unidadTrabajosCaducar: `
    UPDATE unidades_trabajos SET estado = 'error', error = $1, terminado = now()
     WHERE estado = 'en_curso' AND creado < now() - ($2::int * interval '1 minute')`,
  unidadTrabajosLimpiar: `DELETE FROM unidades_trabajos WHERE estado <> 'en_curso' AND coalesce(terminado, creado) < now() - interval '7 days'`,
  // ---- estado de diseño del curso (sin fila = con el docente)
  disenoObtener: `SELECT d.estado, coalesce((SELECT array_agg(x.disenador_id::text ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = d.propietario_id AND x.proyecto_id = d.proyecto_id), '{}'::text[]) AS disenador_ids, (SELECT string_agg(ux.nombre, ', ' ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = d.propietario_id AND x.proyecto_id = d.proyecto_id) AS disenador, d.enviado_en, d.asignado_en, d.actualizado_en
    FROM curso_diseno d WHERE d.propietario_id = $1 AND d.proyecto_id = $2`,
  disenoCrear: `INSERT INTO curso_diseno (propietario_id, proyecto_id, estado, enviado_por) VALUES ($1, $2, 'en_diseno', $3)
    ON CONFLICT DO NOTHING RETURNING estado, enviado_en`,
  disenoLista: `SELECT d.proyecto_id, d.estado, (SELECT string_agg(ux.nombre, ', ' ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = d.propietario_id AND x.proyecto_id = d.proyecto_id) AS disenador FROM curso_diseno d WHERE d.propietario_id = $1`,
  // ---- asignación a diseño (coordinación). Los que leen «proyectos» corren dentro de conUsuario con ver_todos (política de filas).
  disenoBandeja: `
    SELECT d.propietario_id, d.proyecto_id, d.estado, d.enviado_en, d.asignado_en,
           coalesce((SELECT array_agg(x.disenador_id::text ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = d.propietario_id AND x.proyecto_id = d.proyecto_id), '{}'::text[]) AS disenador_ids, coalesce((SELECT json_agg(json_build_object('id', ux.id, 'nombre', ux.nombre, 'correo', ux.correo, 'drive_compartido', x.drive_compartido, 'asignado_en', x.asignado_en) ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = d.propietario_id AND x.proyecto_id = d.proyecto_id), '[]'::json) AS disenadores, (SELECT string_agg(ux.nombre, ', ' ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = d.propietario_id AND x.proyecto_id = d.proyecto_id) AS disenador, (SELECT string_agg(ux.correo, ', ' ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = d.propietario_id AND x.proyecto_id = d.proyecto_id) AS disenador_correo,
           p.curso, p.programa, up.nombre AS docente, ` + correoDe('up') + ` AS docente_correo, p.datos->>'carpetaUrl' AS carpeta,
           ` + AVANCE_CURSO + `
      FROM curso_diseno d
      JOIN usuarios up ON up.id = d.propietario_id
      LEFT JOIN proyectos p ON p.propietario_id = d.propietario_id AND p.id = d.proyecto_id
     ORDER BY d.enviado_en`,
  disenoDisenadores: `
    SELECT u.id, u.nombre, u.correo,
           count(d.proyecto_id) FILTER (WHERE d.estado IN ('asignado', 'en_revision_docente'))::int AS carga,
           max(cd.asignado_en) AS ultima_asignacion
      FROM usuarios u
      JOIN usuario_roles ur ON ur.usuario_id = u.id JOIN roles r ON r.id = ur.rol_id AND r.nombre = 'disenador'
      LEFT JOIN curso_disenadores cd ON cd.disenador_id = u.id
      LEFT JOIN curso_diseno d ON d.propietario_id = cd.propietario_id AND d.proyecto_id = cd.proyecto_id
     WHERE u.activo
     GROUP BY u.id ORDER BY u.nombre`,
  disenoEsDisenador: `
    SELECT u.id, u.nombre, u.correo FROM usuarios u
      JOIN usuario_roles ur ON ur.usuario_id = u.id JOIN roles r ON r.id = ur.rol_id
     WHERE u.id = $1 AND u.activo AND r.nombre = 'disenador'`,
  disenoFilaBloquear: `
    SELECT d.estado FROM curso_diseno d WHERE d.propietario_id = $1 AND d.proyecto_id = $2 FOR UPDATE OF d`,
  disenoActuales: `
    SELECT x.disenador_id AS id, ux.nombre, ux.correo, x.drive_compartido FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id
     WHERE x.propietario_id = $1 AND x.proyecto_id = $2 ORDER BY x.asignado_en, ux.nombre`,
  disenoQuitar: `DELETE FROM curso_disenadores WHERE propietario_id = $1 AND proyecto_id = $2 AND disenador_id = ANY($3::uuid[])`,
  disenoAgregar: `
    INSERT INTO curso_disenadores (propietario_id, proyecto_id, disenador_id) SELECT $1::uuid, $2::text, unnest($3::uuid[]) ON CONFLICT DO NOTHING`,
  // $3 = true si cambió el conjunto de diseñadores (entonces se renueva asignado_en); $4 = true si el curso queda con al menos un diseñador.
  // Sin diseñadores, un curso «asignado» vuelve a «en_diseno» (pendiente de asignar).
  disenoAsignar: `
    UPDATE curso_diseno SET estado = CASE WHEN $4::boolean AND estado = 'en_diseno' THEN 'asignado' WHEN NOT $4::boolean AND estado = 'asignado' THEN 'en_diseno' ELSE estado END,
           asignado_en = CASE WHEN NOT $4::boolean THEN NULL WHEN $3::boolean THEN now() ELSE asignado_en END, actualizado_en = now()
     WHERE propietario_id = $1 AND proyecto_id = $2 RETURNING estado, asignado_en`,
  disenoDriveGuardar: `UPDATE curso_disenadores SET drive_compartido = $4 WHERE propietario_id = $1 AND proyecto_id = $2 AND disenador_id = $3`,
  disenoCursoNombre: `SELECT curso FROM proyectos WHERE propietario_id = $1 AND id = $2`,
  disenoPendientes: `
    SELECT d.propietario_id, d.proyecto_id FROM curso_diseno d
     WHERE d.estado = 'en_diseno' AND NOT EXISTS (SELECT 1 FROM curso_disenadores x WHERE x.propietario_id = d.propietario_id AND x.proyecto_id = d.proyecto_id)
     ORDER BY d.enviado_en`,
  disenoMios: `
    SELECT d.propietario_id, d.proyecto_id, d.estado, cd.asignado_en, p.curso, p.programa, up.nombre AS docente, p.datos->>'carpetaUrl' AS carpeta,
           (SELECT count(*)::int FROM correcciones c WHERE c.propietario_id = d.propietario_id AND c.proyecto_id = d.proyecto_id AND c.estado = 'corregida') AS correcciones_listas,
           ` + AVANCE_CURSO + `
      FROM curso_disenadores cd
      JOIN curso_diseno d ON d.propietario_id = cd.propietario_id AND d.proyecto_id = cd.proyecto_id
      JOIN usuarios up ON up.id = d.propietario_id
      LEFT JOIN proyectos p ON p.propietario_id = d.propietario_id AND p.id = d.proyecto_id
     WHERE cd.disenador_id = $1 ORDER BY cd.asignado_en DESC NULLS LAST`,
  // ---- correcciones docente <-> diseñador (sin RLS: el módulo correcciones.js decide quién puede qué)
  corrRecursoBuscar: `SELECT id, codigo FROM pipeline_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND (id = $3 OR codigo = $3) ORDER BY (id = $3) DESC LIMIT 1`,
  corrPendienteDeRecurso: `SELECT id FROM correcciones WHERE propietario_id = $1 AND proyecto_id = $2 AND (recurso_id = $3 OR codigo = $3) AND estado <> 'cerrada' LIMIT 1`,
  corrCrear: `INSERT INTO correcciones (propietario_id, proyecto_id, recurso_id, codigo, creado_por) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
  corrMensajeCrear: `INSERT INTO correccion_mensajes (correccion_id, autor_id, rol, texto) VALUES ($1, $2, $3, $4) RETURNING id`,
  corrLista: `
    SELECT c.id, c.propietario_id, c.proyecto_id, c.recurso_id, c.codigo, c.estado, c.creado_en, c.corregido_en, c.cerrado_en,
           (SELECT titulo FROM pipeline_recursos r WHERE r.propietario_id = c.propietario_id AND r.proyecto_id = c.proyecto_id AND r.id = c.recurso_id) AS titulo,
           (SELECT unidad FROM pipeline_recursos r WHERE r.propietario_id = c.propietario_id AND r.proyecto_id = c.proyecto_id AND r.id = c.recurso_id) AS unidad,
           COALESCE((SELECT json_agg(json_build_object('id', m.id, 'rol', m.rol, 'autor', u.nombre, 'autor_id', m.autor_id, 'texto', m.texto, 'creado_en', m.creado_en) ORDER BY m.creado_en, m.id)
                       FROM correccion_mensajes m LEFT JOIN usuarios u ON u.id = m.autor_id WHERE m.correccion_id = c.id), '[]'::json) AS mensajes
      FROM correcciones c WHERE c.propietario_id = $1 AND ($2::text IS NULL OR c.proyecto_id = $2) AND ($3::boolean OR c.estado <> 'cerrada')
     ORDER BY c.creado_en, c.id`,
  corrObtener: `
    SELECT c.id, c.propietario_id, c.proyecto_id, c.recurso_id, c.codigo, c.estado, d.estado AS curso_estado, coalesce((SELECT array_agg(x.disenador_id::text ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = d.propietario_id AND x.proyecto_id = d.proyecto_id), '{}'::text[]) AS disenador_ids
      FROM correcciones c LEFT JOIN curso_diseno d ON d.propietario_id = c.propietario_id AND d.proyecto_id = c.proyecto_id WHERE c.id = $1`,
  corrEstado: `UPDATE correcciones SET estado = $3::text,
      corregido_en = CASE WHEN $3::text = 'corregida' THEN now() WHEN $3::text = 'abierta' THEN NULL ELSE corregido_en END,
      cerrado_en = CASE WHEN $3::text = 'cerrada' THEN now() ELSE NULL END
     WHERE id = $1 AND estado = ANY($2::text[]) RETURNING id`,
  corrAbiertas: `SELECT count(*)::int AS n FROM correcciones WHERE propietario_id = $1 AND proyecto_id = $2 AND estado = 'abierta'`,
  corrCursoEstado: `UPDATE curso_diseno SET estado = $3, actualizado_en = now() WHERE propietario_id = $1 AND proyecto_id = $2 AND estado = ANY($4::text[]) RETURNING estado`,
  corrPorRecurso: `SELECT id, recurso_id, codigo, estado FROM correcciones WHERE propietario_id = $1 AND proyecto_id = $2 AND estado <> 'cerrada'`,
  corrAbiertasDeCodigos: `SELECT id FROM correcciones WHERE propietario_id = $1 AND proyecto_id = $2 AND estado = 'abierta' AND codigo = ANY($3::text[]) LIMIT 1`,
  // ---- auditoría de unidades (sql/062 y 065; sin RLS: auditoria-unidades.js decide quién puede qué)
  audActuales: `SELECT x.auditor_id AS id, u.nombre, u.correo FROM curso_auditores x JOIN usuarios u ON u.id = x.auditor_id WHERE x.propietario_id = $1 AND x.proyecto_id = $2 ORDER BY x.asignado_en, u.nombre`,
  audAuditores: `
    SELECT u.id, u.nombre, u.correo, (SELECT count(*)::int FROM curso_auditores x WHERE x.auditor_id = u.id) AS carga
      FROM usuarios u JOIN usuario_roles ur ON ur.usuario_id = u.id JOIN roles r ON r.id = ur.rol_id AND r.nombre = 'auditor_unidades'
     WHERE u.activo ORDER BY u.nombre`,
  // Quienes tienen los dos roles de auditor y en un curso solo cuentan como pedagógicos (auditoria-dobles.js). Curso y persona son opcionales.
  audSoloPedagogicos: `
    SELECT x.propietario_id, x.proyecto_id, x.auditor_id AS usuario_id FROM curso_auditores x
     WHERE ($1::uuid IS NULL OR x.propietario_id = $1::uuid) AND ($2::text IS NULL OR x.proyecto_id = $2::text) AND ($3::uuid IS NULL OR x.auditor_id = $3::uuid)
       AND EXISTS (SELECT 1 FROM usuario_roles ur JOIN roles r ON r.id = ur.rol_id WHERE ur.usuario_id = x.auditor_id AND r.nombre = 'auditor_general')
       AND NOT EXISTS (SELECT 1 FROM curso_auditores_calidad c WHERE c.propietario_id = x.propietario_id AND c.proyecto_id = x.proyecto_id AND c.auditor_id = x.auditor_id)
       AND EXISTS (SELECT 1 FROM usuarios g JOIN usuario_roles gr ON gr.usuario_id = g.id JOIN roles gl ON gl.id = gr.rol_id AND gl.nombre = 'auditor_general'
                    WHERE g.activo AND NOT EXISTS (SELECT 1 FROM curso_auditores y WHERE y.propietario_id = x.propietario_id AND y.proyecto_id = x.proyecto_id AND y.auditor_id = g.id))`,
  audGenerales: `SELECT u.id, u.nombre FROM usuarios u JOIN usuario_roles ur ON ur.usuario_id = u.id JOIN roles r ON r.id = ur.rol_id AND r.nombre = 'auditor_general' WHERE u.activo ORDER BY u.nombre`,
  // Quién se encarga de cada curso en la segunda revisión (sql/071). Todos los cursos ($1 y $2 en null) o uno.
  audCalidadAsignados: `
    SELECT x.propietario_id, x.proyecto_id, u.id, u.nombre, u.correo, x.asignado_en AS desde FROM curso_auditores_calidad x JOIN usuarios u ON u.id = x.auditor_id
     WHERE ($1::uuid IS NULL OR x.propietario_id = $1::uuid) AND ($2::text IS NULL OR x.proyecto_id = $2::text) ORDER BY x.asignado_en, u.nombre`,
  audCalidadGente: `
    SELECT u.id, u.nombre, u.correo, (SELECT count(*)::int FROM curso_auditores_calidad x WHERE x.auditor_id = u.id) AS carga
      FROM usuarios u JOIN usuario_roles ur ON ur.usuario_id = u.id JOIN roles r ON r.id = ur.rol_id AND r.nombre = 'auditor_general'
     WHERE u.activo ORDER BY u.nombre`,
  audCalidadQuitar: `DELETE FROM curso_auditores_calidad WHERE propietario_id = $1 AND proyecto_id = $2 AND auditor_id = ANY($3::uuid[]) RETURNING auditor_id`,
  audCalidadAgregar: `INSERT INTO curso_auditores_calidad (propietario_id, proyecto_id, auditor_id) SELECT $1::uuid, $2::text, unnest($3::uuid[]) ON CONFLICT DO NOTHING RETURNING auditor_id`,
  audQuitar: `DELETE FROM curso_auditores WHERE propietario_id = $1 AND proyecto_id = $2 AND NOT (auditor_id = ANY($3::uuid[]))`,
  audAgregar: `INSERT INTO curso_auditores (propietario_id, proyecto_id, auditor_id) SELECT $1::uuid, $2::text, unnest($3::uuid[]) ON CONFLICT DO NOTHING`,
  audAsignacion: `
    SELECT d.propietario_id, d.proyecto_id, d.enviado_en, p.curso, p.programa, up.nombre AS docente, ` + correoDe('up') + ` AS docente_correo,
           coalesce((SELECT json_agg(json_build_object('id', u.id, 'nombre', u.nombre, 'correo', u.correo) ORDER BY x.asignado_en, u.nombre) FROM curso_auditores x JOIN usuarios u ON u.id = x.auditor_id
                      WHERE x.propietario_id = d.propietario_id AND x.proyecto_id = d.proyecto_id), '[]'::json) AS auditores,
           ` + CUENTAS_AUDITORIA + `
      FROM curso_diseno d JOIN usuarios up ON up.id = d.propietario_id
      LEFT JOIN proyectos p ON p.propietario_id = d.propietario_id AND p.id = d.proyecto_id
      ` + JUNTA_AUDITORIA + `
     ORDER BY p.curso NULLS LAST, d.proyecto_id`,
  // Un curso asignado aparece desde que el diseñador le envía el primer tema: antes no hay nada que revisar.
  audMias: `
    SELECT d.propietario_id, d.proyecto_id, p.curso, p.programa, up.nombre AS docente, ` + DE_FORMACION + `,
           (SELECT string_agg(ux.nombre, ', ' ORDER BY y.asignado_en, ux.nombre) FROM curso_disenadores y JOIN usuarios ux ON ux.id = y.disenador_id WHERE y.propietario_id = d.propietario_id AND y.proyecto_id = d.proyecto_id) AS disenador,
           ` + CUENTAS_AUDITORIA + `
      FROM curso_auditores x JOIN curso_diseno d ON d.propietario_id = x.propietario_id AND d.proyecto_id = x.proyecto_id
      JOIN usuarios up ON up.id = d.propietario_id
      LEFT JOIN proyectos p ON p.propietario_id = d.propietario_id AND p.id = d.proyecto_id
      ` + JUNTA_AUDITORIA + `
     WHERE x.auditor_id = $1 AND EXISTS (SELECT 1 FROM auditoria_temas te WHERE te.propietario_id = d.propietario_id AND te.proyecto_id = d.proyecto_id) ORDER BY av.con_auditor DESC, p.curso NULLS LAST, d.proyecto_id`,
  // El auditor de calidad ve todos los cursos que ya tienen algún tema en la segunda revisión, para repartírselos; abrirlos exige tenerlos asignados (vetoAuditor).
  audGeneralMias: `
    SELECT d.propietario_id, d.proyecto_id, p.curso, p.programa, up.nombre AS docente, ` + DE_FORMACION + `,
           (SELECT string_agg(ux.nombre, ', ' ORDER BY y.asignado_en, ux.nombre) FROM curso_disenadores y JOIN usuarios ux ON ux.id = y.disenador_id WHERE y.propietario_id = d.propietario_id AND y.proyecto_id = d.proyecto_id) AS disenador,
           ` + CUENTAS_AUDITORIA + `
      FROM curso_diseno d JOIN usuarios up ON up.id = d.propietario_id
      LEFT JOIN proyectos p ON p.propietario_id = d.propietario_id AND p.id = d.proyecto_id
      ` + JUNTA_AUDITORIA + `
     WHERE av.con_general + av.aprobados + av.cambiados > 0 ORDER BY av.con_general DESC, p.curso NULLS LAST, d.proyecto_id`,
  audFormacion: `SELECT ` + DE_FORMACION + ` FROM proyectos p WHERE p.propietario_id = $1 AND p.id = $2`,
  audTemas: `
    SELECT a.unidad, a.tema, a.estado, a.enviada_en, u1.nombre AS enviada_por, a.general_en, u2.nombre AS general_por, a.aprobada_en, u3.nombre AS aprobada_por
      FROM auditoria_temas a LEFT JOIN usuarios u1 ON u1.id = a.enviada_por LEFT JOIN usuarios u2 ON u2.id = a.general_por LEFT JOIN usuarios u3 ON u3.id = a.aprobada_por
     WHERE a.propietario_id = $1 AND a.proyecto_id = $2`,
  audRecursos: `SELECT recurso_id, estado, huella, to_jsonb(auditoria_recursos) ->> 'pedida_en' AS pedida_en FROM auditoria_recursos WHERE propietario_id = $1 AND proyecto_id = $2`,
  audMensajes: `SELECT m.recurso_id, m.id, m.rol, m.tipo, m.texto, m.creado_en, m.autor_id, m.nivel, m.editado_en, to_jsonb(m) ->> 'parte' AS parte, u.nombre AS autor FROM auditoria_mensajes m LEFT JOIN usuarios u ON u.id = m.autor_id WHERE m.propietario_id = $1 AND m.proyecto_id = $2 ORDER BY m.creado_en, m.id`,
  // La huella de cada recurso, solo de los temas enviados.
  audHuellas: `
    SELECT r.id, ` + HUELLA_AUDITADA + ` AS huella
      FROM pipeline_recursos r JOIN auditoria_temas a ON a.propietario_id = r.propietario_id AND a.proyecto_id = r.proyecto_id AND a.unidad = r.unidad AND a.tema = ` + TEMA_DE + `
     WHERE r.propietario_id = $1 AND r.proyecto_id = $2`,
  // Partes aprobadas (sql/072), de todo el curso o de un recurso ($3). vigente: no ha cambiado desde que se aprobó.
  audPartes: `
    SELECT a.recurso_id, a.parte, a.huella = (` + HUELLAS_PARTES + ` ->> a.parte) AS vigente
      FROM auditoria_partes a JOIN pipeline_recursos r ON r.propietario_id = a.propietario_id AND r.proyecto_id = a.proyecto_id AND r.id = a.recurso_id
     WHERE a.propietario_id = $1 AND a.proyecto_id = $2 AND ($3::text IS NULL OR a.recurso_id = $3::text)`,
  // Solo si el recurso sigue como lo vio el auditor ($5: su huella); si cambió, no devuelve filas.
  audPartesAprobar: `
    INSERT INTO auditoria_partes (propietario_id, proyecto_id, recurso_id, parte, huella)
    SELECT r.propietario_id, r.proyecto_id, r.id, x.parte, ` + HUELLAS_PARTES + ` ->> x.parte FROM pipeline_recursos r, unnest($4::text[]) AS x(parte)
     WHERE r.propietario_id = $1 AND r.proyecto_id = $2 AND r.id = $3 AND ` + HUELLA_AUDITADA + ` = $5
    ON CONFLICT (propietario_id, proyecto_id, recurso_id, parte) DO UPDATE SET huella = EXCLUDED.huella, aprobada_en = now() RETURNING parte`,
  audPartesQuitar: `DELETE FROM auditoria_partes WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3 AND ($4::text IS NULL OR parte = $4::text)`,
  audPartesLimpiar: `
    DELETE FROM auditoria_partes a USING pipeline_recursos r
     WHERE a.propietario_id = $1 AND a.proyecto_id = $2 AND r.propietario_id = a.propietario_id AND r.proyecto_id = a.proyecto_id AND r.id = a.recurso_id AND r.unidad = $3 AND ` + TEMA_DE + ` = ANY($4::int[])`,
  // Correcciones sobre capturas (sql/074). $1-$4: dueño, curso, recurso y nivel.
  capActiva: `SELECT to_regclass('auditoria_capturas') IS NOT NULL AS hay`,
  capLeer: `SELECT version, capturas FROM auditoria_capturas WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3 AND nivel = $4`,
  // Cuántas correcciones marcadas no ha enviado el auditor, por recurso. $1-$3: dueño, curso y nivel.
  capSinEnviar: `SELECT a.recurso_id AS id, count(*)::int AS n FROM auditoria_capturas a, jsonb_array_elements(a.capturas) c, jsonb_array_elements(c -> 'comentarios') x
     WHERE a.propietario_id = $1 AND a.proyecto_id = $2 AND a.nivel = $3 AND x ->> 'estado' IN ('nuevo', 'reabierto') GROUP BY 1`,
  capCrear: `INSERT INTO auditoria_capturas (propietario_id, proyecto_id, recurso_id, nivel) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
  capBloquear: `SELECT version, capturas FROM auditoria_capturas WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3 AND nivel = $4 FOR UPDATE`,
  capGuardar: `UPDATE auditoria_capturas SET capturas = $5::jsonb, version = version + 1, cambiado_por = $6, cambiado_en = now() WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3 AND nivel = $4 RETURNING version`,
  capImagenCrear: `
    INSERT INTO auditoria_capturas_img (propietario_id, proyecto_id, recurso_id, nivel, imagen, subida_por) SELECT $1::uuid, $2::text, $3::text, $4::int, $5::bytea, $6::uuid
     WHERE (SELECT count(*) FROM auditoria_capturas_img WHERE propietario_id = $1::uuid AND proyecto_id = $2::text AND recurso_id = $3::text AND nivel = $4::int) < $7::int RETURNING id`,
  capImagenLeer: `SELECT imagen FROM auditoria_capturas_img WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3 AND nivel = $4 AND id = $5`,
  capImagenesHay: `SELECT count(*)::int AS n FROM auditoria_capturas_img WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3 AND nivel = $4 AND id = ANY($5::uuid[])`,
  capImagenesSobran: `DELETE FROM auditoria_capturas_img WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3 AND nivel = $4 AND NOT (id = ANY($5::uuid[])) AND subida_en < now() - interval '1 day'`,
  // Los recursos cuya última edición la hizo un auditor (sql/067).
  audEdiciones: `SELECT id FROM pipeline_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND auditor_editado_en >= greatest(contenido_editado_en, actividad_editado_en, bibliografia_editado_en, imagen_editada_en, actividad_cambiada_en)`,
  audHuella: `SELECT ` + HUELLA_AUDITADA + ` AS huella, ` + CAMBIOS_SIN_APROBAR + ` AS cambios FROM pipeline_recursos r WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  // Temas ($4: la lista). Cada cambio exige el estado de partida: si otra persona ya lo hizo, no devuelve filas.
  audTemasEnviar: `INSERT INTO auditoria_temas (propietario_id, proyecto_id, unidad, tema, enviada_por) SELECT $1::uuid, $2::text, $3::int, unnest($4::int[]), $5::uuid ON CONFLICT DO NOTHING RETURNING tema`,
  audTemasReenviar: `
    UPDATE auditoria_temas SET estado = 'con_general', enviada_por = $5, enviada_en = now(), general_por = $5, general_en = now(), aprobada_por = NULL, aprobada_en = NULL
     WHERE propietario_id = $1 AND proyecto_id = $2 AND unidad = $3 AND tema = ANY($4::int[]) AND estado = 'aprobado' RETURNING tema`,
  audTemasAlGeneral: `
    UPDATE auditoria_temas SET estado = 'con_general', general_por = $5, general_en = now()
     WHERE propietario_id = $1 AND proyecto_id = $2 AND unidad = $3 AND tema = ANY($4::int[]) AND estado = 'con_auditor' RETURNING tema`,
  // Devolver el curso a diseño: los temas que tiene el auditor pedagógico dejan de estar enviados (sin fila, el tema no se ha enviado). Lo que se les estaba pidiendo corregir ($3 y $4: unidad y tema de cada uno, en el mismo orden) queda por revisar; lo que se pidió sigue en la conversación.
  audTemasDevolver: `DELETE FROM auditoria_temas WHERE propietario_id = $1 AND proyecto_id = $2 AND estado = 'con_auditor' RETURNING unidad, tema`,
  audRecursosDevolver: `
    DELETE FROM auditoria_recursos a USING pipeline_recursos r JOIN unnest($3::int[], $4::int[]) AS v(unidad, tema) ON r.unidad = v.unidad AND ` + TEMA_DE + ` = v.tema
     WHERE a.propietario_id = $1 AND a.proyecto_id = $2 AND a.estado = 'correccion' AND r.propietario_id = a.propietario_id AND r.proyecto_id = a.proyecto_id AND r.id = a.recurso_id`,
  // La segunda revisión empieza de cero: se quita lo que marcó la primera.
  audTemasLimpiar: `
    DELETE FROM auditoria_recursos a USING pipeline_recursos r
     WHERE a.propietario_id = $1 AND a.proyecto_id = $2 AND r.propietario_id = a.propietario_id AND r.proyecto_id = a.proyecto_id AND r.id = a.recurso_id AND r.unidad = $3 AND ` + TEMA_DE + ` = ANY($4::int[])`,
  audTemaBloquear: `SELECT estado FROM auditoria_temas WHERE propietario_id = $1 AND proyecto_id = $2 AND unidad = $3 AND tema = $4 FOR UPDATE`,
  audTemaDeRecurso: `
    SELECT r.unidad, t.tema, t.estado FROM pipeline_recursos r JOIN auditoria_temas t ON t.propietario_id = r.propietario_id AND t.proyecto_id = r.proyecto_id AND t.unidad = r.unidad AND t.tema = ` + TEMA_DE + `
     WHERE r.propietario_id = $1 AND r.proyecto_id = $2 AND r.id = $3`,
  audTemaReabrir: `UPDATE auditoria_temas SET estado = 'con_general', aprobada_por = NULL, aprobada_en = NULL WHERE propietario_id = $1 AND proyecto_id = $2 AND unidad = $3 AND tema = $4 AND estado = 'aprobado'`,
  audUnidadAprobar: `UPDATE auditoria_temas SET estado = 'aprobado', aprobada_por = $4, aprobada_en = now() WHERE propietario_id = $1 AND proyecto_id = $2 AND unidad = $3 AND estado = 'con_general' RETURNING tema`,
  audConGeneral: `SELECT 1 FROM auditoria_temas WHERE propietario_id = $1 AND proyecto_id = $2 AND estado <> 'con_auditor' LIMIT 1`,
  audCursoLeer: `SELECT c.aprobado_en, u.nombre AS aprobado_por FROM auditoria_cursos c LEFT JOIN usuarios u ON u.id = c.aprobado_por WHERE c.propietario_id = $1 AND c.proyecto_id = $2`,
  audCursoAprobar: `INSERT INTO auditoria_cursos (propietario_id, proyecto_id, aprobado_por) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING aprobado_en`,
  audCursoReabrir: `DELETE FROM auditoria_cursos WHERE propietario_id = $1 AND proyecto_id = $2`,
  audRecursoGuardar: `
    INSERT INTO auditoria_recursos (propietario_id, proyecto_id, recurso_id, estado, huella) VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (propietario_id, proyecto_id, recurso_id) DO UPDATE SET estado = EXCLUDED.estado, huella = EXCLUDED.huella, actualizado_en = now()`,
  // Pedir una corrección (sql/066): la primera abre la vuelta (pedida_en); las siguientes se suman a ella.
  audRecursoPedir: `
    INSERT INTO auditoria_recursos (propietario_id, proyecto_id, recurso_id, estado, pedida_en) VALUES ($1, $2, $3, 'correccion', now())
    ON CONFLICT (propietario_id, proyecto_id, recurso_id) DO UPDATE SET estado = 'correccion', huella = NULL, actualizado_en = now(),
      pedida_en = CASE WHEN auditoria_recursos.estado = 'correccion' THEN auditoria_recursos.pedida_en ELSE now() END`,
  audCorreccionCrear: `INSERT INTO auditoria_mensajes (propietario_id, proyecto_id, recurso_id, autor_id, rol, tipo, texto, parte, nivel) VALUES ($1, $2, $3, $4, 'auditor', 'correccion', $5, $6, $7)`,
  audRecursoCorregido: `UPDATE auditoria_recursos SET estado = 'corregido', actualizado_en = now() WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3 AND estado = 'correccion' RETURNING recurso_id`,
  audMensajeCrear: `INSERT INTO auditoria_mensajes (propietario_id, proyecto_id, recurso_id, autor_id, rol, tipo, texto, nivel) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  // Editar y eliminar (sql/064): siempre con el autor en la condición, así nadie toca lo ajeno.
  audMensajeMio: `SELECT id, tipo, texto, creado_en, nivel, to_jsonb(auditoria_mensajes) ->> 'parte' AS parte FROM auditoria_mensajes WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3 AND id = $4 AND autor_id = $5`,
  audMensajeEditar: `UPDATE auditoria_mensajes SET texto = $3, editado_en = now() WHERE id = $1 AND autor_id = $2 RETURNING id`,
  audMensajeBorrar: `DELETE FROM auditoria_mensajes WHERE id = $1 AND autor_id = $2 RETURNING id`,
  audRecursoBloquear: `SELECT estado, to_jsonb(auditoria_recursos) ->> 'pedida_en' AS pedida_en FROM auditoria_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3 FOR UPDATE`,
  audPasos: `SELECT id, tipo, creado_en, to_jsonb(auditoria_mensajes) ->> 'parte' AS parte FROM auditoria_mensajes WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3 AND nivel = $4 AND tipo <> 'comentario' ORDER BY creado_en, id`,
  audRecursoQuitar: `DELETE FROM auditoria_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3`,
  audChatMio: `SELECT id, texto, enlace, creado_en, nivel FROM auditoria_chat WHERE propietario_id = $1 AND proyecto_id = $2 AND unidad = $3 AND id = $4 AND autor_id = $5`,
  audChatEditar: `UPDATE auditoria_chat SET texto = $3, enlace = $4, editado_en = now() WHERE id = $1 AND autor_id = $2 RETURNING id`,
  audChatBorrar: `DELETE FROM auditoria_chat WHERE id = $1 AND autor_id = $2 RETURNING id`,
  // Del lado del diseñador: los asignados al curso y, si es de administración, quien envió algo de la unidad, o de todo el curso con $3 nulo. A quien le quitan el curso no le llega nada más, aunque haya enviado temas.
  audDisenadores: `SELECT disenador_id AS id FROM curso_disenadores WHERE propietario_id = $1 AND proyecto_id = $2 UNION SELECT enviada_por FROM auditoria_temas WHERE propietario_id = $1 AND proyecto_id = $2 AND ($3::int IS NULL OR unidad = $3::int) AND EXISTS (SELECT 1 FROM usuario_roles ur JOIN roles r ON r.id = ur.rol_id WHERE ur.usuario_id = enviada_por AND r.nombre = 'admin')`,
  audUnidadEnviada: `SELECT 1 FROM auditoria_temas WHERE propietario_id = $1 AND proyecto_id = $2 AND unidad = $3 AND ($4::int = 1 OR estado <> 'con_auditor') LIMIT 1`,
  audChatLeer: `SELECT m.id, m.rol, m.texto, m.enlace, m.creado_en, m.autor_id, m.nivel, m.temas, m.editado_en, u.nombre AS autor FROM auditoria_chat m LEFT JOIN usuarios u ON u.id = m.autor_id WHERE m.propietario_id = $1 AND m.proyecto_id = $2 AND m.unidad = $3 AND m.nivel = $4 ORDER BY m.creado_en, m.id`,
  audChatCrear: `INSERT INTO auditoria_chat (propietario_id, proyecto_id, unidad, autor_id, rol, texto, enlace, nivel, temas) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::int[]) RETURNING id, rol, texto, enlace, creado_en, autor_id, nivel, temas`,
  audChatCuentas: `SELECT unidad, nivel, count(*)::int AS n FROM auditoria_chat WHERE propietario_id = $1 AND proyecto_id = $2 GROUP BY 1, 2`,
  // ---- notificaciones (sql/063; nivel y temas, sql/065)
  notifCrear: `
    INSERT INTO notificaciones (usuario_id, para, tipo, propietario_id, proyecto_id, unidad, recurso_id, autor_id, texto, nivel, codigo, temas)
    SELECT unnest($1::uuid[]), $2, $3, $4::uuid, $5, $6::int, $7, $8::uuid, $9, $10::smallint, $11, $12::int[]`,
  notifJuntar: `
    UPDATE notificaciones SET texto = $9, veces = veces + 1, creada_en = now()
     WHERE usuario_id = ANY($1::uuid[]) AND para = $2 AND tipo = $3 AND propietario_id = $4 AND proyecto_id = $5 AND unidad IS NOT DISTINCT FROM $6::int AND recurso_id IS NOT DISTINCT FROM $7 AND autor_id = $8 AND nivel = $10 AND leida_en IS NULL
    RETURNING usuario_id`,
  // Un mensaje editado o eliminado también cambia en las notificaciones que lo citan: $5 autor, $6 desde cuándo, $7 el texto que citan.
  notifQuitar: `
    DELETE FROM notificaciones WHERE propietario_id = $1 AND proyecto_id = $2 AND unidad = $3 AND recurso_id IS NOT DISTINCT FROM $4 AND autor_id = $5 AND creada_en >= $6::timestamptz
       AND tipo = $8 AND veces = 1 AND (texto = $7 OR tipo = 'corregido')`,
  notifCambiar: `
    UPDATE notificaciones SET texto = $9, veces = greatest(1, veces - $10::int) WHERE propietario_id = $1 AND proyecto_id = $2 AND unidad = $3 AND recurso_id IS NOT DISTINCT FROM $4 AND autor_id = $5 AND creada_en >= $6::timestamptz
       AND tipo IN ($8, 'unidad_enviada', 'unidad_reenviada', 'temas_enviados', 'temas_reenviados') AND texto = $7`,
  // Las que recibió como diseñador se ven mientras lo siga siendo (la misma regla de audDisenadores): si le quitan el curso se ocultan y, si se lo devuelven, reaparecen.
  // $2: los cursos («dueño/curso») donde la persona no cuenta como auditor de calidad; lo que ya le había llegado de esa revisión deja de verse.
  notifListar: `
    SELECT n.id, n.para, n.tipo, n.propietario_id, n.proyecto_id, n.unidad, n.recurso_id, n.codigo, n.texto, n.veces, n.creada_en, n.leida_en IS NOT NULL AS leida, coalesce((to_jsonb(n) ->> 'nivel')::int, 1) AS nivel, to_jsonb(n) -> 'temas' AS temas, u.nombre AS autor, p.curso, p.datos->>'agrupacion' AS agrupacion
      FROM notificaciones n LEFT JOIN usuarios u ON u.id = n.autor_id LEFT JOIN proyectos p ON p.propietario_id = n.propietario_id AND p.id = n.proyecto_id
     WHERE n.usuario_id = $1 AND NOT (n.para = 'auditor' AND coalesce((to_jsonb(n) ->> 'nivel')::int, 1) = 2 AND n.propietario_id::text || '/' || n.proyecto_id = ANY($2::text[])) AND ` + NOTA_VIGENTE + ` ORDER BY n.creada_en DESC, n.id LIMIT 40`,
  notifSinLeer: `SELECT count(*)::int AS n FROM notificaciones n WHERE usuario_id = $1 AND leida_en IS NULL AND NOT (para = 'auditor' AND coalesce((to_jsonb(n) ->> 'nivel')::int, 1) = 2 AND propietario_id::text || '/' || proyecto_id = ANY($2::text[])) AND ` + NOTA_VIGENTE,
  notifLeer: `UPDATE notificaciones SET leida_en = now() WHERE usuario_id = $1 AND leida_en IS NULL AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))`,
  // Cursos silenciados (sql/073). papel: 'disenador' | 'pedagogico' | 'calidad'. Solo se silencia un curso que a esa persona le avisa.
  notifSilencios: `SELECT propietario_id, proyecto_id, papel FROM notificaciones_silencio WHERE usuario_id = $1`,
  notifCallados: `SELECT usuario_id FROM notificaciones_silencio WHERE usuario_id = ANY($1::uuid[]) AND propietario_id = $2 AND proyecto_id = $3 AND papel = $4`,
  notifSilenciar: `
    INSERT INTO notificaciones_silencio (usuario_id, propietario_id, proyecto_id, papel)
    SELECT $1::uuid, d.propietario_id, d.proyecto_id, $4::text FROM curso_diseno d WHERE d.propietario_id = $2 AND d.proyecto_id = $3 AND CASE $4::text
      WHEN 'disenador' THEN EXISTS (SELECT 1 FROM curso_disenadores x WHERE x.propietario_id = $2 AND x.proyecto_id = $3 AND x.disenador_id = $1)
      WHEN 'pedagogico' THEN EXISTS (SELECT 1 FROM curso_auditores x WHERE x.propietario_id = $2 AND x.proyecto_id = $3 AND x.auditor_id = $1)
      ELSE EXISTS (SELECT 1 FROM usuario_roles ur JOIN roles r ON r.id = ur.rol_id WHERE ur.usuario_id = $1 AND r.nombre = 'auditor_general') END
    ON CONFLICT (usuario_id, propietario_id, proyecto_id, papel) DO UPDATE SET desde = notificaciones_silencio.desde RETURNING usuario_id`,
  notifReactivar: `DELETE FROM notificaciones_silencio WHERE usuario_id = $1 AND propietario_id = $2 AND proyecto_id = $3 AND papel = $4`,
  notifLeerCurso: `UPDATE notificaciones SET leida_en = now() WHERE usuario_id = $1 AND propietario_id = $2 AND proyecto_id = $3 AND leida_en IS NULL AND para = $4 AND ($5::int IS NULL OR nivel = $5::int)`,
  notifLimpiar: `DELETE FROM notificaciones WHERE creada_en < now() - interval '90 days'`,
  // Cómo va la auditoría de cada curso de un diseñador (las mismas cuentas que ven los auditores).
  audPorDisenador: `
    SELECT d.propietario_id, d.proyecto_id, ` + CUENTAS_AUDITORIA + `
      FROM curso_disenadores x JOIN curso_diseno d ON d.propietario_id = x.propietario_id AND d.proyecto_id = x.proyecto_id
      LEFT JOIN proyectos p ON p.propietario_id = d.propietario_id AND p.id = d.proyecto_id
      ` + JUNTA_AUDITORIA + `
     WHERE x.disenador_id = $1`,
  disenoCursoDatos: `SELECT p.propietario_id, p.id, p.curso, p.programa, p.datos, up.nombre AS docente FROM proyectos p JOIN usuarios up ON up.id = p.propietario_id WHERE p.propietario_id = $1 AND p.id = $2`,
  // ---- pipeline: avisos de n8n guardados ligados al curso (sin sesión: la persona sale de pipeline_origen)
  pipeCarpetaDeProyecto: `SELECT datos->>'carpetaUrl' AS carpeta FROM proyectos WHERE propietario_id = $1 AND id = $2`,
  // ---- Videos (servicio de videos DIEPO; tabla videos_trabajos, migración 048) ----
  // Recursos del curso con lo necesario para decidir si son video y pedirlos (el filtro de «es video» está en videos/servicio.js).
  videosRecursos: `
    SELECT id, unidad, tema, codigo, titulo, formato, generador, omision, estado, enlace_guion AS "enlaceGuion"
      FROM pipeline_recursos WHERE propietario_id = $1 AND proyecto_id = $2 ORDER BY unidad NULLS LAST, tema NULLS LAST, codigo`,
  // El último pedido de cada recurso.
  videosUltimos: `
    SELECT DISTINCT ON (recurso_id) id, recurso_id AS "recursoId", codigo, titulo, lote_id AS "loteId", trabajo_id AS "trabajoId", estado, progreso, paso, mensaje,
           error, revision_token AS "revisionToken", archivos, pedido_en AS "pedidoEn", consultado_en AS "consultadoEn", actualizado_en AS "actualizadoEn"
      FROM videos_trabajos WHERE propietario_id = $1 AND proyecto_id = $2 ORDER BY recurso_id, pedido_en DESC`,
  videosUno: `
    SELECT id, recurso_id AS "recursoId", codigo, titulo, lote_id AS "loteId", trabajo_id AS "trabajoId", estado, progreso, paso, mensaje,
           error, revision_token AS "revisionToken", archivos, pedido_en AS "pedidoEn", consultado_en AS "consultadoEn", actualizado_en AS "actualizadoEn"
      FROM videos_trabajos WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  videosCrear: `
    INSERT INTO videos_trabajos (propietario_id, proyecto_id, recurso_id, codigo, titulo, pedido_por, archivos) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb) RETURNING id`,
  // Lo que se sabe del pedido en el servicio (devuelve en qué estaba, para registrar cuándo terminó). $3 = estado; los NULL no borran lo que ya había salvo error/revisión (se fijan tal cual).
  videosActualizar: `
    UPDATE videos_trabajos v SET lote_id = coalesce($4, v.lote_id), trabajo_id = coalesce($5, v.trabajo_id), estado = $3, progreso = $6, paso = $7, mensaje = $8,
           error = $9, revision_token = $10, archivos = coalesce($11::jsonb, v.archivos), consultado_en = now(), actualizado_en = now()
      FROM (SELECT id, estado FROM videos_trabajos WHERE id = $1 AND proyecto_id = $2 FOR UPDATE) a
     WHERE v.id = a.id RETURNING a.estado AS antes, v.propietario_id, v.recurso_id, v.codigo`,
  // Quita de la lista de videos del recurso lo ya terminado (el video eliminado y sus intentos anteriores): vuelve a «Sin generar». Los que están en curso no se tocan.
  videosEliminarTerminados: `DELETE FROM videos_trabajos WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3 AND estado = ANY($4::text[])`,
  videosMarcarConsulta: `UPDATE videos_trabajos SET consultado_en = now() WHERE id = $1`,
  // Seguimiento de fondo: los pedidos de TODOS los cursos que siguen en marcha (o con sus editables preparándose, o con una subida que el servicio va a
  // repetir solo), primero el que más lleva sin consultar.
  // $1 = estados finales, $2 = segundos desde la última consulta, $3 = cuántos.
  videosPendientes: `
    SELECT id, proyecto_id AS "proyectoId", recurso_id AS "recursoId", codigo, titulo, lote_id AS "loteId", trabajo_id AS "trabajoId", estado, progreso, paso, mensaje,
           error, revision_token AS "revisionToken", archivos, pedido_en AS "pedidoEn", consultado_en AS "consultadoEn", actualizado_en AS "actualizadoEn"
      FROM videos_trabajos
     WHERE lote_id IS NOT NULL
       AND (estado <> ALL($1::text[]) OR (pedido_en > now() - interval '30 days'
            AND (archivos @> '[{"tipo":"editables","estado":"preparando"}]'::jsonb OR archivos @> '[{"tipo":"resumen","reintenta":true}]'::jsonb)))
       AND (consultado_en IS NULL OR consultado_en < now() - ($2::int * interval '1 second'))
     ORDER BY consultado_en ASC NULLS FIRST LIMIT $3`,
  // Los pedidos «enviando» que ya nadie envía (Praxia se reinició a mitad de la tanda) y se pueden retomar: $1 = los que este servidor está enviando
  // ahora, $2 = horas. El minuto de gracia es para los que se están creando en este momento.
  videosPorRetomar: `
    SELECT id, proyecto_id AS "proyectoId", archivos FROM videos_trabajos
     WHERE estado = 'enviando' AND id <> ALL($1::uuid[]) AND archivos @> '[{"tipo":"envio"}]'::jsonb
       AND pedido_en < now() - interval '1 minute' AND pedido_en > now() - ($2::int * interval '1 hour') ORDER BY pedido_en`,
  videosSigueEnviando: `SELECT 1 FROM videos_trabajos WHERE id = $1 AND estado = 'enviando'`,
  videosCancelarEnvio: `UPDATE videos_trabajos SET estado = 'cancelado', mensaje = NULL, archivos = '[]'::jsonb, actualizado_en = now() WHERE id = $1 AND proyecto_id = $2 AND estado = 'enviando'`,
  // Los que no se pueden retomar: $1 = los que este servidor está enviando ahora, $2 = el motivo, $3 = minutos.
  videosEnvioPerdido: `
    UPDATE videos_trabajos SET estado = 'fallo_envio', error = $2, actualizado_en = now()
     WHERE estado = 'enviando' AND pedido_en < now() - ($3::int * interval '1 minute') AND id <> ALL($1::uuid[]) RETURNING id, propietario_id, proyecto_id, recurso_id, codigo`,
  // Los últimos pedidos del curso (del más nuevo al más viejo): los de sus videos y los de guiones sueltos (recurso_id «manual-…»).
  videosHistorial: `
    SELECT id, recurso_id AS "recursoId", codigo, titulo, lote_id AS "loteId", trabajo_id AS "trabajoId", estado, progreso, paso, mensaje,
           error, revision_token AS "revisionToken", archivos, pedido_en AS "pedidoEn", consultado_en AS "consultadoEn", actualizado_en AS "actualizadoEn"
      FROM videos_trabajos WHERE propietario_id = $1 AND proyecto_id = $2 ORDER BY pedido_en DESC LIMIT 60`,
  // ---- auditoría de los videos (sql/077; videos/auditoria.js). La fila de auditoría solo cuenta si es del mismo borrador (revision_token).
  vaudVideo: `
    SELECT v.id, v.propietario_id, v.proyecto_id, v.recurso_id, v.codigo, v.titulo, v.estado, v.trabajo_id AS trabajo, v.revision_token AS token, v.pedido_por, r.formato, r.unidad, r.tema, r.enlace_guion AS guion,
           a.estado AS aud, a.nivel, a.enviado_en, a.aprobado1_en, a.aprobado2_en, a.voz_version, a.voz_error, a.voz_vuelve, a.voz_por, u1.nombre AS aprobado1, u2.nombre AS aprobado2,
           EXISTS (SELECT 1 FROM curso_diseno d WHERE d.propietario_id = v.propietario_id AND d.proyecto_id = v.proyecto_id) AS en_diseno
      FROM videos_trabajos v
      LEFT JOIN videos_auditoria a ON a.trabajo_id = v.id AND a.revision_token = v.revision_token
      LEFT JOIN usuarios u1 ON u1.id = a.aprobado1_por LEFT JOIN usuarios u2 ON u2.id = a.aprobado2_por
      LEFT JOIN pipeline_recursos r ON r.propietario_id = v.propietario_id AND r.proyecto_id = v.proyecto_id AND r.id = v.recurso_id
     WHERE v.id = $1`,
  vaudBloquear: `SELECT 1 FROM videos_trabajos WHERE id = $1 FOR UPDATE`,
  vaudCurso: `
    SELECT a.trabajo_id AS id, a.estado AS aud, a.nivel, a.enviado_en, a.aprobado1_en, a.aprobado2_en, a.voz_error, u1.nombre AS aprobado1, u2.nombre AS aprobado2
      FROM videos_auditoria a JOIN videos_trabajos v ON v.id = a.trabajo_id AND v.revision_token = a.revision_token AND v.estado = 'en_revision'
      LEFT JOIN usuarios u1 ON u1.id = a.aprobado1_por LEFT JOIN usuarios u2 ON u2.id = a.aprobado2_por
     WHERE a.propietario_id = $1 AND a.proyecto_id = $2`,
  vaudCrear: `INSERT INTO videos_auditoria (trabajo_id, propietario_id, proyecto_id, revision_token, enviado_por) VALUES ($1, $2, $3, $4, $5)`,
  vaudQuitar: `DELETE FROM videos_auditoria WHERE trabajo_id = $1`,
  vaudQuitarCapturas: `WITH i AS (DELETE FROM auditoria_capturas_img WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3) DELETE FROM auditoria_capturas WHERE propietario_id = $1 AND proyecto_id = $2 AND recurso_id = $3`,
  vaudEstado: `UPDATE videos_auditoria SET estado = $2, enviado_en = CASE WHEN $2 = 'con_auditor' THEN now() ELSE enviado_en END, actualizado_en = now() WHERE trabajo_id = $1`,
  vaudAprobar1: `UPDATE videos_auditoria SET nivel = 2, aprobado1_por = $2, aprobado1_en = now(), actualizado_en = now() WHERE trabajo_id = $1`,
  // Se pidió la voz (la grabación $2); $3 = calidad ya lo había revisado; $4 = quien lo aprobó o lo corrigió
  vaudVoz: `UPDATE videos_auditoria SET estado = 'voz', voz_version = $2, voz_vuelve = $3, voz_por = $4, voz_error = NULL, actualizado_en = now() WHERE trabajo_id = $1`,
  vaudVozFallo: `UPDATE videos_auditoria SET voz_error = $2, actualizado_en = now() WHERE trabajo_id = $1`,
  vaudAprobar2: `UPDATE videos_auditoria SET estado = 'aprobado', aprobado2_por = $2, aprobado2_en = now(), actualizado_en = now() WHERE trabajo_id = $1`,
  vaudNotas: `SELECT id, nivel, n, i, titulo, texto, estado, hilo, creado_en FROM videos_auditoria_notas WHERE trabajo_id = $1 ORDER BY n NULLS FIRST, i NULLS FIRST, creado_en, id`,
  vaudNotaCrear: `INSERT INTO videos_auditoria_notas (trabajo_id, nivel, n, i, titulo, texto, autor_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, nivel, n, i, titulo, texto, estado, hilo, creado_en`,
  vaudNotaCambiar: `UPDATE videos_auditoria_notas SET texto = $2, estado = $3, hilo = $4::jsonb WHERE id = $1`,
  vaudNotaBorrar: `DELETE FROM videos_auditoria_notas WHERE id = $1 AND trabajo_id = $2 AND nivel = $3 AND estado = 'nuevo'`,
  vaudNotasEnviar: `UPDATE videos_auditoria_notas SET estado = 'pendiente' WHERE trabajo_id = $1 AND nivel = $2 AND estado IN ('nuevo', 'reabierto')`,
  vaudNotasCerrar: `UPDATE videos_auditoria_notas SET estado = 'cerrado' WHERE trabajo_id = $1 AND nivel = $2 AND estado IN ('pendiente', 'hecho')`,
  vaudConGeneral: `SELECT 1 FROM videos_auditoria a JOIN videos_trabajos v ON v.id = a.trabajo_id AND v.revision_token = a.revision_token AND v.estado = 'en_revision' WHERE a.propietario_id = $1 AND a.proyecto_id = $2 AND a.nivel = 2 LIMIT 1`,
  vaudMios: `` + VIDEOS_EN_AUDITORIA + `
     WHERE EXISTS (SELECT 1 FROM curso_auditores x WHERE x.propietario_id = a.propietario_id AND x.proyecto_id = a.proyecto_id AND x.auditor_id = $1) ORDER BY (a.estado = 'con_auditor' AND a.nivel = 1) DESC, a.enviado_en`,
  vaudCalidad: `` + VIDEOS_EN_AUDITORIA + `
     WHERE a.nivel = 2 AND (a.estado <> 'voz' OR a.voz_vuelve) ORDER BY (a.estado = 'con_auditor') DESC, a.enviado_en`,
  vaudLimpiar: `DELETE FROM videos_auditoria a WHERE a.propietario_id = $1 AND a.proyecto_id = $2 AND NOT EXISTS (SELECT 1 FROM videos_trabajos v WHERE v.id = a.trabajo_id)`,
  vaudLimpiarCapturas: `DELETE FROM auditoria_capturas a WHERE a.propietario_id = $1 AND a.proyecto_id = $2 AND a.recurso_id LIKE 'video:%' AND NOT EXISTS (SELECT 1 FROM videos_trabajos v WHERE 'video:' || v.id::text = a.recurso_id)`,
  vaudLimpiarImagenes: `DELETE FROM auditoria_capturas_img a WHERE a.propietario_id = $1 AND a.proyecto_id = $2 AND a.recurso_id LIKE 'video:%' AND NOT EXISTS (SELECT 1 FROM videos_trabajos v WHERE 'video:' || v.id::text = a.recurso_id)`,
  // Rol «Videos»: los cursos enviados a diseño con los recursos que pueden ser video (los que de verdad lo son los decide esVideo) y en qué va el último pedido de cada uno.
  videosCursos: `
    SELECT d.propietario_id, d.proyecto_id, d.enviado_en, p.curso, p.programa, up.nombre AS docente,
           json_agg(json_build_object('codigo', r.codigo, 'formato', r.formato, 'generador', r.generador, 'unidad', r.unidad, 'tema', r.tema, 'estado', t.estado, 'aud', a.estado, 'nivel', a.nivel, 'vozError', a.voz_error IS NOT NULL)) AS recursos
      FROM curso_diseno d JOIN usuarios up ON up.id = d.propietario_id
      LEFT JOIN proyectos p ON p.propietario_id = d.propietario_id AND p.id = d.proyecto_id
      JOIN pipeline_recursos r ON r.propietario_id = d.propietario_id AND r.proyecto_id = d.proyecto_id AND (r.generador ILIKE '%video%' OR r.formato ~* '(video|podcast|micro)')
      LEFT JOIN LATERAL (SELECT v.id, v.estado, v.revision_token FROM videos_trabajos v WHERE v.propietario_id = d.propietario_id AND v.proyecto_id = d.proyecto_id AND v.recurso_id = r.id ORDER BY v.pedido_en DESC LIMIT 1) t ON true
      LEFT JOIN videos_auditoria a ON a.trabajo_id = t.id AND a.revision_token = t.revision_token
     GROUP BY d.propietario_id, d.proyecto_id, d.enviado_en, p.curso, p.programa, up.nombre ORDER BY p.curso NULLS LAST, d.proyecto_id`,
  // Galería: los videos ya generados del curso (estado «subido»), con quién los pidió y cuándo terminaron. usuarios no tiene RLS.
  videosGaleria: `
    SELECT v.id, v.recurso_id AS "recursoId", v.codigo, v.titulo, v.archivos, v.pedido_en AS "pedidoEn", v.actualizado_en AS "terminadoEn",
           u.nombre AS "pedidoPor", r.formato, r.unidad, r.tema
      FROM videos_trabajos v
      LEFT JOIN usuarios u ON u.id = v.pedido_por
      LEFT JOIN pipeline_recursos r ON r.propietario_id = v.propietario_id AND r.proyecto_id = v.proyecto_id AND r.id = v.recurso_id
     WHERE v.propietario_id = $1 AND v.proyecto_id = $2 AND v.estado = 'subido'
     AND NOT EXISTS (SELECT 1 FROM videos_trabajos n WHERE n.propietario_id = v.propietario_id AND n.proyecto_id = v.proyecto_id AND n.recurso_id = v.recurso_id AND n.estado = 'subido'
                     AND (n.pedido_en, n.id::text) > (v.pedido_en, v.id::text)) -- regenerado: solo la versión más nueva (los archivos de la anterior ya no existen)
     ORDER BY v.actualizado_en DESC LIMIT 200`,
  // Galería general: los de todos los cursos, para cualquier persona con sesión.
  videosGaleriaGeneral: `
    SELECT v.id, v.propietario_id AS "propietarioId", v.proyecto_id AS "proyectoId", v.codigo, v.titulo, v.archivos, v.pedido_en AS "pedidoEn",
           v.actualizado_en AS "terminadoEn", u.nombre AS "pedidoPor", r.formato, r.unidad, r.tema, p.curso, p.programa, d.nombre AS docente
      FROM videos_trabajos v
      LEFT JOIN usuarios u ON u.id = v.pedido_por
      LEFT JOIN usuarios d ON d.id = v.propietario_id
      LEFT JOIN proyectos p ON p.propietario_id = v.propietario_id AND p.id = v.proyecto_id
      LEFT JOIN pipeline_recursos r ON r.propietario_id = v.propietario_id AND r.proyecto_id = v.proyecto_id AND r.id = v.recurso_id
     WHERE v.estado = 'subido'
     AND NOT EXISTS (SELECT 1 FROM videos_trabajos n WHERE n.propietario_id = v.propietario_id AND n.proyecto_id = v.proyecto_id AND n.recurso_id = v.recurso_id AND n.estado = 'subido'
                     AND (n.pedido_en, n.id::text) > (v.pedido_en, v.id::text)) -- regenerado: solo la versión más nueva (los archivos de la anterior ya no existen)
     ORDER BY v.actualizado_en DESC LIMIT 1000`,
  pipeProyectoDatos: `SELECT datos FROM proyectos WHERE propietario_id = $1 AND id = $2`,
  // Matriz del aula: complementa a bibInformeProyectos (fecha y nº de unidades del syllabus) para armar la lista de syllabus elegibles.
  matrizProyectosExtra: `SELECT propietario_id, id, actualizado, datos->>'carpetaUrl' AS carpeta,
    (CASE WHEN jsonb_typeof(datos->'syllabus'->'documentos') = 'array' THEN jsonb_array_length(datos->'syllabus'->'documentos') ELSE 0 END)::int AS unidades FROM proyectos`,
  // ---- etapa «Evaluaciones» (bancos de evaluación por unidad generados por n8n). Un pedido «generando» de más de 2 horas se da por vencido.
  evalListar: `
    SELECT unidad, trabajo_id, estado, evaluaciones, documentos, carpeta_url, error, pedido_en, actualizado_en,
           (estado = 'generando' AND pedido_en < now() - interval '120 minutes') AS vencido
      FROM evaluaciones_unidad WHERE propietario_id = $1 AND proyecto_id = $2 ORDER BY unidad`,
  evalIniciar: `
    INSERT INTO evaluaciones_unidad (propietario_id, proyecto_id, unidad, trabajo_id, token_hash, estado, evaluaciones, pedido_por)
    VALUES ($1, $2, $3, $4, $5, 'generando', $6::text[], $7)
    ON CONFLICT (propietario_id, proyecto_id, unidad) DO UPDATE SET
      trabajo_id = EXCLUDED.trabajo_id, token_hash = EXCLUDED.token_hash, estado = 'generando', evaluaciones = EXCLUDED.evaluaciones,
      documentos = '[]'::jsonb, carpeta_url = NULL, error = NULL, pedido_por = EXCLUDED.pedido_por, pedido_en = now(), actualizado_en = now()
    WHERE evaluaciones_unidad.estado <> 'generando' OR evaluaciones_unidad.pedido_en < now() - interval '120 minutes'
    RETURNING unidad`,
  evalPorTrabajo: `SELECT propietario_id, proyecto_id, unidad, token_hash, estado FROM evaluaciones_unidad WHERE trabajo_id = $1`,
  evalTerminar: `
    UPDATE evaluaciones_unidad SET estado = $2, documentos = $3::jsonb, carpeta_url = $4, error = $5, actualizado_en = now()
     WHERE trabajo_id = $1 AND estado = 'generando' RETURNING unidad`,
  evalFallar: `UPDATE evaluaciones_unidad SET estado = 'error', error = $2, actualizado_en = now() WHERE trabajo_id = $1 AND estado = 'generando'`,
  // ---- pantalla «Generar evaluaciones» (pedidos sueltos de un docente, p. ej. para la unidad de un compañero). Mismo vencimiento de 2 horas.
  evalPedListar: `
    SELECT trabajo_id, curso, unidad, syllabus_url, guiones_url, estructura_url, salida_url, estado, evaluaciones, documentos, carpeta_url, error,
           pedido_en, actualizado_en, (estado = 'generando' AND pedido_en < now() - interval '120 minutes') AS vencido
      FROM evaluaciones_pedidos WHERE propietario_id = $1 ORDER BY pedido_en DESC LIMIT 30`,
  evalPedEnCurso: `SELECT count(*)::int AS n FROM evaluaciones_pedidos WHERE propietario_id = $1 AND estado = 'generando' AND pedido_en >= now() - interval '120 minutes'`,
  evalPedCrear: `
    INSERT INTO evaluaciones_pedidos (trabajo_id, propietario_id, curso, unidad, syllabus_url, guiones_url, estructura_url, salida_url, token_hash, estado, evaluaciones)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'generando', $10::text[])`,
  evalPedPorTrabajo: `SELECT trabajo_id, propietario_id, token_hash, estado FROM evaluaciones_pedidos WHERE trabajo_id = $1`,
  evalPedTerminar: `
    UPDATE evaluaciones_pedidos SET estado = $2, documentos = $3::jsonb, carpeta_url = $4, error = $5, actualizado_en = now()
     WHERE trabajo_id = $1 AND estado = 'generando' RETURNING trabajo_id`,
  evalPedFallar: `UPDATE evaluaciones_pedidos SET estado = 'error', error = $2, actualizado_en = now() WHERE trabajo_id = $1 AND estado = 'generando'`,
  pipeFilaPorClave: `SELECT id FROM pipeline_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  pipeOrigenBorrar: `DELETE FROM pipeline_origen WHERE trabajo_id = $1`,
  // ¿Hay ya una generación (matrices o h5p, según $3) en este curso? Una corrida avisó hace menos de 15 min, o se lanzó hace menos de 3 y aún no terminó.
  pipeEnCurso: `
    SELECT 1 FROM pipeline_ejecuciones
     WHERE propietario_id = $1 AND proyecto_id = $2 AND etapa = $3 AND estado = 'en_curso' AND ultimo_evento_en > now() - interval '15 minutes'
    UNION ALL
    SELECT 1 FROM pipeline_origen o
     WHERE o.propietario_id = $1 AND o.proyecto_id = $2 AND o.etapa = $3 AND o.creado > now() - interval '3 minutes'
       AND NOT EXISTS (SELECT 1 FROM pipeline_ejecuciones e WHERE e.propietario_id = o.propietario_id AND e.proyecto_id = o.proyecto_id
                          AND e.etapa = $3 AND e.estado = 'terminada' AND (e.trabajo_id = o.trabajo_id OR e.origen_trabajo_id = o.trabajo_id))
    LIMIT 1`,
  // Unidades del curso cuya matriz se está generando: la matriz en «generando» (n8n ya avisó el inicio) o una orden de matrices de los últimos 3 minutos
  // que n8n aún no empezó. unidad NULL = orden de varias unidades sin aviso de inicio todavía: cuenta como todas. Unidades distintas no se estorban.
  pipeMatricesOcupadas: `
    SELECT unidad FROM pipeline_matrices
     WHERE propietario_id = $1 AND proyecto_id = $2 AND estado = 'generando' AND actualizado_en > now() - interval '15 minutes'
    UNION ALL
    SELECT o.unidad FROM pipeline_origen o
     WHERE o.propietario_id = $1 AND o.proyecto_id = $2 AND o.etapa = 'matrices' AND o.creado > now() - interval '3 minutes'
       AND NOT EXISTS (SELECT 1 FROM pipeline_ejecuciones e WHERE e.propietario_id = o.propietario_id AND e.proyecto_id = o.proyecto_id
                          AND e.etapa = 'matrices' AND (e.trabajo_id = o.trabajo_id OR e.origen_trabajo_id = o.trabajo_id))`,
  pipeOrigenGuardar: `
    INSERT INTO pipeline_origen (trabajo_id, propietario_id, proyecto_id, carpeta_raiz, etapa, unidad) VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (trabajo_id) DO NOTHING`,
  // Origen de una orden de PUBLICAR un recurso: igual que el de una corrida, pero con la fecha de creación 10 minutos atrás para que no cuente como «generación de H5P en curso»
  // (pipeEnCurso mira los orígenes de los últimos 3 minutos sin ejecución): aprobar un recurso no debe impedir lanzar o seguir una generación.
  pipeOrigenGuardarPublicar: `
    INSERT INTO pipeline_origen (trabajo_id, propietario_id, proyecto_id, carpeta_raiz, etapa, unidad, creado) VALUES ($1, $2, $3, $4, $5, $6, now() - interval '10 minutes')
    ON CONFLICT (trabajo_id) DO NOTHING`,
  pipeOrigenObtener: `SELECT trabajo_id, propietario_id, proyecto_id, carpeta_raiz, etapa, unidad FROM pipeline_origen WHERE trabajo_id = $1`,
  pipeEventoInsertar: `
    INSERT INTO pipeline_eventos (evento_id, tipo, etapa, trabajo_id, origen_trabajo_id, ejecucion_id, propietario_id, proyecto_id, secuencia, fecha_evento, resultado, motivo, carga)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)
    ON CONFLICT (evento_id) DO NOTHING
    RETURNING evento_id`,
  pipeEventoResultado: `UPDATE pipeline_eventos SET resultado = $2, motivo = $3 WHERE evento_id = $1`,
  pipeEventosLimpiar: `DELETE FROM pipeline_eventos WHERE recibido < now() - interval '60 days'`,
  pipeOrigenLimpiar: `DELETE FROM pipeline_origen WHERE creado < now() - interval '180 days'`,
  pipeEjecucionInicio: `
    INSERT INTO pipeline_ejecuciones (propietario_id, proyecto_id, etapa, ejecucion_id, trabajo_id, origen_trabajo_id, carpeta_raiz, estado, maximo, plan, iniciado_en, ultimo_evento_en)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 'en_curso', $8, $9::jsonb, $10, $10)
    ON CONFLICT (propietario_id, proyecto_id, etapa, ejecucion_id) DO UPDATE SET
      trabajo_id = coalesce(pipeline_ejecuciones.trabajo_id, EXCLUDED.trabajo_id),
      origen_trabajo_id = coalesce(pipeline_ejecuciones.origen_trabajo_id, EXCLUDED.origen_trabajo_id),
      carpeta_raiz = coalesce(EXCLUDED.carpeta_raiz, pipeline_ejecuciones.carpeta_raiz),
      maximo = coalesce(EXCLUDED.maximo, pipeline_ejecuciones.maximo),
      plan = coalesce(EXCLUDED.plan, pipeline_ejecuciones.plan),
      iniciado_en = least(coalesce(pipeline_ejecuciones.iniciado_en, EXCLUDED.iniciado_en), EXCLUDED.iniciado_en),
      ultimo_evento_en = greatest(pipeline_ejecuciones.ultimo_evento_en, EXCLUDED.ultimo_evento_en),
      estado = CASE WHEN pipeline_ejecuciones.estado = 'terminada' THEN 'terminada' ELSE 'en_curso' END`,
  pipeEjecucionTocar: `
    INSERT INTO pipeline_ejecuciones (propietario_id, proyecto_id, etapa, ejecucion_id, trabajo_id, origen_trabajo_id, carpeta_raiz, estado, ultimo_evento_en)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 'en_curso', $8)
    ON CONFLICT (propietario_id, proyecto_id, etapa, ejecucion_id) DO UPDATE SET
      ultimo_evento_en = greatest(pipeline_ejecuciones.ultimo_evento_en, EXCLUDED.ultimo_evento_en)`,
  // Igual que pipeEjecucionTocar pero SIN crear la corrida si no existe: los avisos de un recurso ya terminado (GENERADO/ERROR) que llegan sin corrida
  // conocida son los de «Publicar» tras aprobar (n8n los manda con el id de su propia ejecución, sin h5p_inicio ni h5p_fin) y no son una corrida de generación.
  pipeEjecucionTocarExistente: `
    UPDATE pipeline_ejecuciones SET ultimo_evento_en = greatest(ultimo_evento_en, $5)
     WHERE propietario_id = $1 AND proyecto_id = $2 AND etapa = $3 AND ejecucion_id = $4`,
  pipeEjecucionPlan: `SELECT plan FROM pipeline_ejecuciones WHERE propietario_id = $1 AND proyecto_id = $2 AND etapa = $3 AND ejecucion_id = $4`,
  pipeEjecucionFin: `
    INSERT INTO pipeline_ejecuciones (propietario_id, proyecto_id, etapa, ejecucion_id, trabajo_id, origen_trabajo_id, carpeta_raiz, estado, resumen, ultimo_evento_en, terminado_en)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 'terminada', $8::jsonb, $9, $9)
    ON CONFLICT (propietario_id, proyecto_id, etapa, ejecucion_id) DO UPDATE SET
      estado = 'terminada',
      resumen = coalesce(EXCLUDED.resumen, pipeline_ejecuciones.resumen),
      ultimo_evento_en = greatest(pipeline_ejecuciones.ultimo_evento_en, EXCLUDED.ultimo_evento_en),
      terminado_en = greatest(coalesce(pipeline_ejecuciones.terminado_en, EXCLUDED.terminado_en), EXCLUDED.terminado_en)`,
  // Un aviso solo cambia lo guardado si no es más antiguo que lo que ya está (por fecha y, si empatan, por secuencia).
  pipeMatrizGuardar: `
    INSERT INTO pipeline_matrices (propietario_id, proyecto_id, unidad, formacion, estado, matriz_id, matriz_url, matriz_nombre, detalle, filas_total, actualizado_en, secuencia)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10, 0), $11, $12)
    ON CONFLICT (propietario_id, proyecto_id, unidad) DO UPDATE SET
      formacion = coalesce(EXCLUDED.formacion, pipeline_matrices.formacion),
      estado = EXCLUDED.estado,
      matriz_id = coalesce(EXCLUDED.matriz_id, pipeline_matrices.matriz_id),
      matriz_url = coalesce(EXCLUDED.matriz_url, pipeline_matrices.matriz_url),
      matriz_nombre = coalesce(EXCLUDED.matriz_nombre, pipeline_matrices.matriz_nombre),
      detalle = EXCLUDED.detalle,
      filas_total = CASE WHEN $10 IS NULL THEN pipeline_matrices.filas_total ELSE EXCLUDED.filas_total END,
      actualizado_en = EXCLUDED.actualizado_en,
      secuencia = EXCLUDED.secuencia
    WHERE (pipeline_matrices.actualizado_en, pipeline_matrices.secuencia) <= (EXCLUDED.actualizado_en, EXCLUDED.secuencia)
    RETURNING unidad`,
  pipeRecursoGuardar: `
    INSERT INTO pipeline_recursos (propietario_id, proyecto_id, id, unidad, id_base, variante, alcance, tema, codigo, formato, titulo, con_actividad, generador, estado, observaciones, enlace_guion, enlace_recurso, omision, actualizado_en, secuencia, plantilla, contenido, revision_pendiente, imagen_url, consumo, tipo_actividad, actividad_guion, actividad, bibliografia, alerta_actividad)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22::jsonb, $23, $24, $25::jsonb, $26, $27::jsonb, $28::jsonb, $29::jsonb, nullif($30::text, ''))
    ON CONFLICT (propietario_id, proyecto_id, id) DO UPDATE SET
      unidad = coalesce(EXCLUDED.unidad, pipeline_recursos.unidad),
      id_base = coalesce(EXCLUDED.id_base, pipeline_recursos.id_base),
      variante = coalesce(EXCLUDED.variante, pipeline_recursos.variante),
      alcance = coalesce(EXCLUDED.alcance, pipeline_recursos.alcance),
      tema = coalesce(EXCLUDED.tema, pipeline_recursos.tema),
      codigo = coalesce(EXCLUDED.codigo, pipeline_recursos.codigo),
      formato = coalesce(EXCLUDED.formato, pipeline_recursos.formato),
      titulo = coalesce(EXCLUDED.titulo, pipeline_recursos.titulo),
      con_actividad = coalesce(EXCLUDED.con_actividad, pipeline_recursos.con_actividad),
      generador = coalesce(EXCLUDED.generador, pipeline_recursos.generador),
      estado = EXCLUDED.estado,
      estado_previo = CASE WHEN EXCLUDED.estado = 'EN_PROCESO' THEN pipeline_recursos.estado_previo ELSE NULL END,
      observaciones = EXCLUDED.observaciones,
      enlace_guion = coalesce(EXCLUDED.enlace_guion, pipeline_recursos.enlace_guion),
      enlace_recurso = coalesce(EXCLUDED.enlace_recurso, pipeline_recursos.enlace_recurso),
      omision = EXCLUDED.omision,
      plantilla = coalesce(EXCLUDED.plantilla, pipeline_recursos.plantilla),
      contenido = coalesce(EXCLUDED.contenido, pipeline_recursos.contenido),
      contenido_editado_en = CASE WHEN EXCLUDED.contenido IS NOT NULL THEN NULL ELSE pipeline_recursos.contenido_editado_en END, -- contenido nuevo (p. ej. al regenerar) descarta las ediciones a mano
      aprobado_en = CASE WHEN EXCLUDED.estado = 'POR_REVISAR' THEN NULL ELSE pipeline_recursos.aprobado_en END, -- un contenido nuevo por revisar anula la aprobación anterior
      revision_pendiente = coalesce(EXCLUDED.revision_pendiente, pipeline_recursos.revision_pendiente),
      -- una imagen elegida a mano (imagen_editada_en) solo la reemplaza un aviso que regenera las imágenes ($31); to_jsonb por si la migración 046 no ha corrido
      imagen_url = CASE WHEN EXCLUDED.imagen_url IS NULL THEN pipeline_recursos.imagen_url
                        WHEN (to_jsonb(pipeline_recursos) ->> 'imagen_editada_en') IS NOT NULL AND NOT $31::boolean THEN pipeline_recursos.imagen_url
                        ELSE EXCLUDED.imagen_url END,
      consumo = coalesce(EXCLUDED.consumo, pipeline_recursos.consumo),
      tipo_actividad = coalesce(EXCLUDED.tipo_actividad, pipeline_recursos.tipo_actividad),
      actividad_guion = coalesce(EXCLUDED.actividad_guion, pipeline_recursos.actividad_guion),
      actividad = coalesce(EXCLUDED.actividad, pipeline_recursos.actividad),
      actividad_editado_en = CASE WHEN EXCLUDED.actividad IS NOT NULL THEN NULL ELSE pipeline_recursos.actividad_editado_en END,
      bibliografia = coalesce(EXCLUDED.bibliografia, pipeline_recursos.bibliografia),
      bibliografia_editado_en = CASE WHEN EXCLUDED.bibliografia IS NOT NULL THEN NULL ELSE pipeline_recursos.bibliografia_editado_en END,
      -- «el aviso manda»: h5p_recurso final con el campo lo fija (vacío = sin alerta); sin el campo se conserva, salvo que llegue una actividad nueva por revisar
      alerta_actividad = CASE WHEN EXCLUDED.estado IN ('POR_REVISAR', 'GENERADO', 'ERROR') AND $30::text IS NOT NULL THEN nullif($30::text, '')
                              WHEN EXCLUDED.estado = 'POR_REVISAR' AND EXCLUDED.actividad IS NOT NULL THEN NULL
                              ELSE pipeline_recursos.alerta_actividad END,
      actualizado_en = EXCLUDED.actualizado_en,
      secuencia = EXCLUDED.secuencia
    WHERE (pipeline_recursos.actualizado_en, pipeline_recursos.secuencia) <= (EXCLUDED.actualizado_en, EXCLUDED.secuencia)
    RETURNING id`,
  // La persona cambia a mano la imagen de un recurso (solo la suya; no toca la secuencia de avisos de n8n).
  // Deja la marca imagen_editada_en (migración 046): un aviso de n8n no la pisa salvo que regenere las imágenes.
  pipeRecursoImagen: `
    UPDATE pipeline_recursos SET imagen_url = $4, imagen_editada_en = now()
     WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3
    RETURNING id, imagen_url AS "imagenUrl"`,
  // Igual, sin marca (si la migración 046 aún no corrió).
  pipeRecursoImagenSinMarca: `
    UPDATE pipeline_recursos SET imagen_url = $4
     WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3
    RETURNING id, imagen_url AS "imagenUrl"`,
  // Un aviso que regenera las imágenes devuelve el control a n8n: se quita la marca de imagen elegida a mano.
  pipeImagenMarcaLimpiar: `UPDATE pipeline_recursos SET imagen_editada_en = NULL WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  // Imagen de la actividad (dentro del JSON de la fila); NULL quita la clave. Solo si la fila tiene actividad.
  pipeActividadImagen: `
    UPDATE pipeline_recursos
       SET actividad = CASE WHEN $4::text IS NULL THEN actividad - 'imagen_url' ELSE jsonb_set(actividad, '{imagen_url}', to_jsonb($4::text)) END
     WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3 AND actividad IS NOT NULL
    RETURNING id, actividad->>'imagen_url' AS "imagenUrl"`,
  // Alerta sobre la fila del recurso en Praxia (si ya existe): se ve en su observación.
  pipeRecursoAlerta: `UPDATE pipeline_recursos SET observaciones = $4 WHERE propietario_id = $1 AND proyecto_id = $2 AND codigo = $3`,
  // Plan de una corrida: marca el motivo de omisión en las filas que ya se conocen (sin crear filas).
  pipeRecursoOmitir: `
    UPDATE pipeline_recursos SET omision = $4, actualizado_en = $5, secuencia = $6
     WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3 AND (actualizado_en, secuencia) <= ($5, $6)
    RETURNING id`,
  // Una matriz nueva reemplaza la foto de su unidad: se quitan las filas que ya no están, salvo las que cambiaron después de esa foto.
  pipeRecursosQuitarSobrantes: `
    DELETE FROM pipeline_recursos
     WHERE propietario_id = $1 AND proyecto_id = $2 AND unidad = $3 AND NOT (id = ANY($4::text[])) AND actualizado_en <= $5`,
  // ---- pipeline: lectura para la pantalla del curso (solo lo de esa persona y ese curso)
  pipeLeerMatrices: `
    SELECT unidad, formacion, estado, matriz_id AS "matrizId", matriz_url AS "matrizUrl", matriz_nombre AS "matrizNombre", detalle,
           filas_total AS "filasTotal", actualizado_en AS "actualizadoEn",
           (estado = 'generando' AND actualizado_en < now() - interval '15 minutes') AS "sinRespuesta"
      FROM pipeline_matrices WHERE propietario_id = $1 AND proyecto_id = $2 ORDER BY unidad`,
  // Las columnas se leen directamente: to_jsonb(r) convertía el contenido completo de cada fila y esta lista se pide cada 8 s.
  pipeLeerRecursos: `
    SELECT id, unidad, tema, codigo, id_base AS "idBase", formato, titulo, generador, estado, observaciones, enlace_guion AS "enlaceGuion",
           enlace_recurso AS "enlaceRecurso", formato_archivo AS "formatoArchivo", omision, plantilla, imagen_url AS "imagenUrl", consumo, contenido IS NOT NULL AND contenido <> 'null'::jsonb AS "conContenido",
           tipo_actividad AS "tipoActividad", actividad_guion AS "actividadGuion", actividad IS NOT NULL AS "tieneActividad", actividad ->> 'plantilla' AS "actividadPlantilla", actividad_separada AS "separadaManual", entregable_estado AS "entregableEstado", enlace_entregable AS "enlaceEntregable", entregable_formato_archivo AS "entregableFormatoArchivo",entregable_observaciones AS "entregableObservaciones",
           regenerando_partes AS "regenerandoPartes", estado_previo AS "estadoPrevio",
           COALESCE(entregable_estado = 'EN_PROCESO' AND entregable_actualizado_en < now() - interval '15 minutes', false) AS "entregableSinRespuesta",
           -- la actividad cambió (regenerada o editada) después de la última publicación del entregable (migración 054): el entregable se ve «Por revisar»
           ` + ACTIVIDAD_SIN_PUBLICAR + ` AS "actividadSinPublicar", alerta_actividad AS "alertaActividad", bibliografia IS NOT NULL AS "tieneBibliografia",
           (r.id ~ '-A$' OR EXISTS (SELECT 1 FROM asignacion_variantes a WHERE a.propietario_id = r.propietario_id AND a.proyecto_id = r.proyecto_id
              AND a.estado = 'asignada' AND a.plantilla IS NOT NULL AND r.codigo ~ '-T[0-9]+-R[0-9]+$' AND a.codigo ~ '-A[0-9]+$' AND a.codigo = regexp_replace(r.codigo, '-R([0-9]+)$', '-A\\1'))) AS "aplicaActividad",
           con_actividad AS "conActividad", CASE WHEN upper(coalesce(generador, '')) <> 'H5P' THEN ` + ACTIVIDAD_ASIGNADA + ` END AS "actividadAsignada", -- para la actividad de un video (pipeline/actividad-video.js)
           aprobado_en AS "aprobadoEn",
           COALESCE(aprobado_en > actualizado_en, false) AS publicando,
           ` + SIN_RESPUESTA + ` AS "publicandoSinRespuesta", revision_pendiente AS "revisionPendiente", actualizado_en AS "actualizadoEn",
           (estado = 'EN_PROCESO' AND actualizado_en < now() - interval '30 minutes') AS "sinRespuesta",
           ` + CAMBIOS_SIN_APROBAR + ` AS "cambiosSinAprobar"
      FROM pipeline_recursos r WHERE propietario_id = $1 AND proyecto_id = $2
     ORDER BY unidad NULLS LAST, tema NULLS LAST, codigo NULLS LAST, id LIMIT 3000`,
  // La misma regla para uno solo: «Volver a publicar» la comprueba otra vez justo antes de enviar cada recurso.
  pipeSePuedeEnviar: `SELECT (estado = 'GENERADO' AND NOT ` + CAMBIOS_SIN_APROBAR + `) AS "sePuede" FROM pipeline_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  // Recursos «desactualizados» (GENERADO/POR_REVISAR con contenido y plantilla, sin parte `actividad`):
  //  (a) su unidad tiene una actividad asignada (asignacion_variantes: U1-T2-A3 ↔ recurso U1-T2-R3, estado 'asignada'), o
  //  (b) la matriz de su unidad fue reemplazada (pipeline_matrices.estado = 'reemplazada' o 'actualizada') DESPUÉS del último aviso del recurso
  //      (actualizado_en) y el recurso no tiene ni actividad ni bibliografía (el U#-PRES queda fuera de este caso).
  // PENDIENTE, EN_PROCESO y ERROR nunca cuentan.
  pipeDesactualizados: `
    SELECT r.codigo, CASE WHEN EXISTS (SELECT 1 FROM asignacion_variantes a WHERE a.propietario_id = r.propietario_id AND a.proyecto_id = r.proyecto_id
                                         AND a.estado = 'asignada' AND a.plantilla IS NOT NULL AND r.codigo ~ '-T[0-9]+-R[0-9]+$' AND a.codigo ~ '-A[0-9]+$' AND a.codigo = regexp_replace(r.codigo, '-R([0-9]+)$', '-A\\1'))
                          THEN 'actividad_asignada' ELSE 'matriz_actualizada' END AS motivo,
           CASE WHEN jsonb_typeof(r.consumo -> 'costo_estimado_usd') = 'number' THEN (r.consumo ->> 'costo_estimado_usd')::numeric END AS costo
      FROM pipeline_recursos r
     WHERE r.propietario_id = $1 AND r.proyecto_id = $2 AND r.codigo IS NOT NULL AND r.plantilla IS NOT NULL
       AND r.estado IN ('GENERADO','POR_REVISAR') AND r.contenido IS NOT NULL AND r.contenido <> 'null'::jsonb AND r.actividad IS NULL
       AND ( EXISTS (SELECT 1 FROM asignacion_variantes a WHERE a.propietario_id = r.propietario_id AND a.proyecto_id = r.proyecto_id
                        AND a.estado = 'asignada' AND a.plantilla IS NOT NULL AND r.codigo ~ '-T[0-9]+-R[0-9]+$' AND a.codigo ~ '-A[0-9]+$' AND a.codigo = regexp_replace(r.codigo, '-R([0-9]+)$', '-A\\1'))
          OR ( r.bibliografia IS NULL AND r.codigo !~ '-PRES$'
               AND EXISTS (SELECT 1 FROM pipeline_matrices m WHERE m.propietario_id = r.propietario_id AND m.proyecto_id = r.proyecto_id
                             AND m.unidad = r.unidad AND m.estado IN ('reemplazada','actualizada') AND m.actualizado_en > r.actualizado_en) ) )
     ORDER BY r.unidad, r.tema, r.codigo`,
  // «Completar actividades y bibliografías»: recursos con contenido (POR_REVISAR/GENERADO/ERROR; no en proceso ni publicando) a los que les falta
  //  actividad (asignación 'asignada' U#-T#-A{n} para su U#-T#-R{n}, o su id de catálogo termina en -A, y actividad IS NULL) y/o
  //  bibliografía (bibliografia IS NULL; la presentación U#-PRES y el video U#-VI no la llevan).
  pipeFaltantes: `
    SELECT codigo, array_remove(ARRAY[CASE WHEN falta_act THEN 'actividad' END, CASE WHEN falta_bib THEN 'bibliografia' END], NULL) AS falta FROM (
      SELECT r.codigo, r.unidad, r.tema,
             (r.actividad IS NULL AND (r.id ~ '-A$' OR EXISTS (SELECT 1 FROM asignacion_variantes a WHERE a.propietario_id = r.propietario_id AND a.proyecto_id = r.proyecto_id
                  AND a.estado = 'asignada' AND a.plantilla IS NOT NULL AND r.codigo ~ '-T[0-9]+-R[0-9]+$' AND a.codigo ~ '-A[0-9]+$' AND a.codigo = regexp_replace(r.codigo, '-R([0-9]+)$', '-A\\1')))) AS falta_act,
             (r.bibliografia IS NULL AND r.codigo !~ '-(PRES|VI)$') AS falta_bib
        FROM pipeline_recursos r
       WHERE r.propietario_id = $1 AND r.proyecto_id = $2 AND r.codigo IS NOT NULL AND r.plantilla IS NOT NULL
         AND r.estado IN ('POR_REVISAR','GENERADO','ERROR') AND r.contenido IS NOT NULL AND r.contenido <> 'null'::jsonb
         AND NOT COALESCE((to_jsonb(r) ->> 'aprobado_en')::timestamptz > r.actualizado_en, false)) x
     WHERE falta_act OR falta_bib ORDER BY unidad, tema, codigo`,
  // El contenido (JSON) de UN recurso, para editarlo: solo de esa persona y ese curso.
  pipeLeerContenido: `
    SELECT id, codigo, titulo, plantilla, estado, enlace_recurso AS "enlaceRecurso", imagen_url AS "imagenUrl", to_jsonb(r) -> 'contenido' AS contenido, actualizado_en AS "actualizadoEn",
           unidad, tema, formato, generador, -- con esto se sabe si la fila es de un video (esVideo)
           to_jsonb(r) ->> 'contenido_editado_en' AS "editadoEn",
           tipo_actividad AS "tipoActividad", actividad_guion AS "actividadGuion", actividad, bibliografia,
           to_jsonb(r) -> 'voz' AS voz, -- sql/052; sin la columna queda NULL
           (to_jsonb(r) ->> 'actividad_separada')::boolean AS "separadaManual", -- sql/055: NULL = sigue la matriz; true = dividida; false = unida
           alerta_actividad AS "alertaActividad", actividad_editado_en AS "actividadEditadoEn", bibliografia_editado_en AS "bibliografiaEditadoEn", (SELECT s.formacion FROM plantilla_subidas s WHERE s.nombre = coalesce(r.plantilla, r.actividad ->> 'plantilla')) AS formacion
      FROM pipeline_recursos r WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  // Guarda el contenido editado a mano (solo si el recurso ya tenía contenido y no está en proceso). $5 = versión esperada (editado_en como texto; '' = nunca editado; NULL = sin control): si no coincide no actualiza. No toca actualizado_en/secuencia: eso es del orden de los avisos de n8n.
  pipeContenidoGuardar: `
    UPDATE pipeline_recursos SET contenido = $4::jsonb, contenido_editado_en = now()
     WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3 AND contenido IS NOT NULL AND estado <> 'EN_PROCESO'
       AND ($5::text IS NULL OR date_trunc('milliseconds', contenido_editado_en) IS NOT DISTINCT FROM date_trunc('milliseconds', nullif($5::text, '')::timestamptz))
     RETURNING id, contenido_editado_en AS "editadoEn"`,
  // Parte extra editada a mano (actividad o bibliografía).
  pipeActividadGuardar: `
    UPDATE pipeline_recursos SET actividad = $4::jsonb, actividad_editado_en = now()
     WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3 AND actividad IS NOT NULL AND estado <> 'EN_PROCESO'
       AND ($5::text IS NULL OR date_trunc('milliseconds', actividad_editado_en) IS NOT DISTINCT FROM date_trunc('milliseconds', nullif($5::text, '')::timestamptz))
     RETURNING id, actividad_editado_en AS "editadoEn"`,
  pipeBibliografiaGuardar: `
    UPDATE pipeline_recursos SET bibliografia = $4::jsonb, bibliografia_editado_en = now()
     WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3 AND bibliografia IS NOT NULL AND estado <> 'EN_PROCESO'
       AND ($5::text IS NULL OR date_trunc('milliseconds', bibliografia_editado_en) IS NOT DISTINCT FROM date_trunc('milliseconds', nullif($5::text, '')::timestamptz))
     RETURNING id, bibliografia_editado_en AS "editadoEn"`,
  // Aprobar = pedir la publicación en Drive. Atómico: solo marca si hay contenido y no se está publicando ya (o la última orden lleva más de 15 minutos sin respuesta).
  // Resultado de publicar el entregable (H5P aparte): solo toca sus columnas, nunca el estado ni el enlace del recurso.
  pipeEntregableGuardar: `
    UPDATE pipeline_recursos SET entregable_estado = $4, enlace_entregable = coalesce($5, enlace_entregable), entregable_observaciones = $6, entregable_actualizado_en = now()
     WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  // Plantilla correcta del recurso (la de su asignación, que no sea de actividad ni de bibliografía); se usa si la fila quedó con la plantilla de la actividad.
  pipePlantillaAsignada: `
    SELECT a.plantilla FROM asignacion_variantes a
     WHERE a.propietario_id = $1 AND a.proyecto_id = $2 AND a.codigo = $3 AND a.estado = 'asignada' AND a.plantilla IS NOT NULL AND a.plantilla !~ '^(act|bib)-'
     LIMIT 1`,
  pipePlantillaCorregir: `UPDATE pipeline_recursos SET plantilla = $4 WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  // Formato del archivo del entregable ('h5p'|'html'), solo cuando el aviso lo trae junto con un enlace (sql/042).
  pipeEntregableFormatoGuardar: `UPDATE pipeline_recursos SET entregable_formato_archivo = $4 WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  pipeEntregableEnlace: `SELECT to_jsonb(r) ->> 'enlace_entregable' AS enlace, to_jsonb(r) ->> 'entregable_formato_archivo' AS formato FROM pipeline_recursos r WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  // «Dividir / Unir actividad» (sql/055): true = separada a mano; false = unida a mano. Solo si el recurso tiene actividad.
  pipeActividadSeparar: `UPDATE pipeline_recursos SET actividad_separada = $4 WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3 AND actividad IS NOT NULL RETURNING id`,
  pipeEntregableEnCurso: `UPDATE pipeline_recursos SET entregable_estado = 'EN_PROCESO', entregable_actualizado_en = now() WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  pipeAprobar: `
    -- «aprobadoAntes» va como texto (con microsegundos) para poder devolverla tal cual si n8n no recibe la orden
    WITH antes AS (SELECT aprobado_en AS previo FROM pipeline_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3 FOR UPDATE)
    UPDATE pipeline_recursos SET aprobado_en = now() FROM antes
     WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3 AND contenido IS NOT NULL
       AND (aprobado_en IS NULL OR aprobado_en <= actualizado_en OR aprobado_en < now() - interval '15 minutes')
    RETURNING id, codigo, titulo, unidad, plantilla, contenido, to_jsonb(pipeline_recursos) -> 'html_s3' AS "htmlS3", enlace_recurso AS "enlaceRecurso", estado, imagen_url AS "imagenUrl", actividad, bibliografia,
              to_jsonb(pipeline_recursos) ->> 'formato_archivo' AS "formatoArchivo", to_jsonb(pipeline_recursos) -> 'voz' AS voz,
              (to_jsonb(pipeline_recursos) ->> 'actividad_separada')::boolean AS "separadaManual", antes.previo::text AS "aprobadoAntes"`, // sin la columna (migración 040, 052 o 055 pendiente) queda NULL
  // ---- HTML en el S3 (sql/061): cada parte (recurso o entregable) se anota sin tocar la otra
  htmlS3Leer: `SELECT id, html_s3 AS "htmlS3" FROM pipeline_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND html_s3 IS NOT NULL`,
  htmlS3Guardar: `UPDATE pipeline_recursos SET html_s3 = COALESCE(html_s3, '{}'::jsonb) || $4::jsonb WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  // ---- voz de la indicación (sql/052)
  // Para la lista del curso: solo las filas que traen indicación; el texto sirve para saber si la voz está desactualizada.
  pipeVozResumen: `
    SELECT id, plantilla, actividad ->> 'plantilla' AS "actividadPlantilla", voz,
           contenido ->> 'indicacion' AS "indicacionRecurso", actividad #>> '{contenido,indicacion}' AS "indicacionActividad"
      FROM pipeline_recursos r
     WHERE propietario_id = $1 AND proyecto_id = $2
       AND (contenido ->> 'indicacion' IS NOT NULL OR actividad #>> '{contenido,indicacion}' IS NOT NULL)`,
  vozLeer: `SELECT to_jsonb(r) -> 'voz' AS voz FROM pipeline_recursos r WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  vozGuardar: `UPDATE pipeline_recursos SET voz = $4::jsonb WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  vozHtmls: `SELECT nombre, html FROM plantilla_subidas WHERE nombre = ANY($1::text[])`,
  // Revisión por comportamiento de cada variante (la hace el servicio de plantillas en Chrome).
  vozRevisiones: `SELECT plantilla, con_voz, conectable, tipo, ruta, boton, motivo, html_huella, error, revisado_en FROM plantilla_voz WHERE plantilla = ANY($1::text[])`,
  vozRevisionGuardar: `INSERT INTO plantilla_voz (plantilla, con_voz, conectable, tipo, ruta, boton, motivo, html_huella, error, revisado_en)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
    ON CONFLICT (plantilla) DO UPDATE SET con_voz = EXCLUDED.con_voz, conectable = EXCLUDED.conectable, tipo = EXCLUDED.tipo, ruta = EXCLUDED.ruta,
      boton = EXCLUDED.boton, motivo = EXCLUDED.motivo, html_huella = EXCLUDED.html_huella, error = EXCLUDED.error, revisado_en = now()`,
  // Imágenes de la última publicación (sql/041): contenido vigente + lista guardada. Se lee en el aviso GENERADO; sin la columna da error 42703 (se ignora).
  pipePartesLeer: `SELECT plantilla, contenido, actividad, bibliografia FROM pipeline_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  pipeImagenesLeer: `SELECT imagen_url, to_jsonb(r) -> 'contenido' AS contenido, actividad, bibliografia, imagenes_publicadas FROM pipeline_recursos r WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  // De la lista de URLs ($1 text[]), las que OTRA fila (otro recurso o curso; se excluye la actual: $2 propietario, $3 curso, $4 id) sigue usando.
  pipeImagenesEnUso: `
    SELECT u.url FROM unnest($1::text[]) AS u(url)
     WHERE EXISTS (
       SELECT 1 FROM pipeline_recursos r
        WHERE NOT (r.propietario_id = $2 AND r.proyecto_id = $3 AND r.id = $4)
          AND (strpos(coalesce(r.imagen_url, ''), u.url) > 0
            OR strpos(coalesce(r.actividad::text, ''), u.url) > 0
            OR strpos(coalesce(r.contenido::text, ''), u.url) > 0
            OR strpos(coalesce(r.bibliografia::text, ''), u.url) > 0
            OR strpos(coalesce(r.imagenes_publicadas::text, ''), u.url) > 0))`,
  pipeImagenesGuardar: `UPDATE pipeline_recursos SET imagenes_publicadas = $4::jsonb WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  // Formato del archivo publicado ('h5p'|'html'), solo cuando el aviso lo trae (sql/040).
  pipeFormatoArchivoGuardar: `UPDATE pipeline_recursos SET formato_archivo = $4 WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  // Regenerar: filas del curso (por código de posición) con su estado y plantilla, para validar la petición.
  pipeRegenerarLeer: `
    SELECT id, codigo, unidad, estado, plantilla, actualizado_en AS "actualizadoEn",
           (estado = 'EN_PROCESO' AND actualizado_en < now() - interval '30 minutes') AS vencida,
           to_jsonb(r) ->> 'plantilla_pendiente' AS "plantillaPendiente", -- sin la columna (migración 035 pendiente) queda NULL
           tema, formato, generador, con_actividad AS "conActividad", actividad IS NOT NULL AS "tieneActividad", estado_previo AS "estadoPrevio", ` + ACTIVIDAD_ASIGNADA + ` AS "actividadAsignada"
      FROM pipeline_recursos r WHERE propietario_id = $1 AND proyecto_id = $2 AND codigo = ANY($3::text[])`,
  // ---- la actividad de los videos (pipeline/actividad-video.js): su fila no es de H5P; el estado es el de la actividad y el del video está en videos_trabajos
  // Las filas del curso que no hace H5P (cuáles son videos con actividad lo decide el módulo). $3 = unidades (NULL = todas).
  actVideoFilas: `
    SELECT id, codigo, unidad, tema, formato, generador, estado, estado_previo AS "estadoPrevio", con_actividad AS "conActividad", actividad IS NOT NULL AS "tieneActividad", ` + ACTIVIDAD_ASIGNADA + ` AS "actividadAsignada"
      FROM pipeline_recursos r WHERE propietario_id = $1 AND proyecto_id = $2 AND codigo IS NOT NULL AND upper(coalesce(generador, '')) <> 'H5P' AND ($3::int[] IS NULL OR unidad = ANY($3::int[]))
     ORDER BY unidad NULLS LAST, tema NULLS LAST, codigo`,
  // Una sola, para saber si un aviso de n8n habla de la actividad de un video.
  actVideoFila: `
    SELECT id, codigo, unidad, tema, formato, generador, actividad IS NOT NULL AS "tieneActividad"
      FROM pipeline_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3 AND upper(coalesce(generador, '')) <> 'H5P'`,
  // ¿Queda algún recurso H5P por generar en esas unidades (o ninguna fila conocida, que n8n sí puede tener en la hoja)? $3 = unidades (NULL = todas), $4 = también los que fallaron.
  actVideoHayH5p: `
    SELECT (count(*) = 0 OR count(*) FILTER (WHERE estado IN ('PENDIENTE', 'EN_PROCESO') OR ($4::boolean AND estado = 'ERROR')) > 0) AS hay
      FROM pipeline_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND upper(coalesce(generador, '')) = 'H5P' AND ($3::int[] IS NULL OR unidad = ANY($3::int[]))`,
  // Marca EN_PROCESO la actividad de unos videos (como pipeRegenerarMarcar, pero vale también la que nunca se ha generado) y guarda a qué estado vuelve si no se hace.
  actVideoMarcar: `
    UPDATE pipeline_recursos SET estado_previo = CASE WHEN estado = 'EN_PROCESO' AND estado_previo IS NOT NULL THEN estado_previo
                                                      WHEN actividad IS NULL THEN CASE WHEN estado = 'ERROR' THEN 'ERROR' ELSE 'PENDIENTE' END
                                                      WHEN estado IN ('PENDIENTE', 'POR_REVISAR', 'GENERADO', 'ERROR') THEN estado ELSE 'POR_REVISAR' END,
           estado = 'EN_PROCESO', omision = NULL, actualizado_en = now()
     WHERE propietario_id = $1 AND proyecto_id = $2 AND id = ANY($3::text[])
       AND (estado <> 'EN_PROCESO' OR estado_previo IS NULL OR actualizado_en < now() - interval '30 minutes')
    RETURNING id`,
  // «Cambiar variante» (sql/035): estado de los recursos que se van a cambiar, la marca de plantilla pendiente y su limpieza cuando n8n confirma la plantilla nueva.
  varRecursosDe: `
    SELECT codigo, id, estado, plantilla,
           (estado = 'EN_PROCESO' AND actualizado_en > now() - interval '30 minutes') AS "enProceso",
           COALESCE((to_jsonb(r) ->> 'aprobado_en')::timestamptz > actualizado_en AND (to_jsonb(r) ->> 'aprobado_en')::timestamptz > now() - interval '15 minutes', false) AS publicando,
           to_jsonb(r) ->> 'plantilla_pendiente' AS pendiente, to_jsonb(r) #>> '{actividad,plantilla}' AS "actividadPlantilla", contenido IS NOT NULL AS "conContenido",
           generador, formato, con_actividad AS "conActividad", actividad IS NOT NULL AS "tieneActividad", estado_previo AS "estadoPrevio", unidad, id_base AS "idBase", variante
      FROM pipeline_recursos r WHERE propietario_id = $1 AND proyecto_id = $2 AND codigo = ANY($3::text[])`,
  varMarcar: `UPDATE pipeline_recursos SET plantilla_pendiente = $4 WHERE propietario_id = $1 AND proyecto_id = $2 AND codigo = $3 RETURNING id`,
  varLimpiar: `UPDATE pipeline_recursos SET plantilla_pendiente = NULL WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3 AND plantilla_pendiente = $4`,
  // Cambio de variante en dos pasos dentro de una transacción (la unicidad por unidad no es diferible: un intercambio exige liberar antes de asignar).
  varLiberar: `UPDATE asignacion_variantes SET plantilla_anterior = plantilla, plantilla = NULL, estado = 'pendiente', motivo = 'cambio_de_variante', repetida = false, actualizado = now()
     WHERE propietario_id = $1 AND proyecto_id = $2 AND codigo = ANY($3::text[]) AND plantilla IS NOT NULL`,
  varAsignar: `UPDATE asignacion_variantes SET plantilla = $4, estado = 'asignada', motivo = NULL, repetida = false, asignada_en = now(), actualizado = now()
     WHERE propietario_id = $1 AND proyecto_id = $2 AND codigo = $3`,
  // Variante de una ACTIVIDAD: puede repetirse en la unidad (como al repartirlas), así que va con su marca «repetida» en un solo paso.
  varAsignarActividad: `UPDATE asignacion_variantes SET plantilla_anterior = coalesce(plantilla, plantilla_anterior), plantilla = $4, estado = 'asignada', repetida = $5::boolean, motivo = $6, asignada_en = now(), actualizado = now()
     WHERE propietario_id = $1 AND proyecto_id = $2 AND codigo = $3`,
  // ---- Cursos que pasan sin plantillas (sql/084; pipeline/sin-plantillas.js)
  sinPlantillasLeer: `SELECT formacion FROM curso_sin_plantillas WHERE propietario_id = $1 AND proyecto_id = $2`,
  sinPlantillasPoner: `INSERT INTO curso_sin_plantillas (propietario_id, proyecto_id, formacion, puesta_por) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING formacion`,
  sinPlantillasQuitar: `DELETE FROM curso_sin_plantillas WHERE propietario_id = $1 AND proyecto_id = $2 RETURNING formacion`,
  // Al ponerla: lo que se hubiera repartido de otra formación queda pendiente, ya con la del curso ($3).
  sinPlantillasSoltar: `UPDATE asignacion_variantes SET plantilla_anterior = coalesce(plantilla, plantilla_anterior), plantilla = NULL, estado = 'pendiente', motivo = 'sin_variantes_de_la_formacion', formacion = $3, repetida = false, actualizado = now()
     WHERE propietario_id = $1 AND proyecto_id = $2 AND formacion <> $3`,
  // ¿Hay recursos por generar sin diseño? Mientras los haya tiene sentido ofrecerla (también para volver a ponerla si se quitó por error).
  sinPlantillasEsperan: `
    SELECT EXISTS (SELECT 1 FROM pipeline_recursos r WHERE r.propietario_id = $1 AND r.proyecto_id = $2 AND r.estado = 'PENDIENTE' AND upper(coalesce(r.generador, '')) = 'H5P'
      AND NOT EXISTS (SELECT 1 FROM asignacion_variantes a WHERE a.propietario_id = r.propietario_id AND a.proyecto_id = r.proyecto_id AND a.codigo = r.codigo AND a.estado = 'asignada')) AS esperan`,
  // Al quitarla: lo que siga sin diseño queda pendiente (sin estas filas, una unidad a medio elegir parecería completa y su matriz saldría sin plantillas).
  sinPlantillasPendientes: `
    INSERT INTO asignacion_variantes (propietario_id, proyecto_id, codigo, unidad, id_catalogo, id_base, categoria, formacion, estado, motivo)
    SELECT r.propietario_id, r.proyecto_id, r.codigo, r.unidad, concat_ws('-', r.id_base, r.variante), r.id_base, r.id_base, $3, 'pendiente', 'sin_variantes_de_la_formacion'
      FROM pipeline_recursos r JOIN plantilla_categorias k ON k.id = r.id_base AND k.tipo = 'recurso'
     WHERE r.propietario_id = $1 AND r.proyecto_id = $2 AND upper(coalesce(r.generador, '')) = 'H5P' AND r.codigo ~ '^U[0-9]{1,3}-(PRES|T[0-9]{1,2}-R[0-9]{1,3})$'
    ON CONFLICT (propietario_id, proyecto_id, codigo) DO NOTHING`,
  // «Generar» en uno de esos cursos: los recursos con diseño elegido y sin generar quedan marcados con él (la hoja de la matriz no lo tiene). $3 = unidades, $4 = también los que fallaron.
  sinPlantillasPorGenerar: `
    UPDATE pipeline_recursos r SET plantilla_pendiente = a.plantilla FROM asignacion_variantes a
     WHERE r.propietario_id = $1 AND r.proyecto_id = $2 AND r.unidad = ANY($3::int[]) AND upper(coalesce(r.generador, '')) = 'H5P' AND (r.estado = 'PENDIENTE' OR ($4::boolean AND r.estado = 'ERROR'))
       AND a.propietario_id = r.propietario_id AND a.proyecto_id = r.proyecto_id AND a.codigo = r.codigo AND a.estado = 'asignada'
    RETURNING r.codigo`,
  // Variantes de actividad de una formación, con su tipo: en esos cursos nadie leyó de la estructura de qué tipo es cada actividad, así que se elige entre todas.
  asignElegiblesActividad: `
    SELECT s.nombre, s.formacion, s.calificable, pc.categoria, k.nombre AS "categoriaNombre",
           coalesce((SELECT h.estado FROM plantilla_historial h WHERE h.plantilla = 'pub-' || s.nombre ORDER BY h.creado DESC, h.id DESC LIMIT 1), 'revision') AS ultimo
      FROM plantilla_categoria pc JOIN plantilla_subidas s ON s.nombre = pc.plantilla JOIN plantilla_categorias k ON k.id = pc.categoria
     WHERE k.tipo = 'actividad' AND s.formacion = $1 AND s.archivada_en IS NULL ORDER BY pc.categoria, s.creado, s.nombre`,
  // Marca EN_PROCESO sin tocar enlace_recurso, imagen_url, consumo ni contenido; actualizado_en = ahora para que el vencimiento (30 min) cuente desde aquí.
  // Uno que nunca se ha generado solo se pide por aquí en un curso sin plantillas, cuando se le eligió su diseño.
  pipeRegenerarMarcar: `
    UPDATE pipeline_recursos SET estado_previo = CASE WHEN estado <> 'EN_PROCESO' THEN estado WHEN contenido IS NOT NULL THEN 'POR_REVISAR'
                                                      WHEN enlace_recurso IS NOT NULL AND enlace_recurso <> '' THEN 'GENERADO' ELSE 'ERROR' END,
           estado = 'EN_PROCESO', actualizado_en = now()
     WHERE propietario_id = $1 AND proyecto_id = $2 AND id = ANY($3::text[])
       AND (estado IN ('POR_REVISAR','GENERADO','ERROR') OR (estado = 'PENDIENTE' AND plantilla_pendiente IS NOT NULL) OR (estado = 'EN_PROCESO' AND actualizado_en < now() - interval '30 minutes'))
    RETURNING id`,
  // Qué partes se regeneran de cada fila ($3 ids, $4 partes de cada una como JSON: un arreglo o null = todo). Sin la columna (migración 039 pendiente) falla y se ignora.
  pipeRegenerarPartes: `
    UPDATE pipeline_recursos r SET regenerando_partes = CASE WHEN jsonb_typeof(x.p) = 'array' THEN ARRAY(SELECT jsonb_array_elements_text(x.p)) ELSE NULL END
      FROM (SELECT unnest($3::text[]) AS id, unnest($4::text[])::jsonb AS p) x
     WHERE r.propietario_id = $1 AND r.proyecto_id = $2 AND r.id = x.id`,
  pipeRegenerarRevertir: `
    UPDATE pipeline_recursos r SET estado = x.estado, actualizado_en = x.act, estado_previo = NULL
      FROM (SELECT unnest($3::text[]) AS id, unnest($4::text[]) AS estado, unnest($5::timestamptz[]) AS act) x
     WHERE r.propietario_id = $1 AND r.proyecto_id = $2 AND r.id = x.id AND r.estado = 'EN_PROCESO'`,
  // n8n omitió o terminó sin procesar filas marcadas por «regenerar»: vuelven a su estado anterior con una observación.
  pipeRegenerarRestaurar: `
    UPDATE pipeline_recursos SET estado = estado_previo, estado_previo = NULL, observaciones = $4
     WHERE propietario_id = $1 AND proyecto_id = $2 AND id = ANY($3::text[]) AND estado = 'EN_PROCESO' AND estado_previo IS NOT NULL
       AND ($5::timestamptz IS NULL OR actualizado_en <= $5)
    RETURNING id, codigo`,
  // Cola de «regenerar» (ver sql/027): códigos que esperan a que termine la corrida H5P en curso.
  // $3 = jsonb [{codigo, partes|null (todo), imagenes|null}] sin códigos repetidos; si el código ya esperaba se combina (todo gana; si no, unión de partes e imágenes).
  colaAgregar: `
    INSERT INTO regenerar_cola (propietario_id, proyecto_id, codigo, pedido_por, partes, imagenes)
    SELECT $1::uuid, $2::text, x->>'codigo', $4::uuid, nullif(x->'partes', 'null'::jsonb), nullif(x->'imagenes', 'null'::jsonb) FROM jsonb_array_elements($3::jsonb) x
    ON CONFLICT (propietario_id, proyecto_id, codigo) DO UPDATE SET
      partes = CASE WHEN regenerar_cola.partes IS NULL OR EXCLUDED.partes IS NULL THEN NULL
                    ELSE (SELECT jsonb_agg(DISTINCT e) FROM jsonb_array_elements(regenerar_cola.partes || EXCLUDED.partes) e) END,
      imagenes = CASE WHEN regenerar_cola.partes IS NULL OR EXCLUDED.partes IS NULL THEN NULL
                      WHEN regenerar_cola.imagenes IS NULL THEN EXCLUDED.imagenes
                      WHEN EXCLUDED.imagenes IS NULL THEN regenerar_cola.imagenes
                      ELSE (SELECT jsonb_agg(DISTINCT e) FROM jsonb_array_elements(regenerar_cola.imagenes || EXCLUDED.imagenes) e) END`,
  colaListar: `SELECT codigo, partes, imagenes FROM regenerar_cola WHERE propietario_id = $1 AND proyecto_id = $2 ORDER BY pedido_en, codigo`,
  // Cursos con algo esperando en la cola (revisión periódica: ver revisarColasRegenerar).
  colaCursos: `SELECT DISTINCT propietario_id AS "propietarioId", proyecto_id AS "proyectoId" FROM regenerar_cola`,
  // Lo vigente de los recursos que se regeneran por partes (contenido editado incluido).
  pipeRegenerarActual: `
    SELECT codigo, contenido, actividad, bibliografia, imagen_url AS "imagenUrl"
      FROM pipeline_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND codigo = ANY($3::text[])`,
  colaQuitar: `DELETE FROM regenerar_cola WHERE propietario_id = $1 AND proyecto_id = $2 AND codigo = ANY($3::text[])`,
  colaReclamar: `DELETE FROM regenerar_cola WHERE propietario_id = $1 AND proyecto_id = $2 AND codigo = ANY($3::text[]) RETURNING codigo`,
  pipeRegenerarPendientes: `
    SELECT id, codigo FROM pipeline_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND estado = 'EN_PROCESO' AND estado_previo IS NOT NULL`,
  pipeAprobarRevertir: `UPDATE pipeline_recursos SET aprobado_en = $4::timestamptz WHERE propietario_id = $1 AND proyecto_id = $2 AND id = $3`,
  pipeLeerEjecuciones: `
    SELECT etapa, ejecucion_id AS "ejecucionId", estado, maximo, plan, resumen, iniciado_en AS "iniciadoEn",
           ultimo_evento_en AS "ultimoEventoEn", terminado_en AS "terminadoEn",
           (estado = 'en_curso' AND ultimo_evento_en < now() - interval '15 minutes') AS "sinRespuesta"
      FROM pipeline_ejecuciones WHERE propietario_id = $1 AND proyecto_id = $2 ORDER BY ultimo_evento_en DESC LIMIT 20`,
  // Vista global (administración): una fila por curso que tenga algo del pipeline, solo cifras. El nombre del curso sale de proyectos,
  // que la política RLS entrega a quien tiene proyectos.ver_todos (por eso se consulta dentro de conUsuario).
  pipeResumenGlobal: `
    WITH cursos AS (
      SELECT propietario_id, proyecto_id FROM pipeline_matrices
      UNION SELECT propietario_id, proyecto_id FROM pipeline_recursos
      UNION SELECT propietario_id, proyecto_id FROM pipeline_ejecuciones
    )
    SELECT c.proyecto_id AS id, c.propietario_id, u.nombre AS responsable, u.correo, p.curso, p.programa,
      (SELECT count(*) FROM pipeline_matrices m WHERE m.propietario_id = c.propietario_id AND m.proyecto_id = c.proyecto_id AND m.estado IN ('creada','omitida','reemplazada','actualizada'))::int AS "matricesListas",
      (SELECT count(*) FROM pipeline_matrices m WHERE m.propietario_id = c.propietario_id AND m.proyecto_id = c.proyecto_id AND m.estado = 'error')::int AS "matricesError",
      (SELECT count(*) FROM pipeline_recursos r WHERE r.propietario_id = c.propietario_id AND r.proyecto_id = c.proyecto_id)::int AS recursos,
      (SELECT count(*) FROM pipeline_recursos r WHERE r.propietario_id = c.propietario_id AND r.proyecto_id = c.proyecto_id AND r.estado = 'GENERADO')::int AS generados,
      (SELECT count(*) FROM pipeline_recursos r WHERE r.propietario_id = c.propietario_id AND r.proyecto_id = c.proyecto_id AND r.estado = 'ERROR')::int AS errores,
      (SELECT count(*) FROM pipeline_matrices m WHERE m.propietario_id = c.propietario_id AND m.proyecto_id = c.proyecto_id AND m.estado = 'generando' AND m.actualizado_en >= now() - interval '15 minutes')::int
        + (SELECT count(*) FROM pipeline_ejecuciones e WHERE e.propietario_id = c.propietario_id AND e.proyecto_id = c.proyecto_id AND e.estado = 'en_curso' AND e.ultimo_evento_en >= now() - interval '15 minutes')::int AS "enCurso",
      (SELECT count(*) FROM pipeline_matrices m WHERE m.propietario_id = c.propietario_id AND m.proyecto_id = c.proyecto_id AND m.estado = 'generando' AND m.actualizado_en < now() - interval '15 minutes')::int
        + (SELECT count(*) FROM pipeline_ejecuciones e WHERE e.propietario_id = c.propietario_id AND e.proyecto_id = c.proyecto_id AND e.estado = 'en_curso' AND e.ultimo_evento_en < now() - interval '15 minutes')::int
        + (SELECT count(*) FROM pipeline_recursos r WHERE r.propietario_id = c.propietario_id AND r.proyecto_id = c.proyecto_id AND r.estado = 'EN_PROCESO' AND r.actualizado_en < now() - interval '30 minutes')::int AS "sinRespuesta",
      greatest(
        (SELECT max(actualizado_en) FROM pipeline_matrices m WHERE m.propietario_id = c.propietario_id AND m.proyecto_id = c.proyecto_id),
        (SELECT max(actualizado_en) FROM pipeline_recursos r WHERE r.propietario_id = c.propietario_id AND r.proyecto_id = c.proyecto_id),
        (SELECT max(ultimo_evento_en) FROM pipeline_ejecuciones e WHERE e.propietario_id = c.propietario_id AND e.proyecto_id = c.proyecto_id)) AS actividad
    FROM cursos c
    JOIN usuarios u ON u.id = c.propietario_id
    LEFT JOIN proyectos p ON p.propietario_id = c.propietario_id AND p.id = c.proyecto_id
    ORDER BY actividad DESC NULLS LAST
    LIMIT 500`,
  // Avisos que Praxia recibió pero no pudo atribuir a ningún curso (huérfanos) o que rechazó, para que alguien los revise.
  pipeAvisosProblema: `
    SELECT evento_id AS "eventoId", recibido, tipo, etapa, proyecto_id AS "proyectoId", ejecucion_id AS "ejecucionId", resultado, motivo
      FROM pipeline_eventos WHERE resultado IN ('huerfano','rechazado') ORDER BY recibido DESC LIMIT 50`,
  pipeAvisosConteo: `
    SELECT count(*) FILTER (WHERE resultado = 'aplicado')::int AS aplicados,
           count(*) FILTER (WHERE resultado = 'huerfano')::int AS huerfanos,
           count(*) FILTER (WHERE resultado = 'rechazado')::int AS rechazados,
           max(recibido) AS "ultimoAviso"
      FROM pipeline_eventos WHERE recibido > now() - interval '24 hours'`,
  // ---- categorías de las plantillas HTML (para n8n)
  categoriasListar: `SELECT id, nombre, tipo FROM plantilla_categorias ORDER BY id`,
  categoriasAsignaciones: `SELECT plantilla, categoria FROM plantilla_categoria ORDER BY plantilla`,
  formacionesListar: `SELECT categoria, formacion, prioridad FROM plantilla_categoria_formacion ORDER BY categoria, formacion`,
  formacionesBorrar: `DELETE FROM plantilla_categoria_formacion WHERE categoria = $1`,
  formacionPoner: `INSERT INTO plantilla_categoria_formacion (categoria, formacion, prioridad) VALUES ($1, $2, $3)`,
  categoriaSiguiente: `SELECT siguiente_variante FROM plantilla_categorias WHERE id = $1`,
  // Contador de una formación dentro de una categoría compartida (se crea al primer uso).
  categoriaSiguienteFormacion: `SELECT coalesce((SELECT siguiente FROM plantilla_categoria_contador WHERE categoria = $1 AND formacion = $2), 1) AS siguiente_variante`,
  categoriaSiguienteVarianteFormacion: `INSERT INTO plantilla_categoria_contador (categoria, formacion, siguiente) VALUES ($1, $2, 2)
     ON CONFLICT (categoria, formacion) DO UPDATE SET siguiente = plantilla_categoria_contador.siguiente + 1 RETURNING siguiente - 1 AS n`,
  categoriaSiguienteVariante: `UPDATE plantilla_categorias SET siguiente_variante = siguiente_variante + 1 WHERE id = $1 RETURNING siguiente_variante - 1 AS n`,
  actividadSiguiente: `INSERT INTO plantilla_actividad_contador (categoria, formacion, calificable, siguiente) VALUES ($1, $2, $3, 2)
     ON CONFLICT (categoria, formacion, calificable) DO UPDATE SET siguiente = plantilla_actividad_contador.siguiente + 1 RETURNING siguiente - 1 AS n`,
  actividadSiguienteVer: `SELECT coalesce((SELECT siguiente FROM plantilla_actividad_contador WHERE categoria = $1 AND formacion = $2 AND calificable = $3), 1) AS n`,
  // Reinicio de la numeración cuando un grupo de variantes se queda sin ninguna subida (ver reiniciarNumeracionSiVacia en rutas.js).
  subidaHayNombre: `SELECT 1 FROM plantilla_subidas WHERE nombre ~ $1 LIMIT 1`,
  categoriaReiniciar: `UPDATE plantilla_categorias SET siguiente_variante = 1 WHERE id = $1`,
  categoriaReiniciarFormacion: `UPDATE plantilla_categoria_contador SET siguiente = 1 WHERE categoria = $1 AND formacion = $2`,
  actividadReiniciar: `UPDATE plantilla_actividad_contador SET siguiente = 1 WHERE categoria = $1 AND formacion = $2 AND calificable = $3`,
  // Si un nombre se va a volver a usar, lo que quedó en el historial con ese nombre (de una variante eliminada) se aparta para que la nueva no herede su revisión.
  // No se borra: queda registrado con el nombre terminado en «-x<fecha>». $1 = clave del historial («pub-…»), $2 = nombre; no hace nada si ese nombre existe.
  historialLiberar: `UPDATE plantilla_historial SET plantilla = plantilla || '-x' || floor(extract(epoch FROM now()))::text
                       WHERE plantilla = $1 AND NOT EXISTS (SELECT 1 FROM plantilla_subidas WHERE nombre = $2)`,
  categoriaCrear: `INSERT INTO plantilla_categorias (id, nombre, tipo) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING RETURNING id`,
  categoriaRenombrar: `UPDATE plantilla_categorias SET nombre = coalesce($2, nombre), tipo = coalesce($3, tipo) WHERE id = $1 RETURNING id`,
  categoriaBorrar: `DELETE FROM plantilla_categorias WHERE id = $1 RETURNING id`,
  categoriaAsignar: `INSERT INTO plantilla_categoria (plantilla, categoria) VALUES ($1, $2) ON CONFLICT (plantilla) DO UPDATE SET categoria = EXCLUDED.categoria, actualizado = now()`,
  categoriaQuitar: `DELETE FROM plantilla_categoria WHERE plantilla = $1`,
  // ---- plantillas HTML subidas desde la pantalla
  // Las columnas se leen directamente: pasar la fila por to_jsonb convertía también el HTML de cada plantilla (segundos con cientos de plantillas).
  subidasListar: `SELECT nombre, subida_nombre AS por, subida_por, creado, esquema, formacion, calificable, archivada_en, archivada_por, actualizado, reemplazada_nombre AS reemplazada_por_nombre, reemplazada_en, coalesce(es_ejemplo, false) AS ejemplo FROM plantilla_subidas ORDER BY nombre`,
  // Taller de plantillas (migración 045): borradores por persona; cada consulta exige el propietario.
  borradorCrear: `INSERT INTO plantilla_borradores (propietario_id, nombre, base, html_crudo, recurso_codigo) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
  borradorListar: `SELECT id, nombre, base, recurso_codigo AS "recurso", aprobada_en AS "aprobadaEn", actualizado_en AS "actualizadoEn", jsonb_array_length(historial) AS mensajes FROM plantilla_borradores WHERE propietario_id = $1 ORDER BY actualizado_en DESC LIMIT 100`,
  borradorLeer: `SELECT id, nombre, base, recurso_codigo AS "recurso", aprobada_en AS "aprobadaEn", aplicada_en AS "aplicadaEn", creado_en AS "creadoEn", html_crudo AS "htmlCrudo", historial, actualizado_en AS "actualizadoEn", to_jsonb(b) ->> 'proyecto_id' AS "proyecto", to_jsonb(b) ->> 'recurso_id' AS "recursoId", to_jsonb(b) ->> 'parte' AS "parte", to_jsonb(b) -> 'recurso_version' AS "version" FROM plantilla_borradores b WHERE propietario_id = $1 AND id = $2`, // sin las columnas de sql/053 quedan NULL
  borradorRecursoMarcar: `UPDATE plantilla_borradores SET proyecto_id = $3, recurso_id = $4, parte = $5, recurso_version = $6::jsonb WHERE propietario_id = $1 AND id = $2`,
  borradorGuardar: `UPDATE plantilla_borradores SET html_crudo = $3, historial = $4::jsonb, aprobada_en = CASE WHEN html_crudo IS DISTINCT FROM $3 THEN NULL ELSE aprobada_en END, actualizado_en = now() WHERE propietario_id = $1 AND id = $2 RETURNING actualizado_en AS "actualizadoEn"`,
  borradorRenombrar: `UPDATE plantilla_borradores SET nombre = $3, actualizado_en = now() WHERE propietario_id = $1 AND id = $2`,
  borradorAprobar: `UPDATE plantilla_borradores SET aprobada_en = CASE WHEN $3 THEN now() ELSE NULL END WHERE propietario_id = $1 AND id = $2`,
  borradorAplicado: `UPDATE plantilla_borradores SET aprobada_en = now(), aplicada_en = now() WHERE propietario_id = $1 AND id = $2`,
  versionGuardar: `INSERT INTO plantilla_versiones (nombre, html_crudo, reemplazada_por, reemplazada_nombre, borrador_id) VALUES ($1, $2, $3, $4, $5)`,
  versionesListar: `SELECT id::int AS id, reemplazada_nombre AS por, reemplazada_en AS en FROM plantilla_versiones WHERE nombre = $1 ORDER BY reemplazada_en DESC, id DESC`,
  versionLeer: `SELECT html_crudo FROM plantilla_versiones WHERE nombre = $1 AND id = $2`,
  versionesPodar: `DELETE FROM plantilla_versiones WHERE nombre = $1 AND id NOT IN (SELECT id FROM plantilla_versiones WHERE nombre = $1 ORDER BY reemplazada_en DESC, id DESC LIMIT 10)`,
  // Las versiones siguen a su plantilla al moverla; al volver a usar un nombre, las de la plantilla anterior se apartan (como historialLiberar).
  versionesRenombrar: `UPDATE plantilla_versiones SET nombre = $2 WHERE nombre = $1`,
  versionesLiberar: `UPDATE plantilla_versiones SET nombre = nombre || '-x' || floor(extract(epoch FROM now()))::text
                       WHERE nombre = $1 AND NOT EXISTS (SELECT 1 FROM plantilla_subidas WHERE nombre = $1)`,
  // Bloquea la plantilla mientras se reemplaza. «cambiada»: la reemplazaron después de la fecha $2 (lo que la persona tenía abierto).
  subidaBloquear: `SELECT html_crudo, reemplazada_nombre AS por, reemplazada_en AS en, coalesce(date_trunc('milliseconds', reemplazada_en) > date_trunc('milliseconds', $2::timestamptz), false) AS cambiada
                     FROM plantilla_subidas WHERE nombre = $1 FOR UPDATE`,
  subidaUso: `
    WITH usos AS (
      -- la variante de actividad se asigna como U1-T1-A1 y es la del recurso U1-T1-R1: se cuenta una sola vez
      SELECT propietario_id, proyecto_id, regexp_replace(codigo, '-A([0-9]+)$', '-R\\1') AS recurso FROM asignacion_variantes WHERE plantilla = $1 AND estado = 'asignada'
      UNION
      SELECT propietario_id, proyecto_id, coalesce(codigo, id) FROM pipeline_recursos WHERE plantilla = $1 OR actividad->>'plantilla' = $1 OR bibliografia->>'plantilla' = $1
    )
    SELECT count(DISTINCT (propietario_id, proyecto_id))::int AS cursos, count(*)::int AS recursos FROM usos`,
  // Uso de un grupo entero, para confirmar «Archivar todas» y «Eliminar en bloque»: mismas reglas que subidaUso y en una sola consulta.
  // $1 categoría o null; $2 'activas' | 'archivadas' | 'todas'.
  subidasUsoTotal: `
    WITH grupo AS (
      SELECT s.nombre FROM plantilla_subidas s LEFT JOIN plantilla_categoria pc ON pc.plantilla = s.nombre
       WHERE ($1::text IS NULL OR pc.categoria = $1::text) AND ($2::text = 'todas' OR ($2::text = 'archivadas') = (s.archivada_en IS NOT NULL))
    ), usos AS (
      SELECT a.propietario_id, a.proyecto_id, regexp_replace(a.codigo, '-A([0-9]+)$', '-R\\1') AS recurso, a.plantilla
        FROM asignacion_variantes a JOIN grupo g ON g.nombre = a.plantilla WHERE a.estado = 'asignada'
      UNION ALL
      SELECT r.propietario_id, r.proyecto_id, coalesce(r.codigo, r.id), g.nombre
        FROM pipeline_recursos r
        CROSS JOIN LATERAL (VALUES (r.plantilla), (r.actividad->>'plantilla'), (r.bibliografia->>'plantilla')) v(plantilla)
        JOIN grupo g ON g.nombre = v.plantilla
    )
    SELECT (SELECT count(*) FROM grupo)::int AS plantillas, count(DISTINCT plantilla)::int AS "enUso",
           count(DISTINCT (propietario_id, proyecto_id))::int AS cursos, count(DISTINCT (propietario_id, proyecto_id, recurso))::int AS recursos
      FROM usos`,
  // ---- resultados guardados de «Generar rúbrica» y «Guía de la asignatura» (sql/058): por persona
  resultadoCrear: `INSERT INTO resultados (propietario_id, tipo, titulo, datos) VALUES ($1, $2, $3, $4::jsonb)`,
  resultadosPodar: `DELETE FROM resultados WHERE propietario_id = $1 AND tipo = $2 AND id NOT IN (SELECT id FROM resultados WHERE propietario_id = $1 AND tipo = $2 ORDER BY creado_en DESC, id LIMIT 30)`,
  resultadosListar: `SELECT id, tipo, titulo, creado_en AS "creadoEn", CASE WHEN tipo = 'guia' THEN datos - 'html' ELSE datos END AS datos
                       FROM resultados WHERE propietario_id = $1 AND tipo = $2 ORDER BY creado_en DESC, id LIMIT 30`,
  resultadoLeer: `SELECT id, tipo, titulo, creado_en AS "creadoEn", datos FROM resultados WHERE propietario_id = $1 AND id = $2`,
  resultadoBorrar: `DELETE FROM resultados WHERE propietario_id = $1 AND id = $2 RETURNING id`,
  borradorEliminar: `DELETE FROM plantilla_borradores WHERE propietario_id = $1 AND id = $2`,
  // Sustento epistemológico (migración 050): por persona, syllabus y unidad; cada consulta exige el propietario.
  sustentoListar: `SELECT unidad, resultado, avisos, actualizado_en AS "actualizadoEn" FROM sustentos WHERE propietario_id = $1 AND proyecto = $2 ORDER BY unidad`,
  sustentoGuardar: `INSERT INTO sustentos (propietario_id, proyecto, unidad, curso, resultado, avisos) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)
    ON CONFLICT (propietario_id, proyecto, unidad) DO UPDATE SET curso = EXCLUDED.curso, resultado = EXCLUDED.resultado, avisos = EXCLUDED.avisos, actualizado_en = now()`,
  sustentoProyectos: `SELECT proyecto, max(curso) AS curso, count(*)::int AS unidades, max(actualizado_en) AS "actualizadoEn" FROM sustentos WHERE propietario_id = $1 GROUP BY proyecto ORDER BY 4 DESC LIMIT 100`,
  subidasNombres: `SELECT nombre FROM plantilla_subidas WHERE archivada_en IS NULL ORDER BY nombre`,
  subidaHtml: `SELECT html FROM plantilla_subidas WHERE nombre = $1`,
  subidaCrudo: `SELECT html_crudo FROM plantilla_subidas WHERE nombre = $1`,
  // Descarga masiva: cada subida con su original, categoría, formación, tipo de actividad y último estado de revisión.
  subidasMasivas: `SELECT s.nombre, s.html_crudo, s.formacion, s.calificable, to_jsonb(s.archivada_en) #>> '{}' AS archivada_en, -- to_jsonb solo de la fecha: el mismo texto de antes sin convertir la fila
      s.actualizado, pc.categoria, c.nombre AS categoria_nombre, c.tipo,
      coalesce((SELECT h.estado FROM plantilla_historial h WHERE h.plantilla = 'pub-' || s.nombre ORDER BY h.creado DESC, h.id DESC LIMIT 1), 'revision') AS estado,
      (SELECT count(*)::int FROM plantilla_categoria_formacion f WHERE f.categoria = pc.categoria) AS formaciones
    FROM plantilla_subidas s LEFT JOIN plantilla_categoria pc ON pc.plantilla = s.nombre LEFT JOIN plantilla_categorias c ON c.id = pc.categoria
    WHERE ($1::text IS NULL OR c.tipo = $1::text) AND ($2::text IS NULL OR pc.categoria = $2::text) ORDER BY pc.categoria, s.nombre`,
  subidaCrear: `INSERT INTO plantilla_subidas (nombre, html_crudo, html, subida_por, subida_nombre, esquema, formacion, calificable) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8) ON CONFLICT (nombre) DO NOTHING RETURNING nombre`,
  subidaReemplazar: `UPDATE plantilla_subidas SET html_crudo = $2, html = $3, reemplazada_por = $4, reemplazada_nombre = $5, reemplazada_en = now(), esquema = $6::jsonb, formacion = coalesce($7, formacion), calificable = coalesce($8, calificable), actualizado = now() WHERE nombre = $1 RETURNING nombre`,
  esquemaReferencia: `SELECT s.nombre, s.esquema FROM plantilla_subidas s JOIN plantilla_categoria pc ON pc.plantilla = s.nombre
     WHERE pc.categoria = $1 AND s.archivada_en IS NULL AND s.esquema IS NOT NULL AND s.nombre <> $2 AND ($3::text IS NULL OR s.formacion = $3::text) AND ($4::boolean IS NULL OR s.calificable = $4::boolean) ORDER BY s.creado, s.nombre LIMIT 1`,
  // Referencia para el reemplazo en masa: variantes del grupo que NO se reemplazan (nombres en $2, un arreglo)
  esquemaReferenciaFuera: `SELECT s.nombre, s.esquema FROM plantilla_subidas s JOIN plantilla_categoria pc ON pc.plantilla = s.nombre
     WHERE pc.categoria = $1 AND s.archivada_en IS NULL AND s.esquema IS NOT NULL AND s.nombre <> ALL($2::text[]) AND ($3::text IS NULL OR s.formacion = $3::text) AND ($4::boolean IS NULL OR s.calificable = $4::boolean) ORDER BY s.creado, s.nombre LIMIT 1`,
  estadosListar: `SELECT DISTINCT ON (plantilla) plantilla, estado, creado FROM plantilla_historial ORDER BY plantilla, creado DESC, id DESC`,
  subidaEsquema: `SELECT esquema, formacion, calificable FROM plantilla_subidas WHERE nombre = $1`,
  subidaFormacionPoner: `UPDATE plantilla_subidas SET formacion = $2 WHERE nombre = $1`,
  subidaCalificablePoner: `UPDATE plantilla_subidas SET calificable = $2 WHERE nombre = $1`,
  subidaDueno: `SELECT subida_por FROM plantilla_subidas WHERE nombre = $1`,
  subidaRenombrar: `UPDATE plantilla_subidas SET nombre = $2, actualizado = now() WHERE nombre = $1 RETURNING nombre`,
  historialRenombrar: `UPDATE plantilla_historial SET plantilla = $2 WHERE plantilla = $1`,
  subidaBorrar: `DELETE FROM plantilla_subidas WHERE nombre = $1 RETURNING nombre`,
  // ---- asignación de variantes por curso (sql/005): las reparte Praxia entre las aprobadas de la formación, sin repetir en el curso
  asignElegibles: `
    SELECT s.nombre, s.formacion, s.calificable, s.creado,
           coalesce((SELECT h.estado FROM plantilla_historial h WHERE h.plantilla = 'pub-' || s.nombre ORDER BY h.creado DESC, h.id DESC LIMIT 1), 'revision') AS ultimo
      FROM plantilla_categoria pc JOIN plantilla_subidas s ON s.nombre = pc.plantilla
     WHERE pc.categoria = $1 AND s.archivada_en IS NULL ORDER BY s.creado, s.nombre`,
  asignUsadas: `SELECT coalesce(unidad, -1) AS unidad, plantilla, count(*)::int AS veces, bool_or(NOT repetida) AS original FROM asignacion_variantes WHERE propietario_id = $1 AND proyecto_id = $2 AND categoria = $3 AND plantilla IS NOT NULL GROUP BY coalesce(unidad, -1), plantilla`,
  asignExistentes: `
    SELECT codigo, unidad, id_catalogo, id_base, categoria, formacion, plantilla, plantilla_anterior, estado, motivo, repetida, asignada_en FROM asignacion_variantes
     WHERE propietario_id = $1 AND proyecto_id = $2 AND codigo = ANY($3::text[])`,
  categoriasNombres: `SELECT id, nombre FROM plantilla_categorias WHERE id = ANY($1::text[])`,
  asignConsultar: `
    SELECT codigo, unidad, id_catalogo, id_base, categoria, formacion, plantilla, plantilla_anterior, estado, motivo, repetida, asignada_en FROM asignacion_variantes
     WHERE propietario_id = $1 AND proyecto_id = $2 AND ($3::integer IS NULL OR unidad = $3) AND ($4::text[] IS NULL OR codigo = ANY($4::text[])) ORDER BY unidad, codigo`,
  asignGuardar: `
    INSERT INTO asignacion_variantes (propietario_id, proyecto_id, codigo, unidad, id_catalogo, id_base, categoria, formacion, plantilla, plantilla_anterior, estado, motivo, trabajo_id, repetida, asignada_en)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, CASE WHEN $11 = 'asignada' THEN now() END)
    ON CONFLICT (propietario_id, proyecto_id, codigo) DO UPDATE SET unidad = EXCLUDED.unidad, id_catalogo = EXCLUDED.id_catalogo, id_base = EXCLUDED.id_base, categoria = EXCLUDED.categoria,
      formacion = EXCLUDED.formacion, plantilla = EXCLUDED.plantilla, plantilla_anterior = EXCLUDED.plantilla_anterior, estado = EXCLUDED.estado, motivo = EXCLUDED.motivo,
      trabajo_id = EXCLUDED.trabajo_id, repetida = EXCLUDED.repetida, asignada_en = CASE WHEN EXCLUDED.estado = 'asignada' THEN now() ELSE asignacion_variantes.asignada_en END, actualizado = now()`,
  // Si una plantilla se elimina o se mueve de categoría, o su categoría se elimina, lo asignado con ella queda INVÁLIDO (no se reasigna solo).
  // Las subidas candidatas a eliminar en bloque, con la categoría en la que están (null = sin categoría). $1: categoría o null; $2: solo las archivadas.
  subidasParaEliminar: `SELECT s.nombre, pc.categoria FROM plantilla_subidas s LEFT JOIN plantilla_categoria pc ON pc.plantilla = s.nombre
     WHERE ($1::text IS NULL OR pc.categoria = $1::text) AND (NOT $2::boolean OR s.archivada_en IS NOT NULL) ORDER BY s.nombre`,
  // ---- banco de íconos
  icoUpsert: `INSERT INTO banco_iconos (id, tipo, svg, viewbox, hash, categoria, subcategoria, nombre_es, nombre_en, etiquetas_es, etiquetas_en, descripcion, prompt, estilo, tonos, conjunto, subido_nombre)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text[], $11::text[], $12, $13, $14, $15, $16, $17)
     ON CONFLICT (id) DO UPDATE SET tipo = EXCLUDED.tipo, svg = EXCLUDED.svg, viewbox = EXCLUDED.viewbox, hash = EXCLUDED.hash, categoria = EXCLUDED.categoria, subcategoria = EXCLUDED.subcategoria,
       nombre_es = EXCLUDED.nombre_es, nombre_en = EXCLUDED.nombre_en, etiquetas_es = EXCLUDED.etiquetas_es, etiquetas_en = EXCLUDED.etiquetas_en, descripcion = EXCLUDED.descripcion, prompt = EXCLUDED.prompt,
       estilo = EXCLUDED.estilo, tonos = EXCLUDED.tonos, conjunto = EXCLUDED.conjunto, subido_nombre = EXCLUDED.subido_nombre, actualizado = now()
     RETURNING (xmax = 0) AS creado, (archivado_en IS NOT NULL) AS archivado`,
  icoDuplicado: `SELECT id FROM banco_iconos WHERE tipo = $1 AND hash = $2 AND id <> $3 AND archivado_en IS NULL LIMIT 1`,
  icoUno: `SELECT * FROM banco_iconos WHERE id = $1`,
  icoListar: `SELECT id, tipo, svg, categoria, subcategoria, nombre_es, nombre_en, etiquetas_es, etiquetas_en, descripcion, prompt, estilo, tonos, conjunto, subido_nombre, archivado_en, actualizado, count(*) OVER() AS total
     FROM banco_iconos
     WHERE ($1::text IS NULL OR tipo = $1) AND ($2::text = 'todos' OR (archivado_en IS NOT NULL) = ($2::text = 'archivados')) AND ($4::text IS NULL OR estilo = $4)
       AND ($3::text IS NULL OR (id || ' ' || nombre_es || ' ' || nombre_en || ' ' || array_to_string(etiquetas_es, ' ') || ' ' || array_to_string(etiquetas_en, ' ') || ' ' || descripcion || ' ' || coalesce(categoria, '') || ' ' || coalesce(subcategoria, '') || ' ' || estilo || ' ' || coalesce(conjunto, '')) ILIKE '%' || $3 || '%')
     ORDER BY actualizado DESC, id LIMIT $5 OFFSET $6`,
  icoActualizar: `UPDATE banco_iconos SET tipo = $2, svg = $3, viewbox = $4, hash = $5, categoria = $6, subcategoria = $7, nombre_es = $8, nombre_en = $9, etiquetas_es = $10::text[], etiquetas_en = $11::text[],
     descripcion = $12, prompt = $13, estilo = $14, tonos = $15, conjunto = $16, actualizado = now() WHERE id = $1 RETURNING id`,
  icoArchivar: `UPDATE banco_iconos SET archivado_en = CASE WHEN $2::boolean THEN now() ELSE NULL END, archivado_por = CASE WHEN $2::boolean THEN $3::text ELSE NULL END, actualizado = now()
     WHERE id = $1 AND (archivado_en IS NOT NULL) <> $2::boolean RETURNING id`,
  icoVersion: `SELECT count(*)::int AS n, coalesce(floor(extract(epoch FROM max(actualizado)) * 1000)::bigint, 0)::text AS m FROM banco_iconos`,
  icoLista: `SELECT id, tipo, svg, viewbox, categoria, subcategoria, nombre_es, nombre_en, etiquetas_es, etiquetas_en, descripcion, prompt, estilo, tonos, conjunto FROM banco_iconos
     WHERE archivado_en IS NULL AND ($1::text IS NULL OR tipo = $1) AND ($2::text IS NULL OR estilo = $2) ORDER BY id`,
  icoEstilos: `SELECT estilo, tipo, count(*)::int AS n FROM banco_iconos WHERE archivado_en IS NULL GROUP BY estilo, tipo ORDER BY estilo, tipo`,
  subidaArchivar: `UPDATE plantilla_subidas SET archivada_en = now(), archivada_por = $2 WHERE nombre = $1 AND archivada_en IS NULL RETURNING nombre`,
  subidaRestaurar: `UPDATE plantilla_subidas SET archivada_en = NULL, archivada_por = NULL WHERE nombre = $1 AND archivada_en IS NOT NULL RETURNING nombre`,
  // Archiva todas las subidas activas (o solo las de una categoría si $2 no es null).
  subidasArchivarTodas: `UPDATE plantilla_subidas s SET archivada_en = now(), archivada_por = $1
     WHERE s.archivada_en IS NULL AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM plantilla_categoria pc WHERE pc.plantilla = s.nombre AND pc.categoria = $2::text)) RETURNING s.nombre`,
  asignInvalidarVarias: `UPDATE asignacion_variantes SET plantilla_anterior = plantilla, plantilla = NULL, estado = 'invalida', motivo = $2, actualizado = now() WHERE plantilla = ANY($1::text[])`,
  asignInvalidarPlantilla: `UPDATE asignacion_variantes SET plantilla_anterior = plantilla, plantilla = NULL, estado = 'invalida', motivo = $2, actualizado = now() WHERE plantilla = $1`,
  asignInvalidarCategoria: `UPDATE asignacion_variantes SET plantilla_anterior = plantilla, plantilla = NULL, estado = 'invalida', motivo = 'categoria_eliminada', actualizado = now() WHERE categoria = $1 AND plantilla IS NOT NULL`,
  // ---- plantillas del sistema quitadas de n8n
  ocultasListar: `SELECT plantilla, eliminada FROM plantilla_ocultas ORDER BY plantilla`,
  ocultaEsta: `SELECT 1 FROM plantilla_ocultas WHERE plantilla = $1`,
  ocultaPoner: `INSERT INTO plantilla_ocultas (plantilla, oculta_por) VALUES ($1, $2) ON CONFLICT (plantilla) DO NOTHING`,
  ocultaQuitar: `DELETE FROM plantilla_ocultas WHERE plantilla = $1 AND NOT eliminada`,
  ocultaEliminar: `INSERT INTO plantilla_ocultas (plantilla, oculta_por, eliminada) VALUES ($1, $2, true) ON CONFLICT (plantilla) DO UPDATE SET eliminada = true`,
  usuarioSubirVersion: `UPDATE usuarios SET version_token = version_token + 1 WHERE id = $1 RETURNING id, version_token`,
  adminsAlCambiarRoles: `
    SELECT (SELECT count(*) FROM usuarios u JOIN usuario_roles ur ON ur.usuario_id = u.id JOIN roles r ON r.id = ur.rol_id
             WHERE r.nombre = 'admin' AND u.activo AND u.id <> $1)::int AS otros,
           EXISTS (SELECT 1 FROM usuario_roles ur JOIN roles r ON r.id = ur.rol_id WHERE ur.usuario_id = $1 AND r.nombre = 'admin') AS es_admin`,
  rolesListar: `SELECT nombre FROM roles ORDER BY id`,

  // ---- syllabus (proyectos): siempre del usuario de la sesión
  proyectosListar: `
    SELECT datos, version FROM proyectos WHERE propietario_id = $1 ORDER BY creado DESC LIMIT 1000`,
  // Un curso propio completo (sin bloquearlo, a diferencia de proyectoObtener).
  proyectoLeer: `SELECT datos, version FROM proyectos WHERE propietario_id = $1 AND id = $2`,
  // Avance real de los recursos H5P de cada curso de la persona ($2 = un curso; NULL = todos): una sola agrupación.
  proyectosAvance: `
    SELECT proyecto_id, count(*)::int AS total, count(*) FILTER (WHERE estado IN ('POR_REVISAR', 'GENERADO'))::int AS listos,
           count(*) FILTER (WHERE estado = 'GENERADO')::int AS aprobados, count(*) FILTER (WHERE estado = 'EN_PROCESO')::int AS "enProceso",
           count(*) FILTER (WHERE estado = 'ERROR')::int AS errores
      FROM pipeline_recursos WHERE propietario_id = $1 AND ($2::text IS NULL OR proyecto_id = $2) AND upper(generador) = 'H5P'
     GROUP BY proyecto_id`,
  // Seguimiento (coordinación): solo cifras de avance de TODOS los cursos, nunca el contenido. Lectura: la política
  // proyectos_leer deja ver filas ajenas únicamente a quien tiene proyectos.ver_todos; escribir sigue siendo solo lo propio.
  seguimientoListar: `
    SELECT p.id, p.propietario_id, u.nombre AS responsable, u.correo, p.programa, p.curso, p.creado AS creado_en, p.actualizado,
           coalesce(nullif(d."syllabusUrl", ''), '') <> '' AS tiene_syllabus,
           jsonb_array_length(CASE WHEN jsonb_typeof(d.syllabus->'documentos') = 'array' THEN d.syllabus->'documentos' ELSE '[]'::jsonb END) AS unidades,
           (SELECT count(*) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(d.syllabus->'documentos') = 'array' THEN d.syllabus->'documentos' ELSE '[]'::jsonb END) doc
             WHERE doc->>'aprobado' = 'true')::int AS unidades_aprobadas,
           (SELECT count(*) FROM jsonb_each(CASE WHEN jsonb_typeof(d."guionesUnidad") = 'object' THEN d."guionesUnidad" ELSE '{}'::jsonb END) g
             WHERE jsonb_typeof(g.value->'archivos') = 'array' AND jsonb_array_length(g.value->'archivos') > 0)::int AS unidades_con_guion,
           (SELECT coalesce(sum(jsonb_array_length(g.value->'archivos')), 0) FROM jsonb_each(CASE WHEN jsonb_typeof(d."guionesUnidad") = 'object' THEN d."guionesUnidad" ELSE '{}'::jsonb END) g
             WHERE jsonb_typeof(g.value->'archivos') = 'array')::int AS guiones_generados,
           jsonb_array_length(CASE WHEN jsonb_typeof(d.guiones) = 'array' THEN d.guiones ELSE '[]'::jsonb END) AS guiones_cargados,
           jsonb_array_length(CASE WHEN jsonb_typeof(d.recursos) = 'array' THEN d.recursos ELSE '[]'::jsonb END) AS recursos,
           coalesce((SELECT array_agg(x.disenador_id::text ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = cd.propietario_id AND x.proyecto_id = cd.proyecto_id), '{}'::text[]) AS disenador_ids, coalesce((SELECT json_agg(json_build_object('id', ux.id, 'nombre', ux.nombre, 'correo', ux.correo) ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = cd.propietario_id AND x.proyecto_id = cd.proyecto_id), '[]'::json) AS disenadores, (SELECT string_agg(ux.nombre, ', ' ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = cd.propietario_id AND x.proyecto_id = cd.proyecto_id) AS disenador, (SELECT string_agg(ux.correo, ', ' ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = cd.propietario_id AND x.proyecto_id = cd.proyecto_id) AS disenador_correo, cd.estado AS estado_diseno,
           (SELECT count(*) FROM correcciones c WHERE c.propietario_id = p.propietario_id AND c.proyecto_id = p.id AND c.estado = 'abierta')::int AS correcciones_abiertas,
           coalesce(h.total, 0) AS recursos_total, coalesce(h.listos, 0) AS recursos_listos, coalesce(h.aprobados, 0) AS recursos_aprobados
      FROM proyectos p
      -- el JSON del curso se abre una sola vez: con cada p.datos-> se volvía a descomprimir entero
      CROSS JOIN LATERAL jsonb_to_record(p.datos) AS d("syllabusUrl" text, syllabus jsonb, "guionesUnidad" jsonb, guiones jsonb, recursos jsonb)
      JOIN usuarios u ON u.id = p.propietario_id
      LEFT JOIN curso_diseno cd ON cd.propietario_id = p.propietario_id AND cd.proyecto_id = p.id
      LEFT JOIN (SELECT propietario_id, proyecto_id, count(*)::int AS total, count(*) FILTER (WHERE estado IN ('POR_REVISAR', 'GENERADO'))::int AS listos,
                        count(*) FILTER (WHERE estado = 'GENERADO')::int AS aprobados
                   FROM pipeline_recursos WHERE upper(generador) = 'H5P' GROUP BY propietario_id, proyecto_id) h ON h.propietario_id = p.propietario_id AND h.proyecto_id = p.id
     ORDER BY p.actualizado DESC
     LIMIT 2000`,
  // ---- trazabilidad (sql/068, src/trazabilidad): el registro de pasos de cada curso y su lectura para «Seguimiento»
  // $7: recurso; $8: código. Con uno de los dos se completan la unidad, el tema y el código del recurso.
  trazaCrear: `
    INSERT INTO curso_eventos (propietario_id, proyecto_id, tipo, nivel, unidad, temas, recurso_id, codigo, actor_id, actor_nombre, datos)
    SELECT $1::uuid, $2::text, $3::text, $4::smallint, COALESCE($5::int, r.unidad), COALESCE($6::int[], CASE WHEN r.unidad IS NOT NULL THEN ARRAY[` + TEMA_DE + `] END), COALESCE(r.id, $7::text), COALESCE($8::text, r.codigo),
           $9::uuid, (SELECT nombre FROM usuarios WHERE id = $9::uuid), $10::jsonb
      FROM (SELECT 1) uno LEFT JOIN LATERAL (SELECT x.id, x.codigo, x.unidad, x.tema FROM pipeline_recursos x WHERE x.propietario_id = $1::uuid AND x.proyecto_id = $2::text AND (x.id = $7::text OR ($7::text IS NULL AND x.codigo = $8::text)) LIMIT 1) r ON true`,
  // La misma persona, lo mismo, en el mismo recurso y hace menos de $6 horas (sin que haya pasado otra cosa con él): se suma a esa línea.
  trazaUnir: `
    UPDATE curso_eventos SET creado_en = now(), datos = datos || jsonb_build_object('veces', COALESCE((datos ->> 'veces')::int, 1) + 1,
             'partes', COALESCE((SELECT jsonb_agg(DISTINCT x) FROM jsonb_array_elements(COALESCE(datos -> 'partes', '[]'::jsonb) || COALESCE($7::jsonb -> 'partes', '[]'::jsonb)) x), '[]'::jsonb))
     WHERE id = (SELECT e.id FROM curso_eventos e WHERE e.propietario_id = $1 AND e.proyecto_id = $2 AND e.tipo = $3 AND e.actor_id = $4 AND e.recurso_id = $5 AND e.nivel IS NOT DISTINCT FROM $8::smallint AND e.creado_en > now() - make_interval(hours => $6::int)
                    AND NOT EXISTS (SELECT 1 FROM curso_eventos z WHERE z.propietario_id = e.propietario_id AND z.proyecto_id = e.proyecto_id AND z.recurso_id = e.recurso_id AND z.id > e.id) ORDER BY e.id DESC LIMIT 1) RETURNING id`,
  // Todos los cursos ($1 y $2 en null) o uno, con lo que hace falta para saber en qué fase va (trazabilidad/fases.js). «aprobado» solo si nada cambió después.
  trazaListar: `
    SELECT p.id, p.propietario_id, p.programa, p.curso, p.creado AS creado_en, x.info ->> 'nivel' AS nivel, x.agrupacion, u.id AS docente_id, u.nombre AS docente, ` + correoDe('u') + ` AS docente_correo,
           doc.unidades, doc.unidades_ok, gui.guiones, gui.unidades_con_guion, gui.unidades_guion_ok, d.enviado_en, d.asignado_en, ue.nombre AS enviado_por,
           coalesce((SELECT json_agg(json_build_object('id', q.id, 'nombre', q.nombre, 'correo', q.correo, 'desde', y.asignado_en) ORDER BY y.asignado_en, q.nombre) FROM curso_disenadores y JOIN usuarios q ON q.id = y.disenador_id WHERE y.propietario_id = p.propietario_id AND y.proyecto_id = p.id), '[]'::json) AS disenadores,
           coalesce((SELECT json_agg(json_build_object('id', q.id, 'nombre', q.nombre, 'correo', q.correo, 'desde', y.asignado_en) ORDER BY y.asignado_en, q.nombre) FROM curso_auditores y JOIN usuarios q ON q.id = y.auditor_id WHERE y.propietario_id = p.propietario_id AND y.proyecto_id = p.id), '[]'::json) AS auditores,
           av.temas, av.con_auditor, av.con_general, av.aprobados, av.cambiados, co.correcciones, co.corregidos, co.general_correcciones, co.general_corregidos,
           te.primera_enviada, te.ultima_enviada, te.primera_general, te.ultima_general,
           CASE WHEN av.temas > 0 AND av.aprobados = av.temas THEN ac.aprobado_en END AS aprobado_en, CASE WHEN av.temas > 0 AND av.aprobados = av.temas THEN ua.nombre END AS aprobado_por,
           (SELECT count(*) FROM correcciones c WHERE c.propietario_id = p.propietario_id AND c.proyecto_id = p.id AND c.estado = 'abierta')::int AS corr_docente, h.recursos, h.recursos_aprobados
      FROM proyectos p
      CROSS JOIN LATERAL jsonb_to_record(p.datos) AS x(syllabus jsonb, "guionesUnidad" jsonb, info jsonb, agrupacion text)
      JOIN usuarios u ON u.id = p.propietario_id
      CROSS JOIN LATERAL (SELECT count(*)::int AS unidades, count(*) FILTER (WHERE e ->> 'aprobado' = 'true')::int AS unidades_ok
                            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(x.syllabus -> 'documentos') = 'array' THEN x.syllabus -> 'documentos' ELSE '[]'::jsonb END) e) doc
      CROSS JOIN LATERAL (SELECT coalesce(sum(k.n), 0)::int AS guiones, count(*) FILTER (WHERE k.n > 0)::int AS unidades_con_guion, count(*) FILTER (WHERE k.n > 0 AND k.ok = k.n)::int AS unidades_guion_ok
                            FROM jsonb_each(CASE WHEN jsonb_typeof(x."guionesUnidad") = 'object' THEN x."guionesUnidad" ELSE '{}'::jsonb END) g
                            CROSS JOIN LATERAL (SELECT count(*) AS n, count(*) FILTER (WHERE a ->> 'aprobado' = 'true') AS ok FROM jsonb_array_elements(CASE WHEN jsonb_typeof(g.value -> 'archivos') = 'array' THEN g.value -> 'archivos' ELSE '[]'::jsonb END) a) k) gui
      LEFT JOIN curso_diseno d ON d.propietario_id = p.propietario_id AND d.proyecto_id = p.id
      LEFT JOIN usuarios ue ON ue.id = d.enviado_por
      ` + JUNTA_AUDITORIA + `
      LEFT JOIN LATERAL (SELECT min(t.enviada_en) AS primera_enviada, max(t.enviada_en) AS ultima_enviada, min(t.general_en) AS primera_general, max(t.general_en) AS ultima_general
                           FROM auditoria_temas t WHERE t.propietario_id = p.propietario_id AND t.proyecto_id = p.id) te ON true
      LEFT JOIN auditoria_cursos ac ON ac.propietario_id = p.propietario_id AND ac.proyecto_id = p.id
      LEFT JOIN usuarios ua ON ua.id = ac.aprobado_por
      LEFT JOIN LATERAL (SELECT count(*)::int AS recursos, count(*) FILTER (WHERE r.estado = 'GENERADO')::int AS recursos_aprobados FROM pipeline_recursos r
                          WHERE r.propietario_id = p.propietario_id AND r.proyecto_id = p.id AND upper(coalesce(r.generador, '')) = 'H5P') h ON true
     WHERE ($1::uuid IS NULL OR p.propietario_id = $1::uuid) AND ($2::text IS NULL OR p.id = $2::text)
     ORDER BY p.creado DESC LIMIT 2000`,
  trazaHitos: `
    SELECT propietario_id, proyecto_id, tipo, min(creado_en) AS min, max(creado_en) AS max FROM curso_eventos
     WHERE ($1::uuid IS NULL OR propietario_id = $1::uuid) AND ($2::text IS NULL OR proyecto_id = $2::text) AND tipo IN ('unidades_aprobadas', 'guiones_generados', 'guiones_aprobados', 'disenador_asignado', 'temas_enviados', 'temas_a_calidad') GROUP BY 1, 2, 3`,
  // Lo último que pasó en cada curso: un paso o un mensaje de cualquiera de las conversaciones.
  trazaUltimos: `
    SELECT DISTINCT ON (z.propietario_id, z.proyecto_id) z.propietario_id, z.proyecto_id, z.tipo, z.nivel, z.unidad, z.temas, z.codigo, z.datos, z.creado_en, coalesce(u.nombre, z.actor_nombre) AS actor FROM (
      (SELECT DISTINCT ON (propietario_id, proyecto_id) propietario_id, proyecto_id, tipo, nivel, unidad, temas, codigo, datos, creado_en, actor_id, actor_nombre FROM curso_eventos WHERE tipo <> 'recurso_descargado' ORDER BY propietario_id, proyecto_id, creado_en DESC, id DESC)
      UNION ALL
      (SELECT DISTINCT ON (m.propietario_id, m.proyecto_id) m.propietario_id, m.proyecto_id, 'aud_' || m.tipo, m.nivel, r.unidad, NULL::int[], r.codigo, '{}'::jsonb, m.creado_en, m.autor_id, NULL FROM auditoria_mensajes m
         LEFT JOIN pipeline_recursos r ON r.propietario_id = m.propietario_id AND r.proyecto_id = m.proyecto_id AND r.id = m.recurso_id ORDER BY m.propietario_id, m.proyecto_id, m.creado_en DESC)
      UNION ALL
      (SELECT DISTINCT ON (propietario_id, proyecto_id) propietario_id, proyecto_id, 'aud_chat', nivel, unidad, NULL::int[], NULL, '{}'::jsonb, creado_en, autor_id, NULL FROM auditoria_chat WHERE temas IS NULL ORDER BY propietario_id, proyecto_id, creado_en DESC)
      UNION ALL
      (SELECT DISTINCT ON (c.propietario_id, c.proyecto_id) c.propietario_id, c.proyecto_id, 'correccion_mensaje', NULL::smallint, NULL::int, NULL::int[], c.codigo, '{}'::jsonb, m.creado_en, m.autor_id, NULL FROM correccion_mensajes m JOIN correcciones c ON c.id = m.correccion_id
        ORDER BY c.propietario_id, c.proyecto_id, m.creado_en DESC)
    ) z LEFT JOIN usuarios u ON u.id = z.actor_id ORDER BY z.propietario_id, z.proyecto_id, z.creado_en DESC`,
  trazaEventos: `
    SELECT e.id, e.tipo, e.nivel, e.unidad, e.temas, e.recurso_id, e.codigo, e.actor_id, coalesce(u.nombre, e.actor_nombre) AS actor, e.datos, e.creado_en
      FROM curso_eventos e LEFT JOIN usuarios u ON u.id = e.actor_id WHERE e.propietario_id = $1 AND e.proyecto_id = $2 ORDER BY e.creado_en DESC, e.id DESC LIMIT 5000`,
  // Todos los pedidos de video del curso, del más nuevo al más viejo, con quién los pidió.
  trazaVideos: `
    SELECT v.recurso_id, v.codigo, v.estado, v.pedido_en, v.pedido_por, u.nombre AS por FROM videos_trabajos v LEFT JOIN usuarios u ON u.id = v.pedido_por
     WHERE v.propietario_id = $1 AND v.proyecto_id = $2 ORDER BY v.pedido_en DESC, v.id`,
  trazaDesde: `SELECT desde FROM trazabilidad_inicio LIMIT 1`,
  trazaCharlas: `SELECT m.id, m.rol, m.texto, m.enlace, m.creado_en, m.autor_id, m.nivel, m.unidad, m.temas, m.editado_en, u.nombre AS autor FROM auditoria_chat m LEFT JOIN usuarios u ON u.id = m.autor_id WHERE m.propietario_id = $1 AND m.proyecto_id = $2 ORDER BY m.creado_en, m.id`,
  // Seguimiento: un curso ajeno con sus datos completos + docente, diseñador y estado de diseño (solo consulta).
  seguimientoCurso: `
    SELECT p.id, p.propietario_id, p.programa, p.curso, p.datos, p.actualizado, u.nombre AS docente, ` + correoDe('u') + ` AS docente_correo,
           coalesce((SELECT array_agg(x.disenador_id::text ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = cd.propietario_id AND x.proyecto_id = cd.proyecto_id), '{}'::text[]) AS disenador_ids, coalesce((SELECT json_agg(json_build_object('id', ux.id, 'nombre', ux.nombre, 'correo', ux.correo) ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = cd.propietario_id AND x.proyecto_id = cd.proyecto_id), '[]'::json) AS disenadores, (SELECT string_agg(ux.nombre, ', ' ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = cd.propietario_id AND x.proyecto_id = cd.proyecto_id) AS disenador, (SELECT string_agg(ux.correo, ', ' ORDER BY x.asignado_en, ux.nombre) FROM curso_disenadores x JOIN usuarios ux ON ux.id = x.disenador_id WHERE x.propietario_id = cd.propietario_id AND x.proyecto_id = cd.proyecto_id) AS disenador_correo, cd.estado AS estado_diseno
      FROM proyectos p
      JOIN usuarios u ON u.id = p.propietario_id
      LEFT JOIN curso_diseno cd ON cd.propietario_id = p.propietario_id AND cd.proyecto_id = p.id
     WHERE p.propietario_id = $1 AND p.id = $2`,
  // Con FOR UPDATE: dos guardados a la vez del mismo syllabus se atienden uno tras otro y el segundo ve la versión nueva.
  proyectoObtener: `
    SELECT datos, version FROM proyectos WHERE propietario_id = $1 AND id = $2 FOR UPDATE`,
  proyectoGuardar: `
    INSERT INTO proyectos (propietario_id, id, programa, curso, datos)
    VALUES ($1, $2, $3, $4, $5::jsonb)
    ON CONFLICT (propietario_id, id)
    DO UPDATE SET programa = EXCLUDED.programa, curso = EXCLUDED.curso, datos = EXCLUDED.datos, actualizado = now(), version = proyectos.version + 1
    RETURNING id, version`,
  proyectoEliminar: `
    DELETE FROM proyectos WHERE propietario_id = $1 AND id = $2 RETURNING id`,

  // ---- «Cambio de URLs» (migración 082)
  urlsGuionesRecursos: `SELECT DISTINCT unidad, enlace_guion AS url FROM pipeline_recursos WHERE propietario_id = $1 AND proyecto_id = $2 AND enlace_guion IS NOT NULL ORDER BY unidad NULLS LAST`,
  urlsCambioCrear: `
    INSERT INTO cambios_url (lote, propietario_id, proyecto_id, documento_id, url_vieja, url_nueva, usuario_id, apariciones, reversible, deshace)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
  urlsCambioResultado: `UPDATE cambios_url SET resultado = $2, detalle = $3 WHERE id = $1`,
  urlsCambiosListar: `
    SELECT c.id, c.documento_id AS "documentoId", c.url_vieja AS vieja, c.url_nueva AS nueva, c.creado, c.apariciones, c.resultado, c.detalle, c.deshace,
           u.nombre AS quien, c.propietario_id || '~' || c.proyecto_id AS proyecto, p.curso,
           (c.deshace IS NULL AND c.reversible AND c.resultado <> 'sin_cambios'
             AND NOT EXISTS (SELECT 1 FROM cambios_url d WHERE d.deshace = c.id AND d.resultado <> 'sin_cambios')) AS "puedeDeshacer"
      FROM cambios_url c LEFT JOIN usuarios u ON u.id = c.usuario_id LEFT JOIN proyectos p ON p.propietario_id = c.propietario_id AND p.id = c.proyecto_id
     ORDER BY c.creado DESC, c.id DESC LIMIT 2000`,
  urlsCambioObtener: `
    SELECT c.propietario_id, c.proyecto_id, c.documento_id AS "documentoId", c.url_vieja AS vieja, c.url_nueva AS nueva, c.apariciones,
           (c.deshace IS NULL AND c.reversible AND c.resultado <> 'sin_cambios'
             AND NOT EXISTS (SELECT 1 FROM cambios_url d WHERE d.deshace = c.id AND d.resultado <> 'sin_cambios')) AS "puedeDeshacer"
      FROM cambios_url c WHERE c.id = $1`,

  // ---- enlaces generados (syllabus, carpeta, documentos por unidad, guiones)
  enlacesBorrarDelProyecto: `
    DELETE FROM enlaces WHERE propietario_id = $1 AND proyecto_id = $2`,
  enlaceInsertar: `
    INSERT INTO enlaces (propietario_id, proyecto_id, tipo, unidad, nombre, url)
    VALUES ($1, $2, $3, $4, $5, $6)`,
  enlacesDelProyecto: `
    SELECT tipo, unidad, nombre, url, creado FROM enlaces
     WHERE propietario_id = $1 AND proyecto_id = $2 ORDER BY tipo, unidad NULLS FIRST, id`,

  // ---- bibliografía (cada consulta filtra por propietario y además actúa la política de filas)
  bibTrabajoCrear: `
    INSERT INTO bib_trabajos (propietario_id, proyecto_id, estado, total, syllabus_doc, syllabus_titulo) VALUES ($1, $2, 'pendiente', $3, $4, $5) RETURNING id`,
  // La lectura más reciente de ese documento (de los últimos 14 días) para retomarla desde cualquier pestaña o equipo.
  // Guarda el nombre del syllabus en lecturas que no lo tienen (script de relleno: npm run bibliografia:nombres).
  bibTituloSinNombre: `SELECT id, propietario_id, syllabus_doc FROM bib_trabajos WHERE syllabus_doc IS NOT NULL AND syllabus_titulo IS NULL ORDER BY creado DESC`,
  bibTituloGuardar: `UPDATE bib_trabajos SET syllabus_titulo = $3 WHERE id = $1 AND propietario_id = $2 AND syllabus_titulo IS NULL`,
  bibTrabajoPorDoc: `
    SELECT id, estado, creado, actualizado FROM bib_trabajos
     WHERE propietario_id = $1 AND syllabus_doc = $2 AND creado > now() - interval '14 days'
     ORDER BY creado DESC LIMIT 1`,
  bibTrabajoActualizar: `
    UPDATE bib_trabajos SET estado = $3, resueltas = $4, fallidas = $5, detalle = $6, actualizado = now()
     WHERE id = $1 AND propietario_id = $2`,
  // Borra la lectura completa (fuentes, autores, documentos y páginas se van por ON DELETE CASCADE). La política de filas decide de quién.
  bibTrabajoBorrar: `DELETE FROM bib_trabajos WHERE id = $1`,
  bibTrabajoObtener: `
    SELECT id, proyecto_id, estado, total, resueltas, fallidas, detalle, creado, actualizado FROM bib_trabajos WHERE id = $1`,
  // Panel de bibliografía (coordinación/administración): cada lectura con quién la hizo y a qué syllabus quedó vinculada
  // (el syllabus guarda en datos->bibliografiaId el trabajo que se leyó). Lectura de lo ajeno: la política de filas (ver_todos).
  bibResumenTodos: `
    SELECT t.id, t.estado, t.total, t.resueltas, t.fallidas, t.detalle, t.creado, t.syllabus_titulo, u.nombre AS responsable, u.correo,
           p.id AS proyecto_id, p.curso, p.programa, p.creado AS syllabus_creado,
           (SELECT count(*) FROM bib_fuentes f WHERE f.trabajo_id = t.id AND f.estado = 'resuelta')::int AS leidas,
           (SELECT count(*) FROM bib_fuentes f WHERE f.trabajo_id = t.id AND f.estado = 'parcial')::int AS parciales,
           (SELECT count(*) FROM bib_fuentes f WHERE f.trabajo_id = t.id AND f.estado IN ('sin_acceso','error')
              AND NOT (coalesce(f.estado_detalle, '') LIKE 'Omitida a mano%' OR (coalesce(f.url, '') = '' AND coalesce(f.doi, '') = '')))::int AS sin_acceso,
           (SELECT count(*) FROM bib_fuentes f WHERE f.trabajo_id = t.id AND f.estado <> 'resuelta'
              AND (coalesce(f.estado_detalle, '') LIKE 'Omitida a mano%' OR (coalesce(f.url, '') = '' AND coalesce(f.doi, '') = '')))::int AS omitidas
      FROM bib_trabajos t
      JOIN usuarios u ON u.id = t.propietario_id
      LEFT JOIN proyectos p ON p.propietario_id = t.propietario_id AND p.datos->>'bibliografiaId' = t.id::text
     ORDER BY t.creado DESC
     LIMIT 300`,
  // Informe de referencias por syllabus (Excel): proyectos, última lectura de cada syllabus (la terminada primero; se vincula como en «Lecturas por syllabus») y sus referencias.
  bibInformeProyectos: `
    SELECT p.propietario_id, p.id, p.programa, p.curso, u.nombre AS responsable,
           (SELECT coalesce(sum(jsonb_array_length(g.value->'archivos')), 0) FROM jsonb_each(CASE WHEN jsonb_typeof(p.datos->'guionesUnidad') = 'object' THEN p.datos->'guionesUnidad' ELSE '{}'::jsonb END) g
             WHERE jsonb_typeof(g.value->'archivos') = 'array')::int AS guiones,
           (SELECT e.url FROM enlaces e WHERE e.propietario_id = p.propietario_id AND e.proyecto_id = p.id AND e.tipo = 'syllabus' ORDER BY e.creado DESC LIMIT 1) AS syllabus_url
      FROM proyectos p LEFT JOIN usuarios u ON u.id = p.propietario_id`,
  bibInformeLecturas: `
    SELECT t.id, t.propietario_id, p.id AS proyecto_id, (p.datos->>'bibliografiaId' = t.id::text) AS vinculada_app, t.syllabus_doc, t.syllabus_titulo,
           t.estado, t.creado, t.actualizado, u.nombre AS responsable
      FROM bib_trabajos t
      JOIN usuarios u ON u.id = t.propietario_id
      LEFT JOIN proyectos p ON p.propietario_id = t.propietario_id AND (p.datos->>'bibliografiaId' = t.id::text OR p.id = t.proyecto_id)
     ORDER BY t.creado DESC`,
  // «Cambio de URL»: la lectura que mejor coincide con las direcciones de unos guiones.
  urlsLecturaPorGuiones: `
    SELECT trabajo_id FROM bib_fuentes WHERE url <> ''
     GROUP BY trabajo_id
    HAVING count(*) FILTER (WHERE url = ANY($1::text[])) >= 3 AND count(*) FILTER (WHERE url = ANY($1::text[])) * 2 >= count(*)
     ORDER BY count(*) FILTER (WHERE url = ANY($1::text[])) DESC LIMIT 1`,
  bibInformeFuentes: `
    SELECT trabajo_id, orden, unidad, categoria, tipo, estado, entrada_cruda, referencia_apa, url, url_final, doi, anio
      FROM bib_fuentes WHERE trabajo_id = ANY($1::uuid[]) ORDER BY trabajo_id, orden`,
  // Lecturas sueltas (sin curso vinculado) que coinciden con los guiones de un curso que aún no tiene lectura: cuántos enlaces de la lectura aparecen en los guiones del curso.
  bibInformeCoincidencias: `
    WITH cand AS (
      SELECT p.propietario_id, p.id, (p.datos->'guionesUnidad')::text AS txt FROM proyectos p
       WHERE jsonb_typeof(p.datos->'guionesUnidad') = 'object'
         AND NOT EXISTS (SELECT 1 FROM bib_trabajos t WHERE t.propietario_id = p.propietario_id AND (p.datos->>'bibliografiaId' = t.id::text OR p.id = t.proyecto_id))),
    pu AS (
      SELECT DISTINCT c.id, c.propietario_id, regexp_replace(m[1], '[.,;]+$', '') AS u
        FROM cand c, regexp_matches(c.txt, '(https?://[^\\s"\\\\)\\]>]+)', 'g') m),
    sueltas AS (
      SELECT t.id FROM bib_trabajos t
       WHERE NOT EXISTS (SELECT 1 FROM proyectos p WHERE p.propietario_id = t.propietario_id AND (p.datos->>'bibliografiaId' = t.id::text OR p.id = t.proyecto_id))),
    urls AS (
      SELECT DISTINCT f.trabajo_id, f.url AS u, count(*) OVER (PARTITION BY f.trabajo_id) AS n
        FROM bib_fuentes f JOIN sueltas s ON s.id = f.trabajo_id WHERE f.url IS NOT NULL AND f.url <> '')
    SELECT u.trabajo_id, pu.propietario_id, pu.id AS proyecto_id, count(*)::int AS aciertos, max(u.n)::int AS con_url
      FROM urls u JOIN pu ON pu.u = u.u
     GROUP BY u.trabajo_id, pu.propietario_id, pu.id`,
  // Guiones de cada curso (lo que Praxia guardó de ellos) que contienen el texto buscado; el recorte del texto se hace en la ruta. $1 = patrón ILIKE escapado.
  bibGuionesConTexto: `
    SELECT p.id, p.curso, p.programa, u.nombre AS responsable, p.datos->'guionesUnidad' AS guiones,
           (p.datos->>'bibliografiaId') IS NOT NULL AS tiene_bibliografia,
           (SELECT coalesce(jsonb_agg(jsonb_build_object('url', f.url, 'url_final', f.url_final, 'doi', f.doi)), '[]'::jsonb)
              FROM bib_fuentes f WHERE f.trabajo_id::text = p.datos->>'bibliografiaId') AS fuentes
      FROM proyectos p JOIN usuarios u ON u.id = p.propietario_id
     WHERE jsonb_typeof(p.datos->'guionesUnidad') = 'object' AND (p.datos->'guionesUnidad')::text ILIKE $1
     ORDER BY p.creado DESC
     LIMIT 100`,
  bibTrabajosListar: `
    SELECT id, proyecto_id, estado, total, resueltas, fallidas, creado FROM bib_trabajos
     WHERE propietario_id = $1 AND ($2::text IS NULL OR proyecto_id = $2) ORDER BY creado DESC LIMIT 100`,
  bibFuenteInsertar: `
    INSERT INTO bib_fuentes (trabajo_id, propietario_id, orden, entrada_cruda, url, doi, unidad, categoria) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
  bibFuenteGuardar: `
    UPDATE bib_fuentes SET tipo = $3, estado = $4, estado_detalle = $5, titulo = $6, anio = $7, editorial = $8, publicacion = $9,
           volumen = $10, numero = $11, paginas = $12, edicion = $13, idioma = $14, url_final = $15, fuente_datos = $16, doi = $17,
           fecha_consulta = CURRENT_DATE, actualizado = now()
     WHERE id = $1 AND propietario_id = $2`,
  bibFuenteCitas: `
    UPDATE bib_fuentes SET referencia_apa = $3, cita_apa = $4 WHERE id = $1 AND propietario_id = $2`,
  bibFuentesDelTrabajo: `
    SELECT id, orden, entrada_cruda, unidad, categoria, url, doi, tipo, estado, estado_detalle, titulo, anio, editorial, publicacion, volumen, numero,
           paginas, edicion, idioma, url_final, fuente_datos, fecha_consulta, referencia_apa, cita_apa
      FROM bib_fuentes WHERE trabajo_id = $1 ORDER BY orden`,
  bibFuenteObtener: `
    SELECT id, trabajo_id, orden, entrada_cruda, unidad, categoria, url, doi, tipo, estado, estado_detalle, titulo, anio, editorial, publicacion, volumen,
           numero, paginas, edicion, idioma, url_final, fuente_datos, fecha_consulta, referencia_apa, cita_apa
      FROM bib_fuentes WHERE id = $1`,
  bibPaginasDeFuente: `
    SELECT p.numero, left(p.texto, $3) AS texto FROM bib_paginas p
     WHERE p.documento_id = (SELECT id FROM bib_documentos WHERE fuente_id = $1 AND estado = 'extraido' AND rol = 'texto' ORDER BY num_caracteres DESC NULLS LAST LIMIT 1)
       AND length(p.texto) > 40
     ORDER BY p.numero LIMIT $2`,
  bibFuenteMia: `SELECT id, trabajo_id, estado FROM bib_fuentes WHERE id = $1 AND propietario_id = $2`,
  bibFuenteEstado: `UPDATE bib_fuentes SET estado = $3, estado_detalle = $4, actualizado = now() WHERE id = $1 AND propietario_id = $2`,
  bibAutoresBorrar: `DELETE FROM bib_autores WHERE fuente_id = $1 AND propietario_id = $2`,
  bibAutorInsertar: `
    INSERT INTO bib_autores (fuente_id, propietario_id, orden, apellido, nombres, institucional) VALUES ($1, $2, $3, $4, $5, $6)`,
  bibAutoresDelTrabajo: `
    SELECT a.fuente_id, a.orden, a.apellido, a.nombres, a.institucional
      FROM bib_autores a JOIN bib_fuentes f ON f.id = a.fuente_id WHERE f.trabajo_id = $1 ORDER BY a.fuente_id, a.orden`,
  bibDocumentoGuardar: `
    INSERT INTO bib_documentos (fuente_id, propietario_id, url, formato, rol, estado, error, bytes, sha256, num_paginas, num_caracteres)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    ON CONFLICT (fuente_id, url) DO UPDATE SET formato = EXCLUDED.formato, rol = EXCLUDED.rol, estado = EXCLUDED.estado, error = EXCLUDED.error,
           bytes = EXCLUDED.bytes, sha256 = EXCLUDED.sha256, num_paginas = EXCLUDED.num_paginas, num_caracteres = EXCLUDED.num_caracteres
    RETURNING id`,
  bibPaginasGuardar: `
    INSERT INTO bib_paginas (documento_id, propietario_id, numero, texto)
    SELECT $1, $2, x.n, x.t FROM unnest($3::int[], $4::text[]) AS x(n, t)
    ON CONFLICT (documento_id, numero) DO UPDATE SET texto = EXCLUDED.texto`,
  bibPaginasBorrar: `DELETE FROM bib_paginas WHERE documento_id = $1 AND propietario_id = $2`,
  bibDocumentosDeFuente: `
    SELECT id, url, formato, rol, estado, error, bytes, sha256, num_paginas, num_caracteres FROM bib_documentos WHERE fuente_id = $1 ORDER BY creado`,
  bibPaginasDeDocumento: `
    SELECT numero, texto FROM bib_paginas WHERE documento_id = $1 AND numero BETWEEN $2 AND $3 ORDER BY numero`,
  bibBuscar: `
    SELECT f.id AS fuente_id, f.cita_apa, f.referencia_apa, d.id AS documento_id, d.formato, p.numero,
           ts_headline('spanish', p.texto, websearch_to_tsquery('spanish', $2), 'MaxFragments=2,MaxWords=30,MinWords=10') AS fragmento,
           ts_rank(p.busqueda, websearch_to_tsquery('spanish', $2)) AS relevancia
      FROM bib_paginas p
      JOIN bib_documentos d ON d.id = p.documento_id
      JOIN bib_fuentes f ON f.id = d.fuente_id
     WHERE f.trabajo_id = $1 AND p.busqueda @@ websearch_to_tsquery('spanish', $2)
     ORDER BY relevancia DESC LIMIT 30`,

  // ---- banco de fotos: las que suben los diseñadores (sql/070, src/banco-fotos-subir.js). «Por revisar» = analizando, lista, repetida o error.
  bancoFotoCrear: `INSERT INTO banco_fotos (id, usuario_id, usuario_nombre, origen, drive_id, nombre) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING`,
  bancoFotosMias: `SELECT * FROM banco_fotos WHERE usuario_id = $1 AND estado IN ('analizando','lista','repetida','error') ORDER BY creado_en, id`,
  bancoFotosEnMarcha: `SELECT id, drive_id, nombre, usuario_id FROM banco_fotos WHERE estado = 'analizando' ORDER BY creado_en`,
  bancoFotoMismaHuella: `SELECT id, nombre FROM banco_fotos WHERE usuario_id = $1 AND id <> $2 AND estado = 'lista' AND datos ->> 'huella' = $3 LIMIT 1`,
  bancoFotoAnalizada: `UPDATE banco_fotos SET estado = $2, error = $3, datos = $4::jsonb, actualizado_en = now() WHERE id = $1 AND estado = 'analizando'`,
  // Si cambia la descripción, la frase de la escena que puso la IA deja de valer.
  bancoFotoEditar: `
    UPDATE banco_fotos SET datos = datos || $3::jsonb || (CASE WHEN $3::jsonb ? 'descripcion' AND $3::jsonb ->> 'descripcion' IS DISTINCT FROM datos ->> 'descripcion' THEN '{"escena":""}'::jsonb ELSE '{}'::jsonb END), actualizado_en = now()
     WHERE id = $1 AND usuario_id = $2 AND estado = 'lista' RETURNING *`,
  bancoFotoReintentar: `UPDATE banco_fotos SET estado = 'analizando', error = NULL, actualizado_en = now() WHERE id = $1 AND usuario_id = $2 AND estado = 'error' AND drive_id IS NOT NULL RETURNING drive_id, nombre`,
  bancoFotosDescartar: `UPDATE banco_fotos SET estado = 'descartada', actualizado_en = now() WHERE id = ANY($1::uuid[]) AND usuario_id = $2 AND estado IN ('analizando','lista','repetida','error') RETURNING id`,
  bancoFotosParaGuardar: `SELECT id, datos FROM banco_fotos WHERE id = ANY($1::uuid[]) AND usuario_id = $2 AND estado = 'lista' ORDER BY creado_en, id`,
  bancoFotoGuardada: `UPDATE banco_fotos SET estado = 'guardada', foto_id = $2, error = NULL, guardado_en = now(), actualizado_en = now() WHERE id = $1`,
  bancoFotoRepetida: `UPDATE banco_fotos SET estado = 'repetida', datos = datos || jsonb_build_object('repetida', $2::jsonb), actualizado_en = now() WHERE id = $1`,
  bancoFotoFallo: `UPDATE banco_fotos SET error = $2, actualizado_en = now() WHERE id = $1`,
  bancoFotosDrive: `SELECT DISTINCT drive_id FROM banco_fotos WHERE estado = 'guardada' AND drive_id = ANY($1::text[])`,
  bancoFotosAutores: `SELECT b.foto_id, b.usuario_id, COALESCE(u.nombre, b.usuario_nombre) AS nombre, b.guardado_en FROM banco_fotos b LEFT JOIN usuarios u ON u.id = b.usuario_id WHERE b.foto_id IS NOT NULL`,
  bancoFotoAutor: `SELECT usuario_id FROM banco_fotos WHERE foto_id = $1`,

  // ---- auditoría
  auditoriaRegistrar: `
    INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, ip) VALUES ($1, $2, $3, $4, $5)`,
  auditoriaListar: `
    SELECT a.id, a.accion, a.entidad, a.entidad_id, a.ip, a.creado, u.correo
      FROM auditoria a LEFT JOIN usuarios u ON u.id = a.usuario_id ORDER BY a.id DESC LIMIT 200`
})

// Igual que pipeRecursoGuardar, pero no pisa un recurso que Praxia ya avanzó con una fila de la hoja que lo muestra pendiente o en proceso
// (aviso matrices_fin «actualizada»: n8n conservó la matriz y solo agregó una columna).
const _donde = 'WHERE (pipeline_recursos.actualizado_en, pipeline_recursos.secuencia) <= (EXCLUDED.actualizado_en, EXCLUDED.secuencia)'
export const QConservar = Q.pipeRecursoGuardar.replace(_donde, _donde + " AND NOT (EXCLUDED.estado IN ('PENDIENTE','EN_PROCESO') AND pipeline_recursos.estado <> 'PENDIENTE')")

// Aprobar la actividad de un video: la misma marca atómica, pero la fila no tiene contenido propio (pipeline/actividad-video.js).
// Los mismos guardados, dejando dicho que los hizo un auditor (sql/067).
export const QGuardarAuditor = Object.fromEntries([['recurso', Q.pipeContenidoGuardar], ['actividad', Q.pipeActividadGuardar], ['bibliografia', Q.pipeBibliografiaGuardar]].map(([k, q]) => [k, q.replace('_editado_en = now()', '_editado_en = now(), auditor_editado_en = now()')]))
export const QAprobarActividad = Q.pipeAprobar.replace('AND contenido IS NOT NULL', 'AND actividad IS NOT NULL')
