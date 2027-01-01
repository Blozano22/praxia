import { useEffect, useState } from 'react'
import Titulo from './Titulo.jsx'
import ErrorCarga from './ErrorCarga.jsx'
import { api } from '../lib/api.js'
import { cargarConfigN8n, guardarWebhook, guardarWebhookGuiones, guardarWebhookH5p, guardarWebhookMatrices, guardarWebhookPublicar, guardarPruebasPlantillas, guardarWebhookPreparacion, guardarWebhookRubricas, leerWebhookRubricas, guardarWebhookAuditor, leerWebhookAuditor, guardarWebhookCompartir, leerWebhookCompartir, guardarWebhookGuardarDrive, leerWebhookGuardarDrive, guardarWebhookReemplazarUrls, leerWebhookReemplazarUrls, guardarWebhookEvaluaciones, leerWebhookEvaluaciones, guardarWebhookExplorar, leerWebhookExplorar, leerPruebasPlantillas, leerVideosActivo, guardarVideosActivo, leerWebhook, leerWebhookGuiones, leerWebhookH5p, leerWebhookPublicar, leerWebhookMatrices, leerWebhookPreparacion } from '../lib/syllabus.js'

// Direcciones (webhooks) de n8n que usa la plataforma. Se guardan en el servidor: el cambio vale para todas las personas.
const RE_URL = /^https:\/\/\S+$/

const ICONOS = {
  capas: 'M3 7l9-4 9 4-9 4-9-4zM3 12l9 4 9-4M3 17l9 4 9-4',
  doc: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7',
  tabla: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 10h18M9 4v16',
  codigo: 'M8 8l-5 4 5 4M16 8l5 4-5 4M14 5l-4 14'
}

// Una conexión por fila: qué hace a la izquierda; a la derecha, la dirección y «Guardar».
function Conexion({ titulo, ayuda, icono, leer, guardar, aviso, opcional = false, sinDireccion }) {
  const [valor, setValor] = useState(leer())
  const [guardado, setGuardado] = useState(leer())
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const limpio = valor.trim()
  const valida = RE_URL.test(limpio) || (opcional && !limpio) // las que se pueden vaciar dejan esa función desactivada
  const cambio = limpio !== guardado

  const guardarCambio = async () => {
    if (!valida || ocupado) return
    setOcupado(true); setError('')
    try {
      await guardar(limpio)
      setGuardado(limpio)
      aviso && aviso('Conexión guardada para todos')
    } catch (e) { setError(e.message || 'No se pudo guardar.') }
    setOcupado(false)
  }

  const estado = !valida && limpio ? ['mal', 'Escriba una dirección completa que empiece por https://'] : cambio ? ['cambio', 'Cambios sin guardar'] : !guardado ? ['falta', sinDireccion || 'Falta la dirección'] : ['ok', 'Guardada']
  return (
    <section className={'cx-fila' + (cambio ? ' cambio' : '')}>
      <div className="cx-que">
        <span className="cx-ico" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={ICONOS[icono]} /></svg></span>
        <div><h2>{titulo}</h2><p>{ayuda}</p></div>
      </div>
      <div className="cx-dir">
        <label htmlFor={'cx-' + titulo}>Dirección (webhook)</label>
        <div className="cx-campo">
          <input id={'cx-' + titulo} type="url" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="https://n8n.ejemplo.edu.co/webhook/..." aria-invalid={!valida}
            onKeyDown={(e) => { if (e.key === 'Enter') guardarCambio() }} />
          <button className="btn" disabled={!cambio || !valida || ocupado} onClick={guardarCambio}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
          {cambio && !ocupado && <button className="btn sec" onClick={() => { setValor(guardado); setError('') }}>Descartar</button>}
        </div>
        <span className={'cx-est ' + estado[0]} aria-live="polite"><i aria-hidden="true" />{estado[1]}</span>
        {error && <div className="msg bad" role="alert">{error}</div>}
      </div>
    </section>
  )
}

