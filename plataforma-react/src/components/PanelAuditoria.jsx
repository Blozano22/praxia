import { useEffect, useRef, useState } from 'react'
import { mensajeDelCurso } from '../lib/agrupacion.js'
import { api, conPropietario } from '../lib/api.js'
import { useBorrador } from '../lib/borrador.js'
import { leerHash, ponerHash } from '../lib/hashEstado.js'
import { avisar, leer, useAlNotificar, useNotificaciones } from '../lib/notificaciones.js'
import { PARTES, RAPIDOS, conArticulo, falta, nombres, partesDe, partesPedidas, porPartes, siguienteParte, sinAprobar, yaEnviado } from '../lib/partes-auditoria.js'
import { CajonLateral } from './PanelCorreccion.jsx'
import { useConfirmar } from './Confirmar.jsx'
import { BotonChat, Burbujas, ENVIAR } from './Conversacion.jsx'
import CapturasAuditoria from './CapturasAuditoria.jsx'
import './auditoria-unidades.css'

// Auditoría de unidades (servidor/src/auditoria-unidades.js): lo que comparten las pantallas de los auditores, «Matrices y H5P» y el editor.
// Hay dos revisiones: nivel 1, el auditor pedagógico; nivel 2, el auditor de calidad. `a.nivel` dice quién tiene el tema ahora; `vista`, qué auditor está mirando (0 = diseñador o consulta).
const ico = (d, t = 15) => <svg width={t} height={t} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const CHECK = <path d="M5 12.5l4.5 4.5L19 7" />
const ALERTA = <><path d="M12 6v7" /><path d="M12 17.5h.01" /></>
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios)
export const DEVOLVER = ico(<><path d="M20 11a8 8 0 10-2.300 6" /><path d="M20 5v6h-6" /></>, 26)
const REVISOR = { 1: 'auditor pedagógico', 2: 'auditor de calidad' }

