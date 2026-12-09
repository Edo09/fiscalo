// Reporte de ventas (pantalla de fiscalo): todo lo que se decide sin pantalla. Parámetros y filtros, vistas y
// pestañas, qué filtro aplica tocar una fila, las listas del panel, las filas de cuadre y los datos del gráfico.
//
// Es un módulo puro y lo prueba `node scripts/test-ventas-reporte.ts`: Node no resuelve el alias `@/…`, así que
// aquí no se importa nada de valor desde él (lo de valor va relativo y con extensión) y los tipos van con
// `import type`, que Node borra.
import type { VentasParams } from '../api/reportes.ts'
import type { AgrupacionVentas, FiltroVentasValor, FiltrosVentas, NombreFiltroVentas } from '../api/types.ts'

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
