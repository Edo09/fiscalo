// Reporte de ventas (pantalla de fiscalo): todo lo que se decide sin pantalla. Parámetros y filtros, vistas y
// pestañas, qué filtro aplica tocar una fila, las listas del panel, las filas de cuadre y los datos del gráfico.
//
// Es un módulo puro y lo prueba `node scripts/test-ventas-reporte.ts`: Node no resuelve el alias `@/…`, así que
// aquí no se importa nada de valor desde él (lo de valor va relativo y con extensión) y los tipos van con
// `import type`, que Node borra.
import type { VentasParams } from '../api/reportes.ts'
import type { AgrupacionVentas, FiltroVentasValor, FiltrosVentas, NombreFiltroVentas, VentaGrupo } from '../api/types.ts'
import { fmtCantidad } from './format.ts'

/** Los cinco filtros, en el orden fijo en que viajan en la consulta y se muestran en los chips. */
export const NOMBRES_FILTRO: readonly NombreFiltroVentas[] = ['cliente', 'vendedor', 'forma_pago', 'tipo', 'caja']

export const ETIQUETA_FILTRO: Record<NombreFiltroVentas, string> = {
  cliente: 'Cliente',
  vendedor: 'Vendedor',
  forma_pago: 'Forma de pago',
  tipo: 'Tipo',
  caja: 'Caja',
}

/** Sin ningún filtro. Se comparte como valor inicial y de «limpiar», así que nadie debe poder tocarlo. */
export const SIN_FILTROS: FiltrosVentas = Object.freeze({})

/** El filtro si está puesto de verdad: uno con el valor vacío cuenta como no puesto. */
function activo(f: FiltrosVentas, nombre: NombreFiltroVentas): FiltroVentasValor | null {
  const v = f[nombre]
  return v && v.valor !== '' ? v : null
}

export function contarFiltros(f: FiltrosVentas): number {
  return NOMBRES_FILTRO.filter((n) => activo(f, n)).length
}

/** Los filtros con uno puesto (reemplaza el del mismo nombre) o quitado (`null`). Nunca toca el original. */
export function conFiltro(f: FiltrosVentas, nombre: NombreFiltroVentas, valor: FiltroVentasValor | null): FiltrosVentas {
  const nuevo: FiltrosVentas = { ...f }
  if (valor) nuevo[nombre] = valor
  else delete nuevo[nombre]
  return nuevo
}

/**
 * Los parámetros de la consulta y de la descarga: el rango, la vista y solo los filtros puestos, siempre en el
 * mismo orden (`NOMBRES_FILTRO`) para que la misma consulta tenga siempre la misma clave de caché y el mismo texto.
 */
export function parametrosDeVentas(
  desde: string,
  hasta: string,
  agrupar: AgrupacionVentas,
  filtros: FiltrosVentas,
): VentasParams {
  const p: VentasParams = { desde, hasta, agrupar }
  for (const nombre of NOMBRES_FILTRO) {
    const v = activo(filtros, nombre)
    if (v) p[nombre] = v.valor
  }
  return p
}

export interface ChipVentas {
  nombre: NombreFiltroVentas
  /** «Vendedor: Ana Pérez». */
  texto: string
  /** Los filtros que quedan al quitar este chip. */
  sin: FiltrosVentas
}

/** Un chip por filtro puesto, en el orden fijo de `NOMBRES_FILTRO`. */
export function chipsDe(f: FiltrosVentas): ChipVentas[] {
  const chips: ChipVentas[] = []
  for (const nombre of NOMBRES_FILTRO) {
    const v = activo(f, nombre)
    if (v) chips.push({ nombre, texto: `${ETIQUETA_FILTRO[nombre]}: ${v.etiqueta}`, sin: conFiltro(f, nombre, null) })
  }
  return chips
}

// ---------------------------------------------------------------------------
// Vistas y pestañas
// ---------------------------------------------------------------------------

/** Cómo se pinta una vista: el detalle de documentos, filas agrupadas, filas por periodo o filas por línea de venta. */
export type ClaseVista = 'detalle' | 'grupo' | 'tiempo' | 'linea'

export interface VistaVentas {
  id: AgrupacionVentas
  /** Texto de la pestaña y encabezado de la primera columna. */
  etiqueta: string
  /** Título de la página. */
  titulo: string
  /** true: va como pestaña; false: va en el menú «Más». */
  principal: boolean
  clase: ClaseVista
  /** Qué filtro aplica tocar una fila de esta vista; las vistas sin él no tienen filas tocables. */
  filtro?: NombreFiltroVentas
}

