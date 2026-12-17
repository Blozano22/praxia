-- «Guía de la asignatura»: permiso nuevo «guia.generar» (Claude Haiku lee el syllabus y las tablas de evaluación de los documentos
-- de unidad y se arma el HTML de la guía para Moodle). Gasta API de pago, por eso tiene permiso propio: Administración, Coordinación y Diseñador.
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos.
INSERT INTO permisos (id, codigo, detalle) VALUES
  (21, 'guia.generar', 'Generar la guía de la asignatura en HTML (Claude Haiku lee el syllabus y las evaluaciones)')
  ON CONFLICT (id) DO UPDATE SET detalle = EXCLUDED.detalle;
INSERT INTO rol_permisos (rol_id, permiso_id) VALUES (1, 21), (2, 21), (4, 21) ON CONFLICT DO NOTHING;
