// Servicio: el aviso de vencimiento de la empresa — GET /api/aviso-pago (api-gratex docs/modules/cobros.md, «Lo que ve la empresa»).
// Lo lee cualquier cuenta de una empresa (no solo soporte) para el banner de arriba, y el texto sale ya redactado del servidor.
// Va aparte del servicio de Cobros: no es de cobros, es de toda la app, y no cuelga de ninguna de sus bases de rutas.
import { ApiError } from './errores'
import { getJson } from './http'
import { RUTA_AVISO_PAGO } from './rutas-cobros'
import { avisoPagoSchema, type AvisoPago } from './schemas/cobros'

const MSG_RESPUESTA = 'Recibimos del servidor una respuesta que no entendemos. Actualiza la página e inténtalo de nuevo; si sigue pasando, avisa a soporte.'

/** El aviso de hoy de la empresa de la sesión. `mostrar: false` es que no hay nada que decirle. Si la respuesta no encaja, un ApiError. */
export async function getAvisoPago(): Promise<AvisoPago> {
  const r = avisoPagoSchema.safeParse(await getJson<unknown>(RUTA_AVISO_PAGO))
  if (r.success) return r.data
  const i = r.error.issues[0]
  console.error('[aviso-pago] respuesta inesperada', r.error.issues.slice(0, 5))
  throw new ApiError(MSG_RESPUESTA, 200, { original: `GET ${RUTA_AVISO_PAGO}: ${i?.path.join('.') ?? ''} ${i?.message ?? ''}`.trim() })
}