/** Las doce vistas del API: primero las cinco pestañas y luego las siete de «Más», cada grupo en su orden. */
export const VISTAS: readonly VistaVentas[] = [
  { id: 'documento', etiqueta: 'Detalle', titulo: 'Ventas', principal: true, clase: 'detalle' },
  { id: 'cliente', etiqueta: 'Cliente', titulo: 'Ventas por cliente', principal: true, clase: 'grupo', filtro: 'cliente' },
  { id: 'vendedor', etiqueta: 'Vendedor', titulo: 'Ventas por vendedor', principal: true, clase: 'grupo', filtro: 'vendedor' },
  { id: 'producto', etiqueta: 'Producto', titulo: 'Ventas por producto', principal: true, clase: 'linea' },
  { id: 'categoria', etiqueta: 'Categoría', titulo: 'Ventas por categoría', principal: true, clase: 'linea' },
  { id: 'forma_pago', etiqueta: 'Forma de pago', titulo: 'Ventas por forma de pago', principal: false, clase: 'grupo', filtro: 'forma_pago' },
  { id: 'tipo', etiqueta: 'Tipo de comprobante', titulo: 'Ventas por tipo de comprobante', principal: false, clase: 'grupo', filtro: 'tipo' },
  { id: 'caja', etiqueta: 'Caja', titulo: 'Ventas por caja', principal: false, clase: 'grupo', filtro: 'caja' },
  { id: 'usuario', etiqueta: 'Usuario', titulo: 'Ventas por usuario (quien digitó)', principal: false, clase: 'grupo' },
  { id: 'dia', etiqueta: 'Día', titulo: 'Ventas por día', principal: false, clase: 'tiempo' },
  { id: 'mes', etiqueta: 'Mes', titulo: 'Ventas por mes', principal: false, clase: 'tiempo' },
  { id: 'hora', etiqueta: 'Hora del día', titulo: 'Ventas por hora', principal: false, clase: 'tiempo' },
]

export const VISTAS_PRINCIPALES: readonly VistaVentas[] = VISTAS.filter((v) => v.principal)
export const VISTAS_MAS: readonly VistaVentas[] = VISTAS.filter((v) => !v.principal)

/** La vista con ese id; el Detalle si no existe. */
export function vistaDe(id: AgrupacionVentas): VistaVentas {
  return VISTAS.find((v) => v.id === id) ?? VISTAS[0]
}

/** La vista de «Más» que está activa, o null si la activa es una de las pestañas. */
export function vistaMasActiva(id: AgrupacionVentas): VistaVentas | null {
  return VISTAS_MAS.find((v) => v.id === id) ?? null
}

/**
 * ¿La respuesta que hay es de la vista elegida? Al cambiar de pestaña, `keepPrevious` deja en pantalla la respuesta
 * de la anterior hasta que llega la nueva, y pintarla bajo la pestaña nueva mostraría filas de una vista con las
 * columnas de otra.
 */
export function respuestaEsDeLaVista(
  agrupar: AgrupacionVentas,
  respuesta: { agrupar: AgrupacionVentas } | null,
): boolean {
  return respuesta !== null && respuesta.agrupar === agrupar
}

// ---------------------------------------------------------------------------
// Filtros: listas fijas, tocar una fila y las listas del panel
// ---------------------------------------------------------------------------

/** Las formas de pago que reconoce el API (el filtro viaja con el número). */
export const FORMAS_PAGO: readonly FiltroVentasValor[] = [
  { valor: '1', etiqueta: 'Contado' },
  { valor: '2', etiqueta: 'Crédito' },
  { valor: '3', etiqueta: 'Gratuito' },
  { valor: '4', etiqueta: 'Permuta' },
  { valor: '5', etiqueta: 'Otros' },
]

/** Los tipos de comprobante que reconoce el API; `Simple` es la factura que no es electrónica. */
export const TIPOS_COMPROBANTE: readonly FiltroVentasValor[] = [
  { valor: 'E31', etiqueta: 'E31 · Crédito fiscal' },
  { valor: 'E32', etiqueta: 'E32 · Consumo' },
  { valor: 'E33', etiqueta: 'E33 · Nota de débito' },
  { valor: 'E34', etiqueta: 'E34 · Nota de crédito' },
  { valor: 'E44', etiqueta: 'E44 · Regímenes especiales' },
  { valor: 'E45', etiqueta: 'E45 · Gubernamental' },
  { valor: 'E46', etiqueta: 'E46 · Exportaciones' },
  { valor: 'Simple', etiqueta: 'Factura simple' },
]

