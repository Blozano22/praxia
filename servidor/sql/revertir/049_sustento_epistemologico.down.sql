-- Quita el permiso «sustento.generar». No borra otros datos.
DELETE FROM rol_permisos WHERE permiso_id = 20;
DELETE FROM permisos WHERE id = 20 AND codigo = 'sustento.generar';
