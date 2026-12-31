-- Quita el rol «reporte_cursos» y el permiso «reportes.cursos». Las personas con ese rol conservan sus demás roles. No borra otros datos.
DELETE FROM usuario_roles WHERE rol_id = 13;
DELETE FROM rol_permisos WHERE rol_id = 13 OR permiso_id = 28;
DELETE FROM roles WHERE id = 13 AND nombre = 'reporte_cursos';
DELETE FROM permisos WHERE id = 28 AND codigo = 'reportes.cursos';
