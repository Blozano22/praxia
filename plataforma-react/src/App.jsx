import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Dashboard, { DashboardEsqueleto } from './components/Dashboard.jsx'
import PortalSyllabus from './components/PortalSyllabus.jsx'
import Workspace from './components/Workspace.jsx'
import Editor from './components/Editor.jsx'
import PortalUnidades from './components/PortalUnidades.jsx'
import Login from './components/Login.jsx'
import { LEMA, Praxia } from './components/Marca.jsx'
import Bibliografia from './components/Bibliografia.jsx'
import MatrizAula from './components/MatrizAula.jsx'
import ReporteCursos from './components/ReporteCursos.jsx'
import PresentacionesMoodle from './components/PresentacionesMoodle.jsx'
import SustentoEpistemologico from './components/SustentoEpistemologico.jsx'
import GuiaAsignatura from './components/GuiaAsignatura.jsx'
import PaginaVideos from './components/PaginaVideos.jsx'
import CursosVideos from './components/CursosVideos.jsx'
import GaleriaVideos from './components/GaleriaVideos.jsx'
import TallerPlantillas from './components/TallerPlantillas.jsx'
import Plantillas from './components/Plantillas.jsx'
import AvisosPlantillas from './components/AvisosPlantillas.jsx'
import AsignacionDiseno from './components/AsignacionDiseno.jsx'
import AgenteDiseno from './components/AgenteDiseno.jsx'
import CursosAsignados from './components/CursosAsignados.jsx'
import { Avisos, Campana } from './components/Notificaciones.jsx'
import { arrancarNotificaciones, detenerNotificaciones, leer as leerNotificaciones } from './lib/notificaciones.js'
import Seguimiento, { SeguimientoCurso } from './components/Seguimiento.jsx'
import TrazaCurso from './components/TrazaCurso.jsx'
import PlanEstudio from './components/PlanEstudio.jsx'
import Usuarios from './components/Usuarios.jsx'
import CursoPiloto from './components/CursoPiloto.jsx'
import PlantillasImagenes from './components/PlantillasImagenes.jsx'
import GenerarRubrica from './components/GenerarRubrica.jsx'
import GenerarEvaluaciones from './components/GenerarEvaluaciones.jsx'
import AuditorGuiones from './components/AuditorGuiones.jsx'
import { arrancarSondeo, detenerSondeo, fijarAnfitrion } from './lib/trabajosGuiones.js'
import { arrancarSondeoUnidades, detenerSondeoUnidades, fijarAnfitrionUnidades } from './lib/trabajosUnidades.js'
import UnidadesEnCurso from './components/UnidadesEnCurso.jsx'
import { olvidarConfigN8n } from './lib/syllabus.js'
import Conexiones from './components/Conexiones.jsx'
import Titulo from './components/Titulo.jsx'
import { api } from './lib/api.js'
import { NOMBRE_ROL, resumenRoles } from './lib/roles.js'
import { borrar, borrarLocal, guardar, locales, normalizar, parchar, todos, uno } from './lib/store.js'
import { aplicar, chocan, diferencias, igual, loMio, sinPrivadas, tocado } from './lib/cambios.js'
import { sinGuardar } from './lib/sin-guardar.js'
import { borrarBorradores } from './lib/borrador.js'
import { useConfirmar } from './components/Confirmar.jsx'
import ErrorCarga from './components/ErrorCarga.jsx'
import { useFocoDialogo } from './lib/foco.js'
import { esPorModulos, fijarAgrupacion, soltarAgrupacion } from './lib/agrupacion.js'
import './shell.css'
import { uid } from './lib/util.js'

// Opción del menú lateral: icono + texto; con el menú contraído solo se ve el icono y el texto queda como etiqueta.
function ItemMenu({ on, icono, texto, onClick }) {
  return (
    <button className={on ? 'on' : ''} onClick={onClick} title={texto} aria-label={texto} aria-current={on ? 'page' : undefined}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icono} /></svg>
      <span>{texto}</span>
    </button>
  )
}

