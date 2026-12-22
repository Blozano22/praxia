-- Variantes de actividad cuyo tipo guardado (calificable/práctica) no coincide con su nombre (act-…-c-vN = calificable, act-…-p-vN = práctica).
-- Pasaba al REEMPLAZAR una variante con un HTML cuya ficha decía el otro tipo (p. ej. una calificable corregida con un archivo copiado de una práctica):
-- el tipo cambiaba y el nombre no, y la actividad calificable del curso se quedaba sin variante. El nombre sale del tipo al subirla, así que manda el nombre.
-- También rellena la formación que falte con la que lleva el nombre (-tec-, -pro-, -esp-, -doc-). Idempotente.
UPDATE plantilla_subidas s SET calificable = (s.nombre ~ '-c-v[0-9]+$')
 WHERE s.nombre ~ '^act-.*-(c|p)-v[0-9]+$'
   AND s.calificable IS DISTINCT FROM (s.nombre ~ '-c-v[0-9]+$')
   AND EXISTS (SELECT 1 FROM plantilla_categoria pc JOIN plantilla_categorias c ON c.id = pc.categoria WHERE pc.plantilla = s.nombre AND c.tipo = 'actividad');

UPDATE plantilla_subidas s SET formacion = CASE substring(s.nombre FROM '-(tec|pro|esp|doc)-')
    WHEN 'tec' THEN 'tecnologico' WHEN 'pro' THEN 'profesional' WHEN 'esp' THEN 'especializacion' WHEN 'doc' THEN 'doctorado' END
 WHERE s.formacion IS NULL AND s.nombre ~ '^act-.*-(tec|pro|esp|doc)-';