// Interruptor de la administración: mientras no estén aprobadas las plantillas, al preparar un curso se asigna cualquier plantilla subida.
function ModoPruebas({ aviso }) {
  const [on, setOn] = useState(leerPruebasPlantillas())
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const cambiar = async () => {
    if (ocupado) return
    setOcupado(true); setError('')
    try {
      await guardarPruebasPlantillas(!on)
      setOn(!on)
      aviso && aviso(!on ? 'Modo de pruebas encendido' : 'Modo de pruebas apagado')
    } catch (e) { setError(e.message || 'No se pudo guardar.') }
    setOcupado(false)
  }
  return (
    <section className={'cx-fila cx-pruebas' + (on ? ' activo' : '')}>
      <div className="cx-que">
        <span className="cx-ico" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={ICONOS.codigo} /></svg></span>
        <div>
          <h2>Modo de pruebas de plantillas</h2>
          <p>Mientras no estén aprobadas todas las plantillas, al pedir «Generar guiones» Praxia asigna <b>cualquier plantilla subida</b>, esté aprobada o no, pero <b>siempre de la formación del curso</b>: si una categoría no tiene variantes de esa formación (o el curso no dice su formación), se detiene con error igual que con el modo apagado. Vale para <b>todas las personas</b>, no solo para la administración, y <b>viene encendido</b> hasta que alguien lo apague aquí. <b>Apáguelo cuando las plantillas ya estén aprobadas.</b></p>
        </div>
      </div>
      <div className="cx-dir">
        <label htmlFor="cx-pruebas">Estado</label>
        <div className="cx-campo">
          <button id="cx-pruebas" type="button" role="switch" aria-checked={on} className={'cx-switch' + (on ? ' on' : '')} disabled={ocupado} onClick={cambiar}>
            <i aria-hidden="true" /><span>{on ? 'Encendido' : 'Apagado'}</span>
          </button>
        </div>
        <span className={'cx-est ' + (on ? 'cambio' : 'ok')} aria-live="polite"><i aria-hidden="true" />{on ? 'Encendido: se usan plantillas sin aprobar. Apáguelo cuando ya estén aprobadas.' : 'Apagado: solo se asignan plantillas aprobadas de la formación del curso.'}</span>
        {error && <div className="msg bad" role="alert">{error}</div>}
      </div>
    </section>
  )
}

// Interruptor de la administración: «Videos del curso» (pedir los videos de los guiones al servicio de videos DIEPO). Viene apagado.
function ModoVideos({ aviso }) {
  const [on, setOn] = useState(leerVideosActivo())
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const cambiar = async () => {
    if (ocupado) return
    setOcupado(true); setError('')
    try {
      await guardarVideosActivo(!on)
      setOn(!on)
      aviso && aviso(!on ? 'Generación de videos encendida' : 'Generación de videos apagada')
    } catch (e) { setError(e.message || 'No se pudo guardar.') }
    setOcupado(false)
  }
  return (
    <section className={'cx-fila cx-pruebas' + (on ? ' activo' : '')}>
      <div className="cx-que">
        <span className="cx-ico" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={ICONOS.capas} /></svg></span>
        <div>
          <h2>Generación de videos</h2>
          <p>Sección «Videos del curso» en Matrices y H5P: pide al servicio de videos DIEPO los podcast, videos académicos y microlearning de los guiones. <b>Apagada</b>, la sección no aparece y no se puede pedir ningún video. Vale para <b>todas las personas</b>.</p>
        </div>
      </div>
      <div className="cx-dir">
        <label htmlFor="cx-videos">Estado</label>
        <div className="cx-campo">
          <button id="cx-videos" type="button" role="switch" aria-checked={on} className={'cx-switch' + (on ? ' on' : '')} disabled={ocupado} onClick={cambiar}>
            <i aria-hidden="true" /><span>{on ? 'Encendida' : 'Apagada'}</span>
          </button>
        </div>
        <span className={'cx-est ' + (on ? 'ok' : 'falta')} aria-live="polite"><i aria-hidden="true" />{on ? 'Encendida: se ven y se pueden pedir los videos.' : 'Apagada: no se muestran ni se piden videos.'}</span>
        {error && <div className="msg bad" role="alert">{error}</div>}
      </div>
    </section>
  )
}

