import type { GastoRow } from '@/api'
import type { Nav } from '@/config/navigation'
import { GastosListado } from './GastosListado'

/* FISCALO — Gastos: SOLO la categoría gastos_menores (E43, auto-emisión).
   Las facturas de proveedores viven en Compras (PurchasesView).
   `creado`: el gasto que acaba de guardar la página de registro (gasto-nuevo); el listado abre su detalle. */
export function ExpensesView({ nav, creado = null }: { nav: Nav; creado?: GastoRow | null }) {
  return (
    <GastosListado
      categoria="gastos_menores"
      title="Gastos"
      sub="Gastos menores (e-CF 43, auto-emisión a la DGII)"
      ctaLabel="Registrar gasto"
      icon="receipt"
      nav={nav}
      vistaNueva="gasto-nuevo"
      creado={creado}
    />
  )
}