/** Los documentos sin cliente registrado (consumidor final): el API los filtra con `sin`. */
export const SIN_CLIENTE: FiltroVentasValor = { valor: 'sin', etiqueta: 'Sin cliente (consumidor final)' }

/** La «caja» de lo que no salió del POS. */
export const SIN_CAJA = 'Sin caja (fuera del POS)'

/**
 * El filtro que aplica tocar una fila de esta vista, o null si la vista no filtra o la fila no se puede filtrar.
 * En Cliente el API agrupa por nombre a los consumidores finales (varias filas con clave nula): todas son `sin`.
 */
export function filtroDeFila(
  agrupar: AgrupacionVentas,
  fila: Pick<VentaGrupo, 'clave' | 'etiqueta'>,
): { nombre: NombreFiltroVentas; valor: FiltroVentasValor } | null {
  const nombre = vistaDe(agrupar).filtro
  if (!nombre) return null
  if (fila.clave === null) return nombre === 'cliente' ? { nombre, valor: SIN_CLIENTE } : null
  return { nombre, valor: { valor: String(fila.clave), etiqueta: fila.etiqueta } }
}

/**
 * Las opciones de un `<select>` del panel, sacadas de las filas de la vista agrupada del mismo rango sin filtros:
 * por etiqueta (sin distinguir mayúsculas ni tildes), con `sin` una sola vez y al final. El filtro que ya está
 * aplicado se queda en la lista aunque el rango nuevo no lo traiga, para poder verlo y quitarlo.
 */
export function opcionesDeFilas(
  filas: readonly Pick<VentaGrupo, 'clave' | 'etiqueta'>[],
  nombre: 'cliente' | 'vendedor' | 'caja',
  actual?: FiltroVentasValor,
): FiltroVentasValor[] {
  const porValor = new Map<string, FiltroVentasValor>()
  const agregar = (o: FiltroVentasValor) => {
    if (!porValor.has(o.valor)) porValor.set(o.valor, o)
  }
  for (const f of filas) {
    if (f.clave !== null) agregar({ valor: String(f.clave), etiqueta: f.etiqueta })
    else if (nombre === 'cliente') agregar(SIN_CLIENTE)
  }
  if (actual && actual.valor !== '') agregar(actual)
  const sin = porValor.get('sin')
  porValor.delete('sin')
  const resto = Array.from(porValor.values()).sort((a, b) =>
    a.etiqueta.localeCompare(b.etiqueta, 'es', { sensitivity: 'base' }))
  return sin ? [...resto, sin] : resto
}

// ---------------------------------------------------------------------------
// Producto y categoría: filas de cuadre y unidades
// ---------------------------------------------------------------------------

/** Las filas que el API agrega para que producto y categoría sumen lo mismo que el total: no son productos. */
export const CLAVES_DE_CUADRE: readonly string[] = ['libre', 'nc_sin_producto', 'sin_lineas', 'ajustes']

export function esFilaDeCuadre(agrupar: AgrupacionVentas, clave: VentaGrupo['clave']): boolean {
  return (agrupar === 'producto' || agrupar === 'categoria') && typeof clave === 'string' && CLAVES_DE_CUADRE.includes(clave)
}

/** Las unidades de una fila de producto o categoría; una raya en las filas de cuadre que no tienen unidades. */
export function textoUnidades(agrupar: AgrupacionVentas, fila: Pick<VentaGrupo, 'clave' | 'unidades'>): string {
  if (!fila.unidades && esFilaDeCuadre(agrupar, fila.clave)) return '—'
  return fmtCantidad(fila.unidades)
}

// ---------------------------------------------------------------------------
// Detalle: caja y fecha
// ---------------------------------------------------------------------------

/** La caja para mostrar bajo el vendedor: nada cuando no hay o cuando el documento no salió del POS. */
export function cajaVisible(caja: string | null | undefined): string | null {
  return !caja || caja === SIN_CAJA ? null : caja
}

/** '2026-09-05 14:30:00' -> '05/09/2026'; vacío o mal formado -> '—'. */
export function fmtFecha(s: string): string {
  if (!s) return '—'
  const [a, m, d] = s.slice(0, 10).split('-')
  return d ? `${d}/${m}/${a}` : '—'
}
