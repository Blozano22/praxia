-- Reparación (idempotente): un aviso del entregable aplicado como aviso del recurso dejó la plantilla de la actividad (act-/bib-) y/o el enlace del entregable en el recurso.
-- a) Plantilla del recurso: se restituye la de su asignación (estado «asignada») que no sea de actividad ni de bibliografía.
UPDATE pipeline_recursos r SET plantilla = a.plantilla
  FROM asignacion_variantes a
 WHERE r.plantilla ~ '^(act|bib)-' AND a.propietario_id = r.propietario_id AND a.proyecto_id = r.proyecto_id
   AND a.codigo = r.codigo AND a.estado = 'asignada' AND a.plantilla !~ '^(act|bib)-';

-- b) Enlace del recurso que en realidad es el del entregable: pasa a las columnas del entregable y el recurso queda por volver a publicar.
UPDATE pipeline_recursos SET
  enlace_entregable = coalesce(enlace_entregable, enlace_recurso),
  entregable_estado = 'GENERADO',
  enlace_recurso = NULL,
  observaciones = 'Enlace del recurso reiniciado: apuntaba al entregable. Vuelva a aprobarlo para publicarlo.'
 WHERE observaciones LIKE 'Entregable %publicado%' AND enlace_recurso IS NOT NULL;