// Lo que aprobó un auditor con textos suyos, o lo que el diseñador ya devolvió, y todavía se está publicando: no es que el diseñador lo esté cambiando.
export const sePublica = (a) => !a.listo && a.motivo === 'se está publicando' && (a.estado === 'corregido' || (a.estado === 'aprobado' && !a.cambio))
// El diseñador lo está cambiando (regenerando, editando o publicando): se sigue viendo, pero no se abre hasta que termine.
export const loModifica = (a) => Boolean(a) && !a.listo && !sePublica(a)
const MODIFICA = 'El diseñador lo está modificando'
// De eso, lo que solo espera a que el diseñador publique lo último que guardó: los dos leen «Falta publicar». Lo que tiene por corregir no cuenta: se publica al devolverlo.
export const sinPublicar = (a) => Boolean(a) && !a.listo && Boolean(a.porPublicar) && a.estado !== 'correccion'
// Para el diseñador, también lo que no ha aprobado (como lo dice la lista, y qué le toca hacer): hasta que lo publique, el auditor no lo puede abrir.
const SIN_APROBAR = { 'falta aprobarlo': ['Por revisar', 'Apruébelo y publíquelo'], 'quedó con error': ['Con error', 'Quedó con error: corríjalo y publíquelo'] }
export const faltaQuePublique = (a) => sinPublicar(a) || (Boolean(a) && !a.listo && a.estado !== 'correccion' && a.motivo in SIN_APROBAR)
// Al auditor, por qué no lo puede abrir.
export const porQueNoAbre = (a) => (sinPublicar(a) ? 'Falta que el diseñador lo publique: podrá abrirlo cuando lo haga' : (loModifica(a) ? MODIFICA : 'Se está publicando') + ': podrá abrirlo cuando termine')
// Estado de un recurso → { clase, texto, corto }. El texto dice qué parte se mandó a corregir; `corto`, para las listas. A quien no lo está revisando se le dice de quién depende.
export function estadoAud(a, vista = 0) {
  if (!a) return null
  if (yaEnviado(a, vista)) return { clase: 'aprobado', texto: 'Aprobado' }
  if (vista && sinPublicar(a)) return { clase: 'espera', texto: 'Falta que el diseñador lo publique', corto: 'Falta publicar' }
  if (vista && loModifica(a)) return { clase: 'espera', texto: MODIFICA, corto: 'Modificándose' }
  if (!vista && faltaQuePublique(a)) return { clase: 'publicar', texto: (SIN_APROBAR[a.motivo] || ['Falta publicar'])[0] }
  const partes = partesPedidas(a), todas = Object.values(a.partes || {}), aprobadas = todas.filter((x) => x === 'aprobada').length
  if (vista === a.nivel) {
    if (sePublica(a)) return a.estado === 'corregido' ? { clase: 'corregido', texto: 'Corregido: se está publicando', corto: 'Corregido: publicando' } : { clase: 'aprobado', texto: 'Aprobado: se está publicando', corto: 'Aprobado' }
    if (a.estado === 'aprobado') return a.cambio ? { clase: 'cambio', texto: 'Cambió después de aprobarlo' } : { clase: 'aprobado', texto: 'Aprobado' }
    if (a.estado === 'correccion') return { clase: 'correccion', corto: 'Corrección pedida', texto: 'Corrección pedida' + (partes.length ? ': ' + nombres(partes) : '') }
    return a.estado === 'corregido' ? { clase: 'corregido', corto: 'Corregido: revíselo', texto: 'Corregido: ' + (partes.length ? 'revise ' + conArticulo(partes) : 'revíselo') } : aprobadas > 0 ? { clase: 'sin', texto: aprobadas + ' de ' + todas.length + ' partes aprobadas', corto: aprobadas + ' de ' + todas.length + ' partes' } : { clase: 'sin', texto: 'Por revisar' }
  }
  const el = REVISOR[a.nivel]
  if (a.estado === 'aprobado') return a.cambio ? { clase: 'cambio', texto: 'Cambió después de la auditoría' } : { clase: 'aprobado', texto: 'Aprobado por el ' + el }
  if (a.estado === 'correccion') return { clase: 'correccion', corto: 'Auditoría pide un cambio', texto: 'El ' + el + ' pide ' + (partes.length ? 'cambiar ' + conArticulo(partes) : 'un cambio') }
  if (a.estado === 'corregido') return { clase: 'corregido', texto: 'Corregido, lo revisa el ' + el }
  return { clase: 'sin', texto: 'Con el ' + el }
}
// Para contar y ordenar: lo aprobado que cambió después vuelve a estar por revisar, y lo que el auditor pedagógico envió a calidad queda aprobado para él, pase lo que pase allá.
export const ESTADOS_AUD = [{ id: 'aprobado', uno: 'Aprobado', varios: 'Aprobados' }, { id: 'corregido', uno: 'Corregido', varios: 'Corregidos' }, { id: 'correccion', uno: 'En corrección', varios: 'En corrección' }, { id: 'sin', uno: 'Por revisar', varios: 'Por revisar' }]
export const grupoAud = (a, vista = 0) => (yaEnviado(a, vista) ? 'aprobado' : a.estado === 'aprobado' ? (a.cambio ? 'sin' : 'aprobado') : a.estado === 'correccion' || a.estado === 'corregido' ? a.estado : 'sin')
// ¿Aprobó ya todo el tema quien lo tiene? (la misma regla del servidor)
export const temaCompleto = (t) => t.faltan.length === 0 && t.aprobados === t.total
// El que le toca a ese auditor: el siguiente de la lista (da la vuelta) que espera su revisión. Sin `actualId`, primero lo que ya le corrigieron.
export function siguientePorRevisar(recursos, actualId, vista = 1) {
  const cod = (r) => String(r.codigo || r.id)
  const l = [...recursos].sort((a, b) => (a.unidad || 0) - (b.unidad || 0) || (a.tema || 0) - (b.tema || 0) || cod(a).localeCompare(cod(b), undefined, { numeric: true }))
  const espera = (r) => r.auditoria && r.auditoria.nivel === vista && r.auditoria.listo && ['sin', 'corregido'].includes(grupoAud(r.auditoria)) && r.id !== actualId
  const i = l.findIndex((r) => r.id === actualId)
  return (i < 0 && l.find((r) => espera(r) && r.auditoria.estado === 'corregido')) || [...l.slice(i + 1), ...l.slice(0, i + 1)].find(espera) || null
}
export const ChipAud = ({ a, vista = 0 }) => { const e = estadoAud(a, vista); return e && <span className={'aud-chip ' + e.clase}>{e.texto}</span> }
// Cada parte del recurso con su estado, para las listas de los auditores: se ve cuál está aprobada y cuál falta.
export function PartesAud({ r, vista }) {
  const l = porPartes(r, vista)
  return l.length > 0 && <span className="aud-partes">{l.map((x) => <span key={x.p} className={x.clase} title={PARTES[x.p].boton + ': ' + x.texto.toLowerCase()}><i aria-hidden="true">{x.estado === 'aprobada' ? ico(CHECK, 10) : x.estado === 'sin' ? null : ico(ALERTA, 10)}</i>{PARTES[x.p].boton}<span className="aud-oculto">: {x.texto.toLowerCase()}</span></span>)}</span>
}

// Lo que el auditor marcó en las capturas y no ha mandado: diseño todavía no lo ve.
export const sinMandar = (n) => (n === 1 ? '1 corrección sin enviar' : n + ' correcciones sin enviar')

