-- Nombre del documento del syllabus (el título del Google Doc) guardado en cada lectura de bibliografía: así una lectura que no quedó
-- vinculada a un curso de Praxia se reconoce por el nombre de su syllabus en la pantalla y en el Excel. Idempotente; usuario DUEÑO.
ALTER TABLE bib_trabajos ADD COLUMN IF NOT EXISTS syllabus_titulo text CHECK (syllabus_titulo IS NULL OR char_length(syllabus_titulo) <= 300);
