// El aviso de pago de la empresa de la sesión (api-gratex GET /api/aviso-pago), para el banner de arriba.
//
// TanStack directo y no useApiQuery: aquí hacen falta el intervalo y el "sin reintentos", y el banner no muestra errores.
// Devuelve null mientras carga, si la consulta falla y no hay dato (una cuenta de la edición Express no recibe el banner: 403)
// y cuando el servidor dice `mostrar: false`. Si una consulta de fondo falla DESPUÉS de haber traído un aviso, se queda el
// último que llegó (TanStack conserva el dato): un fallo de red no tiene por qué quitar un aviso de pago de pantalla.
import { useQuery } from '@tanstack/react-query'
import { getAvisoPago } from '@/api/avisoPago'
import type { AvisoPago } from '@/api/schemas/cobros'
import { CLAVE_AVISO_PAGO } from './clave'

export function useAvisoPago(): AvisoPago | null {
  const { data } = useQuery({
    queryKey: CLAVE_AVISO_PAGO,
    queryFn: getAvisoPago,
    // La fecha de vencimiento no cambia en el día, pero un pago sí lo quita: se vuelve a preguntar cada 5 minutos (con la pestaña a
    // la vista) y al volver a ella si ya pasó un minuto; y quien marca un pago o cambia los ajustes en Cobros de tenants lo pide de nuevo al
    // terminar (cobros/invalidar.ts). Sin reintentos: quien no puede ver el aviso no debe insistir.
    staleTime: 60_000,
    refetchInterval: 300_000,
    refetchOnWindowFocus: true,
    retry: false,
  })
  if (data === undefined || !data.mostrar) return null
  return data
}
