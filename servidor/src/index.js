import { config } from './config.js'
import { crearApp } from './app.js'
import { recuperarTrabajos } from './guiones/rutas.js'
import { recuperarUnidades } from './unidades/rutas.js'
import { limpiarPipeline } from './pipeline/eventos.js'
import { revisarColasRegenerar } from './pipeline/lanzar.js'
import { seguirPedidos } from './videos/rutas.js'
import { limpiarNotificaciones } from './notificaciones.js'
import { recuperarFotos } from './banco-fotos-subir.js'

// Un error no capturado no debe tumbar el servidor sin dejar rastro. Una promesa rechazada se registra y se sigue; una excepción
// no controlada deja el proceso en estado dudoso: se registra y se sale (un servicio de systemd lo vuelve a levantar).
process.on('unhandledRejection', (e) => console.error('[promesa sin capturar]', e && e.stack ? e.stack : e))
process.on('uncaughtException', (e) => { console.error('[excepción sin capturar]', e && e.stack ? e.stack : e); process.exit(1) })

// Lo que estaba generándose cuando el servidor se detuvo ya no tiene quien espere la respuesta: se marca como fallido para poder reintentarlo.
recuperarTrabajos().catch((e) => console.error('[guiones]', e && e.message))
recuperarUnidades().catch((e) => console.error('[unidades]', e && e.message))
recuperarFotos().catch((e) => console.error('[banco-fotos]', e && e.message)) // fotos que se estaban analizando para el banco
// Los avisos viejos y la correspondencia de trabajos antiguos se borran solos (al arrancar y una vez al día).
const limpiar = () => { limpiarPipeline().catch((e) => console.error('[pipeline]', e && e.message)); limpiarNotificaciones().catch((e) => console.error('[notificaciones]', e && e.message)) }
limpiar()
setInterval(limpiar, 24 * 3600 * 1000).unref()
// Cola de «regenerar»: si una corrida H5P se cortó y nunca llegó su aviso de fin, lo que esperaba en la cola se lanza solo (cada 5 minutos).
setInterval(() => revisarColasRegenerar().catch((e) => console.error('[cola-regenerar]', e && e.message)), 5 * 60 * 1000).unref()
// Videos en marcha: se pregunta por ellos al servicio de videos cada minuto, aunque nadie tenga abierta la página del curso.
const seguirVideos = () => seguirPedidos().catch((e) => console.error('[videos]', e && e.message))
seguirVideos()
setInterval(seguirVideos, 60 * 1000).unref()
crearApp().listen(config.puerto, () => console.log('Servidor listo en el puerto ' + config.puerto))
