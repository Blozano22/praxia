-- Módulo «Supervisión»: rol nuevo «supervisor» con el permiso «supervision.ver» (ve todos los cursos, con su docente y su diseñador, SOLO para consultar).
-- Recibe además bibliografia.ver_todas (lectura). No recibe ningún permiso de escritura ni proyectos.ver_todos: la lectura de cursos ajenos se hace
-- solo en las rutas de supervisión. La administración también recibe supervision.ver. Idempotente; no borra datos.

INSERT INTO roles (id, nombre) VALUES (9, 'supervisor') ON CONFLICT (id) DO NOTHING;
INSERT INTO permisos (id, codigo, detalle) VALUES
  (19, 'supervision.ver', 'Supervisión: ver todos los cursos (docente, diseñador, syllabus, unidades, guiones, evaluaciones, matrices y recursos H5P) solo en consulta')
  ON CONFLICT (id) DO UPDATE SET detalle = EXCLUDED.detalle;
INSERT INTO rol_permisos (rol_id, permiso_id) VALUES (9, 19), (9, 18), (1, 19) ON CONFLICT DO NOTHING;