const HECHO = {
  aprobar: (n, r, c, x) => (x && x.faltan ? { tono: 'verde', titulo: ': ' + PARTES[c.parte].nombre + ' aprobad' + PARTES[c.parte].o, texto: falta(x.faltan) } : { tono: 'verde', titulo: ' aprobado', texto: x && x.publicado ? 'Quedó aprobado con sus cambios. Se está publicando la versión nueva.' : 'Quedó aprobado completo: ' + nombres(partesDe(r)) + '.' }),
  corregir: (n, r, c) => ({ tono: 'naranja', icono: 'lapiz', titulo: ': corrección enviada', texto: 'El diseñador ya recibió el aviso para corregir ' + (c.parte ? PARTES[c.parte].con : 'el recurso') + '.' }),
  'capturas/enviar': () => ({ tono: 'naranja', icono: 'lapiz', titulo: ': correcciones enviadas', texto: 'El diseñador ya recibió el aviso, con las capturas marcadas.' }),
  corregida: (n, r, c, x) => ({ tono: 'azul', titulo: ' devuelto al ' + REVISOR[n], texto: x && x.publicado ? 'Se está publicando la versión corregida. Ya recibió el aviso para revisarla.' : 'Ya recibió el aviso para revisarlo.' })
}
export const avisarDevuelto = (r, x) => { const h = HECHO.corregida(r.auditoria.nivel, r, {}, x); avisar({ ...h, titulo: (r.codigo || r.id) + h.titulo }) }
// ¿Tiene una corrección pedida que el diseñador no ha devuelto?
export const porDevolver = (r) => Boolean(r.auditoria && r.auditoria.estado === 'correccion')
// Pregunta al publicar un recurso con una corrección pedida (opciones de useConfirmar): true = publicar y devolver, 'otro' = solo publicar.
export function preguntaDevolver(r) {
  const a = r.auditoria, pedidas = (a.mensajes || []).filter((m) => (a.ronda || []).includes(m.id)), corta = (t) => (t.length > 140 ? t.slice(0, 139) + '…' : t)
  return { titulo: '¿Ya quedó corregido ' + (r.codigo || r.id) + '?', texto: 'El ' + REVISOR[a.nivel] + ' pidió ' + (pedidas.length > 1 ? 'estos cambios' : 'este cambio') + '. Si ya está, se publica y se le devuelve para que lo revise.' + (r.estado === 'GENERADO' ? '\nEn Drive se reemplaza el mismo archivo.' : ''),
    items: pedidas.slice(0, 4).map((m) => ({ icono: ico(ALERTA, 16), texto: (m.parte && m.parte !== 'recurso' ? PARTES[m.parte].boton + ': ' : '') + corta(m.texto) })), icono: DEVOLVER, textoConfirmar: 'Publicar y devolver', textoSecundario: 'Solo publicar', secundarioSuave: true }
}
// Franja del editor: estado, último mensaje y lo que puede hacer cada uno. rol: 'auditor' (con su nivel) | 'disenador' | '' (solo mira). parte: la pestaña abierta, que es la que se aprueba y la que se propone corregir. disponibles: las que se pueden abrir; onParte(p) abre otra. pendiente: hay cambios sin guardar; guardarAntes() los guarda antes de aprobar o de devolver.
// Cada revisión tiene su conversación: el auditor ve la suya; el diseñador, las dos, y escribe en la de quien tiene el tema.
export default function PanelAuditoria({ proyecto, propietario, recurso, parte = 'recurso', disponibles, onParte, rol, nivel = 0, listo = true, onCambio, siguiente, onSiguiente, pendiente = false, guardarAntes, pagina }) {
  const a = recurso.auditoria, sinEnviar = useRef(null)
  const [texto, setTexto, limpiar] = useBorrador('auditoria:' + (propietario || '') + ':' + proyecto + ':' + recurso.id, '')
  // «hilo=1» o «hilo=2» en la dirección (se llega desde una notificación): se abre esa conversación.
  const [abierto, setAbierto] = useState(() => !!leerHash('hilo'))
  const [hilo, setHilo] = useState(() => Number(leerHash('hilo')) || 0) // 0 = la de quien tiene el tema
  const [elegido, setElegido] = useState('') // qué hace el mensaje; vacío = lo propio del momento
  const [otraParte, setOtraParte] = useState('') // la que se manda a corregir, si no es la de la pestaña
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const [confirmar, dialogo] = useConfirmar()
  const previo = useRef(recurso.id)
  useEffect(() => { ponerHash({ hilo: '' }) }, [])
  useEffect(() => { if (previo.current === recurso.id) return; previo.current = recurso.id; setError(''); setAbierto(false); setElegido(''); setHilo(0); setOtraParte('') }, [recurso.id])
  useEffect(() => { setOtraParte('') }, [parte, abierto])
  const esAuditor = rol === 'auditor'
  const todos = (a && a.mensajes) || []
  const hilos = !a ? [] : esAuditor ? [nivel] : [2, 1].filter((n) => n === a.nivel || todos.some((m) => m.nivel === n))
  const enHilo = hilos.includes(hilo) ? hilo : esAuditor || !a ? nivel : a.nivel
  // Con la conversación a la vista, lo que llega de este recurso queda leído y no salta el aviso.
  const { lista } = useNotificaciones()
  const esDeAqui = (n) => n.recurso_id === recurso.id && n.para === rol && (n.nivel || 1) === enHilo && n.proyecto_id === proyecto && (!propietario || n.propietario_id === propietario)
  useAlNotificar((n, e) => { if (abierto && esDeAqui(n)) e.preventDefault() })
  const porLeer = abierto ? lista.filter((n) => !n.leida && esDeAqui(n)).map((n) => n.id).join() : ''
  useEffect(() => { if (porLeer) leer(porLeer.split(',')) }, [porLeer])
  if (!a) return null
  const id = encodeURIComponent(proyecto), rec = encodeURIComponent(recurso.id)
  const ruta = (accion) => (esAuditor ? '/auditoria-unidades/' + (nivel === 2 ? 'general/' : 'cursos/') + encodeURIComponent(propietario) + '/' + id + '/recursos/' + rec + '/' + accion : conPropietario('/auditoria-unidades/proyectos/' + id + '/recursos/' + rec + '/' + accion, propietario))
  const hacer = async (accion, cuerpo, conservar = false) => {
    setOcupado(accion); setError('')
    try {
      const resp = await api('POST', ruta(accion), cuerpo)
      if ('mensaje' in cuerpo && !conservar) limpiar()
      setElegido('')
      if (HECHO[accion]) { const h = HECHO[accion](a.nivel, recurso, cuerpo, resp); avisar({ ...h, titulo: (recurso.codigo || recurso.id) + h.titulo }) }
      if (onCambio) await onCambio()
      return true
    } catch (e) { setError(e.message || 'No se pudo completar la acción.'); if (e.datos && e.datos.cambio && onCambio) onCambio(); return false }
    finally { setOcupado('') }
  }
  const aprobar = async (cual) => {
    if (!(await confirmar(preguntaAprobar(cual)))) return
    setOcupado('aprobar'); setError('')
    const h = guardarAntes ? await guardarAntes() : undefined
    if (h === false) setOcupado(''); else await hacer('aprobar', { huella: h || a.huella, ...(a.partes ? { parte: cual } : {}) })
  }
  // Devolverlo corregido incluye lo que esté sin guardar y sin publicar.
  const devolver = async (cuerpo) => {
    setOcupado('corregida'); setError('')
    if (pendiente && guardarAntes && (await guardarAntes()) === false) { setOcupado(''); setError('No se pudieron guardar los cambios, así que no se devolvió al auditor.'); return false }
    return hacer('corregida', cuerpo)
  }
  const t = texto.trim(), el = REVISOR[a.nivel]
  const msgs = todos.filter((m) => m.nivel === enHilo)
  const vigentes = todos.filter((m) => m.nivel === (esAuditor ? nivel : a.nivel)), ultimo = vigentes[vigentes.length - 1]
  const quien = (m) => (m.rol === 'disenador' ? 'Diseñador' : m.nivel === 2 ? 'Auditor de calidad' : 'Auditor pedagógico')
  const mira = esAuditor && a.nivel !== nivel // el auditor pedagógico ya lo envió a calidad: solo consulta
  const cerrada = enHilo !== a.nivel // la conversación de la primera revisión, con el tema ya en la segunda
  const conCambios = esAuditor && !mira && a.listo && (pendiente || a.editado)
  const puedeCorregir = esAuditor && !mira && a.listo // también con una ya pedida: puede faltar otra parte
  const puedeDevolver = rol === 'disenador' && a.estado === 'correccion'
  // Lo que puede hacer el mensaje además de comentar: el auditor pide la corrección y el diseñador la devuelve ya hecha.
  const accion = puedeCorregir ? 'corregir' : puedeDevolver ? 'corregida' : ''
  const { impide = null, publica = false } = a.devolver || {}, publicara = publica || pendiente
  const modo = elegido === 'comentar' || !accion || (accion === 'corregida' && impide) ? 'comentar' : accion
  const partes = partesDe(recurso), abierta = partes.includes(parte) ? parte : partes[0]
  const corrige = otraParte || abierta
  // Se aprueba parte por parte: la abierta y, ya aprobada o devuelta al diseñador, se pasa a la que falta. Si esa no se puede abrir aquí (sin plantilla), se aprueba desde la misma franja.
  const pend = a.partes ? sinAprobar(a.partes) : [], sigue = siguienteParte(a.partes, abierta), seAbre = !disponibles || disponibles.includes(sigue)
  const revisa = esAuditor && !mira && a.listo
  const porAprobar = !revisa ? '' : !a.partes ? (a.estado !== 'aprobado' || a.cambio || pendiente ? abierta : '') : pendiente || (pend.includes(abierta) && !(a.partes[abierta] === 'correccion' && sigue && seAbre)) ? abierta : sigue && !seAbre ? sigue : ''
  const pasaA = revisa && !porAprobar && sigue && onParte ? sigue : ''
  const enParte = revisa && a.partes && pend.length > 0 && pend.length < partes.length
  const ultima = !a.partes || pend.every((p) => p === porAprobar)
  const preguntaAprobar = (cual) => {
    const cod = recurso.codigo || recurso.id, retira = a.partes ? a.partes[cual] === 'correccion' : a.estado === 'correccion', otras = pend.filter((p) => p !== cual), cuantas = sinEnviar.current ? sinEnviar.current(cual) : 0
    return { titulo: '¿Aprobar ' + (!a.partes || partes.length < 2 ? cod : cual === 'recurso' ? 'el recurso ' + cod : PARTES[cual].con + ' de ' + cod) + '?', icono: ico(CHECK, 26), tono: retira || cuantas ? 'aviso' : 'normal', textoConfirmar: 'Aprobar' + (a.partes && partes.length > 1 ? ' ' + PARTES[cual].nombre : ''),
      texto: [retira && 'Tiene una corrección pedida: al aprobar se retira y el diseñador ya no tendrá que atenderla.',
        otras.length ? 'Se aprueba solo esta parte. ' + falta(otras) : partes.length > 1 ? 'Queda aprobado completo: ' + nombres(partes) + '.' : 'Queda como revisado y correcto.',
        cuantas > 0 && (cuantas === 1 ? 'Tiene 1 corrección marcada en las capturas que no ha enviado: el diseñador no la verá.' : 'Tiene ' + cuantas + ' correcciones marcadas en las capturas que no ha enviado: el diseñador no las verá.'),
        conCambios && !otras.length && 'Los textos que corrigió se publican ahora.', 'Si después ve algo, puede pedir una corrección.'].filter(Boolean).join('\n') }
  }
  const pedidas = a.estado === 'correccion' ? msgs.filter((m) => (a.ronda || []).includes(m.id)) : []
  const enviar = () => (modo === 'corregida' ? devolver : (c) => hacer(modo, c))( { mensaje: t, ...(modo === 'corregir' ? { parte: corrige } : {}) })
  // Los propios se editan siempre; una corrección pedida o devuelta solo se elimina mientras sea de la última vuelta (la misma regla del servidor).
  const pasos = msgs.filter((m) => m.tipo !== 'comentario'), paso = pasos[pasos.length - 1]
  const tocar = async (metodo, m, cuerpo) => { await api(metodo, ruta('mensajes/' + m.id), cuerpo); if (onCambio) await onCambio() }
  const propios = rol ? {
    guardar: (m, x) => tocar('PATCH', m, { mensaje: x.texto }), eliminar: (m) => tocar('DELETE', m),
    eliminable: (m) => m.tipo === 'comentario' || (!cerrada && a.estado === m.tipo && (m === paso || pedidas.includes(m))),
    aviso: (m) => (m.tipo === 'correccion' ? 'También se retira ' + (pedidas.length > 1 ? 'esta corrección: las demás siguen pedidas.' : 'la corrección: el diseñador ya no tendrá que atenderla.') : m.tipo === 'corregido' ? 'El recurso vuelve a quedar con la corrección pendiente.' : '')
  } : undefined
  const aviso = error && <p className="er-msg bad" role="alert"><span>{error}</span></p>
  const porSubir = !esAuditor && faltaQuePublique(a) ? (SIN_APROBAR[a.motivo] ? SIN_APROBAR[a.motivo][1] : a.motivo[0].toUpperCase() + a.motivo.slice(1) + ': publíquelo') + ' para que el ' + el + ' lo pueda revisar.' : ''
  return (
    <>
      {dialogo}
      <div className={'er-corr aud-franja ' + (estadoAud(a, nivel) || {}).clase}>
        <ChipAud a={a} vista={nivel} />
        <span className="er-corr-res" title={porSubir || (ultimo && !mira && !conCambios && !a.sinEnviar ? ultimo.texto : undefined)}>{mira ? 'Usted ya aprobó este tema y lo envió. Aquí puede consultarlo.' : esAuditor && loModifica(a) ? (sinPublicar(a) ? 'Podrá revisarlo cuando lo haga.' : 'Podrá revisarlo cuando el diseñador termine y lo apruebe.') : porSubir ? porSubir : esAuditor && a.sinEnviar > 0 ? <><b className="aud-sinenviar">{sinMandar(a.sinEnviar)}.</b> Diseño todavía no {a.sinEnviar === 1 ? 'la' : 'las'} ve: envíe{a.sinEnviar === 1 ? 'la' : 'las'} desde «Capturas».</> : conCambios ? (ultima ? 'Al aprobar se publican sus cambios.' : 'Sus cambios se publican al aprobar la última parte. ' + falta(pend)) : enParte && a.estado !== 'correccion' ? 'Ya aprobó ' + conArticulo(partes.filter((p) => !pend.includes(p))) + '. ' + falta(pend) : a.estado === 'aprobado' && !a.cambio ? 'Quedó aprobado completo: ' + nombres(partes) + '.' : ultimo ? <><b>{quien(ultimo)}:</b> {ultimo.texto}</> : esAuditor ? (partes.length > 1 ? 'Apruebe cada parte por separado: ' + nombres(partes) + '.' : 'Revíselo completo y apruébelo, o pida el cambio que necesita.') : 'El ' + el + ' todavía no ha dejado comentarios.'}</span>
        <button type="button" className={'er-b er-b-s' + (puedeCorregir ? ' aud-pedir' : puedeDevolver ? ' ok' : '')} onClick={() => { setHilo(0); setAbierto(true) }} aria-haspopup="dialog">{puedeDevolver ? 'Responder al ' + el : puedeCorregir ? (a.estado === 'correccion' ? 'Pedir otra corrección' : 'Pedir corrección o comentar') : 'Comentarios'}{todos.length > 0 && ' (' + todos.length + ')'}</button>
        {rol && <CapturasAuditoria ruta={(x) => ruta(x) + (esAuditor ? '' : (propietario ? '&' : '?') + 'nivel=' + a.nivel)} clave={[propietario, proyecto, recurso.id, esAuditor ? nivel : a.nivel].join(':')} key={recurso.id + ':' + a.nivel} sinEnviar={sinEnviar} partes={partes} parte={abierta} a={a} rol={rol} recurso={recurso} puedeCorregir={puedeCorregir} impide={puedeDevolver && impide} ocupado={ocupado} error={error} pagina={pagina} onCambio={onCambio}
          enviarCorreccion={(version) => hacer('capturas/enviar', { version })} devolver={(mensaje) => devolver({ mensaje })} />}
        {porAprobar && <button type="button" className="er-b er-b-s ok" disabled={!!ocupado || !listo} title={listo ? undefined : 'Espere a que el recurso termine de abrirse'} onClick={() => aprobar(porAprobar)}>{ico(CHECK)}{ocupado === 'aprobar' ? 'Aprobando…' : 'Aprobar ' + (a.partes ? PARTES[porAprobar].nombre : nombres(partes))}</button>}
        {pasaA && <button type="button" className="er-b er-b-s ok" disabled={!!ocupado || !listo} onClick={() => onParte(pasaA)}>Revisar {PARTES[pasaA].nombre}{ico(<path d="M9 6l6 6-6 6" />)}</button>}
        {esAuditor && !porAprobar && !pasaA && siguiente && <button type="button" className="er-b er-b-s ok" title={'Abre ' + (siguiente.codigo || siguiente.id)} onClick={() => onSiguiente(siguiente)}>Siguiente por revisar{ico(<path d="M9 6l6 6-6 6" />)}</button>}
      </div>
      {!abierto && error && aviso}
      {abierto && (
        <CajonLateral titulo={(recurso.codigo || recurso.id) + (esAuditor ? ' · Con el diseñador' : ' · Con el ' + REVISOR[enHilo])} chip={<ChipAud a={a} vista={nivel} />} onCerrar={() => setAbierto(false)}>
          <div className="cnv">
            {hilos.length > 1 && <div className="cnv-hilos" role="group" aria-label="Conversación">{hilos.map((n) => <button key={n} type="button" aria-pressed={n === enHilo} onClick={() => { setHilo(n); setElegido('') }}>{n === 2 ? 'Auditor de calidad' : 'Auditor pedagógico'}</button>)}</div>}
            <Burbujas key={enHilo} mensajes={msgs} propios={propios} vacio={<><b>Todavía no hay mensajes</b><p>{cerrada ? 'En la primera revisión no se dejaron comentarios de este recurso.' : esAuditor ? 'Pida el cambio que necesita este recurso o deje un comentario.' : 'Aquí verá lo que el ' + el + ' escriba sobre este recurso.'}</p></>} />
            {rol && cerrada && <p className="cnv-cerrada">{mira ? 'El tema ya está con el auditor de calidad, que conversa aparte con el diseñador.' : 'Conversación de la primera revisión. Ahora el tema lo tiene el auditor de calidad.'}</p>}
            {rol && !cerrada && (
              <form className="cnv-red" onSubmit={(e) => { e.preventDefault(); if (t || modo === 'corregida') enviar() }}>
                {accion && !esAuditor && (
                  <div className="cnv-modo" role="group" aria-label="Qué hace este mensaje">
                    <button type="button" className="hecho" aria-pressed={modo === accion} disabled={accion === 'corregida' && !!impide} onClick={() => setElegido(accion)}>Ya lo corregí</button>
                    <button type="button" aria-pressed={modo === 'comentar'} onClick={() => setElegido('comentar')}>Solo comentar</button>
                  </div>
                )}
                {puedeCorregir && (
                  <div className="cnv-parte" role="group" aria-label="Qué hace este mensaje">
                    <span>Corregir</span>
                    <div>{partes.map((p) => <button key={p} type="button" className="pide" aria-pressed={modo === 'corregir' && corrige === p} onClick={() => { setElegido(''); setOtraParte(p) }}>{PARTES[p].boton}</button>)}</div>
                    <button type="button" aria-pressed={modo === 'comentar'} title="Le llega el mensaje, sin pedir una corrección" onClick={() => setElegido('comentar')}>Comentar</button>
                  </div>
                )}
                {modo === 'corregir' && (
                  <div className="cnv-rapidos" role="group" aria-label={'Mensajes rápidos: un clic envía la corrección de ' + PARTES[corrige].con}>
                    {RAPIDOS[corrige].map((x) => { const ya = pedidas.some((m) => m.parte === corrige && m.texto === x); return <button key={x} type="button" className={ya ? 'ya' : ''} disabled={!!ocupado || ya} title={ya ? 'Ya la pidió' : 'Un clic envía esta corrección'} onClick={() => hacer('corregir', { mensaje: x, parte: corrige }, true)}>{ya && ico(CHECK, 13)}{x}</button> })}
                  </div>
                )}
                {accion && !esAuditor && <p className="cnv-nota">{modo === 'corregida' ? (publicara ? 'Tiene cambios sin publicar: se ' + (pendiente ? 'guardan, se ' : '') + 'aprueban y se publican ahora, y el recurso vuelve al ' + el + '.' : 'El recurso vuelve al ' + el + ' para que lo revise otra vez.') : impide ? 'Todavía no se puede devolver: ' + impide + '.' : 'Le llega el mensaje, sin cambiar el estado del recurso.'}</p>}
                <div className="cnv-escribe">
                <textarea rows={esAuditor ? 1 : 3} maxLength={4000} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Mensaje" placeholder={modo === 'corregir' ? 'O escriba qué debe corregir' : modo === 'corregida' ? 'Cuente qué cambió (opcional)' : 'Escriba un comentario'} />
                {esAuditor && <button type="submit" className="cnv-enviar" disabled={!!ocupado || !t} aria-label={modo === 'corregir' ? 'Enviar la corrección de ' + PARTES[corrige].con : 'Enviar el comentario'} title="Enviar">{ico(ENVIAR, 19)}</button>}
                </div>
                {aviso}
                {!esAuditor && <button type="submit" className="btn" disabled={!!ocupado || (!t && modo !== 'corregida')}>{ocupado ? 'Enviando…' : modo === 'corregida' ? (publicara ? 'Publicar y devolver al ' : 'Devolver al ') + el : 'Enviar comentario'}</button>}
              </form>
            )}
          </div>
        </CajonLateral>
      )}
    </>
  )
}

