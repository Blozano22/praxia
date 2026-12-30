-- La voz de un video se graba cuando lo aprueba el auditor pedagógico, para que el de calidad la oiga antes de armarlo (src/videos/auditoria.js).
-- Estado nuevo «voz»: el servicio de videos la está grabando (o no pudo: voz_error). Al terminar pasa solo a «con_auditor» de calidad.
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no cambia ni borra datos.
ALTER TABLE videos_auditoria ADD COLUMN IF NOT EXISTS voz_version text;                                             -- la grabación que se pidió: la respuesta de otra no cuenta
ALTER TABLE videos_auditoria ADD COLUMN IF NOT EXISTS voz_error   text;
ALTER TABLE videos_auditoria ADD COLUMN IF NOT EXISTS voz_vuelve  boolean NOT NULL DEFAULT false;                   -- calidad ya lo había revisado y lo devolvió
ALTER TABLE videos_auditoria ADD COLUMN IF NOT EXISTS voz_por     uuid REFERENCES usuarios(id) ON DELETE SET NULL;  -- quien lo aprobó o lo corrigió: a su nombre sale el aviso
ALTER TABLE videos_auditoria DROP CONSTRAINT IF EXISTS videos_auditoria_estado_check;
ALTER TABLE videos_auditoria ADD CONSTRAINT videos_auditoria_estado_check CHECK (estado IN ('con_auditor', 'voz', 'correccion', 'aprobado'));
