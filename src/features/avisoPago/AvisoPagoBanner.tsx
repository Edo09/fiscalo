// La franja que avisa a la empresa que su mensualidad está por vencer, ya venció o, con el bloqueo encendido, que ya no puede emitir comprobantes
// (api-gratex GET /api/aviso-pago). El texto sale ya redactado del servidor y se pinta SIEMPRE como texto, nunca como HTML. No lleva montos.
// Va siempre en rojo, sea cual sea el nivel, y NO se puede cerrar (pedido del dueño, 2026-12-15): no hay botón ni se recuerda nada en el
// navegador, y solo un pago lo quita (el servidor deja de mandarlo). Lo que distingue un aviso de otro es el texto y la forma del icono.
import { Icon } from '@/components/ui'
import '@/styles/aviso-pago.css'
import { useAvisoPago } from './useAvisoPago'

/** No pinta nada si no hay aviso (al día, cargando, sin acceso). Con aviso se ve siempre: no hay forma de cerrarlo. */
export function AvisoPagoBanner() {
  const aviso = useAvisoPago()
  if (aviso === null) return null

  return (
    <div className="avp" role={aviso.nivel === 'bloqueada' ? 'alert' : 'status'}>
      <Icon name={aviso.nivel === 'por_vencer' ? 'info' : 'alert-triangle'} size={20} />
      <span className="avp-texto">{aviso.mensaje}</span>
    </div>
  )
}
