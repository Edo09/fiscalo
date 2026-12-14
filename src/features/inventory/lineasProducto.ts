// Facturas solo con productos del catálogo (spec 2026-12-14-facturas-solo-productos).
//
// Con «Bloquear ventas sin existencia» activo (empresa tipo app), una línea escrita a
// mano no tiene producto y por eso el control de existencias no la ve: ahí se coló el
// inventario de Ferreherramientas Ventura. La regla es que cada línea venga de un
// producto del catálogo. Aquí está lo puro de esa regla (sin React, para probarlo con
// `node scripts/test-lineas-producto.ts`); los formularios de factura simple y e-CF
// la aplican, y el API la repite con su propio 422 LINEA_SIN_PRODUCTO.
import { ecfRevisaExistencia } from './existencia.ts'

/**
 * ¿Esta factura exige producto del catálogo en cada línea?
 *
 * `estricto` es el bloqueo de la empresa (`useInventarioEstricto()`, ya trae el filtro
 * de empresa tipo app). `tipoEcf` solo va en la factura electrónica; sin él es la
 * factura simple. De los tipos que no sacan mercancía (E34 nota de crédito, E41
 * compra) la regla se aparta, igual que la revisión de existencia.
 */
export function exigeProducto(estricto: boolean, tipoEcf?: string): boolean {
  if (!estricto) return false
  return tipoEcf === undefined ? true : ecfRevisaExistencia(tipoEcf)
}

/** Lo que el usuario puede editar de una línea (lo que compara `lineaIntacta`). */
export interface DatosLinea {
  descripcion: string
  cantidad: number
  precio: number
  desc: number
}

/**
 * ¿La línea es la que ya estaba guardada, sin tocar? Sin línea original (es nueva, o
 * llegó de un borrador o una cotización) nunca lo es. Sirve para tolerar, al editar
 * una factura simple vieja, las líneas escritas que ya tenía: corregir la fecha o el
 * pago no debe obligar a rehacerlas; tocarlas sí.
 */
export function lineaIntacta(l: DatosLinea, original: DatosLinea | undefined): boolean {
  if (original === undefined) return false
  return l.descripcion === original.descripcion
    && l.cantidad === original.cantidad
    && l.precio === original.precio
    && l.desc === original.desc
}

/** Lo que `lineaEscritaBloqueada` necesita saber de una línea. */
export interface LineaRevisable {
  /** Producto del catálogo ('' = línea escrita a mano). */
  prodId: string
  /** Vacía: la pantalla la descarta sola al guardar. */
  enBlanco: boolean
  /** Ya estaba guardada y no se tocó (ver `lineaIntacta`). */
  intacta: boolean
}

/** ¿Esta línea estorba: está escrita a mano, trae algo y no es una vieja sin tocar? */
export function lineaEscritaBloqueada(exige: boolean, l: LineaRevisable): boolean {
  return exige && l.prodId === '' && !l.enBlanco && !l.intacta
}

/** Debajo de una línea escrita a mano en la factura simple. */
export const MSG_LINEA_ESCRITA = 'Línea escrita a mano: quítala y agrega el producto con «Producto».'
/** Debajo de una línea escrita a mano en la e-CF, que además puede guardarla como producto. */
export const MSG_LINEA_ESCRITA_ECF =
  'Línea escrita a mano: guárdala como producto o quítala y agrega el producto con «Producto».'
/** Motivo que bloquea Guardar en la factura simple si queda alguna línea escrita. */
export const MSG_QUITA_ESCRITAS = 'Quita las líneas escritas a mano y agrega el producto con «Producto».'
/** Motivo que bloquea Guardar cuando la regla está activa y no hay ninguna línea. */
export const MSG_SIN_PRODUCTOS = 'Agrega al menos un producto del catálogo.'
/** Lo que se ve en lugar de las líneas mientras no hay ninguna. */
export const MSG_VACIO_PRODUCTOS = 'Sin líneas. Agrega un producto del catálogo con «Producto».'