// En qué va un tema para el diseñador → { clase, estado, detalle, envio: '' | 'nuevo' (al auditor) | 'cambio' (de vuelta al de calidad), faltan }.
export function pasoTema(t) {
  const cambio = t.estado === 'aprobado' && t.aprobados < t.total, faltan = t.faltan.length
  if (!t.estado || cambio) {
    const envio = faltan ? '' : cambio ? 'cambio' : 'nuevo'
    if (cambio) return { clase: 'cambio', estado: 'Cambió después de aprobado', detalle: faltan ? 'Para enviarlo otra vez falta terminar ' + plural(faltan, 'recurso', 'recursos') + '.' : 'Envíelo de nuevo: va directo al auditor de calidad.', envio, faltan }
    return faltan ? { clase: 'sin', estado: 'En diseño', detalle: (faltan === 1 ? 'Falta 1' : 'Faltan ' + faltan) + ' de ' + plural(t.total, 'recurso', 'recursos') + ' por aprobar y publicar.', envio, faltan } : { clase: 'lista', estado: 'Listo para enviar', detalle: plural(t.total, 'recurso aprobado y publicado', 'recursos aprobados y publicados') + '.', envio, faltan }
  }
  if (t.estado === 'aprobado') return { clase: 'aprobado', estado: 'Aprobado', detalle: 'Lo aprobó el auditor de calidad el ' + new Date(t.aprobada_en).toLocaleDateString() + '.', envio: '', faltan: 0 }
  const de = t.aprobados + ' de ' + plural(t.total, 'recurso aprobado', 'recursos aprobados'), el = REVISOR[t.estado === 'con_auditor' ? 1 : 2]
  const sin = t.faltan.filter((x) => x.publicar).length, fin = (sin ? ' · falta publicar ' + sin : '') + '.' // esos el auditor no los puede abrir
  return t.correcciones > 0 ? { clase: 'correccion', estado: 'Devuelto', detalle: 'El ' + el + ' pide ' + plural(t.correcciones, 'corrección', 'correcciones') + ' · ' + de + fin, envio: '', faltan: 0 } : { clase: 'general', estado: 'Con el ' + el, detalle: de + fin, envio: '', faltan: 0 }
}
const ICONO_TEMA = { aprobado: CHECK, correccion: ALERTA, cambio: ALERTA, general: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.500v5l3 2" /></>, lista: <path d="M5 12h14M13 6l6 6-6 6" />, sin: null }

function FilaTema({ t, puede, onEnviar }) {
  const [ver, setVer] = useState(false)
  const p = pasoTema(t)
  return (
    <li className={'aud-paso ' + p.clase}>
      <span className="aud-ic" aria-hidden="true">{ico(ICONO_TEMA[p.clase], 14)}</span>
      <div className="aud-paso-tx">
        <b>Tema {t.tema}{t.presentacion && <small> · con la presentación de la unidad</small>}</b>
        <span>{p.detalle}</span>
        {p.faltan > 0 && ver && <ul>{t.faltan.map((x) => <li key={x.codigo}><b>{x.codigo}</b> {mensajeDelCurso(x.motivo)}</li>)}</ul>}
      </div>
      <span className={'aud-chip ' + p.clase}>{p.estado}</span>
      {p.faltan > 0 ? <button type="button" className="mx4-q" aria-expanded={ver} aria-label={(ver ? 'Ocultar' : 'Ver') + ' qué falta en el Tema ' + t.tema} onClick={() => setVer(!ver)}>{ver ? 'Ocultar' : 'Ver qué falta'}</button>
        : puede && p.envio && <button type="button" className="btn sm" aria-haspopup="dialog" aria-label={'Enviar el Tema ' + t.tema} onClick={() => onEnviar(t, p.envio)}>{p.envio === 'cambio' ? 'Enviar de nuevo' : 'Enviar al auditor'}</button>}
    </li>
  )
}
// Tarjeta de cada unidad en «Matrices y H5P»: el diseñador envía tema por tema y ve en qué va cada uno. u: resumen de la unidad (o undefined si no tiene recursos H5P).
// enviar({ unidad, tema, nivel, opciones }): abre el envío. chat: { cual, abrir } para el chat de la unidad, o undefined si quien mira no participa.
export function FranjaUnidad({ u, auditoria, puede, enviar, chat }) {
  if (!u) return null
  const { auditores = [], curso } = auditoria
  const abrir = (t, envio) => enviar({ unidad: u.unidad, tema: t.tema, nivel: envio === 'cambio' ? 2 : 1, opciones: u.temas.filter((x) => pasoTema(x).envio === envio) })
  return (
    <section className={'aud-unidad' + (u.aprobada ? ' aprobada' : '')} aria-label={'Auditoría de la Unidad ' + u.unidad}>
      <header>
        <span className="aud-unidad-ic" aria-hidden="true">{ico(<><path d="M12 3l7 3v5c0 4.500-3 8.200-7 10-4-1.800-7-5.500-7-10V6z" /><path d="M9 12l2 2 4-4" /></>, 19)}</span>
        <div className="aud-unidad-tx">
          <b>{u.aprobada ? 'Unidad aprobada por el auditor de calidad' : 'Auditoría de la unidad'}</b>
          <span>{u.aprobada ? (curso ? 'El curso completo quedó aprobado el ' + new Date(curso.aprobado_en).toLocaleDateString() + '.' : 'Terminó las dos revisiones.') : 'Se envía por temas. Primero revisa ' + (auditores.length ? auditores.join(', ') : 'el auditor pedagógico (el curso aún no tiene uno asignado)') + ' y después el auditor de calidad.'}</span>
        </div>
        {chat && u.temas.some((t) => t.estado) && <BotonChat cual={chat.cual} total={u.chat[1] + u.chat[2]} onClick={chat.abrir} />}
      </header>
      <ul className="aud-pasos">{u.temas.map((t) => <FilaTema key={t.tema} t={t} puede={puede && !!enviar} onEnviar={abrir} />)}</ul>
    </section>
  )
}
