-- Quita el permiso «urls.cambiar». El registro de cambios (cambios_url) se CONSERVA: es la única forma de saber qué URL había antes.
DELETE FROM rol_permisos WHERE permiso_id = 29;
DELETE FROM permisos WHERE id = 29 AND codigo = 'urls.cambiar';
