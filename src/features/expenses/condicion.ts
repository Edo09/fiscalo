// Condición de pago de una compra a proveedor: contado (1) o crédito (2) con vencimiento (api-gratex docs/modules/cuentas.md).
// Las compras a crédito aparecen en Por pagar. Qué se puede cambiar es la regla de GastoCondicion::editable del API, que la
// vuelve a comprobar.
import type { GastoRow } from '@/api'
import type { MetodoContado } from '@/api/schemas/cuentas'
import { isAutoEmision } from '../../config/gastos.ts'
import { sumarDias } from '../cuentas/format.ts'

export type Condicion = 1 | 2

/** Las compras que llevan condición: ni las notas de crédito (E34) ni los gastos menores. */
const CON_CONDICION = ['E31', 'E33', 'E41', 'E47']
/** Las que emite la empresa: su condición viaja en el e-CF. */
const PROPIAS = ['E41', 'E47']
/** Estados en que la DGII no ha aceptado una E41/E47: todavía se puede cambiar su condición. */
const SIN_ACEPTAR = ['PENDIENTE_EMISION', 'ERROR', 'RECHAZADO', 'NO_ENCONTRADO']

export function admiteCondicion(categoria: string | null | undefined, tipo: string | null | undefined): boolean {
  return categoria === 'facturas_proveedores' && CON_CONDICION.includes((tipo ?? '').toUpperCase())
}

export function puedeCambiarCondicion(g: GastoRow): boolean {
  if (!admiteCondicion(g.categoria, g.tipo_gasto)) return false
  // PHP puede mandar el indicador como texto. Sin él, manda el tipo.
  const propia = g.es_auto_emision == null ? isAutoEmision(g.tipo_gasto) : Number(g.es_auto_emision) === 1
  if (!propia) return true
  return PROPIAS.includes((g.tipo_gasto ?? '').toUpperCase()) && SIN_ACEPTAR.includes((g.estado_dgii ?? '').toUpperCase())
}

/** Vence 30 días después de la compra (lo mismo que pone la API). Sin una fecha completa no hay sugerencia. */
export function vencimientoPorDefecto(fecha: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? sumarDias(fecha, 30) : ''
}

/** Se pregunta cómo se pagó lo que se paga al registrarlo: una compra de contado o un gasto menor (una E34 no es un pago). */
export function admiteMetodo(categoria: string | null | undefined, tipo: string | null | undefined, condicion: Condicion): boolean {
  if ((tipo ?? '').toUpperCase() === 'E34') return false
  return categoria === 'gastos_menores' || (admiteCondicion(categoria, tipo) && condicion === 1)
}

/** Lo que viaja a la API: el vencimiento solo acompaña a una compra a crédito y la forma de pago a una de contado. */
export function cuerpoCondicion(
  condicion: Condicion, vence: string, metodo?: MetodoContado,
): { tipo_pago: Condicion; fecha_limite_pago?: string; metodo_pago?: MetodoContado } {
  if (condicion === 2) return { tipo_pago: 2, fecha_limite_pago: vence }
  return metodo ? { tipo_pago: 1, metodo_pago: metodo } : { tipo_pago: 1 }
}
