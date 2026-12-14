// «Agregar existencia» desde una factura (spec 2026-12-14-facturas-solo-productos).
//
// Cuando el API rechaza una venta por falta de existencia (o la pantalla ya lo ve),
// la tarjeta roja ofrece agregar lo que falta sin salir de la factura. El modal es lo
// más corto posible, para que en una ferretería nadie prefiera escribir la línea a
// mano por no perder tiempo: una cantidad ya puesta y un botón. Aquí está lo puro de
// ese modal (sin React, para probarlo con `node scripts/test-agregar-existencia.ts`):
// las filas que muestra y el ajuste de inventario que manda al confirmar.
import type { CrearAjusteInput, CrearAjusteLinea } from '../../api/types.ts'
import { decimalesDe } from '../../lib/format.ts'
import { redondear } from '../invoices/montosLinea.ts'
import type { FaltanteStock } from './existencia.ts'

/** Una fila del modal: un producto al que le falta existencia. */
export interface FilaAgregar {
  productId: number
  nombre: string
  sku: string | null
  /** Código de la unidad como está en el producto (decide si la cantidad admite fracciones). */
  unidadMedida: string | null
  /** Lo que la venta pide en total de este producto. */
  pides: number
  /** Lo que hay, sin bajar de 0. */
  hay: number
  /** Lo que se propone agregar: lo que falta de verdad, el `faltante` del API. */
  cantidad: number
}

/** Una cantidad útil para un ajuste: finita y mayor que 0 a 3 decimales (la precisión del API). */
const cantidadUtil = (x: number): number | null => {
  const c = redondear(x, 3)
  return Number.isFinite(c) && c > 0 ? c : null
}

/**
 * Las filas del modal, una por producto. La cantidad propuesta es `faltante`, no
 * `solicitado − disponible`: con existencia negativa (hay −8 y la venta pide 3) falta
 * 11, y agregar solo 3 no alcanzaría para vender. Un faltante que no suma nada no
 * genera fila: un ajuste de 0 no vale.
 */
export function filasAgregar(faltantes: FaltanteStock[]): FilaAgregar[] {
  const filas: FilaAgregar[] = []
  for (const f of faltantes) {
    const cantidad = cantidadUtil(f.faltante)
    if (cantidad === null) continue
    filas.push({
      productId: f.productId, nombre: f.nombre, sku: f.sku, unidadMedida: f.unidadMedida,
      pides: f.solicitado, hay: f.disponible, cantidad,
    })
  }
  return filas
}

/** La nota que queda en el ajuste, para que en «Ajustes» se vea de dónde salió. */
export const NOTA_AGREGAR = 'Existencia agregada desde una factura'

/**
 * El ajuste que se manda al confirmar el modal: una entrada de mercancía (`ENTRADA`),
 * una línea de incremento por producto y sin costo (el API usa el del producto). Las
 * cantidades van a 3 decimales; lo que no suma nada se descarta y, si no queda nada,
 * no hay ajuste (`null`).
 */
export function ajusteAgregar(filas: { productId: number; cantidad: number }[]): CrearAjusteInput | null {
  const lineas: CrearAjusteLinea[] = []
  for (const f of filas) {
    const cantidad = cantidadUtil(f.cantidad)
    if (cantidad === null) continue
    lineas.push({ product_id: f.productId, tipo: 'INCREMENTO', cantidad })
  }
  return lineas.length === 0 ? null : { motivo: 'ENTRADA', nota: NOTA_AGREGAR, lineas }
}

/**
 * ¿Agregar `cantidad` deja entera una existencia que traía fracción? Es la excepción
 * que el API (inventoryModel::dejaExistenciaEntera) y el formulario de Ajuste hacen con
 * las unidades que no admiten fracciones: un producto por «Unidad» puede tener 8,5 (una
 * línea vendida en metros movió 1,5) y sumarle 1,5 es la corrección, no una fracción
 * nueva, así que esa cantidad no se juzga con la unidad. `hay` es la existencia que
 * se mostró (sin bajar de 0).
 */
export function dejaExistenciaEntera(hay: number, cantidad: number): boolean {
  return decimalesDe(hay) > 0 && decimalesDe(redondear(hay + cantidad, 3)) === 0
}
