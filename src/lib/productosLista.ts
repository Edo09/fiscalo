// Lista de Productos y servicios: lo que no depende de la pantalla. Los filtros y su estado inicial, cómo se
// convierten en parámetros del API, los chips, el orden por encabezado, el precio de la lista elegida, qué página queda tras
// cada cambio de la vista (conFiltros, conLista, paginaSegunRespuesta), el texto del subtítulo, la selección de filas y el
// resumen de un lote. Módulo puro y sin imports de valor (solo tipos): `node scripts/test-productos-lista.ts` lo carga sin compilar.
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

/**
 * La vista con otros filtros (el botón Aplicar del panel, quitar un chip): la página se queda donde está, para no perder el lugar de
 * quien está en la 2. Si con los filtros nuevos ya no existe, la pantalla se lleva a la última cuando llega la respuesta
 * (`paginaTrasCambio`). Búsqueda, orden, lista y tamaño de página no se tocan.
 */
export function conFiltros(v: VistaProductos, filtros: FiltrosProductos): VistaProductos {
  return { ...v, filtros }
}

/**
 * La vista con otra lista de precios. Sin orden por precio la lista solo cambia la columna que se ve (el pedido al servidor es el
 * mismo): la página se queda. Ordenando por precio cambia el orden de las filas y, como con cualquier otro orden, se vuelve a la 1.
 */
export function conLista(v: VistaProductos, lista: NumeroLista): VistaProductos {
  return { ...v, lista, page: v.orden?.campo === 'precio' ? 1 : v.page }
}

