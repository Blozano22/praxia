-- Quita el rol «presentador_tema» y el permiso «presentaciones.crear». Las personas con ese rol conservan sus demás roles. No borra otros datos.
DELETE FROM usuario_roles WHERE rol_id = 9;
DELETE FROM rol_permisos WHERE rol_id = 9 OR permiso_id = 19;
DELETE FROM roles WHERE id = 9 AND nombre = 'presentador_tema';
DELETE FROM permisos WHERE id = 19 AND codigo = 'presentaciones.crear';
