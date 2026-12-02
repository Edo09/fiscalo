// Lista de Productos y servicios: lo que no depende de la pantalla. Los filtros y su estado inicial, cómo se
// convierten en parámetros del API, los chips, el orden por encabezado, el precio de la lista elegida, la selección
// de filas y el resumen de un lote. Módulo puro y sin imports de valor (solo tipos): `node scripts/test-productos-lista.ts`
// lo carga sin compilar.
import type { LoteRespuesta, ProductCatalogoParams } from '../api/types.ts'
import type { NumeroLista, OtrosPrecios } from './listasPrecio.ts'

export type EstadoFiltro = 'activos' | 'inactivos' | 'todos'
export type TipoFiltro = 'bien' | 'servicio'
export type ExistenciaFiltro = 'agotado' | 'bajo' | 'disponible' | 'sin_control'
export type FaltaFiltro = 'sku' | 'categoria' | 'costo'
export type CampoOrden = 'nombre' | 'costo' | 'precio' | 'existencia'

/** Los filtros del panel. Varios valores dentro de un grupo valen "cualquiera de ellos"; los grupos se suman (todos a la vez). */
export interface FiltrosProductos {
  estado: EstadoFiltro
  tipos: TipoFiltro[]
  existencia: ExistenciaFiltro[]
  falta: FaltaFiltro[]
  categoryId: number | null
  warehouseId: number | null
}

export interface Orden { campo: CampoOrden; dir: 'asc' | 'desc' }

/** Todo lo que cambia lo que se ve: filtros, búsqueda, orden, lista de precios y página. */
export interface VistaProductos {
  filtros: FiltrosProductos
  busqueda: string
  orden: Orden | null
  lista: NumeroLista
  page: number
  pageSize: number
}

/** La vista de partida: solo los activos y nada más. */
export const FILTROS_INICIALES: FiltrosProductos = {
  estado: 'activos', tipos: [], existencia: [], falta: [], categoryId: null, warehouseId: null,
}

export const PAGE_SIZES = [10, 25, 50, 100] as const

/** Las opciones de cada grupo en el orden de siempre, y cómo se llaman (las usan los chips y el panel de filtros). */
export const ORDEN_ESTADOS: readonly EstadoFiltro[] = ['activos', 'inactivos', 'todos']
export const ORDEN_TIPOS: readonly TipoFiltro[] = ['bien', 'servicio']
export const ORDEN_EXISTENCIA: readonly ExistenciaFiltro[] = ['agotado', 'bajo', 'disponible', 'sin_control']
export const ORDEN_FALTA: readonly FaltaFiltro[] = ['sku', 'categoria', 'costo']
export const ETIQUETA_ESTADO: Record<EstadoFiltro, string> = { activos: 'Activos', inactivos: 'Inactivos', todos: 'Todos' }
export const ETIQUETA_TIPO: Record<TipoFiltro, string> = { bien: 'Producto', servicio: 'Servicio' }
export const ETIQUETA_EXISTENCIA: Record<ExistenciaFiltro, string> = { agotado: 'Agotado', bajo: 'Bajo', disponible: 'Disponible', sin_control: 'Sin control' }
export const ETIQUETA_FALTA: Record<FaltaFiltro, string> = { sku: 'Sin SKU', categoria: 'Sin categoría', costo: 'Sin costo' }

/** Los valores elegidos, en el orden de siempre (no en el que se marcaron). */
const enOrden = <T extends string>(canon: readonly T[], elegidos: readonly T[]): T[] => canon.filter((v) => elegidos.includes(v))
const mismos = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x))

/** Cuántos grupos de filtros se salen de la vista inicial (lo que dice la insignia del botón Filtrar). */
export function contarFiltros(f: FiltrosProductos): number {
  return (f.estado !== 'activos' ? 1 : 0) + (f.tipos.length > 0 ? 1 : 0) + (f.existencia.length > 0 ? 1 : 0)
    + (f.falta.length > 0 ? 1 : 0) + (f.categoryId !== null ? 1 : 0) + (f.warehouseId !== null ? 1 : 0)
}

export function esVistaInicial(f: FiltrosProductos): boolean {
  return contarFiltros(f) === 0
}