/** El conteo del subtítulo: en la vista inicial (solo activos, sin búsqueda) son los artículos activos; con filtros o búsqueda, los resultados. */
export function subtituloConteo(inicial: boolean, total: number): string {
  const uno = total === 1
  return inicial ? `${total} ${uno ? 'artículo activo' : 'artículos activos'}` : `${total} ${uno ? 'resultado' : 'resultados'}`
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

/**
 * Qué hacer con la página que se pide a la luz de la respuesta de ESTA consulta (`undefined` mientras no llega). Si esa página ya
 * no existe y la respuesta está asentada, se pasa a la última. Mientras la misma consulta se sigue pidiendo (`fetching`: una
 * respuesta guardada de cuando la página no existía, que se revalida porque el total pudo crecer) no se decide: la página se
 * queda y `revalidando` pide mostrar la espera, no el vacío de una página que quizá ya existe.
 */
export function paginaSegunRespuesta(
  page: number,
  pageSize: number,
  respuesta: { total?: number | null } | undefined,
  fetching: boolean,
): { pagina: number; revalidando: boolean } {
  if (respuesta === undefined) return { pagina: page, revalidando: false }
  const ultima = paginaTrasCambio(page, respuesta.total ?? 0, pageSize)
  if (ultima === page) return { pagina: page, revalidando: false }
  return fetching ? { pagina: page, revalidando: true } : { pagina: ultima, revalidando: false }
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

/** Una fila del API tal como llega: solo lo que mira `respuestaContradice`, y todo opcional (un dato que no viene no se juzga). */
export interface FilaCruda {
  activo?: unknown
  indicador_bien_servicio?: unknown
  sku?: unknown
  category_id?: unknown
  costo?: unknown
  warehouse_id?: unknown
  stock?: unknown
  stock_minimo?: unknown
}

/** El número de un dato crudo: `undefined` si no vino (o no es un número), `null` si es NULL; también lee el texto de un DECIMAL ("12.500"). */
function cifra(x: unknown): number | null | undefined {
  if (x === null) return null
  if (typeof x === 'number') return Number.isFinite(x) ? x : undefined
  if (typeof x === 'string' && x.trim() !== '') {
    const n = Number(x)
    return Number.isFinite(n) ? n : undefined
  }
  return undefined
}

/** ¿A la fila le falta ese dato? `undefined` cuando no se sabe (la columna no vino). Igual que lo cuenta el servidor: vacío o NULL; costo NULL o 0. */
function leFalta(dato: FaltaFiltro, r: FilaCruda): boolean | undefined {
  if (dato === 'sku') return r.sku === undefined ? undefined : r.sku === null || String(r.sku).trim() === ''
  if (dato === 'categoria') return r.category_id === undefined ? undefined : r.category_id === null
  const c = cifra(r.costo)
  return c === undefined ? undefined : c === null || c === 0
}

/**
 * ¿Puede una fila con esa existencia salir en ese estado? Con las reglas que valen en los dos modos del interruptor "Bloquear
 * ventas sin existencia": en el estricto un Bien sin existencia (NULL) es Agotado, así que NULL cuenta como posible en Agotado.
 * Un mínimo que no vino no se juzga.
 */
function existenciaPosible(e: ExistenciaFiltro, stock: number | null, minimo: number | null | undefined): boolean {
  if (e === 'agotado') return stock === null || stock <= 0
  if (e === 'sin_control') return stock === null
  if (stock === null || stock <= 0) return false
  if (e === 'bajo') return minimo === undefined || (minimo !== null && stock <= minimo)
  return minimo === undefined || minimo === null || stock > minimo
}

/** ¿La fila trae justo lo que los filtros dejan fuera? Solo se dice que sí con certeza: lo que la fila no trae no se juzga. */
function filaContradice(f: FiltrosProductos, r: FilaCruda): boolean {
  if (f.estado !== 'todos' && r.activo !== undefined && r.activo !== null && Boolean(Number(r.activo)) !== (f.estado === 'activos')) return true
  if (f.tipos.length === 1) {
    const t = cifra(r.indicador_bien_servicio)
    if ((t === 1 || t === 2) && (t === 2 ? 'servicio' : 'bien') !== f.tipos[0]) return true
  }
  // Falta información es "cualquiera de los datos pedidos": solo contradice una fila que los tiene todos.
  if (f.falta.length > 0 && f.falta.every((d) => leFalta(d, r) === false)) return true
  if (f.warehouseId !== null) {
    const w = cifra(r.warehouse_id)
    if (typeof w === 'number' && w !== f.warehouseId) return true
  }
  if (f.existencia.length > 0) {
    const stock = cifra(r.stock)
    if (stock !== undefined) {
      const minimo = cifra(r.stock_minimo)
      if (!f.existencia.some((e) => existenciaPosible(e, stock, minimo))) return true
    }
  }
  return false
}

/**
 * ¿Alguna fila de la respuesta contradice los filtros pedidos? Pasa cuando el servidor es anterior a los filtros nuevos y los
 * ignora: la pantalla no debe aparentar que está filtrada. Es una red, no una prueba: una página cuyas filas cumplen el filtro
 * por casualidad no avisa, y el orden no se mira (depende de la colación de la base). Nunca debe avisar en un servidor al día.
 */
export function respuestaContradice(f: FiltrosProductos, filas: readonly FilaCruda[]): boolean {
  return filas.some((r) => filaContradice(f, r))
}

/** Una respuesta con la consulta que la pidió: así se sabe si lo que hay en pantalla es de la vista de ahora o la de antes. */
export interface RespuestaDeConsulta<T> {
  clave: string
  respuesta: T
}

/**
 * La respuesta, solo si es de la consulta de ahora. Mientras llega la nueva, `keepPrevious` deja la anterior a la vista (para
 * que la tabla no parpadee) y esa no debe juzgarse con los filtros de ahora ni pintarse como el vacío de esta vista.
 */
export function respuestaVigente<T>(r: RespuestaDeConsulta<T> | null | undefined, clave: string): T | undefined {
  return r !== undefined && r !== null && r.clave === clave ? r.respuesta : undefined
}

/**
 * De los ids elegidos, los que de verdad cambian al poner `activo`: los que ya están así no se tocan, así que "N productos
 * activados" y "Deshacer" hablan solo de lo que cambió. Un id cuyo estado no se conoce se incluye (el servidor lo decide).
 */
export function idsQueCambian(ids: readonly number[], estaActivo: (id: number) => boolean | undefined, activo: boolean): number[] {
  return ids.filter((id) => estaActivo(id) !== activo)
}
