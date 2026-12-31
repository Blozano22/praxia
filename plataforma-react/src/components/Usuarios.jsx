import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import ErrorCarga from './ErrorCarga.jsx'
import { useConfirmar, usePedirTexto } from './Confirmar.jsx'
import { useFocoDialogo } from '../lib/foco.js'
import { GRUPOS_ROLES, NOMBRE_ROL, resumenRoles } from '../lib/roles.js'
const DETALLE_ROL = {
  admin: 'Gestiona cuentas, roles y auditoría',
  coordinador: 'Crea syllabus y ve el avance de todos',
  docente: 'Crea y edita sus propios syllabus',
  disenador: 'Trabaja los recursos H5P de los cursos que le asignan',
  videos: 'Genera los videos de todos los cursos enviados a diseño y los manda a auditoría; no ve sus recursos H5P',
  editor_html: 'Ve la galería de plantillas HTML y sube variantes; no aprueba ni revisa',
  editor_imagenes: 'Solo ve, valida y edita las imágenes de las plantillas HTML',
  generador_rubricas: 'Solo genera la rúbrica de evaluación de una asignatura',
  auditor_guiones: 'Solo audita guiones con el Instrumento de validación',
  auditor_unidades: 'Primera revisión de los recursos H5P y de los videos, en los cursos que le asignan: aprueba o pide correcciones, sin editar',
  auditor_general: 'Segunda revisión: ve todos los cursos y videos que ya pasaron la primera y los aprueba o pide correcciones, sin editar',
  presentador_tema: 'Solo arma la presentación de tema para Moodle desde el documento «Temas»',
  reporte_cursos: 'Ve todos los cursos con sus cifras y carpetas y los descarga en Excel; no edita nada'
}

