export const ICONOS = {
  edificio: '<path d="M3 9l9-6 9 6M5 9v10M9 9v10M15 9v10M19 9v10M3 19h18M2 22h20"/>',
  balanza: '<path d="M12 3v18M5 6h14M4 6l-3 7h6L4 6zM20 6l-3 7h6l-3-7zM8 21h8"/>',
  engranaje: '<circle cx="12" cy="12" r="3"/><path d="M19 12l2-1-2-4-2 1-2-2V4h-6v2L7 8 5 7l-2 4 2 1-2 2 2 4 2-1 2 1v2h6v-2l2-1 2 1 2-4z"/>',
  escudo: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM8 12l3 3 5-6"/>',
  equipo: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2"/><path d="M3 20v-2c0-3 3-5 6-5s6 2 6 5v2M15 14c3 0 6 2 6 5v1"/>',
  flujo: '<rect x="2" y="3" width="7" height="5" rx="1"/><rect x="15" y="16" width="7" height="5" rx="1"/><path d="M9 5h4a4 4 0 014 4v7M14 13l3 3 3-3"/>',
  objetivo: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/><path d="M12 12l8-8"/>',
  documento: '<path d="M5 2h10l4 4v16H5zM15 2v5h4M8 11h8M8 15h8M8 19h5"/>',
  grafica: '<path d="M3 3v18h18M7 17v-5h4v5M13 17V8h4v9M6 8l5-4 4 2 5-4"/>',
  seguridad: '<circle cx="8" cy="12" r="4"/><path d="M12 12h10M18 12v3M21 12v2"/>',
  territorio: '<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15"/>',
  dinero: '<circle cx="12" cy="12" r="9"/><path d="M15 8h-5a2 2 0 000 4h4a2 2 0 010 4H9M12 5v14"/>',
  red: '<circle cx="5" cy="12" r="2"/><circle cx="12" cy="5" r="2"/><circle cx="19" cy="12" r="2"/><circle cx="12" cy="19" r="2"/><path d="M6 10l4-4M14 6l4 4M18 14l-4 4M10 18l-4-4"/>',
  estrategia: '<circle cx="12" cy="12" r="9"/><path d="M9 15l2-5 5-2-2 5zM12 3v2M12 19v2"/>',
  idea: '<path d="M9 18h6M10 22h4M8 15c-2-2-3-4-2-7a6 6 0 0112 0c1 3 0 5-2 7-1 1-1 2-1 3H9c0-1 0-2-1-3z"/>',
  riesgo: '<path d="M12 3l10 18H2zM12 9v5M12 18h.01"/>'
}

const normalizar = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const REGLAS = [
  ['riesgo', /riesg|alert|incident/], ['seguridad', /seguridad|proteccion|acceso|clave/], ['dinero', /econom|dinero|presupuest|financ/],
  ['territorio', /territor|mapa|entorno|contexto/], ['balanza', /justicia|norma|legal|derecho|equilibr/], ['edificio', /public|institucion|gobierno|administracion/],
  ['equipo', /persona|equipo|actor|grupo|talento|comunicacion/], ['flujo', /proceso|procedimiento|flujo|coordinacion/], ['objetivo', /objetiv|resultado|meta|planeacion/],
  ['documento', /document|manual|guia|lectura|informe/], ['grafica', /graf|analisis|diagnost|indicador|evaluacion/], ['red', /red|conexion|sistem|relacion/],
  ['estrategia', /estrateg|direccion|brujula|decision/], ['idea', /idea|aprendiz|innov|conocim/], ['engranaje', /gestion|recurso|organiza|tecnolog/], ['escudo', /policia|servicio/]
]
const CLAVES = Object.keys(ICONOS)

export function iconoPara(texto, sal = '') {
  const n = normalizar(texto)
  const regla = REGLAS.find(([, re]) => re.test(n))
  if (regla) return ICONOS[regla[0]]
  let hash = 2166136261
  for (const c of n + String(sal)) { hash ^= c.codePointAt(0); hash = Math.imul(hash, 16777619) }
  return ICONOS[CLAVES[(hash >>> 0) % CLAVES.length]]
}
