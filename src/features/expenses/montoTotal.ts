// «Solo el total» de un E31 recibido: la compra a un proveedor ya trae su factura, así que la persona registra el total
// (y el ITBIS, que el 606 declara aparte) en vez de rehacer el detalle línea por línea. El API sigue pidiendo líneas,
// así que el total viaja como UNA línea que recalcula exactamente el mismo total.
//
// Lógica pura, sin React ni red: `scripts/test-gasto-solo-total.ts` la prueba en node. Por eso los imports de valor van
// por ruta relativa con `.ts` y los tipos con `import type` (como `config/navigation.ts`).
import type { GastoItemInput } from '@/api/schemas/gasto'
import { decimalesDe } from '../../lib/format.ts'
import { r2 } from '../invoices/montosLinea.ts'

export type ModoMonto = 'solo-total' | 'lineas'

export interface MontoSoloTotal {
  total: number
  itbis: number
  /** 1 = Bien, 2 = Servicio. En el 606 decide si la base va al campo 9 (bienes) o al 8 (servicios). */
  bienServicio: 1 | 2
}

/** Solo un E31 sin pedir el detalle se captura con el total: el resto de tipos lleva siempre sus líneas. */
export function modoDeMonto(tipo: string, detallar: boolean): ModoMonto {
  return tipo === 'E31' && !detallar ? 'solo-total' : 'lineas'
}

/** NaN o infinito cuenta como vacío (0): lo que llega de un campo numérico sin escribir. */
const numero = (n: number): number => (Number.isFinite(n) ? n : 0)

/**
 * Errores de la captura, por campo; `{}` es válido. Más de 2 decimales se rechaza en vez de redondearlo en silencio: el
 * monto que la persona escribió es el de su factura, y el total que se guarda no puede ser otro.
 */
export function validarSoloTotal(m: Pick<MontoSoloTotal, 'total' | 'itbis'>): { total?: string; itbis?: string } {
  const errores: { total?: string; itbis?: string } = {}
  const total = numero(m.total)
  const itbis = numero(m.itbis)

  if (total <= 0) errores.total = 'El total debe ser mayor que 0.'
  else if (decimalesDe(total) > 2) errores.total = 'El total admite hasta 2 decimales.'

  if (itbis < 0) errores.itbis = 'El ITBIS no puede ser negativo.'
  else if (decimalesDe(itbis) > 2) errores.itbis = 'El ITBIS admite hasta 2 decimales.'
  // Contra el total solo si el total es válido: con el total vacío un segundo mensaje no ayuda.
  else if (!errores.total && itbis >= total) errores.itbis = 'El ITBIS debe ser menor que el total.'

  return errores
}

/** Importe sin ITBIS (lo que el API guarda como subtotal de la línea). */
export function baseSoloTotal(m: Pick<MontoSoloTotal, 'total' | 'itbis'>): number {
  return r2(numero(m.total) - numero(m.itbis))
}

/** La única línea que viaja: `Factura <NCF>`, cantidad 1, unidad «43» (Unidad), sin producto, así que no toca inventario. */
export function lineaDeSoloTotal(ncf: string, m: MontoSoloTotal): GastoItemInput {
  return {
    description: `Factura ${ncf.trim().toUpperCase()}`,
    quantity: 1,
    unidad_medida: '43',
    amount: baseSoloTotal(m),
    itbis_amount: numero(m.itbis),
    indicador_bien_servicio: m.bienServicio,
  }
}
