// Reporte de ventas (pantalla de fiscalo): lo puro que usa la pantalla. Parámetros, filtros y chips (tarea 1),
// vistas, filas y listas (tarea 2) y datos del gráfico (tarea 7).
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-ventas-reporte.ts
import { qs } from '../src/api/qs.ts'
import type { FiltrosVentas } from '../src/api/types.ts'
import {
  ETIQUETA_FILTRO, NOMBRES_FILTRO, SIN_FILTROS, chipsDe, conFiltro, contarFiltros, parametrosDeVentas,
} from '../src/lib/ventasReporte.ts'

let fallos = 0
let total = 0
const igual = (desc: string, obtenido: unknown, esperado: unknown) => {
  total++
  const ok = JSON.stringify(obtenido) === JSON.stringify(esperado)
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}${ok ? '' : ` → ${JSON.stringify(obtenido)}, se esperaba ${JSON.stringify(esperado)}`}`)
}

const acme = { valor: '12', etiqueta: 'ACME' }
const ana = { valor: 'usr:3', etiqueta: 'Ana Pérez' }
const contado = { valor: '1', etiqueta: 'Contado' }
const e31 = { valor: 'E31', etiqueta: 'E31 · Crédito fiscal' }
const caja2 = { valor: '2', etiqueta: 'Caja 2' }
// Los cinco, puestos a propósito en otro orden: lo que sale no depende de cómo se armó el objeto.
const todos: FiltrosVentas = { caja: caja2, tipo: e31, forma_pago: contado, vendedor: ana, cliente: acme }
const consulta = (...a: Parameters<typeof parametrosDeVentas>) => qs({ ...parametrosDeVentas(...a) })

console.log('parametrosDeVentas')
igual('sin filtros: solo rango y vista', parametrosDeVentas('2026-12-01', '2026-12-09', 'documento', {}),
  { desde: '2026-12-01', hasta: '2026-12-09', agrupar: 'documento' })
igual('el query string de siempre no cambia', consulta('2026-12-01', '2026-12-09', 'documento', {}),
  '?desde=2026-12-01&hasta=2026-12-09&agrupar=documento')
igual('los cinco filtros salen en un orden fijo', consulta('2026-12-01', '2026-12-09', 'vendedor', todos),
  '?desde=2026-12-01&hasta=2026-12-09&agrupar=vendedor&cliente=12&vendedor=usr%3A3&forma_pago=1&tipo=E31&caja=2')
igual('la descarga lleva los mismos parámetros y el formato al final',
  qs({ ...parametrosDeVentas('2026-12-01', '2026-12-09', 'tipo', { caja: caja2 }), format: 'pdf' }),
  '?desde=2026-12-01&hasta=2026-12-09&agrupar=tipo&caja=2&format=pdf')
igual('un filtro con valor vacío no viaja', parametrosDeVentas('2026-12-01', '2026-12-09', 'dia', { cliente: { valor: '', etiqueta: '' } }),
  { desde: '2026-12-01', hasta: '2026-12-09', agrupar: 'dia' })

console.log('contarFiltros y conFiltro')
igual('sin filtros', contarFiltros(SIN_FILTROS), 0)
igual('cuenta los que tienen valor', contarFiltros({ cliente: acme, caja: caja2 }), 2)
igual('uno con valor vacío no cuenta', contarFiltros({ cliente: { valor: '', etiqueta: '' } }), 0)
const base: FiltrosVentas = { cliente: acme }
igual('conFiltro agrega uno', conFiltro(base, 'caja', caja2), { cliente: acme, caja: caja2 })
igual('conFiltro reemplaza el del mismo nombre', conFiltro(base, 'cliente', { valor: 'sin', etiqueta: 'Sin cliente (consumidor final)' }),
  { cliente: { valor: 'sin', etiqueta: 'Sin cliente (consumidor final)' } })
igual('conFiltro con null lo quita', conFiltro({ cliente: acme, caja: caja2 }, 'cliente', null), { caja: caja2 })
igual('conFiltro no toca el original', base, { cliente: acme })

console.log('chipsDe')
igual('sin filtros no hay chips', chipsDe({}), [])
igual('un chip por filtro, en el orden del encabezado de las descargas', chipsDe(todos).map((c) => c.texto),
  ['Cliente: ACME', 'Vendedor: Ana Pérez', 'Forma de pago: Contado', 'Tipo: E31 · Crédito fiscal', 'Caja: Caja 2'])
igual('quitar un chip deja los demás', chipsDe({ cliente: acme, caja: caja2 })[0].sin, { caja: caja2 })
igual('los nombres de los filtros', NOMBRES_FILTRO, ['cliente', 'vendedor', 'forma_pago', 'tipo', 'caja'])
igual('la etiqueta de cada filtro', NOMBRES_FILTRO.map((n) => ETIQUETA_FILTRO[n]), ['Cliente', 'Vendedor', 'Forma de pago', 'Tipo', 'Caja'])

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