// Menú abierto como panel en celular y tableta: velo, foco dentro, Escape y el fondo quieto. Se cierra solo al volver a escritorio o usar «Atrás».
function MenuAbierto({ caja, onCerrar }) {
  useFocoDialogo(caja)
  useEffect(() => {
    const actual = caja.current.querySelector('[aria-current]') || caja.current.querySelector('button')
    if (actual) actual.focus()
    const ancho = window.matchMedia('(min-width:861px)')
    const tecla = (e) => { if (e.key === 'Escape') onCerrar() }
    const antes = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    document.addEventListener('keydown', tecla); window.addEventListener('popstate', onCerrar); ancho.addEventListener('change', onCerrar)
    return () => {
      document.documentElement.style.overflow = antes
      document.removeEventListener('keydown', tecla); window.removeEventListener('popstate', onCerrar); ancho.removeEventListener('change', onCerrar)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="menu-velo" aria-hidden="true" onClick={onCerrar} />
}

const olvidarSeguimiento = () => { // filtros y posición de Seguimiento
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith('praxia:seguimiento')) sessionStorage.removeItem(k) } catch { /* sin almacenamiento */ }
}
// Borradores y filtros son de quien los escribió: si en esta pestaña entra otra persona (sesión vencida, u otra cuenta en otra pestaña), se borran.
const olvidarAjeno = (u) => {
  const quien = String(u.id || u.correo)
  try {
    const antes = sessionStorage.getItem('praxia:de')
    if (antes && antes !== quien) { borrarBorradores(); olvidarSeguimiento() }
    sessionStorage.setItem('praxia:de', quien)
  } catch { /* sin almacenamiento */ }
}

// La pantalla con la que entra cada rol (también la del logo). El diseñador sin cursos propios entra a «Cursos asignados».
function inicioDe(yo) {
  const puede = (c) => yo.permisos.includes(c)
  if (puede('proyectos.ver_propios')) return 'dashboard'
  if (puede('usuarios.gestionar')) return 'usuarios'
  if (yo.roles.includes('disenador') || puede('unidades.auditar') || puede('unidades.auditar_general')) return 'mis-cursos-diseno'
  if (puede('videos.generar')) return 'cursos-videos'
  if (puede('plantillas.ver')) return 'plantillas'
  if (puede('plantillas.imagenes')) return 'plantillas-imagenes'
  if (puede('rubricas.generar')) return 'rubricas'
  if (puede('guiones.auditar')) return 'auditor-guiones'
  if (puede('reportes.cursos')) return 'reporte-cursos'
  return puede('presentaciones.crear') ? 'presentaciones-moodle' : 'plantillas'
}

// Nombre de cada pantalla para la pestaña del navegador (en un curso se usa su nombre).
const PANTALLAS = {
  dashboard: 'Dashboard', nuevo: 'Nuevo curso', 'curso-piloto': 'Curso piloto', 'asignacion-diseno': 'Asignación a diseño', 'agente-diseno': 'Agente de diseño', 'mis-cursos-diseno': 'Cursos asignados', 'cursos-videos': 'Cursos con videos',
  seguimiento: 'Seguimiento', trazabilidad: 'Seguimiento', 'seguimiento-curso': 'Seguimiento', 'plan-estudio': 'Plan de estudios', 'galeria-videos': 'Galería', videos: 'Generación de videos',
  'matriz-aula': 'Matriz del aula', 'reporte-cursos': 'Reporte de cursos', 'presentaciones-moodle': 'Presentación de tema', sustento: 'Sustento epistemológico', guia: 'Guía de la asignatura',
  bibliografia: 'Bibliografía', 'taller-plantillas': 'Taller de plantillas', plantillas: 'Plantillas HTML', 'plantillas-imagenes': 'Plantillas con imágenes',
  evaluaciones: 'Generar evaluaciones', rubricas: 'Generar rúbrica', 'auditor-guiones': 'Auditor de guiones', conexion: 'Conexión n8n', usuarios: 'Usuarios'
}

// Un curso «ya no existe» solo si el servidor lo dice: al desplegar, el servidor anterior responde 404 a rutas que aún no tiene.
const noExiste = (e) => e.estado === 404 && !!(e.datos && e.datos.noExiste)
// Fallos que se arreglan solos: sin red, servidor caído, demasiadas peticiones o ese otro 404.
const pasajero = (e) => !e.estado || e.estado >= 500 || e.estado === 429 || (e.estado === 404 && !noExiste(e))
// Curso que se intentó crear y no se confirmó. Lleva el prefijo de los borradores: se borra al salir.
const INTENTO = 'praxia:borrador:crear-curso'
const leerIntento = () => { try { return JSON.parse(sessionStorage.getItem(INTENTO)) } catch { return null } }
const recordarIntento = (v) => { try { if (v) sessionStorage.setItem(INTENTO, JSON.stringify(v)); else sessionStorage.removeItem(INTENTO) } catch { /* sin almacenamiento */ } }
const quitarClave = (o, k) => { if (!(k in o)) return o; const n = { ...o }; delete n[k]; return n }

export default function App() {
  const [yo, setYo] = useState(undefined) // undefined = comprobando · null = sin sesión · objeto = con sesión
  const [menuMin, setMenuMin] = useState(() => { try { return localStorage.getItem('praxia-menu') === 'min' } catch { return false } })
  const alternarMenu = () => setMenuMin((m) => { const n = !m; try { localStorage.setItem('praxia-menu', n ? 'min' : 'abierto') } catch { /* sin almacenamiento */ } return n })
  const [menuAbierto, setMenuAbierto] = useState(false) // solo celular y tableta
  const menu = useRef(null)
  const [pendientesLocales, setPendientesLocales] = useState([])
  const [lista, setLista] = useState([])
  const [cargado, setCargado] = useState(false)
  const [vista, setVista] = useState('dashboard') // dashboard | nuevo | workspace | editor | curso-piloto (y las del menú)
  const [actualId, setActualId] = useState(null)
  const [supSel, setSupSel] = useState(null) // seguimiento: curso abierto { propietario, id }
  const [videosSel, setVideosSel] = useState(null) // página «Generación de videos»: { id, propietario, soloLectura, volver: { vista, ... } }
  const volverDeGaleria = useRef('') // pantalla desde la que se abrió «Galería»
  const [tab, setTab] = useState('syllabus')
  const [recId, setRecId] = useState(null)
  const [unidadSel, setUnidadSel] = useState(null)
  const [recSel, setRecSel] = useState({ u: null })
  const [toast, setToast] = useState(null) // { texto, error }
  const relojAviso = useRef(null)
  const aviso = useCallback((texto, { error = false } = {}) => {
    clearTimeout(relojAviso.current)
    setToast({ texto, error })
    relojAviso.current = setTimeout(() => setToast(null), error ? 8000 : 4000)
  }, [])
  const [pulsoAvisos, setPulsoAvisos] = useState(0) // sube cada vez que llega un aviso temporal: la galería de plantillas recarga las revisiones
  const [enlacePlant, setEnlacePlant] = useState(null) // deep link #/plantillas?categoria=G-13&variante=g-13-tec-v01
  const [abrirPlantilla, setAbrirPlantilla] = useState('') // plantilla que se abre al pulsar un aviso temporal de «Plantillas HTML»
  const vistaRef = useRef('dashboard') // pantalla actual y función de abrir, para el trabajo de unidades que termina fuera de React
  const abrirRef = useRef(() => {})
  const [fallos, setFallos] = useState({}) // syllabus cuyo último guardado falló: id -> motivo
  const [conflictos, setConflictos] = useState({}) // syllabus que cambiaron en otra pestaña o equipo: id -> { id, actual, version }
  const conflicto = Object.values(conflictos)[0] || null // se resuelven de uno en uno; los demás esperan su turno
  const confirmado = useRef({}) // syllabus -> { datos, version }: lo último que el servidor confirmó (contra eso se calcula qué enviar)
  const ligeras = useRef({}) // syllabus que llegaron en la lista sin el contenido de sus guiones: como llegaron
  const dudosos = useRef({}) // syllabus -> cambios enviados sin saber si el servidor los guardó (se cortó la respuesta)
  const cargas = useRef({}) // syllabus -> petición en curso del curso completo
  const fallosRef = useRef({})
  const sesion = useRef(0) // cambia al salir
  const borrados = useRef(new Set()) // cursos eliminados aquí o en otra pestaña: ya no se vuelven a escribir
  const ultimaCarga = useRef(0) // cuándo llegó bien la lista
  const conflictosRef = useRef({})
  const creando = useRef({}) // cursos cuya creación quedó sin respuesta: id -> lo que se envió
  const enDiseno = useRef(new Set()) // cursos cuyo guardado rechazó el servidor por estar en diseño
  const callado = useRef(new Set()) // ... y de ellos, los que reintenta solo la recogida de guiones: ya se avisó
  const actualIdRef = useRef(null)
  const colas = useRef({}) // syllabus -> guardado en curso (los guardados de un mismo syllabus van de uno en uno)
  const pendientes = useRef({}) // syllabus -> último estado por guardar mientras hay uno en curso
  const [pendInicial, setPendInicial] = useState(null)
  const [entrada, setEntrada] = useState('syllabus') // syllabus | avance
  const ref = useRef([])
  ref.current = lista

  const [restaurado, setRestaurado] = useState(false)
  const [marca, setMarca] = useState(0) // sube al aplicar una dirección, para acomodarla sin crear otra entrada
  const sinEntrada = useRef(false)
  const atrasEn = useRef(0)
  const pasaAtras = useRef(false)
  const [errorLista, setErrorLista] = useState(false)
  const [errorCurso, setErrorCurso] = useState('')
  const [sinConexion, setSinConexion] = useState(false)
  const [vencida, setVencida] = useState(false)
  const [confirmar, dialogo] = useConfirmar()
  const contenido = useRef(null)
  const yoRef = useRef(yo); yoRef.current = yo
  conflictosRef.current = conflictos
  const ponerConflicto = (id, c) => setConflictos((t) => (c ? { ...t, [id]: c } : id in t ? quitarClave(t, id) : t))
  actualIdRef.current = actualId

  // La pantalla en que está se guarda en la dirección (#/...): al actualizar la página se queda donde estaba y «Atrás» vuelve a la anterior.
  //   #/dashboard · #/nuevo · #/seguimiento · #/curso-piloto · #/matriz-aula · #/plantillas · #/bibliografia · #/usuarios
  //   #/syllabus/<id>/<paso>[/<unidad>] · #/editor/<id>/<recurso>
  //   #/seguimiento/<dueño>/<id>: trazabilidad del curso · con /<paso>[/<unidad>]: su contenido en solo lectura
  const aplicarDireccion = () => {
    const p = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').map((x) => { try { return decodeURIComponent(x) } catch { return x } })
    const perm = (c) => yo.permisos.includes(c)
    const proy = ref.current.find((x) => x.id === p[1])
    if (p[0] === 'syllabus' && proy) {
      setActualId(proy.id); setTab(['syllabus', 'docs', 'unidades', 'recursos', 'evaluaciones', 'matrices'].includes(p[2]) ? p[2] : 'syllabus'); setUnidadSel(p[3] ? (Number(p[3]) || null) : null); setRecSel({ u: null }); setPendInicial(null); setVista('workspace')
    } else if (p[0] === 'seguimiento' && (perm('cursos.trazabilidad') || perm('proyectos.ver_todos'))) {
      if (p[1] && p[2]) setSupSel({ propietario: p[1], id: p[2] })
      if (p[1] && p[2] && ['syllabus', 'docs', 'unidades', 'evaluaciones', 'matrices'].includes(p[3]) && perm('proyectos.ver_todos')) { setTab(p[3]); setUnidadSel(p[4] ? (Number(p[4]) || null) : null); setVista('seguimiento-curso') } else setVista(p[1] && p[2] ? 'trazabilidad' : 'seguimiento')
    } else if (p[0] === 'videos' && p[1] && (perm('proyectos.ver_propios') || perm('videos.generar') || yo.roles.includes('disenador'))) {
      const qs = new URLSearchParams(location.hash.split('?')[1] || '')
      setVideosSel({ id: p[1], propietario: qs.get('p') || '', soloLectura: qs.get('l') === '1', abrir: qs.get('video') || '', volver: !qs.get('p') ? 'workspace' : perm('videos.generar') && !perm('proyectos.ver_todos') ? 'cursos-videos' : yo.roles.includes('disenador') ? 'mis-cursos-diseno' : 'seguimiento-curso' })
      if (qs.get('p')) setSupSel({ propietario: qs.get('p'), id: p[1] })
      else if (proy) setActualId(proy.id)
      setVista('videos')
    } else if (p[0] === 'editor' && proy && proy.recursos.some((r) => r.id === p[2])) {
      setActualId(proy.id); setRecId(p[2]); setVista('editor')
    } else if (['dashboard', 'nuevo'].includes(p[0]) && perm('proyectos.ver_propios')) setVista(p[0])
    else if (p[0] === 'plantillas' && perm('plantillas.ver')) {
      const qs = new URLSearchParams(location.hash.split('?')[1] || '')
      setEnlacePlant(qs.get('categoria') || qs.get('variante') ? { categoria: qs.get('categoria') || '', variante: qs.get('variante') || '', formacion: qs.get('formacion') || '' } : null)
      setVista('plantillas')
    } else if (p[0] === 'plantillas-imagenes' && perm('plantillas.imagenes')) setVista('plantillas-imagenes')
    else if (p[0] === 'rubricas' && perm('rubricas.generar')) setVista('rubricas')
    else if (p[0] === 'evaluaciones' && perm('proyectos.ver_propios')) setVista('evaluaciones')
    else if (p[0] === 'auditor-guiones' && perm('guiones.auditar')) setVista('auditor-guiones')
    else if (['asignacion-diseno', 'agente-diseno'].includes(p[0]) && perm('diseno.asignar')) setVista(p[0])
    else if (p[0] === 'mis-cursos-diseno' && (yo.roles.includes('disenador') || perm('unidades.auditar') || perm('unidades.auditar_general'))) setVista('mis-cursos-diseno')
    else if (p[0] === 'cursos-videos' && perm('videos.generar')) setVista('cursos-videos')
    else if (p[0] === 'galeria-videos') setVista('galeria-videos')
    else if (p[0] === 'plan-estudio' && perm('proyectos.ver_todos')) setVista('plan-estudio')
    else if (p[0] === 'curso-piloto' && perm('proyectos.crear')) setVista('curso-piloto')
    else if (p[0] === 'matriz-aula' && perm('proyectos.ver_propios')) setVista('matriz-aula')
    else if (p[0] === 'reporte-cursos' && perm('reportes.cursos')) setVista('reporte-cursos')
    else if (p[0] === 'presentaciones-moodle' && perm('presentaciones.crear')) setVista('presentaciones-moodle')
    else if (p[0] === 'sustento' && perm('sustento.generar')) setVista('sustento')
    else if (p[0] === 'guia' && perm('guia.generar')) setVista('guia')
    else if (p[0] === 'taller-plantillas' && (perm('plantillas.ver') || perm('recursos.generar'))) setVista('taller-plantillas')
    else if (p[0] === 'bibliografia' && (perm('usuarios.gestionar') || perm('bibliografia.ver_todas'))) setVista('bibliografia')
    else if (p[0] === 'usuarios' && perm('usuarios.gestionar')) setVista('usuarios')
    else if (p[0] === 'conexion' && perm('usuarios.gestionar')) setVista('conexion')
    else setVista(inicioDe(yo))
    sinEntrada.current = true
    setMarca((n) => n + 1)
  }
  useEffect(() => {
    if (!yo || !cargado || restaurado) return
    // Sin la lista no se puede abrir un curso: se deja la dirección como está hasta que «Reintentar» la traiga.
    if (errorLista && /^(#\/?(syllabus|editor|dashboard|videos).*)?$/.test(location.hash)) return
    aplicarDireccion()
    setRestaurado(true)
  }, [yo, cargado, restaurado, errorLista]) // eslint-disable-line react-hooks/exhaustive-deps

  const direccion = () => {
    if (vista === 'workspace' && actualId) return '#/syllabus/' + actualId + '/' + tab + (unidadSel != null ? '/' + unidadSel : '')
    if (vista === 'editor' && actualId && recId) return '#/editor/' + actualId + '/' + recId
    if (vista === 'trazabilidad' && supSel) return '#/seguimiento/' + supSel.propietario + '/' + supSel.id
    if (vista === 'seguimiento-curso') return supSel ? '#/seguimiento/' + supSel.propietario + '/' + supSel.id + '/' + tab + (unidadSel != null ? '/' + unidadSel : '') : '#/seguimiento'
    if (vista === 'videos' && videosSel) return '#/videos/' + videosSel.id + (videosSel.propietario || videosSel.soloLectura ? '?' + [videosSel.propietario ? 'p=' + encodeURIComponent(videosSel.propietario) : '', videosSel.soloLectura ? 'l=1' : ''].filter(Boolean).join('&') : '')
    return '#/' + vista
  }

  // Antes que los efectos de las pantallas (useLayoutEffect): varias cambian el «?…» de la dirección y no deben tocar la entrada anterior.
  useLayoutEffect(() => {
    if (!restaurado || location.hash === '#config') return
    const h = direccion()
    const acomoda = sinEntrada.current || !location.hash || Date.now() - atrasEn.current < 400 // redirecciones tras «Atrás»: no se apilan
    sinEntrada.current = false
    if (location.hash.split('?')[0] !== h.split('?')[0]) history[acomoda ? 'replaceState' : 'pushState'](acomoda ? history.state : null, '', h)
    else if (location.hash !== h && !(['auditor-guiones', 'mis-cursos-diseno', 'workspace', 'plantillas', 'seguimiento-curso', 'trazabilidad', 'galeria-videos'].includes(vista) && location.hash.startsWith(h + '?'))) history.replaceState(history.state, '', h)
  }, [restaurado, vista, actualId, tab, unidadSel, recId, supSel, videosSel, marca]) // eslint-disable-line react-hooks/exhaustive-deps

  const preguntarSalida = (texto) => confirmar({ titulo: 'Hay cambios sin guardar', texto, tono: 'aviso', textoConfirmar: 'Salir sin guardar', textoCancelar: 'Quedarme aquí', enfocarCancelar: true })
  // Toda salida de una pantalla pasa por aquí: si alguna declaró algo sin guardar, primero se pregunta.
  const navegar = async (hacer) => { const t = sinGuardar(); if (!t || await preguntarSalida(t)) hacer() }

  // «Atrás» y «Adelante» del navegador.
  const atrasRef = useRef(() => {})
  atrasRef.current = () => {
    if (!yo || !restaurado) return
    if (location.hash.split('?')[0] === direccion().split('?')[0]) return // la misma pantalla (p. ej. la entrada propia del editor de recursos)
    if (vencida) { history.pushState(null, '', direccion()); return }
    const t = sinGuardar()
    if (t && !pasaAtras.current) {
      history.pushState(null, '', direccion()) // se queda donde estaba mientras responde
      preguntarSalida(t).then((si) => { if (si) { pasaAtras.current = true; history.back() } })
      return
    }
    pasaAtras.current = false
    atrasEn.current = Date.now()
    aplicarDireccion()
    window.scrollTo(0, 0)
  }
  useEffect(() => { const f = () => atrasRef.current(); window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f) }, [])

  const hayPorGuardar = useRef(() => false)
  hayPorGuardar.current = () => !!yo && (!!sinGuardar() || Object.keys(colas.current).length > 0 || Object.keys(fallosRef.current).length > 0 || Object.keys(conflictos).length > 0)
  useEffect(() => {
    const f = (e) => { if (hayPorGuardar.current()) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', f)
    return () => window.removeEventListener('beforeunload', f)
  }, [])

  // El botón «Generación de videos» del curso abre su página (ver VideosCurso.jsx); al volver se regresa al curso desde el que se abrió.
  useEffect(() => {
    const f = (e) => {
      const d = e.detail || {}
      setVideosSel({ id: d.id, propietario: d.propietario || '', soloLectura: !!d.soloLectura, volver: ['mis-cursos-diseno', 'cursos-videos'].includes(vistaRef.current) ? vistaRef.current : d.propietario ? 'seguimiento-curso' : 'workspace' })
      setVista('videos'); window.scrollTo(0, 0)
    }
    window.addEventListener('praxia:videos', f)
    return () => window.removeEventListener('praxia:videos', f)
  }, [])

  // Solo un 401 significa «no hay sesión»; sin red o con el servidor caído se espera y se vuelve a preguntar.
  const comprobar = useCallback(() => api('GET', '/auth/yo', undefined, { espera: 15000 })
    .then((u) => { olvidarAjeno(u); setYo(u); setSinConexion(false) })
    .catch((e) => { if (e.estado === 401) { setYo(null); setSinConexion(false) } else setSinConexion(true) }), [])
  useEffect(() => { comprobar() }, [comprobar])
  useEffect(() => {
    if (yo !== undefined || !sinConexion) return undefined
    const i = setInterval(comprobar, 5000)
    return () => clearInterval(i)
  }, [yo, sinConexion, comprobar])
  useEffect(() => {
    const f = () => { if (yoRef.current) setVencida(true) }
    window.addEventListener('praxia:sesion-vencida', f)
    return () => window.removeEventListener('praxia:sesion-vencida', f)
  }, [])
  // «Rediseñar con Claude» (desde Regenerar) pide abrir el taller con un borrador recién creado.
  const [tallerAbrir, setTallerAbrir] = useState(null)
  // Se recuerda la pantalla y la dirección (curso, recurso y pestaña abiertos) para que «Volver al recurso» deje todo como estaba.
  const vistaAhora = useRef(vista); vistaAhora.current = vista
  // shortcut: el retorno vive en este navegador (localStorage); un borrador abierto en otro equipo o creado antes no lo tiene.
  const retornoDe = (id) => { try { return JSON.parse(localStorage.getItem('praxia:taller-ret:' + id)) } catch { return null } }
  useEffect(() => { const f = (e) => { try { localStorage.setItem('praxia:taller-ret:' + e.detail.id, JSON.stringify({ vista: vistaAhora.current, hash: location.hash, propietario: e.detail.propietario || null })) } catch { /* sin almacenamiento: no habrá botón de regreso */ } setTallerAbrir(e.detail); setVista('taller-plantillas') }; window.addEventListener('praxia:taller', f); return () => window.removeEventListener('praxia:taller', f) }, [])
  const irAlCurso = (id) => { const r = retornoDe(id); if (r) { setTallerAbrir(null); history.pushState(null, '', r.hash); setVista(r.vista) } }

  const ponerLista = (l) => { ref.current = l; setLista(l) }
  const ponerEnLista = useCallback((s) => ponerLista(ref.current.some((x) => x.id === s.id) ? ref.current.map((x) => (x.id === s.id ? s : x)) : [s, ...ref.current]), [])
  const marcarFallo = (id, fallo) => { fallosRef.current = fallo ? { ...fallosRef.current, [id]: fallo } : quitarClave(fallosRef.current, id); setFallos(fallosRef.current) }
  const olvidarCurso = (id) => {
    for (const r of [confirmado, ligeras, dudosos, pendientes]) delete r.current[id]
    marcarFallo(id, null)
    ponerConflicto(id)
    ponerLista(ref.current.filter((x) => x.id !== id))
  }

  const yaNoExiste = (id) => {
    const x = ref.current.find((y) => y.id === id)
    if (!x) return
    borrados.current.add(id)
    olvidarCurso(id)
    aviso('«' + x.curso + '» ya no existe: se eliminó en otra pestaña o equipo.', { error: true })
    if (actualIdRef.current === id && ['workspace', 'editor'].includes(vistaRef.current)) { sinEntrada.current = true; setVista('dashboard') }
  }

  // Con sesión iniciada se cargan SOLO los syllabus de esta persona (el servidor no entrega otros), sin el contenido de sus guiones.
  // «silencio»: es para poner al día el avance; no muestra esqueleto y si falla se deja lo que hay.
  const cargarLista = useCallback(async ({ silencio = false } = {}) => {
    const turno = sesion.current
    const antes = new Set(ref.current.map((x) => x.id))
    try {
      const l = await todos()
      if (turno !== sesion.current) return
      const pendiente = (id) => !!colas.current[id] || !!fallosRef.current[id] || !!conflictosRef.current[id]
      const nueva = l.filter((crudo) => !borrados.current.has(crudo.id)).map((crudo) => {
        const propio = ref.current.find((x) => x.id === crudo.id)
        // con cambios que aún no llegan al servidor, o ya tan al día como lo que llega: se conserva lo de aquí (con el avance nuevo)
        if (propio && (pendiente(crudo.id) || (confirmado.current[crudo.id] && confirmado.current[crudo.id].version >= crudo._v))) return { ...propio, _avance: crudo._avance }
        const s = normalizar(crudo)
        if (crudo._parcial) { ligeras.current[s.id] = s; delete confirmado.current[s.id] } else confirmado.current[s.id] = { datos: sinPrivadas(crudo), version: crudo._v }
        return s
      })
      // los que se crearon mientras llegaba la respuesta (o aún no se han podido guardar) no se pierden
      const propios = ref.current.filter((x) => (pendiente(x.id) || !antes.has(x.id)) && !nueva.some((y) => y.id === x.id))
      ponerLista([...propios, ...nueva].sort((a, b) => b.creado - a.creado))
      ultimaCarga.current = Date.now()
      setErrorLista(false)
    } catch { if (!silencio) setErrorLista(true) } finally { setCargado(true) }
  }, [])
  // Al volver al Dashboard, el avance de los cursos pudo cambiar (generaciones, otras pestañas).
  useEffect(() => {
    if (vista === 'dashboard' && cargado && !errorLista && yo && yo.permisos.includes('proyectos.ver_propios') && Date.now() - ultimaCarga.current > 20000) cargarLista({ silencio: true })
  }, [vista]) // eslint-disable-line react-hooks/exhaustive-deps
  const perfil = yo ? (yo.id || yo.correo) + '|' + yo.permisos.join() : ''
  useEffect(() => {
    if (!perfil) return
    setCargado(false)
    if (!yo.permisos.includes('proyectos.ver_propios')) { setErrorLista(false); setCargado(true); return }
    cargarLista()
    locales().then(setPendientesLocales)
  }, [perfil, cargarLista]) // eslint-disable-line react-hooks/exhaustive-deps

  const importarLocales = async () => {
    try {
      for (const p of pendientesLocales) { await guardar(sinPrivadas(p)); await borrarLocal(p.id) }
      setPendientesLocales([])
      aviso('Syllabus importados a su cuenta')
    } catch (e) { aviso('No se pudieron importar: ' + e.message, { error: true }) }
    await cargarLista()
  }

  // Si cambian los permisos de la persona (por ejemplo, se quitó un rol a sí misma) y la pantalla en que está ya no le corresponde, vuelve al inicio que le toca.
  useEffect(() => {
    if (!yo) return
    const exige = { dashboard: 'proyectos.ver_propios', 'cursos-videos': 'videos.generar', nuevo: 'proyectos.ver_propios', usuarios: 'usuarios.gestionar', bibliografia: ['usuarios.gestionar', 'bibliografia.ver_todas'], conexion: 'usuarios.gestionar', plantillas: 'plantillas.ver', 'plantillas-imagenes': 'plantillas.imagenes', rubricas: 'rubricas.generar', evaluaciones: 'proyectos.ver_propios', 'matriz-aula': 'proyectos.ver_propios', 'reporte-cursos': 'reportes.cursos', 'presentaciones-moodle': 'presentaciones.crear', sustento: 'sustento.generar', guia: 'guia.generar', 'taller-plantillas': ['plantillas.ver', 'recursos.generar'], 'auditor-guiones': 'guiones.auditar', 'asignacion-diseno': 'diseno.asignar', 'agente-diseno': 'diseno.asignar', seguimiento: 'cursos.trazabilidad', trazabilidad: 'cursos.trazabilidad', 'plan-estudio': 'proyectos.ver_todos', 'curso-piloto': 'proyectos.crear', 'seguimiento-curso': 'proyectos.ver_todos' }
    if (exige[vista] && ![].concat(exige[vista]).some((c) => yo.permisos.includes(c))) { sinEntrada.current = true; setVista(inicioDe(yo)) }
  }, [yo, vista])

  // El curso completo (la lista llega sin el contenido de los guiones). Devuelve null si ya no existe.
  const completar = useCallback((id) => {
    const x = ref.current.find((y) => y.id === id)
    if (!x || !x._parcial) return Promise.resolve(x || null)
    if (!cargas.current[id]) {
      cargas.current[id] = uno(id).then((crudo) => {
        const ahora = ref.current.find((y) => y.id === id)
        if (!ahora || !ahora._parcial) return ahora || null
        confirmado.current[id] = { datos: sinPrivadas(crudo), version: crudo._v }
        // lo que se haya cambiado aquí mientras tanto se conserva encima de lo que llega
        const completo = normalizar(aplicar(normalizar(crudo), diferencias(ligeras.current[id], ahora)))
        ponerEnLista(completo)
        return completo
      }, (e) => { if (noExiste(e)) return null; throw e }).finally(() => { delete cargas.current[id] })
    }
    return cargas.current[id]
  }, [ponerEnLista])

  // El servidor tiene otra versión: si lo mío y lo de allá no tocan lo mismo se unen y queda por enviar; si chocan, devuelve false.
  const conciliar = (id, actual, version, mio) => {
    let base = confirmado.current[id].datos
    const enviados = dudosos.current[id]
    if (enviados && igual(aplicar(actual, enviados), actual)) base = aplicar(base, enviados) // sí había llegado: se perdió solo la respuesta
    delete dudosos.current[id]
    const mios = tocado(base, mio)
    if (chocan(mios, tocado(base, actual))) { confirmado.current[id] = { ...confirmado.current[id], datos: base }; return false }
    confirmado.current[id] = { datos: actual, version }
    const unido = { ...normalizar(aplicar(actual, mios)), _v: version, _avance: mio._avance }
    ponerEnLista(unido)
    pendientes.current[id] = unido
    return true
  }

  // Envía lo pendiente de un syllabus, de uno en uno. Devuelve si el servidor lo confirmó.
  const enviar = async (id) => {
    let ok = true
    let uniones = 0
    const turno = sesion.current
    while (pendientes.current[id]) {
      let p = pendientes.current[id]
      delete pendientes.current[id]
      let enviado = null
      let creado = null
      const chocar = (actual, version) => { ok = false; delete pendientes.current[id]; ponerConflicto(id, { id, actual, version }) }
      try {
        if (p._parcial) { // nunca se guarda un curso sin el contenido de sus guiones: se perderían
          const completo = await completar(id)
          if (!completo) { ok = false; yaNoExiste(id); break }
          p = ref.current.find((x) => x.id === id)
          delete pendientes.current[id]
        }
        if (dudosos.current[id]) { // antes de reenviar se mira qué quedó guardado
          const actual = await uno(id)
          if (!conciliar(id, sinPrivadas(actual), actual._v, p)) chocar(actual, actual._v)
          continue
        }
        const base = confirmado.current[id]
        if (!base && creando.current[id]) { // la creación quedó sin respuesta: un PUT a ciegas pisaría lo que otro equipo cambió después
          let actual = null
          try { actual = await uno(id) } catch (e) { if (!noExiste(e)) throw e }
          if (actual) { // sí llegó: mis cambios son los que hay desde lo que envié
            confirmado.current[id] = { datos: creando.current[id], version: actual._v }
            if (!conciliar(id, sinPrivadas(actual), actual._v, p)) chocar(actual, actual._v)
            continue
          }
        }
        if (!base) { // curso nuevo
          const datos = sinPrivadas(p)
          creado = datos
          const r = await guardar(datos)
          confirmado.current[id] = { datos, version: r.version }
        } else {
          const cambios = diferencias(base.datos, p)
          if (cambios.length) {
            enviado = cambios
            // el servidor admite hasta 2000 cambios por pedido; más que eso va entero (antes se comprueba que exista: el PUT lo volvería a crear)
            if (cambios.length > 2000) await uno(id)
            const r = cambios.length > 2000 ? await guardar({ ...sinPrivadas(p), _v: base.version }) : await parchar(id, base.version, cambios)
            confirmado.current[id] = { datos: aplicar(base.datos, cambios), version: r.version }
          }
        }
        marcarFallo(id, null)
        ponerConflicto(id)
        delete creando.current[id]
        enDiseno.current.delete(id)
        ok = true
      } catch (e) {
        if (turno !== sesion.current) return false
        const d = e.datos || {}
        if (noExiste(e) && confirmado.current[id]) { ok = false; yaNoExiste(id); break } // lo eliminaron: no se vuelve a crear
        if (e.estado === 409 && d.conflicto) {
          if (++uniones > 3 || !conciliar(id, sinPrivadas(d.actual), d.version, pendientes.current[id] || p)) chocar(d.actual, d.version)
          continue
        }
        ok = false
        delete pendientes.current[id] // lo más reciente sigue en pantalla; «Reintentar» envía ese estado
        if (e.estado === 409 && d.bloqueado && confirmado.current[id]) { // no tiene sentido reintentar: vuelve a lo guardado
          ponerEnLista({ ...normalizar(confirmado.current[id].datos), _v: confirmado.current[id].version, _avance: p._avance })
          marcarFallo(id, null)
          enDiseno.current.add(id)
          if (!callado.current.has(id)) aviso('El cambio no se guardó porque el curso está en diseño.', { error: true })
        } else {
          if (enviado && (!e.estado || e.estado >= 500)) dudosos.current[id] = enviado
          if (creado && (!e.estado || e.estado >= 500)) creando.current[id] = creado
          marcarFallo(id, { texto: e.estado === 401 ? 'Su sesión venció.' : e.message.replace(/[.\s]*$/, '.'), solo: pasajero(e) })
          if (e.estado !== 401) aviso('No se pudo guardar: ' + e.message, { error: true })
        }
      }
    }
    return ok
  }

  // Guarda un syllabus (y todo lo que contiene) en pantalla y en el servidor.
  // Devuelve una promesa que dice si el servidor confirmó el guardado (quien necesite estar seguro, como el que recoge los guiones
  // de n8n, espera ese resultado). Si falla, queda un aviso fijo en pantalla hasta que se guarde bien.
  const enviarRef = useRef(enviar); enviarRef.current = enviar
  const actualizar = useCallback((s) => {
    if (borrados.current.has(s.id)) return Promise.resolve(false)
    const ahora = ref.current.find((x) => x.id === s.id)
    // quien traiga una copia sin el contenido cuando ya está el curso completo solo aporta lo que cambió
    if (s._parcial && ahora && !ahora._parcial) s = normalizar(aplicar(ahora, diferencias(ligeras.current[s.id], s)))
    ponerEnLista(s)
    // Los guardados de un mismo syllabus van de uno en uno (cada uno parte de la versión que dejó el anterior) y si llegan varios
    // mientras uno está en curso solo se envía el último estado.
    pendientes.current[s.id] = s
    if (!colas.current[s.id]) colas.current[s.id] = Promise.resolve().then(() => enviarRef.current(s.id)).finally(() => { delete colas.current[s.id] })
    return colas.current[s.id]
  }, [ponerEnLista])
  // «cambio» es el curso ya modificado o una función que recibe SIEMPRE el estado más reciente (para lo que tarda en responder).
  const cambiarCurso = (id, cambio) => {
    const x = ref.current.find((y) => y.id === id)
    const s = typeof cambio === 'function' ? x && cambio(x) : cambio
    return s ? actualizar(s) : Promise.resolve(false)
  }
  const reintentar = (id) => { const p = ref.current.find((x) => x.id === id); if (p) return actualizar(p); marcarFallo(id, null); return Promise.resolve(false) }
  const reintentarRef = useRef(reintentar); reintentarRef.current = reintentar
  useEffect(() => {
    const ids = Object.keys(fallos).filter((id) => fallos[id].solo)
    if (!ids.length || vencida) return undefined
    const i = setInterval(() => ids.forEach((id) => reintentarRef.current(id)), 15000)
    return () => clearInterval(i)
  }, [fallos, vencida])

  const proyConflicto = conflicto ? lista.find((x) => x.id === conflicto.id) : null
  const verVersionNueva = () => {
    const { id, actual, version } = conflicto
    confirmado.current[id] = { datos: sinPrivadas(actual), version }
    delete dudosos.current[id]
    marcarFallo(id, null)
    ponerEnLista({ ...normalizar(actual), _avance: (ref.current.find((x) => x.id === id) || {})._avance })
    ponerConflicto(id)
  }
  const guardarDeTodosModos = () => {
    const { id, actual, version } = conflicto
    const mio = ref.current.find((x) => x.id === id)
    const base = confirmado.current[id]
    ponerConflicto(id)
    if (!mio || !base) return
    const unido = loMio(base.datos, sinPrivadas(mio), sinPrivadas(actual))
    confirmado.current[id] = { datos: sinPrivadas(actual), version }
    actualizar({ ...normalizar(unido), _avance: mio._avance })
  }
  const idFallo = Object.keys(fallos)[0]
  const proyFallo = idFallo ? lista.find((x) => x.id === idFallo) : null

  // Las generaciones de guiones en curso guardan su resultado aquí aunque ya se haya salido de la unidad.
  useEffect(() => { fijarAnfitrion({ obtener: (id) => ref.current.find((x) => x.id === id) || null, completo: completar, bloqueado: (id) => enDiseno.current.has(id), guardar: async (c, id) => {
    const curso = id || c.id
    if (enDiseno.current.has(curso)) callado.current.add(curso)
    try { return await cambiarCurso(curso, c) } finally { callado.current.delete(curso) }
  } }) }, [actualizar, completar]) // eslint-disable-line react-hooks/exhaustive-deps

  // La creación de las unidades también vive en el servidor: al terminar, el syllabus se crea (o se actualiza) aquí, aunque la persona
  // ya no esté en esa pantalla. El identificador del syllabus nuevo sale del trabajo: si hay que reintentar, no se duplica.
  useEffect(() => {
    fijarAnfitrionUnidades({
      crearDeUnidades: async (job, r) => {
        const conEnlace = r.documentos.filter((d) => d.url).length
        const mensaje = r.sinLista ? 'La generación terminó. Revise la carpeta de destino.' : ''
        if (job.proyecto) { // volver a generar los documentos de un syllabus que ya existe
          let s
          try { s = await completar(job.proyecto) } catch { return { ok: false } } // sin conexión: se intenta en el siguiente ciclo
          if (!s) { // no está en la lista (no cargó, o se creó en otra pestaña): solo el servidor dice que ya no existe
            try { await uno(job.proyecto) } catch (e) { return { ok: noExiste(e) } }
            await cargarLista({ silencio: true })
            return { ok: false } // se guarda en el siguiente ciclo
          }
          const ok = await actualizar({ ...s, syllabusUrl: job.syllabusUrl, carpetaUrl: job.carpetaUrl, bibliografiaId: job.bibliografiaId || s.bibliografiaId || '', syllabus: { estado: 'listo', documentos: r.documentos.length ? r.documentos : s.syllabus.documentos, mensaje } })
          if (ok) aviso('Unidades de «' + s.curso + '» listas')
          return { ok, id: s.id }
        }
        const id = 'j' + job.id.replace(/-/g, '').slice(0, 24)
        const previo = ref.current.find((x) => x.id === id)
        if (previo) return { ok: !!confirmado.current[id] || !!previo._parcial || await actualizar(previo), id } // ya se creó en un intento anterior
        const nuevo = {
          id, programa: r.programa || 'Sin programa', curso: job.curso || r.curso || 'Syllabus sin nombre (' + new Date().toLocaleDateString() + ')',
          syllabusUrl: job.syllabusUrl, carpetaUrl: job.carpetaUrl, creado: Date.now(),
          bibliografiaId: job.bibliografiaId || '', // lectura de la bibliografía de este syllabus: de ahí salen las fuentes de los guiones
          syllabus: { estado: 'listo', documentos: r.documentos, mensaje }, recursos: [], guiones: [], info: {}, guionesUnidad: {}, temas: {}
        }
        const ok = await actualizar(nuevo)
        if (ok) {
          aviso('Unidades de «' + nuevo.curso + '» listas')
          // Si la persona seguía esperando en «Nuevo curso» y todo salió bien, se abre el syllabus (como antes).
          if (vistaRef.current === 'nuevo' && conEnlace === r.documentos.length && conEnlace > 0) setTimeout(() => abrirRef.current(id, 'docs'), 1400)
        }
        return { ok, id }
      }
    })
  }, [actualizar, aviso, completar, cargarLista])

  // Las generaciones de guiones viven en el servidor: con la sesión iniciada y los syllabus cargados, se consulta cuáles siguen en curso,
  // cuáles terminaron (se guardan solas en su syllabus) y cuáles fallaron.
  const sondea = !!yo && cargado && yo.permisos.includes('proyectos.ver_propios')
  useEffect(() => {
    if (!sondea) return undefined
    arrancarSondeo(); arrancarSondeoUnidades()
    return () => { detenerSondeo(); detenerSondeoUnidades() }
  }, [sondea])

  // Campana y avisos de la auditoría de unidades: para quien diseña, audita o administra.
  const recibeNotas = !!yo && (yo.roles.includes('disenador') || yo.roles.includes('admin') || yo.permisos.includes('videos.generar') || yo.permisos.includes('unidades.auditar') || yo.permisos.includes('unidades.auditar_general'))
  useEffect(() => {
    if (!recibeNotas) return undefined
    arrancarNotificaciones(yo.id)
    return detenerNotificaciones
  }, [recibeNotas, yo && yo.id])
  const [vezNota, setVezNota] = useState(0) // cada notificación abierta vuelve a montar la pantalla, para que lea la dirección
  const abrirNota = (n) => {
    leerNotificaciones([n.id])
    if (/^video/.test(n.tipo)) { // de un video: el auditor lo abre en su pantalla; quien lo hizo, en la página de videos del curso
      const video = String(n.recurso_id || '').replace('video:', '')
      navegar(() => {
        if (n.para === 'auditor') {
          history.pushState(null, '', '#/mis-cursos-diseno?' + new URLSearchParams({ v: n.nivel === 2 ? 'general' : 'auditar', video }))
          setVezNota((v) => v + 1); irYa('mis-cursos-diseno')
        } else { setVideosSel({ id: n.proyecto_id, propietario: n.propietario_id, soloLectura: false, abrir: video, vez: n.id, volver: 'cursos-videos' }); irYa('videos') }
      })
      return
    }
    const q = new URLSearchParams({ ...(n.tipo === 'chat' ? { chat: n.unidad + (n.nivel === 2 ? '.2' : '') } : n.codigo ? { r: n.codigo, hilo: n.nivel || 1 } : {}) })
    // Administración puede enviar unidades sin ser diseñador del curso: lo abre desde «Seguimiento».
    const porSeguimiento = n.para === 'disenador' && !yo.roles.includes('disenador')
    navegar(() => {
      if (porSeguimiento) {
        history.pushState(null, '', '#/seguimiento/' + n.propietario_id + '/' + n.proyecto_id + '/matrices?' + q)
        setSupSel({ propietario: n.propietario_id, id: n.proyecto_id }); setTab('matrices'); setUnidadSel(null)
      } else {
        if (n.para === 'auditor') q.set('v', n.nivel === 2 ? 'general' : 'auditar')
        q.set('p', n.propietario_id); q.set('c', n.proyecto_id)
        history.pushState(null, '', '#/mis-cursos-diseno?' + q)
      }
      setVezNota((v) => v + 1)
      irYa(porSeguimiento ? 'seguimiento-curso' : 'mis-cursos-diseno')
    })
  }

  const actual = lista.find((s) => s.id === actualId)
  // Un diplomado va por módulos y las pantallas de ese curso dicen «módulo» (lib/agrupacion.js). Las que cargan el curso ellas mismas lo fijan con useAgrupacion y esto no se las cambia.
  if (vista === 'workspace' || vista === 'editor') fijarAgrupacion(actual, 'app')
  else soltarAgrupacion('app')

  const irYa = (v) => {
    if (v !== 'workspace' && v !== 'editor') setPendInicial(null)
    if (errorLista) setRestaurado(true) // eligió otra pantalla sin esperar la lista
    setVista(v); window.scrollTo(0, 0)
  }
  const ir = (v) => navegar(() => irYa(v))

  // En celular la barra de pasos se desliza: el paso abierto queda a la vista.
  useEffect(() => {
    const barra = document.querySelector('.stepper2'), paso = barra && barra.querySelector('.on')
    if (paso) barra.scrollLeft += paso.getBoundingClientRect().left - barra.getBoundingClientRect().left - (barra.clientWidth - paso.offsetWidth) / 2
  }, [vista, tab, actual && actual.id, actual && actual._parcial])

  // Entrada con avance: el syllabus nace con sus unidades ya aprobadas y se abre en el paso que sigue (solo si quedó guardado).
  // Si el guardado falló quizá sí llegó (se perdió la respuesta): el mismo contenido reintenta con el mismo id y no se duplica.
  const crearManual = async (d, destino, cola) => {
    const firma = JSON.stringify([d.curso, d.documentos.map((x) => x.url), d.syllabusUrl])
    const previa = leerIntento()
    const id = previa && previa.firma === firma && !borrados.current.has(previa.id) ? previa.id : uid()
    if (ref.current.some((x) => x.id === id)) { // sí se había guardado y ya volvió con la lista: se abre sin escribirle encima
      recordarIntento(null)
      setActualId(id); setTab('unidades'); setUnidadSel(null); setRecSel({ u: null }); irYa('workspace')
      return true
    }
    recordarIntento({ firma, id })
    const s = {
      id, programa: d.programa || 'Sin programa', curso: d.curso, syllabusUrl: d.syllabusUrl, carpetaUrl: d.carpetaUrl || '', creado: Date.now(), bibliografiaId: d.bibliografiaId || '',
      syllabus: { estado: 'listo', documentos: d.documentos, mensaje: '' }, recursos: [], guiones: [], info: d.info || {}, guionesUnidad: d.guionesUnidad || {},
      ...(esPorModulos(d) ? { agrupacion: d.agrupacion } : {}) // «Curso piloto»: un diplomado va por módulos (lib/agrupacion.js)
    }
    if (!(await actualizar(s))) { olvidarCurso(s.id); return false }
    recordarIntento(null)
    setActualId(s.id); setTab('unidades'); setRecSel({ u: null })
    setPendInicial(cola && cola.length ? cola : null)
    setUnidadSel(destino === 'guiones' && cola && cola.length ? cola[0].unidad : null)
    irYa('workspace')
    return true
  }
  const abrir = (id, paso = 'syllabus') => navegar(() => { setActualId(id); setTab(paso); setUnidadSel(null); setRecSel({ u: null }); irYa('workspace') })
  vistaRef.current = vista
  abrirRef.current = abrir

  // Un curso abierto que aún no tiene su contenido se pide aquí.
  const faltaCurso = (vista === 'workspace' || vista === 'editor') && !!actual && !!actual._parcial
  const traerCurso = async (id) => {
    setErrorCurso('')
    try {
      if (!(await completar(id))) { olvidarCurso(id); aviso('Ese curso ya no existe.', { error: true }); setVista('dashboard') }
    } catch { setErrorCurso(id) }
  }
  useEffect(() => { if (faltaCurso) traerCurso(actualId) }, [faltaCurso, actualId]) // eslint-disable-line react-hooks/exhaustive-deps

  const nombrePantalla = !yo ? '' : (vista === 'workspace' || vista === 'editor') && actual ? actual.curso : PANTALLAS[vista]
  useEffect(() => { document.title = nombrePantalla ? nombrePantalla + ' · Praxia' : 'Praxia' }, [nombrePantalla])
  // Al cambiar de pantalla el foco pasa al contenido (lectores de pantalla y teclado siguen ahí), salvo que la pantalla ya lo haya tomado.
  const primeraPantalla = useRef(true)
  useEffect(() => {
    if (!restaurado) return
    if (primeraPantalla.current) { primeraPantalla.current = false; return }
    const c = contenido.current
    if (c && !c.contains(document.activeElement)) c.focus({ preventScroll: true })
  }, [restaurado, vista, actualId, supSel])
  // Con muchas opciones el menú se desplaza: la de la pantalla actual queda siempre a la vista.
  useEffect(() => {
    const b = menu.current && menu.current.querySelector('button.on')
    if (b) b.scrollIntoView({ block: 'nearest' })
  }, [restaurado, vista, menuAbierto])

  // Borra todo lo de la persona que sale (o de la anterior, si entra otra).
  const olvidarTodo = () => {
    borrarBorradores()
    sesion.current++
    borrados.current = new Set()
    ultimaCarga.current = 0
    olvidarSeguimiento()
    for (const r of [confirmado, ligeras, dudosos, pendientes, cargas, fallosRef, creando]) r.current = {}
    enDiseno.current = new Set()
    ponerLista([]); setFallos({}); setConflictos({}); setPendientesLocales([]); olvidarConfigN8n()
    setActualId(null); setSupSel(null); setVideosSel(null); setTallerAbrir(null); setPendInicial(null)
    setCargado(false); setErrorLista(false); setRestaurado(false); setVencida(false); setVista('dashboard')
    history.replaceState(null, '', location.pathname + location.search)
  }
  const salir = async () => {
    await Promise.race([Promise.all(Object.values(colas.current)), new Promise((r) => setTimeout(r, 3000))])
    const t = [sinGuardar(), Object.keys(colas.current).length || Object.keys(fallosRef.current).length || Object.keys(conflictos).length ? 'Hay cambios de un curso que no se han podido guardar.' : ''].filter(Boolean).join('\n')
    if (t && !(await preguntarSalida(t))) return
    try { await api('POST', '/auth/logout') } catch { /* la sesión ya no existía */ }
    olvidarTodo(); setYo(null)
  }
  const entrar = async () => { const u = await api('GET', '/auth/yo'); olvidarAjeno(u); setYo(u) }
  // Volvió a entrar sobre la pantalla: la misma persona sigue donde estaba; otra empieza de cero.
  const reentrar = async () => {
    const u = await api('GET', '/auth/yo')
    if ((u.id || u.correo) !== (yo.id || yo.correo)) {
      olvidarTodo(); setYo(null)
      setTimeout(() => location.reload(), 0) // ya desmontado lo anterior: no queda nada de la otra persona en memoria
      return
    }
    setYo(u); setVencida(false)
    Object.keys(fallosRef.current).forEach((id) => reintentarRef.current(id))
    if (errorLista) cargarLista()
  }

  if (yo === undefined) {
    return (
      <div className="arranque" role="status">
        {sinConexion
          ? <><p>No hay conexión con Praxia. Se intentará de nuevo en unos segundos.</p><button type="button" className="btn" onClick={comprobar}>Reintentar ahora</button></>
          : <><span className="gv-spin" aria-hidden="true" /><p>Cargando Praxia…</p></>}
      </div>
    )
  }
  if (yo === null) return <Login onEntro={entrar} />
  const puedeVer = yo.permisos.includes('proyectos.ver_propios')
  const esAdmin = yo.permisos.includes('usuarios.gestionar')
  const verPlantillas = yo.permisos.includes('plantillas.ver')
  const verRubricas = yo.permisos.includes('rubricas.generar') // rol «Generador de rúbricas»
  const verAuditor = yo.permisos.includes('guiones.auditar') // rol «Auditor de guiones» y administración
  const verAuditoria = yo.permisos.includes('unidades.auditar') // rol «Auditor pedagógico»: revisa los temas que le envían los diseñadores
  const verGeneral = yo.permisos.includes('unidades.auditar_general') // rol «Auditor de calidad»: la segunda revisión, en todos los cursos
  const verSustento = yo.permisos.includes('sustento.generar') // Administración, Coordinación y Diseñador (migración 049)
  const verReporte = yo.permisos.includes('reportes.cursos') // rol «Reporte de cursos» y administración (migración 081)
  const verGuia = yo.permisos.includes('guia.generar') // Administración, Coordinación y Diseñador (migración 051)
  const verPresentaciones = yo.permisos.includes('presentaciones.crear') // rol «Presentación de tema», Diseñador y administración
  const verImagenes = yo.permisos.includes('plantillas.imagenes') // rol «Editor de imágenes»: ve, valida y edita las imágenes de las plantillas
  const verAsignacion = yo.permisos.includes('diseno.asignar') // coordinación y administración: asignan los cursos enviados a diseño
  const esDisenador = yo.roles.includes('disenador')
  const haceVideos = yo.permisos.includes('videos.generar') // rol «Videos» y administración (migración 077)
  const veBibliografia = esAdmin || yo.permisos.includes('bibliografia.ver_todas') // lectura de la bibliografía de todas las personas
  const veTodos = yo.permisos.includes('proyectos.ver_todos') // coordinación: abre el contenido de cualquier curso en solo lectura
  const veTraza = yo.permisos.includes('cursos.trazabilidad') // «Seguimiento»: administración, coordinación y auditor de calidad (migración 068)
  const abrirTraza = (propietario, id) => navegar(() => { setSupSel({ propietario, id }); irYa('trazabilidad') })
  const abrirContenido = () => navegar(() => { setTab('syllabus'); setUnidadSel(null); setRecSel({ u: null }); irYa('seguimiento-curso') })

  // Lo que va encima de cualquier pantalla. El aviso breve está siempre en la página para que los lectores de pantalla lo anuncien.
  const encima = (
    <>
      <div role="status">{toast && <div className={'toast-app' + (toast.error ? ' error' : '')}>{toast.texto}</div>}</div>
      {dialogo}
      {recibeNotas && <Avisos onAbrir={abrirNota} />}
      {vencida && <Login encima correoInicial={yo.correo} onEntro={reentrar} />}
    </>
  )

  // «Generación de videos»: página completa, sin el menú ni la cabecera de Praxia. Volver regresa al curso desde el que se abrió.
  const volverDeVideos = () => {
    if (videosSel.volver === 'mis-cursos-diseno') { history.pushState(null, '', '#/mis-cursos-diseno?p=' + encodeURIComponent(videosSel.propietario) + '&c=' + encodeURIComponent(videosSel.id)); irYa('mis-cursos-diseno') }
    else if (videosSel.volver === 'cursos-videos') irYa('cursos-videos')
    else navegar(() => { setTab('matrices'); irYa(videosSel.volver === 'seguimiento-curso' && supSel ? 'seguimiento-curso' : 'workspace') })
  }
  // «Galería»: pantalla completa, sin el menú ni la cabecera de Praxia (como «Generación de videos»). Volver regresa a donde estaba.
  if (vista === 'galeria-videos') {
    const atras = volverDeGaleria.current && volverDeGaleria.current !== 'galeria-videos' ? volverDeGaleria.current : inicioDe(yo)
    return <><GaleriaVideos onVolver={() => ir(atras)} />{encima}</>
  }
  if (vista === 'videos' && videosSel && (puedeVer || esDisenador || haceVideos)) {
    return (
      <>
        <PaginaVideos key={videosSel.id + (videosSel.propietario || '') + (videosSel.vez || '')} abrir={videosSel.abrir} id={videosSel.id} propietario={videosSel.propietario || undefined} soloLectura={videosSel.soloLectura} onVolver={volverDeVideos} />
        {encima}
      </>
    )
  }

  return (
    <>
      <a className="saltar" href="#contenido" onClick={(e) => { e.preventDefault(); contenido.current.focus() }}>Ir al contenido</a>
      <div className={'top' + (actual && vista !== 'dashboard' ? ' con-curso' : '')}>
        <svg className="top-curva" aria-hidden="true" width="130" height="68" viewBox="0 0 130 68"><path d="M0 68C50 62 88 38 93 0H123C112 50 70 68 0 68Z" fill="#d7ff1e" /></svg>
        <button className="btn sec sm top-menu" aria-label="Menú" title="Menú" aria-expanded={menuAbierto} aria-controls="menu-principal" onClick={() => setMenuAbierto((a) => !a)}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg></button>
        <div className="brand" onClick={() => ir(inicioDe(yo))} role="link" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ir(inicioDe(yo)) } }}><Praxia claro /><small>{LEMA}</small></div>
        <div className="sp" />
        {actual && vista !== 'dashboard' && <button className="btn sec sm top-curso" title={actual.curso} onClick={() => navegar(() => { setTab('syllabus'); irYa('workspace') })}><span>{actual.curso}</span></button>}
        <span id="slot-revision" className="slot-revision" />{/* aquí se coloca el botón «Revisión» de Plantillas HTML: siempre visible, sin importar el scroll */}
        {recibeNotas && <Campana onAbrir={abrirNota} />}
        <span className="quien" title={yo.correo}>
          <span className="quien-av" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 016-6h4a6 6 0 016 6v1" /></svg></span>
          <span className="quien-tx">{yo.nombre}<small title={resumenRoles(yo.roles).todos}>{NOMBRE_ROL[resumenRoles(yo.roles).principal]}{resumenRoles(yo.roles).otros > 0 && <i className="quien-mas">+{resumenRoles(yo.roles).otros}</i>}</small></span>
        </span>
        <button className="btn sec sm salir" onClick={salir}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4H5a1 1 0 00-1 1v14a1 1 0 001 1h4M16 8l4 4-4 4M20 12H9" /></svg>Salir</button>
      </div>

      <div className={'shell' + (menuMin ? ' min' : '')}>
      {menuAbierto && <MenuAbierto caja={menu} onCerrar={() => setMenuAbierto(false)} />}
      <nav className={'rail' + (menuAbierto ? ' abierto' : '')} id="menu-principal" ref={menu} aria-label="Menú principal" onClick={(e) => { if (e.target.closest('button:not(.rail-tog)')) setMenuAbierto(false) }}>
        <svg className="rail-ola" aria-hidden="true" viewBox="0 0 238 190" preserveAspectRatio="none"><path d="M0 70C50 70 80 120 130 150S210 175 238 190H0Z" fill="#0a6b5c" opacity=".55" /><path d="M0 120C40 112 70 135 105 160S180 185 238 190H0Z" fill="#7fbf2a" opacity=".75" /><path d="M0 150C40 148 70 165 100 190H0Z" fill="#d7ff1e" /></svg>
        {!menuAbierto && <button className="rail-tog" aria-label={menuMin ? 'Expandir el menú' : 'Contraer el menú'} aria-expanded={!menuMin} onClick={alternarMenu}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={menuMin ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6'} /></svg>
          <span>Menú</span>
        </button>}
        {puedeVer && <ItemMenu on={['dashboard', 'nuevo', 'workspace', 'editor'].includes(vista)} icono="M3 11l9-8 9 8M5 10v10h14V10" texto="Dashboard" onClick={() => ir('dashboard')} />}
        {yo.permisos.includes('proyectos.crear') && <ItemMenu on={vista === 'curso-piloto'} icono="M2 9l10-5 10 5-10 5L2 9zM6 11.5V16c0 1.2 2.7 3 6 3s6-1.8 6-3v-4.5" texto="Curso piloto" onClick={() => ir('curso-piloto')} />}
        {verAsignacion && <ItemMenu on={vista === 'asignacion-diseno'} icono="M16 20v-1a4 4 0 00-4-4H8a4 4 0 00-4 4v1M10 11a3 3 0 100-6 3 3 0 000 6M17 8v6M14 11h6" texto="Asignación a diseño" onClick={() => ir('asignacion-diseno')} />}
        {verAsignacion && <ItemMenu on={vista === 'agente-diseno'} icono="M7 8h10a2 2 0 012 2v7a2 2 0 01-2 2H7a2 2 0 01-2-2v-7a2 2 0 012-2zM12 8V4M9 13h.01M15 13h.01M2 13v2M22 13v2" texto="Agente de diseño" onClick={() => ir('agente-diseno')} />}
        {(esDisenador || verAuditoria || verGeneral) && <ItemMenu on={vista === 'mis-cursos-diseno'} icono="M4 5h16v14H4V5zM8 9h8M8 13h5" texto={esDisenador || verAuditoria ? 'Cursos asignados' : 'Auditoría de calidad'} onClick={() => ir('mis-cursos-diseno')} />}
        {haceVideos && <ItemMenu on={vista === 'cursos-videos'} icono="M4 6a2 2 0 012-2h12a2 2 0 012 2v8a2 2 0 01-2 2H6a2 2 0 01-2-2zM10.500 7.500l4 2.500-4 2.500zM7 20h10" texto="Cursos con videos" onClick={() => ir('cursos-videos')} />}
        {veTraza && <ItemMenu on={['seguimiento', 'trazabilidad', 'seguimiento-curso'].includes(vista)} icono="M4 19V9M10 19V5M16 19v-7M22 19H2" texto="Seguimiento" onClick={() => ir('seguimiento')} />}
        {veTodos && <ItemMenu on={vista === 'plan-estudio'} icono="M4 5h16M4 12h16M4 19h10" texto="Plan de estudios" onClick={() => ir('plan-estudio')} />}
        {/* La galería de videos la ve todo el mundo */}
        <ItemMenu on={vista === 'galeria-videos'} icono="M3 5h18v14H3V5zM10 9.5l5 2.5-5 2.5V9.5z" texto="Galería" onClick={() => { volverDeGaleria.current = vista; ir('galeria-videos') }} />
        {puedeVer && <ItemMenu on={vista === 'matriz-aula'} icono="M4 4h16v16H4V4zM4 10h16M10 4v16" texto="Matriz del aula" onClick={() => ir('matriz-aula')} />}
        {verReporte && <ItemMenu on={vista === 'reporte-cursos'} icono="M6 3h9l4 4v14H6V3zM9 11h7M9 15h7M12 11v8" texto="Reporte de cursos" onClick={() => ir('reporte-cursos')} />}
        {verPresentaciones && <ItemMenu on={vista === 'presentaciones-moodle'} icono="M3 4h18v12H3V4zM8 20h8M12 16v4M8 9l3 2-3 2" texto="Presentación de tema" onClick={() => ir('presentaciones-moodle')} />}
        {verSustento && <ItemMenu on={vista === 'sustento'} icono="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3V4zM9 9h6M9 13h4" texto="Sustento epistemológico" onClick={() => ir('sustento')} />}
        {verGuia && <ItemMenu on={vista === 'guia'} icono="M6 3h9l4 4v14H6V3zM9 9h7M9 13h7M9 17h4" texto="Guía de la asignatura" onClick={() => ir('guia')} />}
        {veBibliografia && <ItemMenu on={vista === 'bibliografia'} icono="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3V4z" texto="Bibliografía" onClick={() => ir('bibliografia')} />}
        {(verPlantillas || yo.permisos.includes('recursos.generar')) && <ItemMenu on={vista === 'taller-plantillas'} icono="M12 3l2.5 5.5L20 9l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-.5L12 3z" texto="Taller de plantillas" onClick={() => ir('taller-plantillas')} />}
        {verPlantillas && <ItemMenu on={vista === 'plantillas'} icono="M8 7l-5 5 5 5M16 7l5 5-5 5" texto="Plantillas HTML" onClick={() => ir('plantillas')} />}
        {verImagenes && <ItemMenu on={vista === 'plantillas-imagenes'} icono="M4 5h16v14H4V5zM8.5 10a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM4 17l5-5 4 4 3-3 4 4" texto="Plantillas con imágenes" onClick={() => ir('plantillas-imagenes')} />}
        {puedeVer && <ItemMenu on={vista === 'evaluaciones'} icono="M9 4h6v3H9zM6 6h3M15 6h3v15H6V6M9 12l2 2 4-4M9 18h6" texto="Generar evaluaciones" onClick={() => ir('evaluaciones')} />}
        {verRubricas && <ItemMenu on={vista === 'rubricas'} icono="M6 3h9l4 4v14H6zM14 3v5h5M9 13l2 2 4-4M9 18h6" texto="Generar rúbrica" onClick={() => ir('rubricas')} />}
        {verAuditor && <ItemMenu on={vista === 'auditor-guiones'} icono="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5zM14 3v5h5M9 14l2 2 4-4" texto="Auditor de guiones" onClick={() => ir('auditor-guiones')} />}
        {esAdmin && <ItemMenu on={vista === 'conexion'} icono="M9 7V3M15 7V3M7 7h10v4a5 5 0 01-10 0V7zM12 16v5" texto="Conexión n8n" onClick={() => ir('conexion')} />}
        {esAdmin && <ItemMenu on={vista === 'usuarios'} icono="M16 20v-1a4 4 0 00-4-4H8a4 4 0 00-4 4v1M10 11a3 3 0 100-6 3 3 0 000 6" texto="Usuarios" onClick={() => ir('usuarios')} />}
      </nav>
      <div className="shellmain" id="contenido" ref={contenido} tabIndex={-1}>
      {vista === 'plantillas' && verPlantillas && <Plantillas puedeRevisar={yo.permisos.includes('plantillas.revisar')} puedeCorregir={yo.permisos.includes('plantillas.corregir')} puedeCategorias={yo.permisos.includes('plantillas.categorias')} puedeSubirVariante={yo.permisos.includes('plantillas.subir')} yo={yo} aviso={aviso} pulsoAvisos={pulsoAvisos} enlace={enlacePlant} abrirPlantilla={abrirPlantilla} onAbierto={() => setAbrirPlantilla('')} />}
      {vista === 'plantillas-imagenes' && verImagenes && <PlantillasImagenes aviso={aviso} />}
      {vista === 'rubricas' && verRubricas && <GenerarRubrica />}
      {vista === 'evaluaciones' && puedeVer && <GenerarEvaluaciones />}
      {vista === 'auditor-guiones' && verAuditor && <AuditorGuiones />}
      {vista === 'matriz-aula' && puedeVer && <MatrizAula lista={lista} />}
      {vista === 'reporte-cursos' && verReporte && <ReporteCursos />}
      {vista === 'presentaciones-moodle' && verPresentaciones && <PresentacionesMoodle />}
      {vista === 'sustento' && verSustento && <SustentoEpistemologico />}
      {vista === 'guia' && verGuia && <GuiaAsignatura />}
      {vista === 'taller-plantillas' && (verPlantillas || yo.permisos.includes('recursos.generar')) && <TallerPlantillas key={tallerAbrir ? tallerAbrir.id : 'lista'} abrir={tallerAbrir} retornoDe={retornoDe} irAlCurso={irAlCurso} />}
      {vista === 'bibliografia' && veBibliografia && <Bibliografia lista={lista} yo={yo} />}
      {vista === 'usuarios' && esAdmin && <Usuarios yo={yo} aviso={aviso} onYo={() => api('GET', '/auth/yo').then(setYo).catch(() => {})} />}
      {vista === 'conexion' && esAdmin && <Conexiones aviso={aviso} />}
      {vista === 'asignacion-diseno' && verAsignacion && <AsignacionDiseno />}
      {vista === 'agente-diseno' && verAsignacion && <AgenteDiseno />}
      {vista === 'mis-cursos-diseno' && (esDisenador || verAuditoria || verGeneral) && <CursosAsignados key={vezNota} disena={esDisenador} audita={verAuditoria} general={verGeneral} />}
      {vista === 'cursos-videos' && haceVideos && <CursosVideos />}
      {vista === 'seguimiento' && veTraza && <Seguimiento onAbrir={abrirTraza} aviso={aviso} />}
      {vista === 'trazabilidad' && veTraza && supSel && <TrazaCurso key={supSel.propietario + supSel.id} propietario={supSel.propietario} id={supSel.id} onVolver={() => ir('seguimiento')} onContenido={veTodos ? abrirContenido : null} aviso={aviso} />}
      {vista === 'seguimiento-curso' && veTodos && supSel && (
        <SeguimientoCurso key={vezNota} propietario={supSel.propietario} id={supSel.id} tab={tab} setTab={setTab} unidadSel={unidadSel} setUnidadSel={setUnidadSel} recSel={recSel} setRecSel={setRecSel} aviso={aviso} onVolver={() => ir(veTraza ? 'trazabilidad' : 'seguimiento')} />
      )}
      {vista === 'plan-estudio' && veTodos && <PlanEstudio />}
      {vista === 'curso-piloto' && yo.permisos.includes('proyectos.crear') && <CursoPiloto onInicio={() => ir('dashboard')} onMontar={crearManual} onAbrir={abrir} />}
      {vista === 'dashboard' && cargado && pendientesLocales.length > 0 && (
        <div className="wrapx" style={{ paddingBottom: 0 }}>
          <div className="msg info" style={{ marginBottom: 0 }}>
            Hay <b>{pendientesLocales.length}</b> syllabus guardados antes en este navegador. ¿Quiere pasarlos a su cuenta?{' '}
            <button className="btn sm" style={{ marginLeft: 8 }} onClick={importarLocales}>Importar a mi cuenta</button>
          </div>
        </div>
      )}

      {/* mientras llega la lista de cursos (GET /proyectos) la pantalla no queda en blanco */}
      {vista === 'dashboard' && !cargado && <DashboardEsqueleto />}
      {(vista === 'dashboard' || vista === 'nuevo') && cargado && <UnidadesEnCurso />}
      {vista === 'dashboard' && cargado && errorLista && <div className="wrapx"><ErrorCarga texto="No se pudieron cargar sus cursos." onReintentar={() => cargarLista()} /></div>}
      {vista === 'dashboard' && cargado && !errorLista && (
        <Dashboard lista={lista} onNuevo={() => navegar(() => { setEntrada('syllabus'); irYa('nuevo') })}
          onAbrir={abrir}
          onEliminar={async (s) => { await borrar(s.id); borrados.current.add(s.id); olvidarCurso(s.id); aviso('Syllabus eliminado') }} />
      )}
      {vista === 'nuevo' && (
        <div className="wrapx fade">
          <div className="crumbs"><button className="lnk" onClick={() => ir('dashboard')}>Dashboard</button> › <b>Nuevo curso</b></div>
          <Titulo icono="nuevo">
            <h1>Nuevo curso</h1>
            <p className="lead">Elija cómo empezar: crear las unidades desde el syllabus o continuar con unidades que ya existen.</p>
          </Titulo>
          <div className="modo-sel" role="radiogroup" aria-label="Cómo empezar">
            {[['syllabus', 'Desde el syllabus', 'Se leen las referencias y se crea un documento por unidad.', 'M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5zM14 3v5h5M12 11v6M9 14h6'],
              ['unidades', 'Curso con unidades ya creadas', 'Ya existen los documentos: solo se montan sus enlaces en el curso.', 'M10 13.5a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1.7 1.7M14 10.5a4 4 0 00-5.7 0l-3 3A4 4 0 0011 19.2l1.7-1.7']].map(([k, t, d, ic]) => (
              <label key={k} className="rol modo">
                <input type="radio" name="modo-nuevo" checked={entrada === k} onChange={() => setEntrada(k)} />
                <span className="rol-ic r-docente"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ic} /></svg></span>
                <span className="rol-tx"><b>{t}</b><small>{d}</small></span>
                <span className="rol-ck"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg></span>
              </label>
            ))}
          </div>
          {entrada === 'unidades'
            ? <PortalUnidades key="unidades" onCrear={crearManual} />
            : <PortalSyllabus key="syllabus" onAbrir={abrir} />}
        </div>
      )}
      {faltaCurso && (errorCurso === actual.id
        ? <div className="wrapx"><ErrorCarga texto={'No se pudo cargar «' + actual.curso + '».'} onReintentar={() => traerCurso(actual.id)} /></div>
        : <div className="wrapx"><div className="card curso-cargando" role="status"><span className="gv-spin" aria-hidden="true" /> Abriendo «{actual.curso}»…</div></div>)}
      {vista === 'workspace' && actual && !actual._parcial && (
        <Workspace key={actual.id + (pendInicial ? '-p' : '')} pendInicial={pendInicial} s={actual} tab={tab} setTab={setTab} unidadSel={unidadSel} setUnidadSel={setUnidadSel} recSel={recSel} setRecSel={setRecSel} aviso={aviso} esAdmin={yo.roles.includes('admin')}
          onCambio={(c) => cambiarCurso(actual.id, c)} onVolver={() => ir('dashboard')}
          onEditar={(id) => { setRecId(id); ir('editor') }} />
      )}
      {vista === 'editor' && actual && !actual._parcial && actual.recursos.find((r) => r.id === recId) && (
        <Editor key={recId} recurso={actual.recursos.find((r) => r.id === recId)} proyecto={actual} aviso={aviso}
          onGuardar={(r) => { const s = ref.current.find((x) => x.id === actual.id); if (s) actualizar({ ...s, recursos: s.recursos.map((x) => (x.id === r.id ? r : x)) }) }}
          onVolver={() => navegar(() => { setTab('recursos'); irYa('workspace') })} />
      )}
      </div>
      </div>
      {verPlantillas && <AvisosPlantillas onNuevos={() => setPulsoAvisos((n) => n + 1)} onAbrir={(k) => { setAbrirPlantilla(k); ir('plantillas') }} />}
      {encima}
      {conflicto && (
        <div className="guardado-error conflicto" role="alert">
          <b>«{proyConflicto ? proyConflicto.curso : 'Este syllabus'}» cambió en otra pestaña o equipo desde que lo abrió.</b>
          <span>Para no pisar esos cambios no se guardó lo último que hizo aquí. Puede ver la versión más reciente (se pierde lo que cambió aquí sin guardar) o guardar lo suyo de todos modos (se pierde lo que cambió el otro).</span>
          <button className="btn sm" onClick={verVersionNueva}>Ver la versión más reciente</button>
          <button className="btn sec sm" onClick={guardarDeTodosModos}>Guardar lo mío de todos modos</button>
        </div>
      )}
      {idFallo && !conflicto && (
        <div className="guardado-error" role="alert">
          <b>No se pudieron guardar los últimos cambios{proyFallo ? ' de «' + proyFallo.curso + '»' : ''}.</b>
          <span>{fallos[idFallo].texto} No cierre esta página: hasta que se guarden solo están en su pantalla.{fallos[idFallo].solo ? ' Se vuelve a intentar solo cada 15 segundos.' : ''}</span>
          <button className="btn sm" onClick={() => reintentar(idFallo)}>Reintentar</button>
        </div>
      )}
    </>
  )
}
