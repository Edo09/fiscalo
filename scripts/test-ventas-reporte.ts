// Reporte de ventas (pantalla de fiscalo): lo puro que usa la pantalla. Parámetros, filtros y chips (tarea 1),
// vistas, filas y listas (tarea 2) y datos del gráfico (tarea 7).
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-ventas-reporte.ts
import { qs } from '../src/api/qs.ts'
import type { AgrupacionVentas, FiltrosVentas } from '../src/api/types.ts'
import {
  CLAVES_DE_CUADRE, ETIQUETA_FILTRO, FORMAS_PAGO, MAX_BARRAS, NOMBRES_FILTRO, SIN_CAJA, SIN_CLIENTE, SIN_FILTROS, TIPOS_COMPROBANTE,
  VISTAS, VISTAS_MAS, VISTAS_PRINCIPALES, cajaVisible, chipsDe, conFiltro, contarFiltros, datosGrafico, esFilaDeCuadre, filtroDeFila,
  estadoDeLaPantalla, fmtFecha, opcionesDeFilas, parametrosDeVentas, respuestaEsDeLaConsulta, respuestaEsDeLaVista, textoUnidades,
  vistaDe, vistaMasActiva,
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

console.log('vistas y pestañas')
igual('las doce, sin repetir', [VISTAS.length, new Set(VISTAS.map((v) => v.id)).size], [12, 12])
igual('pestañas, en este orden', VISTAS_PRINCIPALES.map((v) => v.id), ['documento', 'cliente', 'vendedor', 'producto', 'categoria'])
igual('«Más», en este orden', VISTAS_MAS.map((v) => v.id), ['forma_pago', 'tipo', 'caja', 'usuario', 'dia', 'mes', 'hora'])
igual('texto de las pestañas', VISTAS_PRINCIPALES.map((v) => v.etiqueta), ['Detalle', 'Cliente', 'Vendedor', 'Producto', 'Categoría'])
igual('texto de «Más»', VISTAS_MAS.map((v) => v.etiqueta), ['Forma de pago', 'Tipo de comprobante', 'Caja', 'Usuario', 'Día', 'Mes', 'Hora del día'])
igual('títulos de la página', VISTAS.map((v) => v.titulo), [
  'Ventas', 'Ventas por cliente', 'Ventas por vendedor', 'Ventas por producto', 'Ventas por categoría', 'Ventas por forma de pago',
  'Ventas por tipo de comprobante', 'Ventas por caja', 'Ventas por usuario (quien digitó)', 'Ventas por día', 'Ventas por mes', 'Ventas por hora'])
igual('clase de cada vista', VISTAS.map((v) => v.clase),
  ['detalle', 'grupo', 'grupo', 'linea', 'linea', 'grupo', 'grupo', 'grupo', 'grupo', 'tiempo', 'tiempo', 'tiempo'])
igual('qué filtro aplica tocar una fila', VISTAS.filter((v) => v.filtro).map((v) => [v.id, v.filtro]),
  [['cliente', 'cliente'], ['vendedor', 'vendedor'], ['forma_pago', 'forma_pago'], ['tipo', 'tipo'], ['caja', 'caja']])
igual('vistaDe', [vistaDe('hora').etiqueta, vistaDe('documento').titulo], ['Hora del día', 'Ventas'])
igual('«Más» activo: la vista de «Más» o nada', [vistaMasActiva('hora')?.id, vistaMasActiva('cliente')], ['hora', null])

console.log('la respuesta es de la pestaña')
igual('la misma vista', respuestaEsDeLaVista('cliente', { agrupar: 'cliente' }), true)
igual('la respuesta de la pestaña anterior no vale (keepPrevious la deja hasta que llega la nueva)',
  respuestaEsDeLaVista('cliente', { agrupar: 'documento' }), false)
igual('sin respuesta no hay nada', respuestaEsDeLaVista('cliente', null), false)

console.log('filtroDeFila (tocar una fila)')
igual('cliente con id', filtroDeFila('cliente', { clave: 12, etiqueta: 'ACME' }), { nombre: 'cliente', valor: { valor: '12', etiqueta: 'ACME' } })
igual('cliente sin id (consumidor final, agrupado por nombre) aplica sin',
  filtroDeFila('cliente', { clave: null, etiqueta: 'Consumidor Final' }), { nombre: 'cliente', valor: SIN_CLIENTE })
igual('vendedor: la clave tal cual', filtroDeFila('vendedor', { clave: 'pos:7', etiqueta: 'Luis' }), { nombre: 'vendedor', valor: { valor: 'pos:7', etiqueta: 'Luis' } })
igual('forma de pago: el número como texto', filtroDeFila('forma_pago', { clave: 2, etiqueta: 'Crédito' }), { nombre: 'forma_pago', valor: { valor: '2', etiqueta: 'Crédito' } })
igual('tipo', filtroDeFila('tipo', { clave: 'Simple', etiqueta: 'Factura simple' }), { nombre: 'tipo', valor: { valor: 'Simple', etiqueta: 'Factura simple' } })
igual('caja fuera del POS', filtroDeFila('caja', { clave: 'sin', etiqueta: SIN_CAJA }), { nombre: 'caja', valor: { valor: 'sin', etiqueta: SIN_CAJA } })
igual('las vistas sin filtro no aplican nada',
  (['documento', 'usuario', 'dia', 'mes', 'hora', 'producto', 'categoria'] as const).map((v) => filtroDeFila(v, { clave: 1, etiqueta: 'x' })),
  [null, null, null, null, null, null, null])
igual('una clave nula fuera de Cliente no se puede filtrar', filtroDeFila('vendedor', { clave: null, etiqueta: 'x' }), null)

console.log('opcionesDeFilas (las listas del panel)')
const filasCliente = [
  { clave: 5, etiqueta: 'zeta SRL' }, { clave: null, etiqueta: 'Consumidor Final' }, { clave: 9, etiqueta: 'Álvarez' },
  { clave: null, etiqueta: 'Juan (sin registrar)' }, { clave: 7, etiqueta: 'beto' },
]
igual('clientes: por nombre sin distinguir mayúsculas ni tildes, y «sin» una sola vez y al final',
  opcionesDeFilas(filasCliente, 'cliente').map((o) => o.valor), ['9', '7', '5', 'sin'])
igual('la cubeta sin lleva la etiqueta del API', opcionesDeFilas(filasCliente, 'cliente').slice(-1), [SIN_CLIENTE])
const filasVendedor = [{ clave: 'usr:3', etiqueta: 'Ana Pérez' }, { clave: 'sin', etiqueta: 'Sin vendedor' }, { clave: 'pos:7', etiqueta: 'Luis' }]
igual('vendedores: la clave es el valor; sin al final', opcionesDeFilas(filasVendedor, 'vendedor'),
  [{ valor: 'usr:3', etiqueta: 'Ana Pérez' }, { valor: 'pos:7', etiqueta: 'Luis' }, { valor: 'sin', etiqueta: 'Sin vendedor' }])
igual('cajas', opcionesDeFilas([{ clave: 'sin', etiqueta: SIN_CAJA }, { clave: '2', etiqueta: 'Caja 2' }, { clave: '1', etiqueta: 'Caja 1' }], 'caja').map((o) => o.valor),
  ['1', '2', 'sin'])
igual('el filtro aplicado sigue en la lista aunque el rango nuevo no lo traiga',
  opcionesDeFilas(filasVendedor, 'vendedor', { valor: 'usr:99', etiqueta: 'Marta' }).map((o) => o.valor), ['usr:3', 'pos:7', 'usr:99', 'sin'])
igual('si el aplicado ya está no se repite', opcionesDeFilas(filasVendedor, 'vendedor', { valor: 'pos:7', etiqueta: 'Luis' }).length, 3)
igual('sin filas, solo el aplicado', opcionesDeFilas([], 'caja', { valor: '2', etiqueta: 'Caja 2' }), [{ valor: '2', etiqueta: 'Caja 2' }])
igual('sin filas ni aplicado, nada', opcionesDeFilas([], 'caja'), [])

console.log('listas fijas')
igual('formas de pago', FORMAS_PAGO.map((o) => `${o.valor}=${o.etiqueta}`), ['1=Contado', '2=Crédito', '3=Gratuito', '4=Permuta', '5=Otros'])
igual('tipos de comprobante', TIPOS_COMPROBANTE.map((o) => o.valor), ['E31', 'E32', 'E33', 'E34', 'E44', 'E45', 'E46', 'Simple'])
igual('texto de E31 y de la simple', [TIPOS_COMPROBANTE[0].etiqueta, TIPOS_COMPROBANTE[7].etiqueta], ['E31 · Crédito fiscal', 'Factura simple'])
igual('«sin cliente»', SIN_CLIENTE, { valor: 'sin', etiqueta: 'Sin cliente (consumidor final)' })

console.log('filas de cuadre y unidades')
igual('las cuatro claves', CLAVES_DE_CUADRE, ['libre', 'nc_sin_producto', 'sin_lineas', 'ajustes'])
igual('en producto y categoría', [esFilaDeCuadre('producto', 'libre'), esFilaDeCuadre('categoria', 'ajustes'), esFilaDeCuadre('producto', 'sin_lineas'), esFilaDeCuadre('producto', 'nc_sin_producto')], [true, true, true, true])
igual('un producto o una categoría de verdad no', [esFilaDeCuadre('producto', '15'), esFilaDeCuadre('categoria', 'sin'), esFilaDeCuadre('producto', null)], [false, false, false])
igual('en otras vistas la misma clave no es de cuadre', esFilaDeCuadre('cliente', 'libre'), false)
igual('unidades con decimales y con signo', [textoUnidades('producto', { clave: '15', unidades: 26.5 }), textoUnidades('categoria', { clave: '3', unidades: -2 })], ['26.5', '-2'])
igual('cuadre sin unidades: raya', [textoUnidades('producto', { clave: 'sin_lineas', unidades: 0 }), textoUnidades('producto', { clave: 'ajustes', unidades: 0 })], ['—', '—'])
igual('la línea libre sí tiene cantidad', textoUnidades('producto', { clave: 'libre', unidades: 3 }), '3')
igual('un producto real con 0 unidades muestra 0, no raya', textoUnidades('producto', { clave: '15', unidades: 0 }), '0')

console.log('cajaVisible y fmtFecha')
igual('una caja real se muestra', cajaVisible('Caja 2'), 'Caja 2')
igual('fuera del POS o vacía no se muestra', [cajaVisible(SIN_CAJA), cajaVisible(''), cajaVisible(undefined), cajaVisible(null)], [null, null, null, null])
igual('fecha con hora', fmtFecha('2026-09-05 14:30:00'), '05/09/2026')
igual('solo fecha', fmtFecha('2026-12-01'), '01/12/2026')
igual('vacía o mal formada', [fmtFecha(''), fmtFecha('xx')], ['—', '—'])

console.log('datosGrafico')
const horas = [
  { clave: '09', etiqueta: '09:00–09:59', total: 100 }, { clave: '14', etiqueta: '14:00–14:59', total: 250.5 },
  { clave: 'sin', etiqueta: 'Sin hora registrada', total: 40 },
]
igual('hora: 14h, sin = s/h, y el aviso con la etiqueta completa', datosGrafico('hora', horas)?.map((b) => [b.corto, b.mes, b.ventas]),
  [['09h', '09:00–09:59', 100], ['14h', '14:00–14:59', 250.5], ['s/h', 'Sin hora registrada', 40]])
const dias = ['2026-12-01', '2026-12-02', '2026-12-05'].map((c) => ({ clave: c, etiqueta: `${c.slice(8)}/${c.slice(5, 7)}/${c.slice(0, 4)}`, total: 10 }))
igual('día en un mismo mes: solo el día', datosGrafico('dia', dias)?.map((b) => b.corto), ['01', '02', '05'])
igual('día que cruza de mes: día/mes',
  datosGrafico('dia', [{ clave: '2026-11-30', etiqueta: '30/11/2026', total: 1 }, { clave: '2026-12-01', etiqueta: '01/12/2026', total: 2 }])?.map((b) => b.corto),
  ['30/11', '01/12'])
igual('mes en un mismo año: solo el mes',
  datosGrafico('mes', [{ clave: '2026-11', etiqueta: 'Nov 2026', total: 5 }, { clave: '2026-12', etiqueta: 'Dic 2026', total: 7 }])?.map((b) => b.corto), ['Nov', 'Dic'])
igual('mes que cruza de año: mes y año corto',
  datosGrafico('mes', [{ clave: '2025-12', etiqueta: 'Dic 2025', total: 1 }, { clave: '2026-01', etiqueta: 'Ene 2026', total: 2 }])?.map((b) => b.corto), ['Dic 25', 'Ene 26'])
const barras = (cuantas: number) => Array.from({ length: cuantas }, (_, i) => ({ clave: String(i).padStart(2, '0'), etiqueta: `h${i}`, total: i }))
igual('sin filas no hay gráfico', datosGrafico('hora', []), null)
igual('una sola barra no se dibuja', datosGrafico('hora', barras(1)), null)
igual('dos barras sí', datosGrafico('hora', barras(2))?.length, 2)
igual('el tope: MAX_BARRAS entra y una más no', [MAX_BARRAS, datosGrafico('hora', barras(MAX_BARRAS))?.length, datosGrafico('hora', barras(MAX_BARRAS + 1))], [31, 31, null])
igual('las vistas que no son de tiempo no llevan gráfico', [datosGrafico('cliente', barras(5)), datosGrafico('producto', barras(5)), datosGrafico('documento', barras(5))], [null, null, null])
igual('un total negativo se dibuja sin barra, no hacia abajo',
  datosGrafico('mes', [{ clave: '2026-11', etiqueta: 'Nov 2026', total: -30 }, { clave: '2026-12', etiqueta: 'Dic 2026', total: 70 }])?.map((b) => b.ventas), [0, 70])

console.log('datosGrafico: el eje con muchas barras')
const treinta = Array.from({ length: 30 }, (_, i) => {
  const d = String(i + 1).padStart(2, '0')
  return { clave: `2026-11-${d}`, etiqueta: `${d}/11/2026`, total: 1 }
})
const rotulos = (n: number) => datosGrafico('dia', treinta.slice(0, n))?.map((b) => b.corto)
igual('hasta 14 barras todas llevan rótulo', rotulos(14)?.every((c) => c !== ''), true)
igual('con 30 solo se rotula una de cada tres, desde la primera (si no, el eje se sale de la tarjeta)',
  rotulos(30)?.filter((c) => c !== ''), ['01', '04', '07', '10', '13', '16', '19', '22', '25', '28'])
igual('la barra sin rótulo conserva el aviso completo', datosGrafico('dia', treinta)?.[1].mes, '02/11/2026')

console.log('datosGrafico: el total real y las barras que no existen')
const dosMeses = (a: number, b: number) => [
  { clave: '2026-11', etiqueta: 'Nov 2026', total: a }, { clave: '2026-12', etiqueta: 'Dic 2026', total: b },
]
igual('el aviso lleva el total real aunque la barra no se dibuje',
  datosGrafico('mes', dosMeses(-30, 70))?.map((b) => [b.ventas, b.valor]), [[0, -30], [70, 70]])
igual('sin ninguna barra con total positivo no hay gráfico (el eje diría 1, 1, 0)',
  [datosGrafico('mes', dosMeses(-30, 0)), datosGrafico('mes', dosMeses(0, 0)), datosGrafico('mes', dosMeses(-30, -5))], [null, null, null])
igual('con una sola barra positiva sí hay gráfico', datosGrafico('mes', dosMeses(-30, 5))?.length, 2)

console.log('respuestaEsDeLaConsulta')
// Lo que se pidió y lo que llegó. La respuesta trae `desde`, `hasta` y los `filtros` que el API aplicó.
const pedido = (agrupar: AgrupacionVentas, filtros: FiltrosVentas = {}) => parametrosDeVentas('2026-12-01', '2026-12-09', agrupar, filtros)
const llego = (agrupar: AgrupacionVentas, filtros: FiltrosVentas = {}, cantidad = 3, desde = '2026-12-01') =>
  ({ agrupar, desde, hasta: '2026-12-09', filtros, totales: { cantidad } })
igual('mismo rango y sin filtros: es la respuesta pedida', respuestaEsDeLaConsulta(pedido('cliente'), llego('cliente')), true)
igual('la vista no cuenta: los totales son los mismos en todas',
  respuestaEsDeLaConsulta(pedido('vendedor', { vendedor: ana }), llego('cliente', { vendedor: ana })), true)
igual('se puso un filtro y la respuesta es de antes: no es la pedida',
  respuestaEsDeLaConsulta(pedido('cliente', { vendedor: ana }), llego('cliente')), false)
igual('se quitó un filtro y la respuesta todavía lo trae: no es la pedida',
  respuestaEsDeLaConsulta(pedido('cliente'), llego('cliente', { caja: caja2 })), false)
igual('otro valor del mismo filtro',
  respuestaEsDeLaConsulta(pedido('cliente', { caja: caja2 }), llego('cliente', { caja: { valor: '3', etiqueta: 'Caja 3' } })), false)
igual('la etiqueta no cuenta, solo el valor',
  respuestaEsDeLaConsulta(pedido('cliente', { caja: caja2 }), llego('cliente', { caja: { valor: '2', etiqueta: 'Caja principal' } })), true)
igual('otro rango', respuestaEsDeLaConsulta(pedido('cliente'), llego('cliente', {}, 3, '2026-11-01')), false)
igual('sin respuesta', respuestaEsDeLaConsulta(pedido('cliente'), null), false)
igual('un API viejo no manda `filtros`: no revienta',
  respuestaEsDeLaConsulta(pedido('cliente'), { desde: '2026-12-01', hasta: '2026-12-09' } as never), true)

console.log('estadoDeLaPantalla')
type Llego = ReturnType<typeof llego>
// `filtros`: los que se piden ahora. `respuesta`: lo que hay en pantalla, que con `keepPrevious` puede ser de antes.
const estado = (
  agrupar: AgrupacionVentas,
  o: { error?: string | null; consultando?: boolean; filtros?: FiltrosVentas; respuesta?: Llego | null } = {},
) => estadoDeLaPantalla({
  error: o.error ?? null, consultando: o.consultando ?? false, agrupar, params: pedido(agrupar, o.filtros), respuesta: o.respuesta ?? null,
})
igual('un error manda, aunque quede una respuesta vieja',
  estado('cliente', { error: 'No se pudo', respuesta: llego('cliente') }), { cuerpo: 'error', atenuada: false })
igual('sin respuesta: carga', estado('cliente'), { cuerpo: 'carga', atenuada: false })
igual('la respuesta de otra pestaña no se pinta bajo la pestaña nueva',
  estado('vendedor', { consultando: true, respuesta: llego('cliente') }), { cuerpo: 'carga', atenuada: false })
igual('cada vista pinta la tabla de su clase',
  (['documento', 'producto', 'categoria', 'vendedor', 'dia'] as const).map((v) => estado(v, { respuesta: llego(v) }).cuerpo),
  ['detalle', 'lineas', 'lineas', 'grupos', 'grupos'])
igual('sin documentos: vacío', estado('cliente', { respuesta: llego('cliente', {}, 0) }), { cuerpo: 'vacio', atenuada: false })
igual('el vacío de antes no se da por el de la consulta nueva («Quitar filtros»)',
  estado('cliente', { consultando: true, respuesta: llego('cliente', { caja: caja2 }, 0) }), { cuerpo: 'carga', atenuada: true })
igual('cambió un filtro: la tabla de antes se ve, atenuada, hasta que llegue la nueva',
  estado('cliente', { consultando: true, filtros: { vendedor: ana }, respuesta: llego('cliente') }), { cuerpo: 'grupos', atenuada: true })
igual('un filtro y la vista cambian a la vez (tocar una fila): carga, con las cifras de antes atenuadas',
  estado('documento', { consultando: true, filtros: { vendedor: ana }, respuesta: llego('vendedor') }), { cuerpo: 'carga', atenuada: true })
igual('una consulta que ya terminó no se atenúa aunque la respuesta no coincida (la fecha vacía que el API completa)',
  estado('cliente', { filtros: { vendedor: ana }, respuesta: llego('cliente') }), { cuerpo: 'grupos', atenuada: false })
igual('recargar lo mismo no atenúa (sin parpadeo al volver a la ventana)',
  estado('cliente', { consultando: true, respuesta: llego('cliente') }), { cuerpo: 'grupos', atenuada: false })

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
