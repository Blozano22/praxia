-- «Reporte de cursos»: rol nuevo «reporte_cursos» con su permiso «reportes.cursos» (pantalla que lista todos los cursos de Praxia con sus cifras
-- y su carpeta de Drive, y los descarga en Excel; solo lectura). También lo recibe Administración.
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos. El rol solo recibe este permiso.

INSERT INTO roles (id, nombre) VALUES (13, 'reporte_cursos') ON CONFLICT (id) DO NOTHING;
INSERT INTO permisos (id, codigo, detalle) VALUES
  (28, 'reportes.cursos', 'Ver y descargar en Excel el reporte de todos los cursos (pantalla «Reporte de cursos»; solo lectura)')
  ON CONFLICT (id) DO UPDATE SET detalle = EXCLUDED.detalle;
INSERT INTO rol_permisos (rol_id, permiso_id) VALUES (13, 28), (1, 28) ON CONFLICT DO NOTHING;
DELETE FROM rol_permisos WHERE rol_id = 13 AND permiso_id <> 28;
