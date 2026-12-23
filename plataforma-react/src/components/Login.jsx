import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './login.css'
import { api } from '../lib/api.js'
import { useFocoDialogo } from '../lib/foco.js'
import { Praxia, XMark } from './Marca.jsx'

// Ventana sobre la pantalla: lo de atrás queda montado pero inerte (ni foco ni clics), así no se pierde lo que estaba haciendo.
function Encima({ children }) {
  const caja = useRef(null)
  useFocoDialogo(caja)
  useEffect(() => {
    const otros = [...document.body.children].filter((e) => e !== caja.current && !e.inert)
    otros.forEach((e) => { e.inert = true })
    return () => otros.forEach((e) => { e.inert = false })
  }, [])
  // Las teclas no llegan a los atajos de la pantalla de atrás.
  return createPortal(<div className="lg-encima" ref={caja} role="dialog" aria-modal="true" aria-label="Volver a entrar" onKeyDown={(e) => e.stopPropagation()}>{children}</div>, document.body)
}

export default function Login({ onEntro, encima = false, correoInicial = '' }) {
  const [correo, setCorreo] = useState(correoInicial)
  const [clave, setClave] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)

  const enviar = async (e) => {
    e.preventDefault()
    setError('')
    setEnviando(true)
    try {
      await api('POST', '/auth/login', { correo: correo.trim(), clave })
      await onEntro()
    } catch (err) {
      // La clave solo se borra cuando de verdad está mal: con un fallo de red o del servidor se puede reintentar tal cual.
      setError(err.estado === 401 ? 'Correo o clave incorrectos.' : err.estado === 429 ? 'Demasiados intentos. Espere unos minutos.' : err.estado === 400 ? 'Escriba un correo válido y su clave.' : err.message)
      if (err.estado === 401) setClave('')
    } finally { setEnviando(false) }
  }

  const formulario = (
    <form className="card login-card" onSubmit={enviar} autoComplete="on">
      <div className="px-insignia"><XMark claro size={26} title="Praxia" /></div>
      <h1>{encima ? 'Vuelva a entrar' : 'Bienvenido'}</h1>
      <p className="lead">{encima ? 'Su sesión venció. Vuelva a entrar: lo que estaba haciendo sigue aquí.' : 'Del syllabus al recurso de aprendizaje. Inicie sesión para continuar: verá únicamente los syllabus que usted creó.'}</p>
      <label className="l" htmlFor="lg-correo">Correo institucional</label>
      <input id="lg-correo" type="text" inputMode="email" autoComplete="username" value={correo} onChange={(e) => setCorreo(e.target.value)} autoFocus={!correoInicial} />
      <label className="l" htmlFor="lg-clave">Clave</label>
      <input id="lg-clave" type="password" autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} autoFocus={!!correoInicial} />
      {error && <div className="msg bad" role="alert" style={{ marginTop: 14 }}>{error}</div>}
      <button className="btn" type="submit" disabled={enviando || !correo || !clave} style={{ width: '100%', marginTop: 18 }}>{enviando ? 'Entrando…' : 'Entrar'}</button>
    </form>
  )
  if (encima) return <Encima>{formulario}</Encima>

  return (
    <div className="px-login fade">
      <aside className="px-lado">
        <Praxia claro lema />
        <XMark className="px-lado-x" size={520} claro />
      </aside>
      <main className="px-form">{formulario}</main>
    </div>
  )
}