/**
 * Los parámetros de GET /api/products para esta vista, con las claves en este orden: page, pageSize, query, categoryId,
 * activo, tipo, existencia, falta, warehouseId, sort, dir, lista. `lista` solo cuando se ordena por precio.
 */
export function parametrosDeLista(v: VistaProductos): ProductCatalogoParams {
  const f = v.filtros
  const p: ProductCatalogoParams = { page: v.page, pageSize: v.pageSize }
  const q = v.busqueda.trim()
  if (q !== '') p.query = q
  if (f.categoryId !== null) p.categoryId = f.categoryId
  if (f.estado === 'activos') p.activo = 1
  else if (f.estado === 'inactivos') p.activo = 0
  if (f.tipos.length > 0) p.tipo = [...f.tipos]
  if (f.existencia.length > 0) p.existencia = [...f.existencia]
  if (f.falta.length > 0) p.falta = [...f.falta]
  if (f.warehouseId !== null) p.warehouseId = f.warehouseId
  if (v.orden) {
    p.sort = v.orden.campo
    p.dir = v.orden.dir
    if (v.orden.campo === 'precio') p.lista = v.lista
  }
  return p
}

/** La vista del enlace "N por reabastecer": los activos agotados o bajos, sin búsqueda, en la página 1. Orden, lista y tamaño de página se quedan. */
export function vistaPorReabastecer(v: VistaProductos): VistaProductos {
  return { ...v, filtros: { ...FILTROS_INICIALES, existencia: ['agotado', 'bajo'] }, busqueda: '', page: 1 }
}

export function esVistaPorReabastecer(f: FiltrosProductos, busqueda: string): boolean {
  return busqueda.trim() === '' && f.estado === 'activos' && f.tipos.length === 0 && f.falta.length === 0
    && f.categoryId === null && f.warehouseId === null && mismos(f.existencia, ['agotado', 'bajo'])
}

export interface Chip {
  clave: 'estado' | 'tipo' | 'existencia' | 'falta' | 'categoria' | 'almacen'
  etiqueta: string
  /** Los filtros sin este chip (el de Estado vuelve a "Todos"). */
  sin: FiltrosProductos
}

/** Un chip por grupo de filtros en uso; el de Estado siempre está. Un id que no se conoce se lee `Categoría #7`. */
export function chipsDe(
  f: FiltrosProductos,
  nombres: { categorias: ReadonlyMap<number, string>; almacenes: ReadonlyMap<number, string> },
): Chip[] {
  const chips: Chip[] = [{ clave: 'estado', etiqueta: `Estado: ${ETIQUETA_ESTADO[f.estado]}`, sin: { ...f, estado: 'todos' } }]
  if (f.tipos.length > 0) {
    chips.push({ clave: 'tipo', etiqueta: `Tipo: ${enOrden(ORDEN_TIPOS, f.tipos).map((t) => ETIQUETA_TIPO[t]).join(', ')}`, sin: { ...f, tipos: [] } })
  }
  if (f.existencia.length > 0) {
    chips.push({ clave: 'existencia', etiqueta: `Existencia: ${enOrden(ORDEN_EXISTENCIA, f.existencia).map((e) => ETIQUETA_EXISTENCIA[e]).join(', ')}`, sin: { ...f, existencia: [] } })
  }
  if (f.falta.length > 0) {
    chips.push({ clave: 'falta', etiqueta: `Falta información: ${enOrden(ORDEN_FALTA, f.falta).map((x) => ETIQUETA_FALTA[x]).join(', ')}`, sin: { ...f, falta: [] } })
  }
  if (f.categoryId !== null) {
    const nombre = nombres.categorias.get(f.categoryId)
    chips.push({ clave: 'categoria', etiqueta: nombre !== undefined ? `Categoría: ${nombre}` : `Categoría #${f.categoryId}`, sin: { ...f, categoryId: null } })
  }
  if (f.warehouseId !== null) {
    const nombre = nombres.almacenes.get(f.warehouseId)
    chips.push({ clave: 'almacen', etiqueta: nombre !== undefined ? `Almacén: ${nombre}` : `Almacén #${f.warehouseId}`, sin: { ...f, warehouseId: null } })
  }
  return chips
}

