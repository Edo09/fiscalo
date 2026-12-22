// Textos y reglas de pantalla de Cuentas por cobrar y por pagar. Sin React: se prueba con scripts/test-cuentas.ts.
//
// Imports de valor por ruta relativa con .ts: Node carga este archivo tal cual.
import type { TerceroCuenta } from '@/api'
import type { BadgeTone } from '@/components/ui/Badge'
import {
  ESTADOS_CUENTA, ETIQUETA_METODO_ABONO, type AbonoCuenta, type Cuenta, type EstadoCuenta, type Pago, type TipoCuenta,
} from '../../api/schemas/cuentas.ts'

/** Cómo se dice cada cosa en cada lado. */
export const TEXTOS: Record<TipoCuenta, {
  titulo: string; subtitulo: string; tercero: string; monto: string; total: string; buscar: string; vacio: string
}> = {
  cobrar: {
    titulo: 'Cuentas por cobrar',
    subtitulo: 'Lo que tus clientes te deben, documento por documento.',
    tercero: 'Cliente',
    monto: 'A cobrar',
    total: 'Por cobrar',
    buscar: 'Buscar por cliente, RNC o documento…',
    vacio: 'Aquí aparecen las facturas a crédito desde la fecha de arranque. Lo que ya se debía antes entra como saldo inicial.',
  },
  pagar: {
    titulo: 'Cuentas por pagar',
    subtitulo: 'Lo que debes a tus proveedores, documento por documento.',
    tercero: 'Proveedor',
    monto: 'A pagar',
    total: 'Por pagar',
    buscar: 'Buscar por proveedor, RNC o documento…',
    vacio: 'Aquí aparecen las compras a crédito y los e-CF recibidos desde la fecha de arranque. Lo que ya debías antes entra como saldo inicial.',
  },
}

export const TONO_ESTADO_CUENTA: Record<EstadoCuenta, BadgeTone> = {
  Pendiente: 'info',
  Parcial: 'warning',
  Vencida: 'danger',
  Saldada: 'success',
  Anulada: 'neutral',
}

/** El filtro de estado: «Abiertas» (lo que todavía importa) primero. */
export const ESTADOS_FILTRO: ReadonlyArray<{ id: EstadoCuenta | 'abiertas' | 'todas'; label: string }> = [
  { id: 'abiertas', label: 'Abiertas' },
  ...ESTADOS_CUENTA.map((e) => ({ id: e, label: e })),
  { id: 'todas', label: 'Todas' },
]

/** A quién se le pide el estado de cuenta: el cliente; si la cuenta no tiene (por pagar), el RNC o el nombre guardado. */
export function terceroDe({ tercero }: Pick<Cuenta, 'tercero'>): TerceroCuenta {
  if (tercero.client_id !== null) return { client_id: tercero.client_id }
  return tercero.rnc ? { rnc: tercero.rnc } : { nombre: tercero.nombre }
}

/** Lo que se debe de estas filas (en centavos, para no arrastrar decimales). Una cuenta anulada no se debe. */
export const saldoPendiente = (filas: ReadonlyArray<Pick<Cuenta, 'saldo' | 'estado'>>): number =>
  filas.reduce((a, c) => (c.estado === 'Anulada' ? a : a + Math.round(c.saldo * 100)), 0) / 100

/** ¿Se le puede abonar? Con saldo y sin anular (el servidor manda igual). */
export const admiteAbono = (c: Cuenta): boolean => c.estado !== 'Anulada' && c.saldo > 0

/** A las que se les puede pagar, primero la que vence antes. */
export const cuentasPagables = (filas: Cuenta[]): Cuenta[] =>
  filas.filter(admiteAbono).sort((a, b) => a.fecha_vencimiento.localeCompare(b.fecha_vencimiento))

/** Solo un saldo inicial sin abonos se anula a mano: lo que viene de un documento sigue al documento. */
export const puedeAnularSaldo = (c: Cuenta): boolean => c.origen === 'saldo' && !c.con_abonos && c.estado !== 'Anulada'

/** Las notas de crédito aplicadas solas no se anulan; un abono anulado ya lo está. */
export const puedeAnularAbono = (a: AbonoCuenta): boolean => !a.automatico && !a.anulado

export function textoOrigen(c: Pick<Cuenta, 'origen' | 'tipo_documento'>): string {
  switch (c.origen) {
    case 'saldo': return 'Saldo inicial'
    case 'factura': return c.tipo_documento === 'Factura' ? 'Factura simple' : `Factura ${c.tipo_documento}`
    case 'gasto': return `Compra ${c.tipo_documento}`
    default: return `e-CF recibido ${c.tipo_documento}`
  }
}

// --- Pagos a proveedores ---------------------------------------------------

/** La forma de pago; una compra de contado o un gasto sin ella (anteriores a la pregunta) dice «Contado». */
export const textoComoPago = (p: Pick<Pago, 'metodo'>): string => (p.metodo ? ETIQUETA_METODO_ABONO[p.metodo] : 'Contado')

/** Desde la lista solo se anula un abono vigente: lo pagado al registrar se cambia en la compra o el gasto. */
export const puedeAnularPago = (p: Pick<Pago, 'tipo' | 'anulado'>): boolean => p.tipo === 'abono' && !p.anulado

/** El valor del filtro de proveedor: por RNC o, sin él, por nombre. */
export const valorProveedor = (p: Pago['proveedor']): string => (p.rnc ? `rnc:${p.rnc}` : `nombre:${p.nombre}`)

export function filtroProveedor(valor: string): { proveedor_rnc?: string; proveedor?: string } {
  if (valor.startsWith('rnc:')) return { proveedor_rnc: valor.slice(4) }
  return valor.startsWith('nombre:') ? { proveedor: valor.slice(7) } : {}
}

// --- Fechas (AAAA-MM-DD, sin horas: en UTC para que no influya el cambio de hora) ---

const utc = (f: string): number => Date.UTC(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1, Number(f.slice(8, 10)))

export function sumarDias(fecha: string, dias: number): string {
  return new Date(utc(fecha) + dias * 86400000).toISOString().slice(0, 10)
}

/** «Vence hoy», «Vence en 5 días», «Vencida hace 1 día»; nada en lo saldado o anulado. */
export function textoVencimiento(c: Pick<Cuenta, 'estado' | 'fecha_vencimiento'>, hoy: string): string {
  if (c.estado === 'Saldada' || c.estado === 'Anulada') return ''
  const dias = Math.round((utc(c.fecha_vencimiento) - utc(hoy)) / 86400000)
  if (dias === 0) return 'Vence hoy'
  if (dias === 1) return 'Vence mañana'
  if (dias > 1) return `Vence en ${dias} días`
  return `Vencida hace ${-dias} ${dias === -1 ? 'día' : 'días'}`
}
