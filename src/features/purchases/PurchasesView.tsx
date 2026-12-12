import type { GastoRow } from '@/api'
import type { Nav } from '@/config/navigation'
import { GastosListado } from '@/features/expenses/GastosListado'

/* FISCALO — Compras: facturas de proveedores del endpoint /api/gastos
   (categoria=facturas_proveedores): E41/E47 auto-emitidos y E31/E33/E34 recibidos.
   `creado`: la compra que acaba de guardar la página de registro (compra-nueva); el listado abre su detalle. */
export function PurchasesView({ nav, creado = null }: { nav: Nav; creado?: GastoRow | null }) {
  return (
    <GastosListado
      categoria="facturas_proveedores"
      title="Compras"
      sub="Facturas de proveedores: comprobantes de compra (E41/E47) y recibidos (E31, E33, E34)"
      ctaLabel="Registrar compra"
      icon="shopping-cart"
      nav={nav}
      vistaNueva="compra-nueva"
      creado={creado}
    />
  )
}