/** Clic en un encabezado: de menor a mayor, de mayor a menor, y otra vez el orden de siempre (el más reciente primero). */
export function ordenSiguiente(actual: Orden | null, campo: CampoOrden): Orden | null {
  if (actual?.campo !== campo) return { campo, dir: 'asc' }
  return actual.dir === 'asc' ? { campo, dir: 'desc' } : null
}

/** El precio de esa lista; null cuando el producto no la ofrece (vacío o 0 significan "no aplica"). */
export function precioDeLista(p: { precio: number; otrosPrecios: OtrosPrecios }, lista: NumeroLista): number | null {
  const n = lista === 1 ? p.precio : p.otrosPrecios[lista - 2]
  return typeof n === 'number' && n > 0 ? n : null
}

/** El sello de la fila solo sale para lo que se sale de lo normal: Bajo, Agotado o Inactivo. */
export function llevaSello(estado: string): boolean {
  return estado === 'Bajo' || estado === 'Agotado' || estado === 'Inactivo'
}

/** La página que corresponde tras un cambio: nunca más allá de la última (una tabla vacía) ni menos de 1. */
export function paginaTrasCambio(page: number, total: number, pageSize: number): number {
  return Math.min(Math.max(page, 1), Math.max(1, Math.ceil(total / pageSize)))
}

export function alternarSeleccion(sel: ReadonlySet<number>, id: number): Set<number> {
  const s = new Set(sel)
  if (s.has(id)) s.delete(id)
  else s.add(id)
  return s
}

export function seleccionarPagina(sel: ReadonlySet<number>, idsPagina: readonly number[], marcar: boolean): Set<number> {
  const s = new Set(sel)
  for (const id of idsPagina) {
    if (marcar) s.add(id)
    else s.delete(id)
  }
  return s
}

/** La casilla de la cabecera: sin ninguna fila de la página marcada, con algunas o con todas. */
export function estadoCasillaCabecera(sel: ReadonlySet<number>, idsPagina: readonly number[]): 'ninguna' | 'algunas' | 'todas' {
  const marcadas = idsPagina.filter((id) => sel.has(id)).length
  if (marcadas === 0) return 'ninguna'
  return marcadas === idsPagina.length ? 'todas' : 'algunas'
}

export type AccionLote = 'activar' | 'desactivar' | 'categoria' | 'eliminar'

const VERBO: Record<AccionLote, { participio: string; infinitivo: string }> = {
  activar: { participio: 'activado', infinitivo: 'activar' },
  desactivar: { participio: 'desactivado', infinitivo: 'desactivar' },
  categoria: { participio: 'actualizado', infinitivo: 'actualizar' },
  eliminar: { participio: 'eliminado', infinitivo: 'eliminar' },
}

/** Lo que se le dice a la persona tras un lote: lo hecho, y lo que no se pudo sin esconderlo. */
export function resumenLote(r: LoteRespuesta, accion: AccionLote): { hechos: number; fallidos: LoteRespuesta['fallidos']; texto: string } {
  const { participio, infinitivo } = VERBO[accion]
  const hechos = r.ok.length
  const n = r.fallidos.length
  let texto: string
  if (hechos > 0) {
    texto = `${hechos} ${hechos === 1 ? 'producto' : 'productos'} ${participio}${hechos === 1 ? '' : 's'}.`
    if (n > 0) texto += ` ${n} no se ${n === 1 ? 'pudo' : 'pudieron'} ${infinitivo}.`
  } else {
    texto = `No se pudo ${infinitivo} ${n === 1 ? 'el producto' : 'ningún producto'}.`
  }
  return { hechos, fallidos: r.fallidos, texto }
}

/**
 * ¿La respuesta del API contradice el filtro de Estado que se pidió? Pasa cuando el servidor es anterior a los filtros
 * nuevos y los ignora: la pantalla no debe aparentar que está filtrada. Una fila sin `activo` no contradice nada.
 */
export function respuestaContradice(f: FiltrosProductos, filas: readonly { activo?: unknown }[]): boolean {
  if (f.estado === 'todos') return false
  const quiereActivos = f.estado === 'activos'
  return filas.some((r) => {
    if (r.activo === undefined || r.activo === null) return false
    return Boolean(Number(r.activo)) !== quiereActivos
  })
}
