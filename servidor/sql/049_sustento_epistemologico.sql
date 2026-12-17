-- «Sustento epistemológico»: permiso nuevo «sustento.generar» (agente de teorías: Google Docs de las unidades → una teoría por subtema con su
-- referencia APA, buscada por Claude Haiku y OpenAI). Gasta API de pago, por eso tiene permiso propio: Administración, Coordinación y Diseñador.
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos.
INSERT INTO permisos (id, codigo, detalle) VALUES
  (20, 'sustento.generar', 'Generar el sustento epistemológico de un curso (agente de teorías con Claude Haiku y OpenAI)')
  ON CONFLICT (id) DO UPDATE SET detalle = EXCLUDED.detalle;
INSERT INTO rol_permisos (rol_id, permiso_id) VALUES (1, 20), (2, 20), (4, 20) ON CONFLICT DO NOTHING;
