// Lectura de un ticket o recibo por foto al registrar un gasto (spec api-gratex docs/specs/lectura-factura-gastos.md, entrega B):
// la bandera de la función y el hook que une el aplicador del gasto (aplicadorDeLecturaGasto.ts) con React y con las consultas de
// proveedores de la app. Hermano de `useLecturaFactura.ts` y `useLecturaEnFormulario.ts` (la compra), que no cambian.
//
// El formulario le pasa, en cada render, sus valores de hoy y sus `set…`; el aplicador los lee en el momento de usarlos (la
// lectura llega mucho después de pintar), por eso la «superficie» viaja en una ref que se actualiza tras cada render.
import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { getBranding } from '@/api'
import { useApiQuery } from '@/hooks/useApiQuery'
import { crearAplicadorGasto, type LecturaAplicadaGasto, type SuperficieFormularioGasto } from './aplicadorDeLecturaGasto'
import { lecturaGastoActiva } from './lecturaGasto'
import { depsReales } from './useLecturaEnFormulario'

/**
 * ¿El API sabe leer un ticket o recibo de una foto? (bandera `lectura_factura_gasto` de GET /api/branding: la misma puerta que la de
 * compras: una capacidad del código del API que además exige llaves de la IA y que la empresa esté en el piloto). Decide si
 * «Registrar gasto» muestra el panel. false mientras branding no responde o si falló: sin la bandera no se ofrece nada.
 *
 * Misma consulta y misma caché que `useLecturaFactura`, `useEnvioDiferido` y `usePosActivo` (['branding']); no se vuelve a pedir
 * al volver a la pestaña. La pantalla que se cargó contra un API anterior se pone al día al recargar.
 */
export function useLecturaGastoActiva(): boolean {
  const { data } = useApiQuery(['branding'], getBranding, {
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
  return lecturaGastoActiva(data)
}

export function useLecturaGastoEnFormulario(superficie: SuperficieFormularioGasto) {
  const queryClient = useQueryClient()
  const [leida, setLeida] = useState<LecturaAplicadaGasto | null>(null)

  // El aplicador se crea una sola vez y lee la superficie vigente de aquí (igual que las refs de useHistoryNav).
  const vigente = useRef(superficie)
  useEffect(() => {
    vigente.current = superficie
  })
  const [aplicador] = useState(() => crearAplicadorGasto(depsReales(queryClient), setLeida, () => vigente.current))

  // Al salir de la página se libera la foto (`blob:`) y se descarta lo pendiente.
  useEffect(() => () => aplicador.liberar(), [aplicador])

  return {
    leida,
    aplicar: aplicador.aplicar,
    deshacer: aplicador.deshacer,
    descartar: aplicador.descartar,
    agregarProveedor: aplicador.agregarProveedor,
  }
}
