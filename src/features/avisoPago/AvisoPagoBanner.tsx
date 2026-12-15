// La franja que avisa a la empresa que su mensualidad está por vencer o ya venció (api-gratex GET /api/aviso-pago).
// El texto sale ya redactado del servidor y se pinta SIEMPRE como texto, nunca como HTML. No lleva montos.
// Va siempre en rojo, sea cual sea el nivel (pedido del dueño, 2026-12-15): el texto, el icono y el botón de cerrar distinguen un aviso de otro.
import { useState } from 'react'
import { Btn, Icon } from '@/components/ui'
import { getToken } from '@/stores/auth'
import '@/styles/aviso-pago.css'
import { claveDeCierre, guardarCerrado, leerCerrado, puedeCerrarse } from './reglas'
import { useAvisoPago } from './useAvisoPago'

/** sessionStorage, o null si el navegador no deja tocarlo (modo privado, un iframe sin permiso). */
function almacenDeSesion(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/** No pinta nada si no hay aviso (al día, cargando, sin acceso) o si la persona ya lo cerró. */
export function AvisoPagoBanner() {
  const aviso = useAvisoPago()
  const [cerrado, setCerrado] = useState<string | null>(() => {
    const almacen = almacenDeSesion()
    return almacen === null ? null : leerCerrado(almacen)
  })
  if (aviso === null) return null

  const clave = claveDeCierre(getToken(), aviso)
  if (cerrado === clave) return null

  const cerrar = () => {
    const almacen = almacenDeSesion()
    if (almacen !== null) guardarCerrado(almacen, clave)
    setCerrado(clave)
  }

  return (
    <div className="avp" role={aviso.nivel === 'bloqueada' ? 'alert' : 'status'}>
      <Icon name={aviso.nivel === 'por_vencer' ? 'info' : 'alert-triangle'} size={20} />
      <span className="avp-texto">{aviso.mensaje}</span>
      {puedeCerrarse(aviso.nivel) && (
        <Btn type="button" variant="ghost" size="sm" icon="x" aria-label="Cerrar el aviso" title="Cerrar" onClick={cerrar} />
      )}
    </div>
  )
}
