-- Quita el permiso «guia.generar». No borra otros datos.
DELETE FROM rol_permisos WHERE permiso_id = 21;
DELETE FROM permisos WHERE id = 21 AND codigo = 'guia.generar';
