-- Cerrar sesión termina solo la sesión de ese equipo. Aquí quedan las cerradas hasta que habrían vencido, para que su token no vuelva a servir.
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no borra datos.
CREATE TABLE IF NOT EXISTS sesiones_cerradas (
  sesion text PRIMARY KEY,
  vence timestamptz NOT NULL
);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, DELETE ON sesiones_cerradas TO ova_app;
  END IF;
END $$;
