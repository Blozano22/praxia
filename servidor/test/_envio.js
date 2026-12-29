// Para las pruebas que envían un curso a diseño sin tratar de las matrices: las da por generadas solo durante el envío.
export async function conMatrices(pool, correo, proyecto, enviar) {
  await pool.query(`INSERT INTO pipeline_matrices (propietario_id, proyecto_id, unidad, estado, detalle, actualizado_en)
    SELECT u.id, $2, n, 'creada', 'solo-para-enviar', now() FROM usuarios u, generate_series(1, 9) n WHERE u.correo = $1 ON CONFLICT DO NOTHING`, [correo, proyecto])
  try { return await enviar() } finally { await pool.query("DELETE FROM pipeline_matrices WHERE detalle = 'solo-para-enviar'") }
}
