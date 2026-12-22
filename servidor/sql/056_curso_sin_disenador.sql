-- Un curso «asignado» que se queda sin diseñadores vuelve a «en_diseno» (pendiente de asignar).
-- Pasaba al eliminar el usuario de un diseñador (curso_disenadores se borra en cascada y el estado quedaba «asignado») o con datos
-- anteriores a la 045. Se ejecuta con el usuario DUEÑO. Idempotente (db:migrar la reejecuta en cada despliegue).

-- 1) Reparación: los que ya están así.
UPDATE curso_diseno d SET estado = 'en_diseno', asignado_en = NULL, actualizado_en = now()
 WHERE d.estado = 'asignado'
   AND NOT EXISTS (SELECT 1 FROM curso_disenadores x WHERE x.propietario_id = d.propietario_id AND x.proyecto_id = d.proyecto_id);

-- 2) Para que no vuelva a pasar: al borrarse el último diseñador de un curso «asignado», vuelve a «en_diseno».
-- (Al reemplazar diseñadores, «asignar» borra y luego inserta en la misma transacción y vuelve a dejarlo «asignado».)
-- «en_revision_docente» no se toca: el curso está con el docente.
CREATE OR REPLACE FUNCTION curso_sin_disenador() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE curso_diseno d SET estado = 'en_diseno', asignado_en = NULL, actualizado_en = now()
   WHERE d.propietario_id = OLD.propietario_id AND d.proyecto_id = OLD.proyecto_id AND d.estado = 'asignado'
     AND NOT EXISTS (SELECT 1 FROM curso_disenadores x WHERE x.propietario_id = OLD.propietario_id AND x.proyecto_id = OLD.proyecto_id);
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS curso_sin_disenador ON curso_disenadores;
CREATE TRIGGER curso_sin_disenador AFTER DELETE ON curso_disenadores
  FOR EACH ROW EXECUTE FUNCTION curso_sin_disenador();
