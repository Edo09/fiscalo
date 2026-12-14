import { useState, type ReactNode } from 'react'
import { getProduct, mapProductRow } from '@/api'
import { puedeVerVista } from '@/config/navigation'
import { useSession } from '@/stores/auth'
import { AgregarExistenciaModal } from './AgregarExistenciaModal'
import { existenciaDe, type ExistenciaConocida, type FaltanteStock } from './existencia'

/* FISCALO — Conecta «Agregar existencia» (el modal corto de AgregarExistenciaModal) con un
   formulario de factura (spec 2026-12-14-facturas-solo-productos).
   El formulario le pasa dos cosas: qué hacer con la existencia fresca de los productos que
   cambiaron (volver a calcular sus avisos) y qué hacer al terminar (quitar el aviso rojo, que
   quedó viejo). Devuelve `abrir(faltantes)`, el modal ya armado para poner en el JSX, y `puede`
   para quien dibuja un enlace a este modal. */

/**
 * ¿Esta persona puede agregar existencia? Mismo criterio que el menú: el módulo de productos
 * abre Ajuste (ajuste-nuevo es subvista de ajustes), y el modal crea un ajuste.
 */
export function usePuedeAgregarExistencia(): boolean {
  const { user } = useSession()
  return puedeVerVista(user, 'ajuste-nuevo')
}

export function useAgregarExistencia({ alRefrescar, alAgregar }: {
  /** La existencia que el catálogo dice ahora de cada producto al que se le agregó. */
  alRefrescar: (frescas: Map<number, ExistenciaConocida>) => void
  /** Ya se agregó: el formulario quita el aviso de existencia, que quedó viejo. */
  alAgregar: () => void
}): { abrir: (faltantes: FaltanteStock[]) => void; modal: ReactNode; puede: boolean } {
  const puede = usePuedeAgregarExistencia()
  const [abiertos, setAbiertos] = useState<FaltanteStock[] | null>(null)

  const abrir = (faltantes: FaltanteStock[]) => {
    if (puede && faltantes.length > 0) setAbiertos(faltantes)
  }

  // El ajuste ya está hecho. Se vuelve a leer cada producto (uno que falle no frena a los demás:
  // ese aviso se pondrá al día cuando el catálogo se recargue) y luego se avisa al formulario.
  const alTerminar = async (ids: number[]) => {
    const resultados = await Promise.allSettled(ids.map((id) => getProduct(id)))
    const frescas = new Map<number, ExistenciaConocida>()
    resultados.forEach((r, i) => {
      if (r.status === 'fulfilled') frescas.set(ids[i], existenciaDe(mapProductRow(r.value)))
    })
    if (frescas.size > 0) alRefrescar(frescas)
    alAgregar()
  }

  const modal = abiertos && (
    <AgregarExistenciaModal faltantes={abiertos} onClose={() => setAbiertos(null)} onAgregado={alTerminar} />
  )
  return { abrir, modal, puede }
}
