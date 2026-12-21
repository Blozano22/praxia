import { useCallback, useEffect, useRef, useState } from 'react'
import Dashboard from './components/Dashboard.jsx'
import PortalSyllabus from './components/PortalSyllabus.jsx'
import Workspace from './components/Workspace.jsx'
import Editor from './components/Editor.jsx'
import PortalUnidades from './components/PortalUnidades.jsx'
import Login from './components/Login.jsx'
import { LEMA, Praxia } from './components/Marca.jsx'
import Bibliografia from './components/Bibliografia.jsx'
import MatrizAula from './components/MatrizAula.jsx'
import PresentacionesMoodle from './components/PresentacionesMoodle.jsx'
import SustentoEpistemologico from './components/SustentoEpistemologico.jsx'
import GuiaAsignatura from './components/GuiaAsignatura.jsx'
import PaginaVideos from './components/PaginaVideos.jsx'
import GaleriaVideos from './components/GaleriaVideos.jsx'
import TallerPlantillas from './components/TallerPlantillas.jsx'
import Plantillas from './components/Plantillas.jsx'
import AvisosPlantillas from './components/AvisosPlantillas.jsx'
import AsignacionDiseno from './components/AsignacionDiseno.jsx'
import MisCursosDiseno from './components/MisCursosDiseno.jsx'
import Seguimiento, { SeguimientoCurso } from './components/Seguimiento.jsx'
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
import { borrar, borrarLocal, guardar, locales, normalizar, todos } from './lib/store.js'
import { uid } from './lib/util.js'
import CargaRecurso from './components/CargaRecurso.jsx'

// Opción del menú lateral: icono + texto; con el menú contraído solo se ve el icono y el texto queda como etiqueta.
function ItemMenu({ on, icono, texto, onClick }) {
  return (
    <button className={on ? 'on' : ''} onClick={onClick} title={texto} aria-label={texto} aria-current={on ? 'page' : undefined}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icono} /></svg>
      <span>{texto}</span>
    </button>
  )
}