export default function Conexiones({ aviso }) {
  const [listo, setListo] = useState(false)
  const [enCurso, setEnCurso] = useState(0)
  useEffect(() => { api('GET', '/admin/trabajos-en-curso').then((r) => setEnCurso((r && r.total) || 0)).catch(() => {}) }, []) // aviso opcional: si falla, no se muestra
  const [fallo, setFallo] = useState(false)
  // Siempre lo último guardado en el servidor. cargarConfigN8n no dice si falló: se comprueba antes, para no mostrar «Apagado» o «Falta la dirección» sin saberlo.
  const cargar = () => api('GET', '/config/n8n').then(() => cargarConfigN8n(true)).then(() => { setFallo(false); setListo(true) }).catch(() => setFallo(true))
  useEffect(() => { cargar() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="wrapx fade">
      <Titulo icono="conexion">
        <h1>Conexión con n8n</h1>
        <p className="lead">Las direcciones de n8n a las que la plataforma envía el trabajo.</p>
        <span className="cx-equipo"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2" /><path d="M3 19c0-3 2.7-5 6-5s6 2 6 5M16 5.5a3 3 0 0 1 0 5.5M18 14.5c1.8.6 3 2.2 3 4.5" /></svg>Los cambios los usa todo el equipo</span>
      </Titulo>
      {enCurso > 0 && <p className="cx-pie" role="status">Hay {enCurso} {enCurso === 1 ? 'generación' : 'generaciones'} en curso: no reinicie el servidor.</p>}
      {fallo && <ErrorCarga texto="No se pudo cargar la configuración: no se sabe qué está guardado." onReintentar={cargar} />}
      {listo && (
        <>
          <div className="cx-lista2">
            <Conexion titulo="Crear las unidades" icono="capas" ayuda="Recibe el syllabus, la carpeta de destino y la bibliografía leída, y crea un documento por unidad. Solo crea la estructura."
              leer={leerWebhook} guardar={guardarWebhook} aviso={aviso} />
            <Conexion titulo="Preparar el curso (variantes de plantillas)" icono="capas" ayuda="Se llama al pedir «Generar guiones»: lee las estructuras del curso y pide a Praxia la variante de plantilla de cada recurso. Praxia espera su respuesta (200 al terminar) antes de generar los guiones."
              leer={leerWebhookPreparacion} guardar={guardarWebhookPreparacion} aviso={aviso} opcional sinDireccion="Falta la dirección: sin ella la preparación del curso queda desactivada." />
            <ModoPruebas aviso={aviso} />
            <Conexion titulo="Crear los guiones de una unidad" icono="doc" ayuda="Recibe una unidad ya creada y arma sus guiones. Solo se usa al trabajar dentro de un syllabus."
              leer={leerWebhookGuiones} guardar={guardarWebhookGuiones} aviso={aviso} />
            <Conexion titulo="Generar las evaluaciones de una unidad" icono="tabla" ayuda="Paso «Evaluaciones» del curso y pantalla «Generar evaluaciones». Recibe por POST { trabajo_id, curso, unidad, evaluaciones, syllabus_url, estructura_url, guiones, carpeta, carpeta_guiones, carpeta_salida, aviso_url, aviso_token }, responde enseguida y crea en Drive la carpeta «Evaluaciones - carpeta del guion - syllabus / Unidad N» con los bancos (Formativa 1, Formativa 2, Sumativa) y el informe. Al terminar avisa a Praxia en aviso_url con la cabecera x-praxia-token."
              leer={leerWebhookEvaluaciones} guardar={guardarWebhookEvaluaciones} aviso={aviso} />
            <Conexion titulo="Explorar la carpeta de un curso (evaluaciones)" icono="doc" ayuda="Pantalla «Generar evaluaciones». Recibe por POST { exploracion_id, carpeta_id, token, verificar_url }, confirma el pedido con Praxia (GET verificar_url con la cabecera x-praxia-token) y responde con los nombres e IDs de la carpeta y de sus subcarpetas, para elegir el syllabus y los guiones. Si no responde, Praxia intenta leer la carpeta como pública."
              leer={leerWebhookExplorar} guardar={guardarWebhookExplorar} aviso={aviso} />
            <Conexion titulo="Generar las matrices de recursos" icono="tabla" ayuda="Recibe la orden de crear (o volver a crear) la matriz de una unidad, con su formación y sus guiones. Responde enseguida y avisa el resultado a Praxia."
              leer={leerWebhookMatrices} guardar={guardarWebhookMatrices} aviso={aviso} opcional sinDireccion="Falta la dirección: sin ella no aparece el botón «Generar matriz»." />
            <Conexion titulo="Generar los recursos H5P" icono="codigo" ayuda="Recibe la orden de generar los recursos H5P de las matrices listas, con un máximo por corrida. Responde cuando ya planificó y avisa el avance a Praxia."
              leer={leerWebhookH5p} guardar={guardarWebhookH5p} aviso={aviso} opcional sinDireccion="Falta la dirección: sin ella no aparece el botón «Generar H5P»." />
            <Conexion titulo="Publicar un recurso H5P aprobado" icono="codigo" ayuda="Recibe la orden de armar el .h5p de un recurso que la persona aprobó y subirlo a Drive (si ya existía, reemplaza el contenido del mismo archivo). Responde enseguida y avisa el resultado a Praxia."
              leer={leerWebhookPublicar} guardar={guardarWebhookPublicar} aviso={aviso} opcional sinDireccion="Falta la dirección: sin ella no aparece «Aprobar y publicar»." />
            <ModoVideos aviso={aviso} />
            <Conexion titulo="Generar rúbricas de evaluación" icono="tabla" ayuda="Recibe los enlaces de las unidades de una asignatura (unidad_url, uno por línea) y la carpeta de Drive (carpeta_url), crea la rúbrica en Google Sheets y responde con su enlace (url) y un detalle (log). Praxia espera su respuesta hasta 6 minutos."
              leer={leerWebhookRubricas} guardar={guardarWebhookRubricas} aviso={aviso} opcional sinDireccion="Falta la dirección: sin ella la pantalla «Generar rúbrica» no puede generar." />
            <Conexion titulo="Auditar guion (Auditor de guiones)" icono="doc" ayuda="Recibe por POST (multipart) los campos guion_file o guion_url, syllabus_file o syllabus_url, estructura_file o estructura_url, nombre y correo, y responde { ok, job_id }. Praxia consulta el avance en esta misma dirección terminada en «-estado» (…-estado?job=…) cada 6 segundos, hasta 20 minutos."
              leer={leerWebhookAuditor} guardar={guardarWebhookAuditor} aviso={aviso} opcional sinDireccion="Falta la dirección: sin ella la pantalla «Auditor de guiones» no puede enviar revisiones." />
            <Conexion titulo="Compartir la carpeta de Drive con el diseñador" icono="doc" ayuda="Al asignar un curso a un diseñador, Praxia envía por POST { proyecto_id, carpeta_raiz, correo_disenador, rol: 'writer', anterior_correo? } (anterior_correo solo al reasignar) y n8n comparte la carpeta con esa persona. Si falla o no está configurada, la asignación se guarda igual y se avisa para compartirla a mano."
              leer={leerWebhookCompartir} guardar={guardarWebhookCompartir} aviso={aviso} opcional sinDireccion="Falta la dirección: la carpeta de Drive habrá que compartirla manualmente con cada diseñador." />
            <Conexion titulo="Guardar en Drive (guía y presentaciones de tema)" icono="doc" ayuda="Al generar la guía de un curso de Praxia, o al pulsar «Guardar en Drive» en «Presentación de tema» (un envío por tema), se envía por POST { proyecto_id, carpeta_raiz, subcarpeta?, nombre, tipo_mime: 'text/html', contenido }; n8n crea el archivo en la subcarpeta «Guía de la asignatura» (si no llega subcarpeta) o «Presentación de tema» de la carpeta del curso (la crea si no existe), o actualiza el que tenga ese nombre, y responde { ok, url }. Flujo para importar: n8n/guardar-en-drive.json. Use una ruta de webhook difícil de adivinar."
              leer={leerWebhookGuardarDrive} guardar={guardarWebhookGuardarDrive} aviso={aviso} opcional sinDireccion="Falta la dirección: la guía y las presentaciones se generan igual, pero no se guardan en Drive." />
            <Conexion titulo="Reemplazar URL en los guiones" icono="doc" ayuda="Pantalla «Cambio de URLs». Se envía por POST { documentoId, cambios: [{ vieja, nueva }] } (un envío por guion, solo tras confirmar); n8n cambia en el Google Doc el texto y el hipervínculo de esas direcciones y responde { ok, reemplazos }. Praxia relee el documento para comprobarlo. Flujo para importar: n8n/reemplazar-urls.json. Use una ruta de webhook difícil de adivinar."
              leer={leerWebhookReemplazarUrls} guardar={guardarWebhookReemplazarUrls} aviso={aviso} opcional sinDireccion="Falta la dirección: «Cambio de URLs» muestra la vista previa, pero no puede aplicar cambios." />
          </div>
          <p className="cx-pie">Cada dirección debe empezar por https://. El cambio se aplica a todas las personas desde su siguiente envío.</p>
        </>
      )}
    </div>
  )
}
