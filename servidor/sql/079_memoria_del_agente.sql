-- Memoria compartida del agente de los diseñadores (AGENTE-DIEPO): lo que aprende el Claude de una persona lo leen los de las demás (src/agente/memoria.js).
-- Nadie aprueba: una revisión automática compara cada lección con las vigentes. Nada se borra: lo que no entra o se retira queda aquí con su motivo.
-- autor_nombre conserva quién la guardó aunque se elimine su cuenta.
-- Se ejecuta con el usuario DUEÑO. Es idempotente y no cambia ni borra datos.
CREATE TABLE IF NOT EXISTS agente_lecciones (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero       bigint GENERATED ALWAYS AS IDENTITY,                                     -- orden de llegada y forma corta de nombrarla
  clave        text UNIQUE,                                                             -- solo las iniciales de esta migración
  texto        text NOT NULL CHECK (char_length(texto) BETWEEN 15 AND 500),
  caso         text NOT NULL DEFAULT '' CHECK (char_length(caso) <= 400),               -- dónde pasó y qué se devolvió
  tema         text NOT NULL CHECK (tema IN ('diseno','lectura','fotos','mapas','actividades','bibliografia','celular','praxia')),
  formacion    text CHECK (formacion IN ('tecnologico','profesional','especializacion','doctorado','educacion-continua')), -- vacío: todas
  categoria    text CHECK (char_length(categoria) <= 20),                               -- G-09, ACT-E-06…; vacío: todas
  fuente       text NOT NULL CHECK (fuente IN ('auditor','diepo','equipo','prueba')),
  estado       text NOT NULL DEFAULT 'por_revisar' CHECK (estado IN ('por_revisar','vigente','repetida','no_entra','retirada')),
  motivo       text NOT NULL DEFAULT '',
  relacionada  uuid REFERENCES agente_lecciones(id),                                    -- la vigente que repite o contradice
  veces        integer NOT NULL DEFAULT 1,                                              -- cuántas veces se ha vuelto a aprender
  creada_por   uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  autor_nombre text NOT NULL DEFAULT '',
  creada_en    timestamptz NOT NULL DEFAULT now(),
  revisada_en  timestamptz,
  retirada_por uuid REFERENCES usuarios(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS agente_lecciones_estado ON agente_lecciones (estado, numero);

-- Lo aprendido hasta el 30/12/2026, tomado de base-conocimiento.md del repositorio AGENTE-DIEPO (solo lo que sirve en cualquier curso).
INSERT INTO agente_lecciones (clave, tema, fuente, estado, revisada_en, autor_nombre, formacion, texto, caso)
SELECT * FROM (VALUES
('base-01','lectura','auditor','vigente',now(),'Lecciones iniciales',NULL,'Un párrafo del guion se deja completo y seguido: no se parte en casillas, no se esconde tras «Ver más» ni en fichas que se giran.','La devolución más repetida en Normatividad y Cibercrimen.'),
('base-02','lectura','diepo','vigente',now(),'Lecciones iniciales',NULL,'Tarjetas solo para lo que el guion ya separa. El texto plano mejora con subtítulo, foto y lectura guiada, sin recortarlo.','DIEPO pide tarjetas y la auditora devuelve la lectura partida: así se cumplen las dos.'),
('base-03','lectura','auditor','vigente',now(),'Lecciones iniciales',NULL,'Una lista del guion conserva su numeración 1, 2, 3, 4.','Normatividad U1-T1-R7.'),
('base-04','lectura','auditor','vigente',now(),'Lecciones iniciales',NULL,'Dos apartados del guion son dos pasos, nunca uno. El cierre va después de la síntesis.','Normatividad U1-T2-R4; Cibercrimen U1-T1.'),
('base-05','lectura','auditor','vigente',now(),'Lecciones iniciales',NULL,'«Situación hipotética» y «Nombre del caso» son subtítulos: nunca una casilla ni la primera frase del párrafo.','Normatividad U1-T2-R2 y R3.'),
('base-06','lectura','auditor','vigente',now(),'Lecciones iniciales',NULL,'No se agrega texto que el guion no trae, ni se repite el título. Los temas van con número normal, no romano.','Cibercrimen U1-T1.'),
('base-07','lectura','auditor','vigente',now(),'Lecciones iniciales',NULL,'Las indicaciones para el diseñador y las tablas de apoyo del guion no se muestran al estudiante.','Normatividad U1-T2-R6 y lista de control del equipo.'),
('base-08','lectura','auditor','vigente',now(),'Lecciones iniciales','doctorado','En Doctorado se trata de usted: «Lleva 2 de 5», no «Llevas».','Cibercrimen U1-T1.'),
('base-09','lectura','auditor','vigente',now(),'Lecciones iniciales',NULL,'El glosario va delimitado, un término por tarjeta. Se alterna con una lista y un solo panel, para que no se repita la forma en el curso.','Normatividad U1-T2-R5, cuarta ronda.'),
('base-10','lectura','auditor','vigente',now(),'Lecciones iniciales',NULL,'En normativa, el título es el nombre de la norma y se une todo lo que habla de la misma.','Cibercrimen U1-T1.'),
('base-11','diseno','auditor','vigente',now(),'Lecciones iniciales',NULL,'Sin espacios vacíos: en pasos cortos crece la foto o se acorta la hoja. No se agranda la letra para llenar.','Normatividad T2-R8, T3-R4 y T3-R6.'),
('base-12','diseno','auditor','vigente',now(),'Lecciones iniciales',NULL,'Una sola medida de letra en todos los pasos: 18 o 19 px en computador y 17 px en celular.','Normatividad U1-T3-R4, «Ajuste tamaño de texto».'),
('base-13','diseno','auditor','vigente',now(),'Lecciones iniciales',NULL,'Las tarjetas de un mismo grupo miden lo mismo, y la fila se llena completa.','Normatividad U1-T1-R1.'),
('base-14','diseno','auditor','vigente',now(),'Lecciones iniciales',NULL,'Cada ícono es distinto y tiene sentido con su texto. Los que solo separan texto se cambian por una viñeta o un número.','Normatividad U1-T1-R1 y presentación de la unidad.'),
('base-15','diseno','auditor','vigente',now(),'Lecciones iniciales',NULL,'Contraste siempre: sobre lima, letra azul oscura; ningún ícono oscuro sobre fondo oscuro ni casilla clara sobre fondo claro.','Normatividad, presentación de la unidad; Cibercrimen U1-T1.'),
('base-16','diseno','auditor','vigente',now(),'Lecciones iniciales',NULL,'Dos recursos de la misma unidad no comparten el mismo aspecto: ni la forma del diagrama, ni la del mapa, ni la del índice.','Normatividad T4-R1, T4-R2 y T4-R3.'),
('base-17','diseno','auditor','vigente',now(),'Lecciones iniciales',NULL,'El contador va fijo en el encabezado, no flotante, y con el mismo número que dice el mensaje.','Cibercrimen U1-T1.'),
('base-18','diseno','auditor','vigente',now(),'Lecciones iniciales',NULL,'«Siguiente» recorre todos los elementos y nada se mueve de lugar al abrir un paso: el espacio de la foto se reserva antes.','Cuarta ronda de Normatividad.'),
('base-19','diseno','auditor','vigente',now(),'Lecciones iniciales',NULL,'Un índice lateral con más de 12 pasos deja huecos: se usa arriba, en fichas.','Seguridad U1-T4-R3.'),
('base-20','diseno','equipo','vigente',now(),'Lecciones iniciales',NULL,'El formato se ve como lo que dice ser: una línea de tiempo se ve como línea de tiempo. Si la plantilla no va con el caso, se cambia.','Lista de control del equipo.'),
('base-21','diseno','auditor','vigente',now(),'Lecciones iniciales',NULL,'El esquema coincide con el texto: si dice «tres enfoques», salen tres; si dice «círculos superpuestos», se dibujan superpuestos.','Cibercrimen U1-T1.'),
('base-22','diseno','diepo','vigente',now(),'Lecciones iniciales',NULL,'Un ícono que parece botón debe tener función; si no la tiene, se quita. Un solo control de audio, y que suene.','Piloto Fundamentos de Administración.'),
('base-23','fotos','auditor','vigente',now(),'Lecciones iniciales',NULL,'Foto policial del tema en la introducción de todo recurso y en el paso 1 de toda actividad, no solo en la portada.','Cibercrimen U1-T1; piloto con DIEPO (27 observaciones).'),
('base-24','fotos','auditor','vigente',now(),'Lecciones iniciales',NULL,'Una foto no se repite en el curso. El banco tiene la misma foto con números distintos: se compara la imagen, no solo el número.','Normatividad; 0098 y 0408 son la misma.'),
('base-25','fotos','equipo','vigente',now(),'Lecciones iniciales',NULL,'El encuadre no corta cabezas ni caras. Se revisa en computador, celular vertical y celular horizontal.','Lista de control del equipo.'),
('base-26','fotos','auditor','vigente',now(),'Lecciones iniciales',NULL,'Al lado del texto va una foto horizontal; una vertical deja huecos. Si el texto queda estrecho, la foto va debajo, grande y entera.','Cuarta ronda de Normatividad.'),
('base-27','fotos','auditor','vigente',now(),'Lecciones iniciales',NULL,'No se pone una foto de relleno dentro de un diagrama ni debajo de sus botones.','Normatividad, «no tiene sentido en este espacio».'),
('base-28','fotos','equipo','vigente',now(),'Lecciones iniciales',NULL,'No se usan fotos de militares cuando se pide Policía Nacional.','El banco describe así 0112, 0512 y 0514.'),
('base-29','fotos','prueba','vigente',now(),'Lecciones iniciales',NULL,'Las fotos van en el contenido, en un campo terminado en «_url», nunca escritas en el código: Praxia rechaza esas plantillas.','Regla de Praxia desde el 30/12/2026.'),
('base-30','mapas','auditor','vigente',now(),'Lecciones iniciales',NULL,'En un mapa conceptual cada concepto aparece una sola vez y se une a otro con flecha y palabra de enlace de 14 px o más. Ninguno suelto.','Cibercrimen U1-T1, devuelto tres veces.'),
('base-31','mapas','auditor','vigente',now(),'Lecciones iniciales',NULL,'El mapa es lo primero que se ve al abrir y conserva su forma desde 680 px: no se esconde en un paso ni se vuelve lista.','Normatividad U1-T4-R3, «No hay mapa».'),
('base-32','mapas','auditor','vigente',now(),'Lecciones iniciales',NULL,'En el mapa, el nodo central no cambia de color al tocar otros y la explicación se abre junto a la casilla tocada. Se prueba cada nodo.','Cuarta ronda de Normatividad.'),
('base-33','actividades','auditor','vigente',now(),'Lecciones iniciales',NULL,'Las preguntas llevan opciones marcables. La retroalimentación sale en el mismo lugar: primero la consecuencia elegida y luego la recomendada.','Cibercrimen U1-T1. Si la nota al diseñador pide ocultar respuestas, manda la nota.'),
('base-34','actividades','equipo','vigente',now(),'Lecciones iniciales',NULL,'Nada de «entregue en esta plataforma» ni «en Moodle»: el estudiante ya está dentro. Se conserva el formato pedido: Word, PDF o Excel.','Lista de control del equipo.'),
('base-35','actividades','auditor','vigente',now(),'Lecciones iniciales',NULL,'Los archivos o resultados que el guion promete y no llegaron no se inventan: se rotulan «Salida prevista» y se avisa a la auditora.','Cibercrimen U1-T1.'),
('base-36','actividades','auditor','vigente',now(),'Lecciones iniciales',NULL,'La comparación de rutas va en tabla: ruta, beneficio y riesgo.','Cibercrimen U1-T1.'),
('base-37','actividades','auditor','vigente',now(),'Lecciones iniciales',NULL,'En listas de verificación la casilla no se estira más que su texto: pregunta centrada y casillas de igual altura.','Normatividad U1-T3-R6.'),
('base-38','actividades','equipo','vigente',now(),'Lecciones iniciales',NULL,'No se mezcla la instrucción (qué hacer) con la indicación (cómo recorrer el recurso).','Lista de control del equipo.'),
('base-39','bibliografia','diepo','vigente',now(),'Lecciones iniciales',NULL,'Los enlaces son permanentes (DOI o repositorio) y se prueban uno a uno antes de entregar.','Piloto con DIEPO, 24 observaciones.'),
('base-40','bibliografia','equipo','vigente',now(),'Lecciones iniciales',NULL,'Si un enlace abre en el navegador pero no dentro de Praxia, no es un error: se le aclara al auditor. Si no abre en ningún lado, se cambia.','Aclaración acordada el 30/12/2026.'),
('base-41','celular','equipo','vigente',now(),'Lecciones iniciales',NULL,'En celular va una versión compacta, con la indicación y los criterios contraídos, probada en vertical y horizontal.','Lista de control del equipo.'),
('base-42','praxia','prueba','vigente',now(),'Lecciones iniciales',NULL,'Los estilos nuevos van en un bloque <style> propio: Praxia reescribe el que empieza por :root{--nav y se pierde lo que se le agregue.','Dañó siete recursos ya marcados como corregidos.'),
('base-43','praxia','prueba','vigente',now(),'Lecciones iniciales',NULL,'Antes de marcar «corregido» se abre el archivo ya publicado y se mira en 1280, 844 y 390 px. Comparar solo el texto no basta.','Normatividad U1-T4-R3.'),
('base-44','praxia','prueba','vigente',now(),'Lecciones iniciales',NULL,'Se publica de uno en uno, esperando a que cada recurso quede en GENERADO.','Con envíos seguidos, 34 recursos quedaron con error.'),
('base-45','praxia','prueba','vigente',now(),'Lecciones iniciales',NULL,'Antes de cambiar una plantilla se mira quién más la usa. Si la usan otros recursos, se hace una variante nueva.','act-g-04-esp-c-v2 la usaban seis cursos.'),
('base-46','praxia','prueba','vigente',now(),'Lecciones iniciales',NULL,'Al asignar una plantilla nueva, Praxia vuelve a llenar el contenido con IA: se espera a que termine y se repone el texto literal del guion.','Cibercrimen, 30/12/2026.'),
('base-47','praxia','prueba','vigente',now(),'Lecciones iniciales',NULL,'Una plantilla nueva de actividad queda sin voz hasta que se revisa su botón en Praxia; sin eso «Escuchar la indicación» queda mudo.','Cibercrimen, 30/12/2026.'),
('base-48','praxia','prueba','vigente',now(),'Lecciones iniciales',NULL,'Una prueba automática se comprueba primero con un caso malo conocido: una que nunca falla no sirve.','La primera medición de huecos decía «bien» a todo.')
) AS inicial
WHERE NOT EXISTS (SELECT 1 FROM agente_lecciones WHERE clave IS NOT NULL); -- solo la primera vez, para no gastar números al repetir la migración

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ova_app') THEN
    GRANT SELECT, INSERT, UPDATE ON agente_lecciones TO ova_app; -- sin DELETE: nada se borra
  END IF;
END $$;