export default function App() {
  const [yo, setYo] = useState(undefined) // undefined = comprobando · null = sin sesión · objeto = con sesión
  const [menuMin, setMenuMin] = useState(() => { try { return localStorage.getItem('praxia-menu') === 'min' } catch { return false } })
  const alternarMenu = () => setMenuMin((m) => { const n = !m; try { localStorage.setItem('praxia-menu', n ? 'min' : 'abierto') } catch { /* sin almacenamiento */ } return n })
  const [pendientesLocales, setPendientesLocales] = useState([])
  const [lista, setLista] = useState([])
  const [cargado, setCargado] = useState(false)
  const [vista, setVista] = useState('dashboard') // dashboard | nuevo | workspace | editor | curso-piloto (y las del menú)
  const [actualId, setActualId] = useState(null)
  const [supSel, setSupSel] = useState(null) // seguimiento: curso ajeno abierto { propietario, id }
  const [videosSel, setVideosSel] = useState(null) // página «Generación de videos»: { id, propietario, soloLectura, volver: { vista, ... } }
  const volverDeGaleria = useRef('') // pantalla desde la que se abrió «Galería»
  const [tab, setTab] = useState('syllabus')
  const [recId, setRecId] = useState(null)
  const [unidadSel, setUnidadSel] = useState(null)
  const [recSel, setRecSel] = useState({ u: null })
  const [toast, setToast] = useState('')
  const [pulsoAvisos, setPulsoAvisos] = useState(0) // sube cada vez que llega un aviso temporal: la galería de plantillas recarga las revisiones
  const [enlacePlant, setEnlacePlant] = useState(null) // deep link #/plantillas?categoria=G-13&variante=g-13-tec-v01
  const [abrirPlantilla, setAbrirPlantilla] = useState('') // plantilla que se abre al pulsar un aviso temporal de «Plantillas HTML»
  const vistaRef = useRef('dashboard') // pantalla actual y función de abrir, para el trabajo de unidades que termina fuera de React
  const abrirRef = useRef(() => {})
  const [fallos, setFallos] = useState({}) // syllabus cuyo último guardado falló: id -> motivo
  const [conflicto, setConflicto] = useState(null) // un syllabus cambió en otra pestaña o equipo: { id, actual, version }
  const versiones = useRef({}) // syllabus -> última versión que el servidor confirmó
  const colas = useRef({}) // syllabus -> guardado en curso (los guardados de un mismo syllabus van de uno en uno)
  const pendientes = useRef({}) // syllabus -> último estado por guardar mientras hay uno en curso
  const [pendInicial, setPendInicial] = useState(null)
  const [entrada, setEntrada] = useState('syllabus') // syllabus | avance
  const ref = useRef([])
  ref.current = lista

  const [restaurado, setRestaurado] = useState(false)

  // La pantalla en que está se guarda en la dirección (#/...): al actualizar la página se queda donde estaba.
  //   #/dashboard · #/nuevo · #/seguimiento · #/curso-piloto · #/matriz-aula · #/plantillas · #/bibliografia · #/usuarios
  //   #/syllabus/<id>/<paso>[/<unidad>] · #/editor/<id>/<recurso>
  useEffect(() => {
    if (!yo || !cargado || restaurado) return
    const p = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').map((x) => { try { return decodeURIComponent(x) } catch { return x } })
    const perm = (c) => yo.permisos.includes(c)
    const proy = ref.current.find((x) => x.id === p[1])
    if (p[0] === 'syllabus' && proy) {
      setActualId(proy.id); setTab(['syllabus', 'docs', 'unidades', 'recursos', 'matrices'].includes(p[2]) ? p[2] : 'syllabus'); setUnidadSel(p[3] ? (Number(p[3]) || null) : null); setVista('workspace')
    } else if (p[0] === 'seguimiento' && perm('proyectos.ver_todos')) {
      if (p[1] && p[2]) { setSupSel({ propietario: p[1], id: p[2] }); setTab(['syllabus', 'docs', 'unidades', 'evaluaciones', 'matrices'].includes(p[3]) ? p[3] : 'syllabus'); setUnidadSel(p[4] ? (Number(p[4]) || null) : null); setVista('seguimiento-curso') } else setVista('seguimiento')
    } else if (p[0] === 'videos' && p[1] && (perm('proyectos.ver_propios') || yo.roles.includes('disenador'))) {
      const qs = new URLSearchParams(location.hash.split('?')[1] || '')
      setVideosSel({ id: p[1], propietario: qs.get('p') || '', soloLectura: qs.get('l') === '1', volver: !qs.get('p') ? 'workspace' : yo.roles.includes('disenador') ? 'mis-cursos-diseno' : 'seguimiento-curso' })
      if (qs.get('p')) setSupSel({ propietario: qs.get('p'), id: p[1] })
      else if (proy) setActualId(proy.id)
      setVista('videos')
    } else if (p[0] === 'editor' && proy && proy.recursos.some((r) => r.id === p[2])) {
      setActualId(proy.id); setRecId(p[2]); setVista('editor')
    } else if (['dashboard', 'nuevo'].includes(p[0]) && perm('proyectos.ver_propios')) setVista(p[0])
    else if (p[0] === 'plantillas' && perm('plantillas.ver')) {
      const qs = new URLSearchParams(location.hash.split('?')[1] || '')
      if (qs.get('categoria') || qs.get('variante')) setEnlacePlant({ categoria: qs.get('categoria') || '', variante: qs.get('variante') || '', formacion: qs.get('formacion') || '' })
      setVista('plantillas')
    } else if (p[0] === 'plantillas-imagenes' && perm('plantillas.imagenes')) setVista('plantillas-imagenes')
    else if (p[0] === 'rubricas' && perm('rubricas.generar')) setVista('rubricas')
    else if (p[0] === 'evaluaciones' && perm('proyectos.ver_propios')) setVista('evaluaciones')
    else if (p[0] === 'auditor-guiones' && perm('guiones.auditar')) setVista('auditor-guiones')
    else if (p[0] === 'asignacion-diseno' && perm('diseno.asignar')) setVista('asignacion-diseno')
    else if (p[0] === 'mis-cursos-diseno' && yo.roles.includes('disenador')) setVista('mis-cursos-diseno')
    else if (p[0] === 'galeria-videos' && ['admin', 'coordinador', 'disenador'].some((r) => yo.roles.includes(r))) setVista('galeria-videos')
    else if (p[0] === 'seguimiento' && perm('proyectos.ver_todos')) setVista('seguimiento')
    else if (p[0] === 'plan-estudio' && perm('proyectos.ver_todos')) setVista('plan-estudio')
    else if (p[0] === 'curso-piloto' && perm('proyectos.crear')) setVista('curso-piloto')
    else if (p[0] === 'matriz-aula' && perm('proyectos.ver_propios')) setVista('matriz-aula')
    else if (p[0] === 'presentaciones-moodle' && perm('presentaciones.crear')) setVista('presentaciones-moodle')
    else if (p[0] === 'sustento' && perm('sustento.generar')) setVista('sustento')
    else if (p[0] === 'guia' && perm('guia.generar')) setVista('guia')
    else if (p[0] === 'taller-plantillas' && (perm('plantillas.ver') || perm('recursos.generar'))) setVista('taller-plantillas')
    else if (p[0] === 'bibliografia' && (perm('usuarios.gestionar') || perm('bibliografia.ver_todas'))) setVista('bibliografia')
    else if (p[0] === 'usuarios' && perm('usuarios.gestionar')) setVista('usuarios')
    else if (p[0] === 'conexion' && perm('usuarios.gestionar')) setVista('conexion')
    setRestaurado(true)
  }, [yo, cargado, restaurado])

  useEffect(() => {
    if (!restaurado || location.hash === '#config') return
    let h = '#/' + vista
    if (vista === 'workspace' && actualId) h = '#/syllabus/' + actualId + '/' + tab + (unidadSel != null ? '/' + unidadSel : '')
    else if (vista === 'editor' && actualId && recId) h = '#/editor/' + actualId + '/' + recId
    else if (vista === 'seguimiento-curso' && supSel) h = '#/seguimiento/' + supSel.propietario + '/' + supSel.id + '/' + tab + (unidadSel != null ? '/' + unidadSel : '')
    else if (vista === 'seguimiento-curso') h = '#/seguimiento'
    else if (vista === 'videos' && videosSel) h = '#/videos/' + videosSel.id + (videosSel.propietario || videosSel.soloLectura ? '?' + [videosSel.propietario ? 'p=' + encodeURIComponent(videosSel.propietario) : '', videosSel.soloLectura ? 'l=1' : ''].filter(Boolean).join('&') : '')
    if (location.hash !== h && !(['auditor-guiones', 'mis-cursos-diseno', 'workspace', 'plantillas', 'seguimiento-curso'].includes(vista) && location.hash.startsWith(h + '?'))) history.replaceState(null, '', h)
  }, [restaurado, vista, actualId, tab, unidadSel, recId, supSel, videosSel])

  // El botón «Generación de videos» del curso abre su página (ver VideosCurso.jsx); al volver se regresa al curso desde el que se abrió.
  useEffect(() => {
    const f = (e) => {
      const d = e.detail || {}
      setVideosSel({ id: d.id, propietario: d.propietario || '', soloLectura: !!d.soloLectura, volver: vistaRef.current === 'mis-cursos-diseno' ? 'mis-cursos-diseno' : d.propietario ? 'seguimiento-curso' : 'workspace' })
      setVista('videos'); window.scrollTo(0, 0)
    }
    window.addEventListener('praxia:videos', f)
    return () => window.removeEventListener('praxia:videos', f)
  }, [])

  useEffect(() => { api('GET', '/auth/yo').then(setYo).catch(() => setYo(null)) }, [])
  // «Rediseñar con Claude» (desde Regenerar) pide abrir el taller con un borrador recién creado.
  const [tallerAbrir, setTallerAbrir] = useState(null)
  // Se recuerda la pantalla y la dirección (curso, recurso y pestaña abiertos) para que «Volver al recurso» deje todo como estaba.
  const vistaAhora = useRef(vista); vistaAhora.current = vista
  // shortcut: el retorno vive en este navegador (localStorage); un borrador abierto en otro equipo o creado antes no lo tiene.
  const retornoDe = (id) => { try { return JSON.parse(localStorage.getItem('praxia:taller-ret:' + id)) } catch { return null } }
  useEffect(() => { const f = (e) => { try { localStorage.setItem('praxia:taller-ret:' + e.detail.id, JSON.stringify({ vista: vistaAhora.current, hash: location.hash })) } catch { /* sin almacenamiento: no habrá botón de regreso */ } setTallerAbrir(e.detail); setVista('taller-plantillas') }; window.addEventListener('praxia:taller', f); return () => window.removeEventListener('praxia:taller', f) }, [])
  const irAlCurso = (id) => { const r = retornoDe(id); if (r) { setTallerAbrir(null); history.replaceState(null, '', r.hash); setVista(r.vista) } }

  // Con sesión iniciada se cargan SOLO los syllabus de esta persona (el servidor no entrega otros). Sin syllabus propios, la pantalla de inicio depende del rol:
  // el diseñador entra a «Cursos asignados» (antes caía en Plantillas HTML).
  useEffect(() => {
    if (!yo) return
    setCargado(false)
    if (!yo.permisos.includes('proyectos.ver_propios')) { setVista(yo.permisos.includes('usuarios.gestionar') ? 'usuarios' : yo.roles.includes('disenador') ? 'mis-cursos-diseno' : (!yo.permisos.includes('plantillas.ver') && yo.permisos.includes('plantillas.imagenes') ? 'plantillas-imagenes' : (!yo.permisos.includes('plantillas.ver') && yo.permisos.includes('rubricas.generar') ? 'rubricas' : (!yo.permisos.includes('plantillas.ver') && yo.permisos.includes('guiones.auditar') ? 'auditor-guiones' : (!yo.permisos.includes('plantillas.ver') && yo.permisos.includes('presentaciones.crear') ? 'presentaciones-moodle' : 'plantillas'))))); setCargado(true); return }
    todos().then((l) => { l.forEach((p) => { versiones.current[p.id] = p._v }); setLista(l.sort((a, b) => b.creado - a.creado)) }).catch(() => {}).finally(() => setCargado(true))
    locales().then(setPendientesLocales)
  }, [yo])

  // Si cambian los permisos de la persona (por ejemplo, se quitó un rol a sí misma) y la pantalla en que está ya no le corresponde, vuelve al inicio que le toca.
  useEffect(() => {
    if (!yo) return
    const exige = { usuarios: 'usuarios.gestionar', bibliografia: ['usuarios.gestionar', 'bibliografia.ver_todas'], conexion: 'usuarios.gestionar', plantillas: 'plantillas.ver', 'plantillas-imagenes': 'plantillas.imagenes', rubricas: 'rubricas.generar', evaluaciones: 'proyectos.ver_propios', 'matriz-aula': 'proyectos.ver_propios', 'presentaciones-moodle': 'presentaciones.crear', sustento: 'sustento.generar', guia: 'guia.generar', 'taller-plantillas': ['plantillas.ver', 'recursos.generar'], 'auditor-guiones': 'guiones.auditar', 'asignacion-diseno': 'diseno.asignar', seguimiento: 'proyectos.ver_todos', 'plan-estudio': 'proyectos.ver_todos', 'curso-piloto': 'proyectos.crear', 'seguimiento-curso': 'proyectos.ver_todos' }
    if (exige[vista] && ![].concat(exige[vista]).some((c) => yo.permisos.includes(c))) setVista(yo.permisos.includes('proyectos.ver_propios') ? 'dashboard' : yo.roles.includes('disenador') ? 'mis-cursos-diseno' : (yo.permisos.includes('plantillas.ver') ? 'plantillas' : (yo.permisos.includes('plantillas.imagenes') ? 'plantillas-imagenes' : (yo.permisos.includes('rubricas.generar') ? 'rubricas' : (yo.permisos.includes('guiones.auditar') ? 'auditor-guiones' : (yo.permisos.includes('presentaciones.crear') ? 'presentaciones-moodle' : 'dashboard'))))))
  }, [yo, vista])

  const importarLocales = async () => {
    for (const p of pendientesLocales) { await guardar(p); await borrarLocal(p.id) }
    const l = await todos()
    l.forEach((p) => { versiones.current[p.id] = p._v })
    setLista(l.sort((a, b) => b.creado - a.creado))
    setPendientesLocales([])
    aviso('Syllabus importados a tu cuenta')
  }
  const salir = async () => { try { await api('POST', '/auth/logout') } catch { /* la sesión ya no existía */ } setLista([]); olvidarConfigN8n(); setYo(null); setVista('dashboard') }

  const aviso = useCallback((t) => { setToast(t); setTimeout(() => setToast(''), 2400) }, [])
  const ir = (v) => { if (v !== 'workspace' && v !== 'editor') setPendInicial(null); setVista(v); window.scrollTo(0, 0) }

  // Guarda un syllabus (y todo lo que contiene) en pantalla y en el navegador.
  // Devuelve una promesa que dice si el servidor confirmó el guardado (quien necesite estar seguro, como el que recoge los guiones
  // de n8n, espera ese resultado). Si falla, queda un aviso fijo en pantalla hasta que se guarde bien.
  const actualizar = useCallback((s) => {
    const l = ref.current.some((x) => x.id === s.id) ? ref.current.map((x) => (x.id === s.id ? s : x)) : [s, ...ref.current]
    ref.current = l
    setLista(l)
    // Los guardados de un mismo syllabus van de uno en uno (cada uno parte de la versión que dejó el anterior) y si llegan varios
    // mientras uno está en curso solo se envía el último estado.
    pendientes.current[s.id] = s
    if (colas.current[s.id]) return colas.current[s.id]
    colas.current[s.id] = (async () => {
      let ok = true
      try {
        while (pendientes.current[s.id]) {
          const p = pendientes.current[s.id]
          delete pendientes.current[s.id]
          try {
            const r = await guardar({ ...p, _v: versiones.current[p.id] })
            if (r && r.version) versiones.current[p.id] = r.version
            setFallos((f) => { if (!(p.id in f)) return f; const n = { ...f }; delete n[p.id]; return n })
            setConflicto((c) => (c && c.id === p.id ? null : c))
            ok = true
          } catch (e) {
            ok = false
            delete pendientes.current[s.id] // lo más reciente sigue en pantalla; «Reintentar» envía ese estado
            if (e.estado === 401) setYo(null)
            else if (e.estado === 409 && e.datos && e.datos.conflicto) setConflicto({ id: p.id, actual: e.datos.actual, version: e.datos.version })
            else { setFallos((f) => ({ ...f, [p.id]: e.message })); aviso('No se pudo guardar: ' + e.message) }
          }
        }
      } finally { delete colas.current[s.id] }
      return ok
    })()
    return colas.current[s.id]
  }, [aviso])
  const proyConflicto = conflicto ? lista.find((x) => x.id === conflicto.id) : null
  const verVersionNueva = () => {
    const a = normalizar(conflicto.actual)
    versiones.current[a.id] = conflicto.version
    const l = ref.current.map((x) => (x.id === a.id ? a : x))
    ref.current = l
    setLista(l)
    setConflicto(null)
  }
  const guardarDeTodosModos = () => {
    versiones.current[conflicto.id] = conflicto.version
    const p = ref.current.find((x) => x.id === conflicto.id)
    setConflicto(null)
    if (p) actualizar(p)
  }
  const idFallo = Object.keys(fallos)[0]
  const proyFallo = idFallo ? lista.find((x) => x.id === idFallo) : null

  // Las generaciones de guiones en curso guardan su resultado aquí aunque ya se haya salido de la unidad.
  useEffect(() => { fijarAnfitrion({ obtener: (id) => ref.current.find((x) => x.id === id) || null, guardar: actualizar }) }, [actualizar])

  // La creación de las unidades también vive en el servidor: al terminar, el syllabus se crea (o se actualiza) aquí, aunque la persona
  // ya no esté en esa pantalla. El identificador del syllabus nuevo sale del trabajo: si hay que reintentar, no se duplica.
  useEffect(() => {
    fijarAnfitrionUnidades({
      crearDeUnidades: async (job, r) => {
        const conEnlace = r.documentos.filter((d) => d.url).length
        const mensaje = r.sinLista ? 'El flujo terminó. Revisa la carpeta de destino.' : ''
        if (job.proyecto) { // volver a generar los documentos de un syllabus que ya existe
          const s = ref.current.find((x) => x.id === job.proyecto)
          if (!s) return { ok: true } // ya no existe: no hay dónde guardar
          const ok = await actualizar({ ...s, syllabusUrl: job.syllabusUrl, carpetaUrl: job.carpetaUrl, bibliografiaId: job.bibliografiaId || s.bibliografiaId || '', syllabus: { estado: 'listo', documentos: r.documentos.length ? r.documentos : s.syllabus.documentos, mensaje } })
          if (ok) aviso('Unidades de «' + s.curso + '» listas')
          return { ok, id: s.id }
        }
        const id = 'j' + job.id.replace(/-/g, '').slice(0, 24)
        if (ref.current.some((x) => x.id === id)) return { ok: true, id } // ya se creó en un intento anterior
        const nuevo = {
          id, programa: r.programa || 'Sin programa', curso: job.curso || r.curso || 'Syllabus sin nombre (' + new Date().toLocaleDateString() + ')',
          syllabusUrl: job.syllabusUrl, carpetaUrl: job.carpetaUrl, creado: Date.now(),
          bibliografiaId: job.bibliografiaId || '', // lectura de la bibliografía de este syllabus: de ahí salen las fuentes de los guiones
          syllabus: { estado: 'listo', documentos: r.documentos, mensaje }, recursos: [], guiones: [], info: {}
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
  }, [actualizar, aviso])

  // Las generaciones de guiones viven en el servidor: con la sesión iniciada y los syllabus cargados, se consulta cuáles siguen en curso,
  // cuáles terminaron (se guardan solas en su syllabus) y cuáles fallaron.
  const sondea = !!yo && cargado && yo.permisos.includes('proyectos.ver_propios')
  useEffect(() => {
    if (!sondea) return undefined
    arrancarSondeo(); arrancarSondeoUnidades()
    return () => { detenerSondeo(); detenerSondeoUnidades() }
  }, [sondea])

  const actual = lista.find((s) => s.id === actualId)
  const programas = [...new Set(lista.map((s) => s.programa))].filter((p) => p !== 'Sin programa')

  // Entrada con avance: el syllabus nace con sus unidades ya aprobadas y se abre en el paso que sigue.
  const crearManual = (d, destino, cola) => {
    const s = {
      id: uid(), programa: d.programa || 'Sin programa', curso: d.curso, syllabusUrl: d.syllabusUrl, carpetaUrl: d.carpetaUrl || '', creado: Date.now(), bibliografiaId: d.bibliografiaId || '',
      syllabus: { estado: 'listo', documentos: d.documentos, mensaje: '' }, recursos: [], guiones: [], info: {}, guionesUnidad: d.guionesUnidad || {}
    }
    actualizar(s)
    setActualId(s.id); setTab('unidades'); setRecSel({ u: null })
    setPendInicial(cola && cola.length ? cola : null)
    setUnidadSel(destino === 'guiones' && cola && cola.length ? cola[0].unidad : null)
    ir('workspace')
  }
  const abrir = (id, paso = 'syllabus') => { setActualId(id); setTab(paso); setUnidadSel(null); setRecSel({ u: null }); ir('workspace') }
  vistaRef.current = vista
  abrirRef.current = abrir

  if (yo === undefined) return null
  if (yo === null) return <Login onEntro={() => api('GET', '/auth/yo').then(setYo).catch(() => setYo(null))} />
  const puedeVer = yo.permisos.includes('proyectos.ver_propios')
  const esAdmin = yo.permisos.includes('usuarios.gestionar')
  const verPlantillas = yo.permisos.includes('plantillas.ver')
  const verRubricas = yo.permisos.includes('rubricas.generar') // rol «Generador de rúbricas»
  const verAuditor = yo.permisos.includes('guiones.auditar') // rol «Auditor de guiones» y administración
  const verSustento = yo.permisos.includes('sustento.generar') // Administración, Coordinación y Diseñador (migración 049)
  const verGuia = yo.permisos.includes('guia.generar') // Administración, Coordinación y Diseñador (migración 051)
  const verPresentaciones = yo.permisos.includes('presentaciones.crear') // rol «Presentación de tema», Diseñador y administración
  const verImagenes = yo.permisos.includes('plantillas.imagenes') // rol «Editor de imágenes»: ve, valida y edita las imágenes de las plantillas
  const verAsignacion = yo.permisos.includes('diseno.asignar') // coordinación y administración: asignan los cursos enviados a diseño
  const esDisenador = yo.roles.includes('disenador')
  const verGaleriaVideos = ['admin', 'coordinador', 'disenador'].some((r) => yo.roles.includes(r)) // todos los videos generados desde Praxia (el servidor limita al diseñador a sus cursos)
  const veBibliografia = esAdmin || yo.permisos.includes('bibliografia.ver_todas') // lectura de la bibliografía de todas las personas
  const veTodos = yo.permisos.includes('proyectos.ver_todos') // coordinación: ve el avance de todos los cursos
  const abrirSeguimiento = (propietario, id) => { setSupSel({ propietario, id }); setTab('syllabus'); setUnidadSel(null); setRecSel({ u: null }); ir('seguimiento-curso') }

  // «Generación de videos»: página completa, sin el menú ni la cabecera de Praxia. Volver regresa al curso desde el que se abrió.
  const volverDeVideos = () => {
    if (videosSel.volver === 'mis-cursos-diseno') { history.replaceState(null, '', '#/mis-cursos-diseno?p=' + encodeURIComponent(videosSel.propietario) + '&c=' + encodeURIComponent(videosSel.id)); setVista('mis-cursos-diseno'); window.scrollTo(0, 0) }
    else { setTab('matrices'); ir(videosSel.volver === 'seguimiento-curso' && supSel ? 'seguimiento-curso' : 'workspace') }
  }
  // «Galería»: pantalla completa, sin el menú ni la cabecera de Praxia (como «Generación de videos»). Volver regresa a donde estaba.
  if (vista === 'galeria-videos' && verGaleriaVideos) {
    const atras = volverDeGaleria.current && volverDeGaleria.current !== 'galeria-videos' ? volverDeGaleria.current : (esDisenador ? 'mis-cursos-diseno' : puedeVer ? 'dashboard' : 'seguimiento')
    return <GaleriaVideos onVolver={() => ir(atras)} />
  }
  if (vista === 'videos' && videosSel && (puedeVer || esDisenador)) {
    return (
      <>
        <PaginaVideos key={videosSel.id + (videosSel.propietario || '')} id={videosSel.id} propietario={videosSel.propietario || undefined} soloLectura={videosSel.soloLectura} onVolver={volverDeVideos} />
        {toast && <div className="toast-app">{toast}</div>}
      </>
    )
  }

  return (
    <>
      <div className={'top' + (actual && vista !== 'dashboard' ? ' con-curso' : '')}>
        <svg className="top-curva" aria-hidden="true" width="130" height="68" viewBox="0 0 130 68"><path d="M0 68C50 62 88 38 93 0H123C112 50 70 68 0 68Z" fill="#d7ff1e" /></svg>
        <div className="brand" onClick={() => ir('dashboard')} role="link" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') ir('dashboard') }}><Praxia claro /><small>{LEMA}</small></div>
        <div className="sp" />
        {actual && vista !== 'dashboard' && <button className="btn sec sm" onClick={() => { setTab('syllabus'); ir('workspace') }}>{actual.curso.slice(0, 30)}</button>}
        <span id="slot-revision" className="slot-revision" />{/* aquí se coloca el botón «Revisión» de Plantillas HTML: siempre visible, sin importar el scroll */}
        <span className="quien" title={yo.correo}>
          <span className="quien-av" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 016-6h4a6 6 0 016 6v1" /></svg></span>
          <span className="quien-tx">{yo.nombre}<small title={resumenRoles(yo.roles).todos}>{NOMBRE_ROL[resumenRoles(yo.roles).principal]}{resumenRoles(yo.roles).otros > 0 && <i className="quien-mas">+{resumenRoles(yo.roles).otros}</i>}</small></span>
        </span>
        <button className="btn sec sm salir" onClick={salir}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4H5a1 1 0 00-1 1v14a1 1 0 001 1h4M16 8l4 4-4 4M20 12H9" /></svg>Salir</button>
      </div>

      <div className={'shell' + (menuMin ? ' min' : '')}>
      <nav className="rail" aria-label="Menú principal">
        <svg className="rail-ola" aria-hidden="true" viewBox="0 0 238 190" preserveAspectRatio="none"><path d="M0 70C50 70 80 120 130 150S210 175 238 190H0Z" fill="#0a6b5c" opacity=".55" /><path d="M0 120C40 112 70 135 105 160S180 185 238 190H0Z" fill="#7fbf2a" opacity=".75" /><path d="M0 150C40 148 70 165 100 190H0Z" fill="#d7ff1e" /></svg>
        <button className="rail-tog" aria-label={menuMin ? 'Expandir el menú' : 'Contraer el menú'} aria-expanded={!menuMin} onClick={alternarMenu}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={menuMin ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6'} /></svg>
          <span>Menú</span>
        </button>
        {puedeVer && <ItemMenu on={['dashboard', 'nuevo', 'workspace', 'editor'].includes(vista)} icono="M3 11l9-8 9 8M5 10v10h14V10" texto="Dashboard" onClick={() => ir('dashboard')} />}
        {yo.permisos.includes('proyectos.crear') && <ItemMenu on={vista === 'curso-piloto'} icono="M2 9l10-5 10 5-10 5L2 9zM6 11.5V16c0 1.2 2.7 3 6 3s6-1.8 6-3v-4.5" texto="Curso piloto" onClick={() => ir('curso-piloto')} />}
        {verAsignacion && <ItemMenu on={vista === 'asignacion-diseno'} icono="M16 20v-1a4 4 0 00-4-4H8a4 4 0 00-4 4v1M10 11a3 3 0 100-6 3 3 0 000 6M17 8v6M14 11h6" texto="Asignación a diseño" onClick={() => ir('asignacion-diseno')} />}
        {esDisenador && <ItemMenu on={vista === 'mis-cursos-diseno'} icono="M4 5h16v14H4V5zM8 9h8M8 13h5" texto="Cursos asignados" onClick={() => ir('mis-cursos-diseno')} />}
        {veTodos && <ItemMenu on={vista === 'seguimiento' || vista === 'seguimiento-curso'} icono="M4 19V9M10 19V5M16 19v-7M22 19H2" texto="Seguimiento" onClick={() => ir('seguimiento')} />}
        {veTodos && <ItemMenu on={vista === 'plan-estudio'} icono="M4 5h16M4 12h16M4 19h10" texto="Plan de estudios" onClick={() => ir('plan-estudio')} />}
        {verGaleriaVideos && <ItemMenu on={vista === 'galeria-videos'} icono="M3 5h18v14H3V5zM10 9.5l5 2.5-5 2.5V9.5z" texto="Galería" onClick={() => { volverDeGaleria.current = vista; ir('galeria-videos') }} />}
        {puedeVer && <ItemMenu on={vista === 'matriz-aula'} icono="M4 4h16v16H4V4zM4 10h16M10 4v16" texto="Matriz del aula" onClick={() => ir('matriz-aula')} />}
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
      <div className="shellmain">
      {vista === 'plantillas' && verPlantillas && <Plantillas puedeRevisar={yo.permisos.includes('plantillas.revisar')} puedeCorregir={yo.permisos.includes('plantillas.corregir')} puedeCategorias={yo.permisos.includes('plantillas.categorias')} puedeSubirVariante={yo.permisos.includes('plantillas.subir')} yo={yo} aviso={aviso} pulsoAvisos={pulsoAvisos} enlace={enlacePlant} abrirPlantilla={abrirPlantilla} onAbierto={() => setAbrirPlantilla('')} />}
      {vista === 'plantillas-imagenes' && verImagenes && <PlantillasImagenes aviso={aviso} />}
      {vista === 'rubricas' && verRubricas && <GenerarRubrica />}
      {vista === 'evaluaciones' && puedeVer && <GenerarEvaluaciones />}
      {vista === 'auditor-guiones' && verAuditor && <AuditorGuiones />}
      {vista === 'matriz-aula' && puedeVer && <MatrizAula lista={lista} />}
      {vista === 'presentaciones-moodle' && verPresentaciones && <PresentacionesMoodle />}
      {vista === 'sustento' && verSustento && <SustentoEpistemologico />}
      {vista === 'guia' && verGuia && <GuiaAsignatura />}
      {vista === 'taller-plantillas' && (verPlantillas || yo.permisos.includes('recursos.generar')) && <TallerPlantillas key={tallerAbrir ? tallerAbrir.id : 'lista'} abrir={tallerAbrir} retornoDe={retornoDe} irAlCurso={irAlCurso} />}
      {vista === 'bibliografia' && veBibliografia && <Bibliografia lista={lista} yo={yo} />}
      {vista === 'usuarios' && esAdmin && <Usuarios yo={yo} aviso={aviso} onYo={() => api('GET', '/auth/yo').then(setYo).catch(() => {})} />}
      {vista === 'conexion' && esAdmin && <Conexiones aviso={aviso} />}
      {vista === 'asignacion-diseno' && verAsignacion && <AsignacionDiseno />}
      {vista === 'mis-cursos-diseno' && esDisenador && <MisCursosDiseno />}
      {vista === 'seguimiento' && veTodos && <Seguimiento onAbrir={abrirSeguimiento} />}
      {vista === 'seguimiento-curso' && veTodos && supSel && (
        <SeguimientoCurso propietario={supSel.propietario} id={supSel.id} tab={tab} setTab={setTab} unidadSel={unidadSel} setUnidadSel={setUnidadSel} recSel={recSel} setRecSel={setRecSel} aviso={aviso} onVolver={() => ir('seguimiento')} />
      )}
      {vista === 'plan-estudio' && veTodos && <PlanEstudio />}
      {vista === 'curso-piloto' && yo.permisos.includes('proyectos.crear') && <CursoPiloto onInicio={() => ir('dashboard')} onMontar={crearManual} />}
      {vista === 'dashboard' && cargado && pendientesLocales.length > 0 && (
        <div className="wrapx" style={{ paddingBottom: 0 }}>
          <div className="msg info" style={{ marginBottom: 0 }}>
            Hay <b>{pendientesLocales.length}</b> syllabus guardados antes en este navegador. ¿Quieres pasarlos a tu cuenta?{' '}
            <button className="btn sm" style={{ marginLeft: 8 }} onClick={importarLocales}>Importar a mi cuenta</button>
          </div>
        </div>
      )}

      {/* mientras llega la lista de cursos (GET /proyectos) la pantalla no queda en blanco */}
      {vista === 'dashboard' && !cargado && (
        <div className="wrapx" role="status" aria-live="polite" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '80px 0' }}>
          <CargaRecurso tam="medio" etiqueta="Cargando sus cursos" />
          <p className="help" style={{ margin: 0 }}>Cargando sus cursos…</p>
        </div>
      )}
      {(vista === 'dashboard' || vista === 'nuevo') && cargado && <div className="wrapx"><UnidadesEnCurso /></div>}
      {vista === 'dashboard' && cargado && (
        <Dashboard lista={lista} onNuevo={() => { setEntrada('syllabus'); ir('nuevo') }}
          onAbrir={(id) => { setActualId(id); setTab('syllabus'); setUnidadSel(null); setRecSel({ u: null }); ir('workspace') }}
          onEliminar={async (s) => { await borrar(s.id); setLista((l) => l.filter((x) => x.id !== s.id)); aviso('Syllabus eliminado') }} />
      )}
      {vista === 'nuevo' && (
        <div className="wrapx fade">
          <div className="crumbs"><button className="lnk" onClick={() => ir('dashboard')}>Dashboard</button> › <b>Nuevo curso</b></div>
          <Titulo icono="nuevo">
            <h1>Nuevo curso</h1>
            <p className="lead">Elija cómo empezar: crear las unidades desde el syllabus o continuar con unidades que ya existen.</p>
          </Titulo>
          <div className="modo-sel" role="radiogroup" aria-label="Cómo empezar">
            {[['syllabus', 'Desde el syllabus', 'Se leen las referencias y n8n crea un documento por unidad.', 'M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5zM14 3v5h5M12 11v6M9 14h6'],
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
      {vista === 'workspace' && actual && (
        <Workspace key={actual.id + (pendInicial ? '-p' : '')} pendInicial={pendInicial} s={actual} tab={tab} setTab={setTab} unidadSel={unidadSel} setUnidadSel={setUnidadSel} recSel={recSel} setRecSel={setRecSel} aviso={aviso} esAdmin={yo.roles.includes('admin')}
          onCambio={actualizar} onVolver={() => ir('dashboard')}
          onEditar={(id) => { setRecId(id); ir('editor') }} />
      )}
      {vista === 'editor' && actual && actual.recursos.find((r) => r.id === recId) && (
        <Editor key={recId} recurso={actual.recursos.find((r) => r.id === recId)} proyecto={actual} aviso={aviso}
          onGuardar={(r) => { const s = ref.current.find((x) => x.id === actual.id); if (s) actualizar({ ...s, recursos: s.recursos.map((x) => (x.id === r.id ? r : x)) }) }}
          onVolver={() => { setTab('recursos'); ir('workspace') }} />
      )}
      </div>
      </div>
      {verPlantillas && <AvisosPlantillas onNuevos={() => setPulsoAvisos((n) => n + 1)} onAbrir={(k) => { setAbrirPlantilla(k); ir('plantillas') }} />}
      {toast && <div className="toast-app">{toast}</div>}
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
          <span>{fallos[idFallo]}. No cierre esta página: hasta que se guarden solo están en su pantalla.</span>
          <button className="btn sm" onClick={() => { const p = ref.current.find((x) => x.id === idFallo); if (p) actualizar(p); else setFallos((f) => { const n = { ...f }; delete n[idFallo]; return n }) }}>Reintentar</button>
        </div>
      )}
    </>
  )
}
