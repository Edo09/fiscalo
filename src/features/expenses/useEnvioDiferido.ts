// ¿El API sabe guardar un gasto o compra «Por emitir» y enviarlo después? (bandera `gastos_envio_diferido` de GET
// /api/branding: una capacidad del código del API, no de la empresa). Decide si se ven el interruptor «Emitir a la DGII» y el
// botón verde «Enviar a la DGII». false mientras branding no responde o si falló: sin la bandera no se ofrece nada.
//
// Misma consulta y misma caché que usePosActivo (['branding']); no se vuelve a pedir al volver a la pestaña. La pantalla
// que se cargó contra un API anterior se pone al día al recargar.
import { getBranding } from '@/api'
import { useApiQuery } from '@/hooks/useApiQuery'
import { envioDiferidoActivo } from './envioDiferido'

export function useEnvioDiferido(): boolean {
  const { data } = useApiQuery(['branding'], getBranding, {
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
  return envioDiferidoActivo(data)
}
