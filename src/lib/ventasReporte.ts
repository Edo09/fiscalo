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

/** Lo que la pantalla lee de una respuesta del API para decidir qué pintar (`ReporteVentas` lo cumple). */
export interface RespuestaVentasEnPantalla {
  agrupar: AgrupacionVentas
  desde: string
  hasta: string
  filtros: FiltrosVentas
  totales: { cantidad: number }
}

/**
 * ¿La respuesta que hay es de lo que se pidió, en rango y filtros? Con `keepPrevious`, al cambiar un filtro o una fecha
 * sigue en pantalla la respuesta anterior hasta que llega la nueva, con los chips ya cambiados: las cifras serían de
 * otra consulta. La vista no cuenta (los totales son los mismos en todas) y de cada filtro cuenta el valor, no la
 * etiqueta. Un API viejo no manda `filtros`, de ahí el `?.`.
 */
export function respuestaEsDeLaConsulta(
  params: VentasParams,
  respuesta: Pick<RespuestaVentasEnPantalla, 'desde' | 'hasta' | 'filtros'> | null,
): boolean {
  if (respuesta === null) return false
  if (respuesta.desde !== params.desde || respuesta.hasta !== params.hasta) return false
  return NOMBRES_FILTRO.every((n) => params[n] === respuesta.filtros?.[n]?.valor)
}

/** Lo que se pinta en el cuerpo, bajo las tarjetas de totales. */
export type CuerpoVentas = 'error' | 'carga' | 'vacio' | 'detalle' | 'lineas' | 'grupos'

/**
 * Qué pintar en el cuerpo de la pantalla y si lo que se ve (totales, gráfico y tabla) es de una consulta anterior y debe
 * atenuarse. `consultando` es que hay una petición en vuelo.
 *
 * La respuesta de otra pestaña no se pinta bajo la pestaña nueva (la tabla se elige por la vista de la respuesta), y un
 * «sin documentos» de la consulta anterior no se da por el de la nueva: «Quitar filtros» no debe decir «sin ventas en el
 * período» mientras llegan las ventas. Cambiar un filtro o una fecha dentro de la misma vista deja ver lo anterior, sin
 * parpadear, y lo atenúa mientras la petición sigue en vuelo; una que ya terminó no se atenúa aunque no coincida.
 */
export function estadoDeLaPantalla(e: {
  error: string | null
  consultando: boolean
  agrupar: AgrupacionVentas
  params: VentasParams
  respuesta: RespuestaVentasEnPantalla | null
}): { cuerpo: CuerpoVentas; atenuada: boolean } {
  if (e.error) return { cuerpo: 'error', atenuada: false }
  const r = e.respuesta
  const atenuada = e.consultando && r !== null && !respuestaEsDeLaConsulta(e.params, r)
  if (r === null || !respuestaEsDeLaVista(e.agrupar, r)) return { cuerpo: 'carga', atenuada }
  if (r.totales.cantidad === 0) return { cuerpo: atenuada ? 'carga' : 'vacio', atenuada }
  const clase = vistaDe(e.agrupar).clase
  return { cuerpo: clase === 'detalle' ? 'detalle' : clase === 'linea' ? 'lineas' : 'grupos', atenuada }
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

// ---------------------------------------------------------------------------
// Gráfico de barras de las vistas por periodo (día, mes y hora)
// ---------------------------------------------------------------------------

/** Con menos de dos barras no hay nada que comparar; con más de 31 (un mes de días) no se lee y queda la tabla. */
export const MIN_BARRAS = 2
export const MAX_BARRAS = 31
/**
 * Cuántos rótulos caben en el eje X. Cada rótulo no baja de su ancho ("30/11" son unos 30 px), así que con 30 barras
 * la fila de rótulos pasaría el ancho de la tarjeta y se saldría de la columna de su barra: con más barras que esto
 * se rotula una de cada varias, desde la primera. La barra sin rótulo sigue diciendo todo en el aviso del cursor.
 */
const MAX_ROTULOS = 14

/** Una barra del gráfico; es compatible con `BarDatum` de `@/components/ui`. */
export interface BarraVentas {
  /** La etiqueta completa del API: la del aviso al pasar el cursor. */
  mes: string
  /** La etiqueta del eje X; vacía en las barras que no se rotulan cuando hay muchas (ver `MAX_ROTULOS`). */
  corto: string
  /** El total del periodo para la altura de la barra, nunca negativo: uno con más devoluciones que ventas se dibuja sin barra. */
  ventas: number
  /** El total real del periodo, negativo o no: el que dice el aviso al pasar el cursor. */
  valor: number
}

/** La etiqueta corta del eje, sacada de la `clave` (la de `mes` sale de la etiqueta: «Dic 2026» -> «Dic»). */
function rotuloDelEje(agrupar: AgrupacionVentas, clave: string, etiqueta: string, claves: readonly string[]): string {
  // ¿Todas las claves coinciden con esta en ese tramo? (todas del mismo mes, o del mismo año)
  const todasIguales = (desde: number, hasta: number) => claves.every((c) => c.slice(desde, hasta) === clave.slice(desde, hasta))
  if (agrupar === 'hora') return clave === 'sin' ? 's/h' : `${clave}h`
  if (agrupar === 'dia') return todasIguales(0, 7) ? clave.slice(8, 10) : `${clave.slice(8, 10)}/${clave.slice(5, 7)}`
  const mes = etiqueta.split(' ')[0]
  return todasIguales(0, 4) ? mes : `${mes} ${clave.slice(2, 4)}`
}

/** Las barras de una vista por periodo, o null si no es una de ellas o no hay entre `MIN_BARRAS` y `MAX_BARRAS`. */
export function datosGrafico(
  agrupar: AgrupacionVentas,
  filas: readonly Pick<VentaGrupo, 'clave' | 'etiqueta' | 'total'>[],
): BarraVentas[] | null {
  if (vistaDe(agrupar).clase !== 'tiempo') return null
  if (filas.length < MIN_BARRAS || filas.length > MAX_BARRAS) return null
  // Sin ninguna barra con algo que dibujar no hay nada que comparar y el eje saldría «1, 1, 0»: queda la tabla.
  if (!filas.some((f) => f.total > 0)) return null
  const claves = filas.map((f) => String(f.clave))
  const paso = Math.ceil(filas.length / MAX_ROTULOS)
  return filas.map((f, i) => ({
    mes: f.etiqueta,
    corto: i % paso === 0 ? rotuloDelEje(agrupar, claves[i], f.etiqueta, claves) : '',
    ventas: Math.max(0, f.total),
    valor: f.total,
  }))
}
