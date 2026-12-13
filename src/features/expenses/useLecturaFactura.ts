// ¿El API sabe leer una factura de una foto? (bandera `lectura_factura_foto` de GET /api/branding: una capacidad del código
// del API que además exige que haya llaves de la IA y que la empresa esté en el piloto). Decide si el formulario de una compra
// muestra el panel «Leer una factura». false mientras branding no responde o si falló: sin la bandera no se ofrece nada.
//
// Misma consulta y misma caché que useEnvioDiferido y usePosActivo (['branding']); no se vuelve a pedir al volver a la
// pestaña. La pantalla que se cargó contra un API anterior se pone al día al recargar.
import { getBranding } from '@/api'
import { useApiQuery } from '@/hooks/useApiQuery'
import { lecturaFacturaActiva } from './lecturaFactura'

export function useLecturaFactura(): boolean {
  const { data } = useApiQuery(['branding'], getBranding, {
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
  return lecturaFacturaActiva(data)
}