const claveValida = (c) => c.length >= 10 && /[a-z]/.test(c) && /[A-Z]/.test(c) && /\d/.test(c) // la misma regla del servidor
const alternar = (lista, r) => (lista.includes(r) ? lista.filter((x) => x !== r) : [...lista, r])
const iniciales = (n) => (n || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase()
// El color de cada avatar sigue al rol principal de la persona.
const rolPrincipal = (roles) => resumenRoles(roles).principal

const Svg = ({ children, size = 20, sw = 1.8 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
)
const ICONO = {
  admin: <><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" /><path d="M9 12l2 2 4-4" /></>,
  coordinador: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20v-1a4.5 4.5 0 014.5-4.5h3A4.5 4.5 0 0115 19v1M16 5.5a3 3 0 010 5.5M21 20v-1a4 4 0 00-3-3.8" /></>,
  docente: <><path d="M2 9l10-5 10 5-10 5L2 9z" /><path d="M6 11.5V16c0 1.2 2.7 3 6 3s6-1.8 6-3v-4.5M22 9v5" /></>,
  videos: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M10 9.500l5 2.500-5 2.500z" /></>,
  editor_html: <><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" /></>,
  generador_rubricas: <><path d="M6 3h9l4 4v14H6zM14 3v5h5" /><path d="M9 13l2 2 4-4M9 18h6" /></>,
  auditor_guiones: <><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" /><path d="M14 3v5h5M9 14l2 2 4-4" /></>,
  auditor_unidades: <><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.800-7-5.500-7-10V6z" /><path d="M9 12l2 2 4-4" /></>,
  auditor_general: <><circle cx="12" cy="9" r="6" /><path d="M9.500 9l1.800 1.800 3.200-3.300" /><path d="M8.500 14l-1.500 7 5-2.500 5 2.500-1.500-7" /></>,
  presentador_tema: <><path d="M3 4h18v12H3V4zM8 20h8M12 16v4" /><path d="M8 9l3 2-3 2" /></>,
  reporte_cursos: <><path d="M6 3h9l4 4v14H6V3z" /><path d="M9 11h7M9 15h7M12 11v8" /></>,
  editor_imagenes: <><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="8.5" cy="10" r="1.5" /><path d="M3 17l5-5 4 4 3-3 6 6" /></>,
  disenador: <><path d="M12 3a9 9 0 100 18c1.2 0 2-.8 2-1.8 0-.5-.2-.9-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8H17a4 4 0 004-4c0-4.4-4-8-9-8z" /><circle cx="7.5" cy="11" r="1" /><circle cx="10" cy="7" r="1" /><circle cx="15" cy="7.5" r="1" /></>
}
const IconoRol = ({ r, size = 20 }) => <Svg size={size}>{ICONO[r]}</Svg>

// Selector de roles por grupos: en el formulario de nuevo usuario y, en `corto` (sin la descripción), al editar los de una persona.
function SelectorRoles({ valor, onCambio, corto = false }) {
  const id = corto ? 'us-gc-' : 'us-g-'
  return (
    <fieldset className={'us-roles' + (corto ? ' corto' : '')}>
      <legend>Roles <small>Puede asignar más de uno; los permisos se suman.</small></legend>
      <div className="us-grupos">
        {GRUPOS_ROLES.map((g) => {
          const n = g.roles.filter((r) => valor.includes(r)).length
          return (
            <div key={g.id} className="us-grupo" role="group" aria-labelledby={id + g.id}>
              <div className="us-grupo-cab"><b id={id + g.id}>{g.nombre}</b><small>{g.detalle}</small>{n > 0 && <span>{n} {n === 1 ? 'elegido' : 'elegidos'}</span>}</div>
              {g.roles.map((r) => (
                <label key={r} className="rol" title={corto ? DETALLE_ROL[r] : undefined}>
                  <input type="checkbox" checked={valor.includes(r)} onChange={() => onCambio(alternar(valor, r))} />
                  <span className={'rol-ic r-' + r}><IconoRol r={r} size={22} /></span>
                  <span className="rol-tx"><b>{NOMBRE_ROL[r]}</b>{!corto && <small>{DETALLE_ROL[r]}</small>}</span>
                  <span className="rol-ck"><Svg size={14} sw={3.2}><path d="M5 12.5l4.5 4.5L19 7" /></Svg></span>
                </label>
              ))}
            </div>
          )
        })}
      </div>
    </fieldset>
  )
}

// Ventana para cambiar los roles de una persona ya creada. onGuardar(roles) devuelve true si se guardaron.
function EditarRoles({ u, onGuardar, onCerrar }) {
  const [roles, setRoles] = useState(u.roles)
  const [ocupado, setOcupado] = useState(false)
  const caja = useRef(null)
  useFocoDialogo(caja)
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape' && !ocupado) onCerrar() }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [onCerrar, ocupado])
  const sinCambios = roles.length === u.roles.length && roles.every((r) => u.roles.includes(r))
  const guardar = async (e) => {
    e.preventDefault()
    setOcupado(true)
    if (await onGuardar(roles)) onCerrar(); else setOcupado(false)
  }
  return (
    <div className="us-modal-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) onCerrar() }}>
      <form ref={caja} className="us-card us-modal us-mod-roles" role="dialog" aria-modal="true" aria-labelledby="us-er-t" onSubmit={guardar}>
        <div className="us-mod-cab">
          <span className={'us-av r-' + rolPrincipal(u.roles)} aria-hidden="true">{iniciales(u.nombre)}</span>
          <div className="us-mod-tx">
            <h2 id="us-er-t">Roles de {u.nombre}</h2>
            <p>{u.correo}</p>
          </div>
          <button type="button" className="us-mod-x" aria-label="Cerrar" disabled={ocupado} onClick={onCerrar}><Svg size={18}><path d="M6 6l12 12M18 6L6 18" /></Svg></button>
        </div>
        <div className="us-mod-cuerpo"><SelectorRoles corto valor={roles} onCambio={setRoles} /></div>
        <div className="us-acciones us-mod-pie">
          {!roles.length && <span className="help">Elija al menos un rol.</span>}
          <button className="btn sec" type="button" disabled={ocupado} onClick={onCerrar}>Cancelar</button>
          <button className="btn" type="submit" disabled={ocupado || sinCambios || !roles.length}>{ocupado ? 'Guardando…' : 'Guardar roles'}</button>
        </div>
      </form>
    </div>
  )
}

// Ventana para editar nombre y correo de una persona.
function EditarDatos({ u, onGuardado, onCerrar }) {
  const [f, setF] = useState({ nombre: u.nombre, correo: u.correo })
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const nom = useRef(null)
  const caja = useRef(null)
  useFocoDialogo(caja)
  useEffect(() => {
    nom.current && nom.current.focus()
    const tecla = (e) => { if (e.key === 'Escape') onCerrar() }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [onCerrar])
  const sinCambios = f.nombre.trim() === u.nombre && f.correo.trim().toLowerCase() === u.correo.toLowerCase()
  const guardar = async (e) => {
    e.preventDefault()
    setError(''); setOcupado(true)
    try { await api('PATCH', '/usuarios/' + u.id + '/datos', { nombre: f.nombre.trim(), correo: f.correo.trim() }); onGuardado() } catch (err) { setError(err.message); setOcupado(false) }
  }
  return (
    <div className="us-modal-fondo" onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar() }}>
      <form ref={caja} className="us-card us-modal" role="dialog" aria-modal="true" aria-labelledby="us-ed-t" onSubmit={guardar} noValidate>
        <div className="us-mod-cab">
          <span className="us-ico sm"><Svg size={22}><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></Svg></span>
          <div className="us-mod-tx">
            <h2 id="us-ed-t">Editar datos</h2>
            <p>Cambie el nombre y el correo con el que {u.nombre.split(' ')[0]} inicia sesión.</p>
          </div>
          <button type="button" className="us-mod-x" aria-label="Cerrar" onClick={onCerrar}><Svg size={18}><path d="M6 6l12 12M18 6L6 18" /></Svg></button>
        </div>
        <div className="us-campos us-una">
          <Campo id="ed-nombre" etiqueta="Nombre" icono={<><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 016-6h4a6 6 0 016 6v1" /></>}>
            <input id="ed-nombre" ref={nom} type="text" autoComplete="off" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
          </Campo>
          <Campo id="ed-correo" etiqueta="Correo" icono={<><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M3.5 7l8.5 6 8.5-6" /></>}>
            <input id="ed-correo" type="text" inputMode="email" autoComplete="off" value={f.correo} onChange={(e) => setF({ ...f, correo: e.target.value })} />
          </Campo>
        </div>
        {error && <div className="msg bad" role="alert" style={{ marginTop: 14 }}>{error}</div>}
        <div className="us-acciones us-mod-pie">
          <button className="btn sec" type="button" onClick={onCerrar}>Cancelar</button>
          <button className="btn" type="submit" disabled={ocupado || sinCambios || f.nombre.trim().length < 2 || !f.correo.trim()}>{ocupado ? 'Guardando…' : 'Guardar cambios'}</button>
        </div>
      </form>
    </div>
  )
}

const MOTIVO_PROPIA = 'No puede hacerlo en su propia cuenta'

// Botón solo con icono: el nombre va como etiqueta de accesibilidad y como aviso al pasar el cursor.
// Si la acción no está permitida sigue visible, pero en gris y sin efecto.
function BotonIcono({ texto, etiqueta, tipo = '', desactivado = false, motivo = '', onClick, children }) {
  return (
    <button type="button" className={'us-bi ' + (desactivado ? 'off' : tipo)} aria-label={etiqueta || texto} title={desactivado ? motivo : texto}
      aria-disabled={desactivado || undefined} onClick={desactivado ? undefined : onClick}>{children}</button>
  )
}

const Campo = ({ id, etiqueta, icono, children, nota }) => (
  <div>
    <label className="us-lab" htmlFor={id}>{etiqueta}</label>
    <div className="us-fld"><Svg size={19}>{icono}</Svg>{children}</div>
    {nota && <div className="us-nota">{nota}</div>}
  </div>
)

export default function Usuarios({ yo, aviso, onYo }) {
  const [lista, setLista] = useState(null) // null = aún sin datos (un fallo no es «0 personas»)
  const [falloLista, setFalloLista] = useState(false)
  const [creando, setCreando] = useState(false)
  const enCurso = useRef(new Set()) // acciones enviadas y sin respuesta: un doble clic no las repite
  const [confirmar, dialogo] = useConfirmar()
  const [pedirTexto, dialogoTexto] = usePedirTexto()
  const [form, setForm] = useState({ nombre: '', correo: '', clave: '', roles: ['docente'] })
  const [verClave, setVerClave] = useState(false)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [filtro, setFiltro] = useState('todos')
  const [rolesDe, setRolesDe] = useState(null) // id de la persona cuyos roles se editan
  const [editando, setEditando] = useState(null) // id de la persona cuyo nombre/correo se edita
  const cerrarRoles = useCallback(() => setRolesDe(null), [])

  const cargar = useCallback(() => api('GET', '/usuarios').then((d) => { setLista(d); setFalloLista(false) }).catch(() => setFalloLista(true)), [])
  useEffect(() => { cargar() }, [cargar])

  const una = async (clave, fn) => {
    if (enCurso.current.has(clave)) return
    enCurso.current.add(clave)
    try { return await fn() } finally { enCurso.current.delete(clave) }
  }
  const crear = (e) => {
    e.preventDefault()
    una('crear', async () => {
      setError(''); setCreando(true)
      try {
        await api('POST', '/usuarios', form)
        setForm({ nombre: '', correo: '', clave: '', roles: ['docente'] })
        setVerClave(false)
        aviso('Usuario creado')
        await cargar()
      } catch (err) { setError(err.message) }
      setCreando(false)
    })
  }
  const cambiar = async (ruta, cuerpo, ok) => {
    try { await api('PATCH', ruta, cuerpo); aviso(ok); await cargar(); return true } catch (err) { aviso(err.message); return false }
  }
  const eliminar = (u) => una('eliminar' + u.id, async () => {
    if (!(await confirmar({ titulo: '¿Eliminar a ' + u.nombre + '?', texto: '(' + u.correo + ')\nPerderá el acceso para siempre y saldrá de los cursos que tenga asignados. Esta acción NO se puede deshacer.\nLo que hizo no se pierde: sus cursos, sus mensajes y sus movimientos se conservan con su nombre.\nSi solo quiere quitarle el acceso un tiempo, use «Desactivar».', tono: 'peligro', textoConfirmar: 'Eliminar' }))) return
    try { await api('DELETE', '/usuarios/' + u.id); aviso('Usuario eliminado'); await cargar() } catch (err) { aviso(err.message) }
  })
  const activar = (u) => una('activo' + u.id, async () => {
    if (u.activo && !(await confirmar({ titulo: '¿Desactivar a ' + u.nombre + '?', texto: 'No podrá entrar a Praxia hasta que alguien vuelva a activar la cuenta. No se borra nada de lo que ha hecho.', tono: 'peligro', textoConfirmar: 'Desactivar' }))) return
    await cambiar('/usuarios/' + u.id + '/activo', { activo: !u.activo }, u.activo ? 'Usuario desactivado' : 'Usuario activado')
  })
  const nuevaClave = async (u) => {
    const clave = await pedirTexto({ titulo: 'Cambiar la clave', texto: 'Nueva clave para ' + u.nombre + ' (' + u.correo + '): 10 o más caracteres, con mayúscula, minúscula y número.', etiqueta: 'Clave nueva', tipo: 'password', validar: (v) => (claveValida(v) ? '' : 'La clave debe tener 10 o más caracteres, con mayúscula, minúscula y número.'), textoConfirmar: 'Cambiar clave' })
    if (clave) await cambiar('/usuarios/' + u.id + '/clave', { clave }, 'Clave actualizada')
  }
  const cambiarRoles = (u, nuevos) => una('roles' + u.id, async () => {
    const quita = u.roles.filter((r) => !nuevos.includes(r))
    const propio = yo && u.id === yo.id
    if (quita.length) {
      const adminPropio = propio && quita.includes('admin')
      if (!(await confirmar({
        titulo: adminPropio ? '¿Quitarse el rol «Administrador»?' : '¿Quitar el rol «' + quita.map((r) => NOMBRE_ROL[r]).join(', ') + '» a ' + u.nombre + '?',
        texto: adminPropio ? 'Es su propia cuenta: dejará de ver «Usuarios» y no podrá devolverse el rol. Solo otra persona administradora podrá hacerlo.' : u.nombre + ' dejará de poder hacer lo que da ese rol:',
        items: quita.map((r) => NOMBRE_ROL[r] + ': ' + DETALLE_ROL[r]),
        tono: 'peligro', textoConfirmar: adminPropio ? 'Sí, quitarme el rol' : 'Quitar rol'
      }))) return false
    }
    if (!(await cambiar('/usuarios/' + u.id + '/roles', { roles: nuevos }, 'Roles actualizados'))) return false
    // Si cambió los suyos, se vuelven a leer sus permisos (el menú y las pantallas se ajustan a lo nuevo).
    if (propio && onYo) onYo()
    return true
  })

  const visibles = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (lista || []).filter((u) => (filtro === 'todos' || u.roles.includes(filtro)) && (!t || u.nombre.toLowerCase().includes(t) || u.correo.toLowerCase().includes(t)))
  }, [lista, q, filtro])
  const usuarioRoles = rolesDe && (lista || []).find((u) => u.id === rolesDe)

  return (
    <div className="wrapx fade us">
      <div className="us-cab">
        <span className="us-ico"><Svg size={28}>{ICONO.coordinador}</Svg></span>
        <div>
          <h1>Usuarios</h1>
          <p className="lead">Cada usuario trabaja solo con los syllabus que él mismo crea. El administrador gestiona las cuentas y los roles, pero no ve el contenido de los demás.</p>
        </div>
      </div>

      <form className="us-card us-form" onSubmit={crear}>
        <div className="us-card-cab">
          <span className="us-ico sm"><Svg size={22}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20v-1a5 5 0 015-5h3a5 5 0 015 5v1M19 8v6M16 11h6" /></Svg></span>
          <h2>Nuevo usuario</h2>
        </div>
        <div className="us-campos">
          <Campo id="u-nombre" etiqueta="Nombre" icono={<><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 016-6h4a6 6 0 016 6v1" /></>}>
            <input id="u-nombre" type="text" placeholder="Escriba el nombre" autoComplete="off" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
          </Campo>
          <Campo id="u-correo" etiqueta="Correo" icono={<><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M3.5 7l8.5 6 8.5-6" /></>}>
            <input id="u-correo" type="text" inputMode="email" placeholder="ejemplo@demo.co" autoComplete="off" value={form.correo} onChange={(e) => setForm({ ...form, correo: e.target.value })} />
          </Campo>
          <Campo id="u-clave" etiqueta="Clave inicial" nota="10 o más caracteres, con mayúscula, minúscula y número."
            icono={<><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8 11V8a4 4 0 018 0v3" /></>}>
            <input id="u-clave" className="con-ojo" type={verClave ? 'text' : 'password'} placeholder="Defina una clave inicial" autoComplete="new-password" value={form.clave} onChange={(e) => setForm({ ...form, clave: e.target.value })} />
            <button type="button" className="us-ojo" aria-label={verClave ? 'Ocultar la clave' : 'Mostrar la clave'} aria-pressed={verClave} onClick={() => setVerClave((v) => !v)}>
              <Svg size={20}>{verClave ? <><path d="M3 3l18 18M10.6 5.1A9.6 9.6 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-3.2 4M6.4 6.4A17 17 0 002 12s3.5 7 10 7a9.7 9.7 0 004.1-.9" /><path d="M9.9 9.9a3 3 0 004.2 4.2" /></> : <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>}</Svg>
            </button>
          </Campo>
        </div>

        <SelectorRoles valor={form.roles} onCambio={(roles) => setForm({ ...form, roles })} />

        {error && <div className="msg bad" role="alert" style={{ marginTop: 16 }}>{error}</div>}
        <div className="us-acciones">
          <button className="btn ico" type="submit" disabled={creando || !form.nombre || !form.correo || !form.clave || !form.roles.length}>
            <Svg size={18}><path d="M12 5v14M5 12h14" /></Svg>{creando ? 'Creando…' : 'Crear usuario'}
          </button>
          {!form.roles.length && <span className="help">Elija al menos un rol.</span>}
        </div>
      </form>

      <section className="us-card" aria-labelledby="us-lista-t">
        <div className="us-lista-cab us-card-cab">
          <span className="us-ico sm"><Svg size={22}>{ICONO.coordinador}</Svg></span>
          <h2 id="us-lista-t">Personas con acceso</h2>
          {lista && <span className="us-cuenta" aria-label={lista.length + ' personas'}>{lista.length}</span>}
          <div className="us-tools">
            <div className="us-buscar">
              <Svg size={18}><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></Svg>
              <input type="search" placeholder="Buscar por nombre o correo…" aria-label="Buscar personas" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <select className="us-filtro" aria-label="Filtrar por rol" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
              <option value="todos">Todos los roles</option>
              {GRUPOS_ROLES.map((g) => <optgroup key={g.id} label={g.nombre}>{g.roles.map((r) => <option key={r} value={r}>{NOMBRE_ROL[r]}</option>)}</optgroup>)}
            </select>
          </div>
        </div>

        {falloLista && <ErrorCarga texto="No se pudo cargar la lista de personas." onReintentar={cargar} />}
        <div className="us-tabla-caja">
          <table className="tabla us-tabla">
            <thead><tr><th>Nombre</th><th>Correo</th><th>Roles</th><th>Estado</th><th>Acciones</th></tr></thead>
            <tbody>
              {visibles.map((u) => {
                const yoMismo = yo.id ? u.id === yo.id : u.correo === yo.correo
                return (
                  <tr key={u.id} className={u.activo ? '' : 'inactivo'}>
                    <td>
                      <div className="us-nom">
                        <span className={'us-av r-' + rolPrincipal(u.roles)} aria-hidden="true">{iniciales(u.nombre)}</span>
                        <span><b>{u.nombre}</b>{yoMismo && <span className="us-tu">Usted</span>}</span>
                      </div>
                    </td>
                    <td>{u.correo}</td>
                    <td>
                      <div className="us-roles-celda" aria-label={'Roles de ' + u.nombre}>
                        {(() => { const { principal, otros, todos } = resumenRoles(u.roles); return (
                          <>
                            <span className={'us-chip r-' + principal} title={otros ? todos : undefined}><IconoRol r={principal} size={15} />{NOMBRE_ROL[principal]}</span>
                            {otros > 0 && <span className="us-chip us-mas" title={todos} aria-label={'y ' + otros + ' rol' + (otros > 1 ? 'es' : '') + ' más: ' + todos}>+{otros}</span>}
                          </>) })()}
                      </div>
                    </td>
                    <td><span className={'us-chip estado ' + (u.activo ? 'on' : 'off')}>{u.activo ? 'Activo' : 'Desactivado'}</span></td>
                    <td>
                      <div className="us-acc">
                        <BotonIcono texto="Editar nombre y correo" etiqueta={'Editar el nombre y el correo de ' + u.nombre} onClick={() => setEditando(u.id)}>
                          <Svg size={17} sw={1.9}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20v-1a5 5 0 015-5h2M14 21l1-4 5.5-5.5a1.4 1.4 0 012 2L17 19l-3 2z" /></Svg>
                        </BotonIcono>
                        <BotonIcono texto="Editar roles" etiqueta={'Editar los roles de ' + u.nombre} onClick={() => setRolesDe(u.id)}>
                          <Svg size={17} sw={1.9}><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" /></Svg>
                        </BotonIcono>
                        <BotonIcono texto="Cambiar clave" etiqueta={'Cambiar la clave de ' + u.nombre} onClick={() => nuevaClave(u)}>
                          <Svg size={17} sw={1.9}><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M16 7l3 3" /></Svg>
                        </BotonIcono>
                        <BotonIcono texto={u.activo ? 'Desactivar' : 'Activar'} etiqueta={(u.activo ? 'Desactivar a ' : 'Activar a ') + u.nombre} tipo={u.activo ? 'peligro' : ''}
                          desactivado={yoMismo} motivo={MOTIVO_PROPIA}
                          onClick={() => activar(u)}>
                          <Svg size={17} sw={1.9}>{u.activo ? <path d="M12 3v8M6.5 6.5a8 8 0 1011 0" /> : <path d="M5 12.5l4.5 4.5L19 7" />}</Svg>
                        </BotonIcono>
                        <BotonIcono texto="Eliminar usuario" etiqueta={'Eliminar a ' + u.nombre} tipo="peligro" desactivado={yoMismo} motivo={MOTIVO_PROPIA} onClick={() => eliminar(u)}>
                          <Svg size={17} sw={1.9}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" /></Svg>
                        </BotonIcono>
                      </div>
                    </td>
                  </tr>
                )
              })}
              {!visibles.length && !(falloLista && !lista) && <tr><td className="us-vacio" colSpan={5}>{!lista ? 'Cargando…' : lista.length ? 'Ninguna persona coincide con la búsqueda.' : 'Aún no hay personas con acceso.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {editando && lista && lista.find((u) => u.id === editando) && (
        <EditarDatos key={editando} u={lista.find((u) => u.id === editando)} onCerrar={() => setEditando(null)}
          onGuardado={() => { const propio = editando === yo.id; setEditando(null); aviso('Datos actualizados'); cargar(); if (propio && onYo) onYo() }} />
      )}
      {usuarioRoles && <EditarRoles key={rolesDe} u={usuarioRoles} onGuardar={(n) => cambiarRoles(usuarioRoles, n)} onCerrar={cerrarRoles} />}
      {dialogo}
      {dialogoTexto}
    </div>
  )
}
