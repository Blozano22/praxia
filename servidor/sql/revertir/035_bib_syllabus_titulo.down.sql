-- Quita el nombre guardado del syllabus en las lecturas de bibliografía (el documento en Drive no se toca).
ALTER TABLE bib_trabajos DROP COLUMN IF EXISTS syllabus_titulo;
