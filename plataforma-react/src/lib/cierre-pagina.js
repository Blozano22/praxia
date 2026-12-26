// Pone un trozo de HTML justo antes de cerrar la página. Cuenta el ÚLTIMO </body>: una plantilla puede llevar otro dentro de su código (p. ej. la que arma un
// documento de Word para descargar) y, si se usa el primero, su script queda partido y el código sale escrito en la pantalla. Igual que el servicio H5P.
export function antesDelCierre(html, trozo) {
  const i = html.toLowerCase().lastIndexOf('</body>')
  return i >= 0 ? html.slice(0, i) + trozo + html.slice(i) : html + trozo
}
