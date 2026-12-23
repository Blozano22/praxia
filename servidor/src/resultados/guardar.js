// Guarda lo generado en «Generar rúbrica» y «Guía de la asignatura» (tabla resultados, sql/058) y conserva los 30 últimos por persona y tipo.
// Nunca lanza: si la tabla aún no existe o la base falla, generar sigue funcionando y solo no queda en la lista.

export async function guardarResultado(usuarioId, tipo, titulo, datos) {
  try {
    // La base se carga al guardar: así las rutas de rúbricas y guía se pueden importar sin DATABASE_URL
    const [{ sinUsuario }, { Q }] = await Promise.all([import('../db.js'), import('../consultas.js')])
    await sinUsuario(Q.resultadoCrear, [usuarioId, tipo, String(titulo).slice(0, 300), JSON.stringify(datos)])
    await sinUsuario(Q.resultadosPodar, [usuarioId, tipo])
  } catch (e) { console.warn('[resultados] no se pudo guardar (' + tipo + '): ' + e.message) }
}
