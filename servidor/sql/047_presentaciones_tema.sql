-- «Presentación de tema para Moodle»: rol nuevo «presentador_tema» con su permiso propio «presentaciones.crear» (pantalla que lee el Google Doc «Temas»
-- y arma el HTML y el TXT de cada tema para una etiqueta de Moodle). Es trabajo de diseño: también lo reciben Diseñador y Administración; Docente no.
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos. El rol solo recibe este permiso: no ve plantillas, syllabus ni usuarios.

INSERT INTO roles (id, nombre) VALUES (9, 'presentador_tema') ON CONFLICT (id) DO NOTHING;
INSERT INTO permisos (id, codigo, detalle) VALUES
  (19, 'presentaciones.crear', 'Crear la presentación de tema para Moodle (pantalla «Presentación de tema»: Google Doc «Temas» → HTML y TXT por tema)')
  ON CONFLICT (id) DO UPDATE SET detalle = EXCLUDED.detalle;
INSERT INTO rol_permisos (rol_id, permiso_id) VALUES (9, 19), (1, 19), (4, 19) ON CONFLICT DO NOTHING;
DELETE FROM rol_permisos WHERE rol_id = 9 AND permiso_id <> 19;
