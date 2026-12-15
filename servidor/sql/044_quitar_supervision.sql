-- El módulo «Supervisión» (migración 043) se integró en «Seguimiento» (permiso proyectos.ver_todos): ya no hay rol «supervisor» ni permiso «supervision.ver».
-- Quita ambos por si la 043 llegó a aplicarse. Idempotente; los usuarios que tuvieran solo ese rol quedan sin roles (hay que asignarles otro).
DELETE FROM usuario_roles WHERE rol_id IN (SELECT id FROM roles WHERE nombre = 'supervisor');
DELETE FROM rol_permisos WHERE rol_id IN (SELECT id FROM roles WHERE nombre = 'supervisor')
                            OR permiso_id IN (SELECT id FROM permisos WHERE codigo = 'supervision.ver');
DELETE FROM roles WHERE nombre = 'supervisor';
DELETE FROM permisos WHERE codigo = 'supervision.ver';
