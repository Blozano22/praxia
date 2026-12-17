import 'dotenv/config'

const exigir = (nombre) => {
  const v = process.env[nombre]
  if (!v) throw new Error('Falta la variable de entorno ' + nombre + ' (ver servidor/.env.ejemplo)')
  return v
}

export const config = {
  puerto: Number(process.env.PORT || 3001),
  baseDatos: exigir('DATABASE_URL'),
  secretoJwt: (() => {
    const s = exigir('JWT_SECRET')
    if (s.length < 32) throw new Error('JWT_SECRET debe tener al menos 32 caracteres')
    return s
  })(),
  // La sesión se renueva sola mientras se usa la plataforma: vence tras N días SIN actividad, y en todo caso a los M días de haber iniciado.
  // (HORAS_SESION, de versiones anteriores, ya no se usa.)
  diasInactividad: Number(process.env.SESION_DIAS_INACTIVIDAD || 7),
  diasSesionMaximo: Number(process.env.SESION_DIAS_MAXIMO || 30),
  cookieSegura: process.env.COOKIE_SEGURA === 'true',
  origenPermitido: process.env.ORIGEN_PERMITIDO || '',
  carpetaWeb: process.env.CARPETA_WEB || '',
  // Flujo de n8n que escribe los guiones de una unidad (lo llama el servidor). Si el administrador guarda otra dirección en «Conexión n8n», se usa esa.
  n8nGuionesDefecto: process.env.N8N_GUIONES_URL || 'https://n8n.americana.edu.co/webhook/unidad-a-guiones-bibliografia',
  // Flujo de n8n que crea un documento por unidad a partir del syllabus (lo llama el servidor). Si el administrador guarda otra dirección en «Conexión n8n», se usa esa.
  n8nUnidadesDefecto: process.env.N8N_UNIDADES_URL || 'https://n8n.americana.edu.co/webhook/syllabus-a-plantilla-bibliografia-v2',
  // Webhooks de n8n a los que Praxia entrega órdenes de matrices y H5P. Lo normal es guardarlos en «Conexión n8n»; esto es el respaldo.
  n8nMatricesUrl: process.env.N8N_MATRICES_URL || '', // vacío = «Generar matriz» desactivado
  n8nH5pUrl: process.env.N8N_H5P_URL || '', // vacío = «Generar H5P» desactivado
  // «Modo de pruebas de plantillas» cuando la administración aún no lo ha encendido ni apagado en «Conexión n8n»: ENCENDIDO por defecto mientras no estén aprobadas las plantillas
  // (para poder generar guiones de prueba en producción). PRUEBAS_PLANTILLAS=0 en el .env lo deja apagado por defecto.
  pruebasPlantillasPorDefecto: process.env.PRUEBAS_PLANTILLAS !== '0',
  // «Propuesta de diseño con Claude» (opción de Regenerar): clave de la API de Anthropic, solo en el servidor. Vacía = la opción queda desactivada.
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
  anthropicModelo: process.env.ANTHROPIC_MODELO || 'claude-sonnet-5-5',
  // «Sustento epistemológico»: Haiku busca teorías con la web de Anthropic; OpenAI busca en paralelo y elige. Sin las dos claves, el apartado queda desactivado.
  anthropicModeloHaiku: process.env.ANTHROPIC_MODELO_HAIKU || 'claude-haiku-5-5',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  openaiModelo: process.env.OPENAI_MODELO || 'gpt-4.1',
  n8nPublicarUrl: process.env.N8N_PUBLICAR_URL || '', // vacío = «Aprobar y publicar» (arma el .h5p y lo sube a Drive) desactivado
  // Dirección pública de ESTA Praxia que n8n usa para responder (pedir variantes). Vacía = n8n usa la de producción. En pruebas locales:
  // la dirección https del túnel (ngrok), sin barra final ni «/api»; debe ser de ngrok o la de producción (n8n rechaza otras).
  praxiaUrlPublica: ((v) => (/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[A-Za-z0-9._~-]+)*$/i.test(v) ? v : ''))((process.env.PRAXIA_URL_PUBLICA || '').trim().replace(/\/+$/, '')),
  n8nPreparacionUrl: process.env.N8N_PREPARACION_URL || '', // vacío = «Preparar el curso» (asignar variantes antes de los guiones) desactivado
  // Secreto con el que n8n FIRMA los avisos a Praxia (HMAC-SHA256). Sin él el receptor de avisos queda desactivado.
  // El «anterior» permite rotarlo sin cortar los avisos: durante el cambio se aceptan los dos.
  n8nEventosSecreto: process.env.N8N_EVENTOS_SECRETO || '',
  n8nEventosSecretoAnterior: process.env.N8N_EVENTOS_SECRETO_ANTERIOR || '',
  // Tope (MB) de lo que Praxia envía a n8n en un solo paquete: n8n acepta 16 MiB por defecto y falla con un error poco claro.
  n8nPaqueteMaxMb: Number(process.env.N8N_PAQUETE_MAX_MB || 12),
  // Minutos máximos que se espera la respuesta de n8n antes de darla por fallida.
  n8nMinutosMaximo: Number(process.env.N8N_MINUTOS_MAXIMO || 45),
  // Servicio de plantillas H5P (el mismo que usa n8n): arma el .h5p desde una plantilla y su contenido JSON. La clave (cabecera X-API-Key) es la misma SERVICIO_CLAVE de n8n.
  // Sin clave, «Descargar .h5p» del editor responde 503.
  servicioPlantillasUrl: (process.env.SERVICIO_PLANTILLAS_URL || 'https://proyectos.americana.edu.co/plantillas-diepo').replace(/\/+$/, ''),
  servicioPlantillasClave: process.env.SERVICIO_PLANTILLAS_CLAVE || '',
  // Servicio de videos DIEPO (podcast, video académico, microlearning de los guiones). Sin clave, la generación de videos queda apagada.
  servicioVideosUrl: (process.env.SERVICIO_VIDEOS_URL || 'https://proyectos.americana.edu.co/diepo').replace(/\/+$/, ''),
  servicioVideosClave: process.env.SERVICIO_VIDEOS_CLAVE || '',
  // Clave con la que el servicio de H5P consulta el banco de íconos (cabecera X-API-Key). Por defecto, la misma SERVICIO_CLAVE que ya usa Praxia con ese servicio.
  iconosClave: process.env.ICONOS_CLAVE || process.env.SERVICIO_PLANTILLAS_CLAVE || '',
  // Si la plataforma se publica en una subcarpeta (p. ej. /praxia), la cookie de sesión se limita a ella.
  rutaBase: process.env.RUTA_BASE || '/'
}
