// Lista de Productos y servicios: lo puro que usa la pantalla. Primero el query string de GET /api/products
// (src/api/productosQuery.ts) y, en las tareas siguientes, el modelo de la lista (src/lib/productosLista.ts).
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-productos-lista.ts
import { productListQuery } from '../src/api/productosQuery.ts'
import {
  FILTROS_INICIALES, PAGE_SIZES, alternarSeleccion, chipsDe, conFiltros, conLista, contarFiltros, esVistaInicial, esVistaPorReabastecer,
  estadoCasillaCabecera, idsQueCambian, llevaSello, ordenSiguiente, paginaTrasCambio, parametrosDeLista, precioDeLista,
  paginaSegunRespuesta, respuestaContradice, respuestaVigente, resumenLote, seleccionarPagina, subtituloConteo, vistaPorReabastecer,
  type ExistenciaFiltro, type FaltaFiltro, type TipoFiltro, type VistaProductos,
} from '../src/lib/productosLista.ts'

let fallos = 0
let total = 0
const igual = (desc: string, obtenido: unknown, esperado: unknown) => {
  total++
  const ok = JSON.stringify(obtenido) === JSON.stringify(esperado)
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}${ok ? '' : ` → ${JSON.stringify(obtenido)}, se esperaba ${JSON.stringify(esperado)}`}`)
}

console.log('productListQuery')
igual('sin filtros: como antes', productListQuery({ page: 1, pageSize: 100, query: 'ab', categoryId: 5 }), '?page=1&pageSize=100&query=ab&category_id=5')
igual('solo pageSize', productListQuery({ pageSize: 100 }), '?pageSize=100')
igual('todo junto', productListQuery({ page: 2, pageSize: 25, query: 'ab', categoryId: 5, activo: 1, tipo: ['bien'], existencia: ['agotado', 'bajo'], falta: ['sku'], warehouseId: 3, sort: 'precio', dir: 'desc', lista: 2 }),
  '?page=2&pageSize=25&query=ab&category_id=5&activo=1&tipo=bien&existencia=agotado%2Cbajo&falta=sku&warehouse_id=3&sort=precio&dir=desc&lista=2')
igual('arreglos vacios no viajan', productListQuery({ tipo: [], existencia: [], falta: [] }), '')
igual('activo 0 viaja', productListQuery({ activo: 0 }), '?activo=0')
igual('dir y lista sin sort no viajan', productListQuery({ dir: 'desc', lista: 3 }), '')
igual('lista solo con sort=precio', productListQuery({ sort: 'nombre', dir: 'asc', lista: 3 }), '?sort=nombre&dir=asc')

const arr = (s: ReadonlySet<number>) => [...s].sort((a, b) => a - b)
const v0: VistaProductos = { filtros: FILTROS_INICIALES, busqueda: '', orden: null, lista: 1, page: 1, pageSize: 25 }

console.log('vista y filtros')
igual('filtros iniciales', FILTROS_INICIALES, { estado: 'activos', tipos: [], existencia: [], falta: [], categoryId: null, warehouseId: null })
igual('la vista inicial lo es', [esVistaInicial(FILTROS_INICIALES), esVistaInicial({ ...FILTROS_INICIALES, tipos: ['bien'] })], [true, false])
igual('cuenta grupos distintos', [contarFiltros(FILTROS_INICIALES), contarFiltros({ ...FILTROS_INICIALES, estado: 'todos' }), contarFiltros({ ...FILTROS_INICIALES, existencia: ['bajo', 'agotado'], categoryId: 7 })], [0, 1, 2])
igual('parametros de la vista inicial', parametrosDeLista(v0), { page: 1, pageSize: 25, activo: 1 })
igual('busqueda, inactivos, tipo y precio de la lista 3', parametrosDeLista({ ...v0, busqueda: '  gaza ', filtros: { ...FILTROS_INICIALES, estado: 'inactivos', tipos: ['servicio'] }, orden: { campo: 'precio', dir: 'desc' }, lista: 3 }),
  { page: 1, pageSize: 25, query: 'gaza', activo: 0, tipo: ['servicio'], sort: 'precio', dir: 'desc', lista: 3 })
igual('estado todos sin activo; orden por nombre sin lista', parametrosDeLista({ ...v0, filtros: { ...FILTROS_INICIALES, estado: 'todos', categoryId: 5, warehouseId: 2 }, orden: { campo: 'nombre', dir: 'asc' }, lista: 4 }),
  { page: 1, pageSize: 25, categoryId: 5, warehouseId: 2, sort: 'nombre', dir: 'asc' })
igual('vista por reabastecer', vistaPorReabastecer({ ...v0, busqueda: 'x', page: 4, lista: 2 }), { ...v0, lista: 2, filtros: { ...FILTROS_INICIALES, existencia: ['agotado', 'bajo'] } })
igual('es la vista por reabastecer', [esVistaPorReabastecer(vistaPorReabastecer(v0).filtros, ''), esVistaPorReabastecer(vistaPorReabastecer(v0).filtros, 'x'), esVistaPorReabastecer(FILTROS_INICIALES, '')], [true, false, false])

console.log('chips')
const nombres = { categorias: new Map([[7, 'Descartables']]), almacenes: new Map<number, string>() }
igual('chip inicial', chipsDe(FILTROS_INICIALES, nombres).map((c) => [c.clave, c.etiqueta]), [['estado', 'Estado: Activos']])
const f1 = { ...FILTROS_INICIALES, tipos: ['bien'] as TipoFiltro[], existencia: ['bajo', 'agotado'] as ExistenciaFiltro[], falta: ['sku', 'categoria'] as FaltaFiltro[], categoryId: 7, warehouseId: 9 }
igual('chips en orden y con sus nombres', chipsDe(f1, nombres).map((c) => c.etiqueta),
  ['Estado: Activos', 'Tipo: Producto', 'Existencia: Agotado, Bajo', 'Falta información: Sin SKU, Sin categoría', 'Categoría: Descartables', 'Almacén #9'])
igual('quitar el chip de existencia', chipsDe(f1, nombres).find((c) => c.clave === 'existencia')?.sin.existencia, [])
igual('quitar el chip de estado muestra todos', chipsDe(FILTROS_INICIALES, nombres)[0].sin.estado, 'todos')

console.log('orden y precio')
const o1 = ordenSiguiente(null, 'nombre')
igual('ciclo del orden', [o1, ordenSiguiente(o1, 'nombre'), ordenSiguiente(ordenSiguiente(o1, 'nombre'), 'nombre'), ordenSiguiente({ campo: 'nombre', dir: 'desc' }, 'costo')],
  [{ campo: 'nombre', dir: 'asc' }, { campo: 'nombre', dir: 'desc' }, null, { campo: 'costo', dir: 'asc' }])
const p350 = { precio: 350, otrosPrecios: [null, 400, 0] } as const
igual('precio de cada lista', ([1, 2, 3, 4] as const).map((n) => precioDeLista(p350, n)), [350, null, 400, null])
igual('precio 0 en la lista 1 no se ofrece', precioDeLista({ precio: 0, otrosPrecios: [null, null, null] }, 1), null)
igual('sello solo para lo que se sale de lo normal', ['Bajo', 'Agotado', 'Inactivo', 'Disponible'].map(llevaSello), [true, true, true, false])

console.log('paginas y seleccion')
igual('pagina tras un cambio', [paginaTrasCambio(3, 40, 25), paginaTrasCambio(3, 0, 25), paginaTrasCambio(1, 80, 25), paginaTrasCambio(5, 80, 25)], [2, 1, 1, 4])
igual('alternar', [arr(alternarSeleccion(new Set([1]), 1)), arr(alternarSeleccion(new Set([1]), 2))], [[], [1, 2]])
igual('seleccionar la pagina', [arr(seleccionarPagina(new Set([9]), [1, 2], true)), arr(seleccionarPagina(new Set([9, 1, 2]), [1, 2], false))], [[1, 2, 9], [9]])
igual('casilla de la cabecera', [new Set<number>(), new Set([1]), new Set([1, 2, 5])].map((s) => estadoCasillaCabecera(s, [1, 2])), ['ninguna', 'algunas', 'todas'])

console.log('la pagina tras un cambio de la vista')
const ftipo = { ...FILTROS_INICIALES, tipos: ['bien'] as TipoFiltro[] }
const en2: VistaProductos = { ...v0, page: 2, pageSize: 10, busqueda: 'gaza', orden: { campo: 'nombre', dir: 'asc' }, lista: 3 }
igual('aplicar filtros deja la pagina donde esta', conFiltros({ ...v0, page: 2 }, ftipo), { ...v0, page: 2, filtros: ftipo })
igual('aplicar filtros no toca busqueda, orden, lista ni tamano de pagina', conFiltros(en2, ftipo), { ...en2, filtros: ftipo })
igual('quitar un chip (filtros sin ese grupo) tambien deja la pagina', conFiltros({ ...v0, filtros: ftipo, page: 3 }, FILTROS_INICIALES).page, 3)
igual('la lista de precios de una vista que no se ordena por precio: la pagina se queda (las filas son las mismas)', conLista({ ...v0, page: 3 }, 2), { ...v0, page: 3, lista: 2 })
igual('lo mismo con otro orden', conLista({ ...v0, page: 3, orden: { campo: 'costo', dir: 'desc' } }, 4).page, 3)
igual('ordenando por precio la lista cambia el orden: vuelve a la pagina 1', conLista({ ...v0, page: 3, orden: { campo: 'precio', dir: 'asc' } }, 2), { ...v0, page: 1, lista: 2, orden: { campo: 'precio', dir: 'asc' } })

console.log('la pagina que se pide frente a la respuesta de esa consulta')
igual('sin respuesta todavia no hay nada que juzgar', [paginaSegunRespuesta(3, 25, undefined, false), paginaSegunRespuesta(3, 25, undefined, true)], [{ pagina: 3, revalidando: false }, { pagina: 3, revalidando: false }])
igual('una pagina que existe se queda, asentada o no', [paginaSegunRespuesta(2, 25, { total: 40 }, false), paginaSegunRespuesta(2, 25, { total: 40 }, true)], [{ pagina: 2, revalidando: false }, { pagina: 2, revalidando: false }])
igual('una pagina que ya no existe pasa a la ultima cuando la respuesta esta asentada', [paginaSegunRespuesta(3, 25, { total: 40 }, false), paginaSegunRespuesta(6, 25, { total: 125 }, false)], [{ pagina: 2, revalidando: false }, { pagina: 5, revalidando: false }])
igual('sin ningun resultado, a la 1; un total que no viene cuenta como 0', [paginaSegunRespuesta(2, 25, { total: 0 }, false), paginaSegunRespuesta(2, 25, {}, false), paginaSegunRespuesta(2, 25, { total: null }, false)], [{ pagina: 1, revalidando: false }, { pagina: 1, revalidando: false }, { pagina: 1, revalidando: false }])
igual('una respuesta guardada que se esta pidiendo de nuevo no decide (el total pudo crecer): la pagina se queda y se espera', paginaSegunRespuesta(6, 25, { total: 125 }, true), { pagina: 6, revalidando: true })
// paginaTrasCambio se llama al pintar: tiene que converger (nunca sube una pagina que ya es valida ni da una menor que 1, y repetirla no cambia nada).
{
  let malas = 0
  for (const pageSize of PAGE_SIZES) {
    for (let total = 0; total <= 260; total += 7) {
      for (let page = -2; page <= 14; page++) {
        const p = paginaTrasCambio(page, total, pageSize)
        if (p < 1 || paginaTrasCambio(p, total, pageSize) !== p || (page >= 1 && p > page)) malas++
      }
    }
  }
  igual('paginaTrasCambio: nunca menos de 1, nunca sube una pagina y es idempotente', malas, 0)
}

console.log('subtitulo')
igual('vista inicial: los que se cuentan son los activos', [subtituloConteo(true, 126), subtituloConteo(true, 1), subtituloConteo(true, 0)], ['126 artículos activos', '1 artículo activo', '0 artículos activos'])
igual('con filtros o busqueda: resultados', [subtituloConteo(false, 14), subtituloConteo(false, 1), subtituloConteo(false, 0)], ['14 resultados', '1 resultado', '0 resultados'])

console.log('resumen del lote')
igual('todo bien', resumenLote({ ok: [1, 2, 3], fallidos: [] }, 'eliminar').texto, '3 productos eliminados.')
igual('mixto', resumenLote({ ok: [1], fallidos: [{ id: 2, error: 'x' }, { id: 3, error: 'y' }] }, 'eliminar').texto, '1 producto eliminado. 2 no se pudieron eliminar.')
igual('nada se pudo', [resumenLote({ ok: [], fallidos: [{ id: 2, error: 'x' }] }, 'eliminar').texto, resumenLote({ ok: [], fallidos: [{ id: 2, error: 'x' }, { id: 3, error: 'y' }] }, 'eliminar').texto],
  ['No se pudo eliminar el producto.', 'No se pudo eliminar ningún producto.'])
igual('otros verbos', [resumenLote({ ok: [4, 5], fallidos: [] }, 'desactivar').texto, resumenLote({ ok: [4], fallidos: [] }, 'categoria').texto, resumenLote({ ok: [4], fallidos: [] }, 'activar').texto],
  ['2 productos desactivados.', '1 producto actualizado.', '1 producto activado.'])
igual('lo hecho y lo fallido se cuentan', ((r) => [r.hechos, r.fallidos.map((x) => x.id)])(resumenLote({ ok: [1], fallidos: [{ id: 2, error: 'x' }] }, 'eliminar')), [1, [2]])

console.log('respuestaContradice')
igual('activos con una fila inactiva', respuestaContradice(FILTROS_INICIALES, [{ activo: 1 }, { activo: 0 }]), true)
igual('activos y todas activas', respuestaContradice(FILTROS_INICIALES, [{ activo: true }, { activo: '1' }]), false)
igual('filas sin activo no contradicen', respuestaContradice(FILTROS_INICIALES, [{}]), false)
igual('inactivos con una fila activa', respuestaContradice({ ...FILTROS_INICIALES, estado: 'inactivos' }, [{ activo: 1 }]), true)
igual('todos nunca contradice', respuestaContradice({ ...FILTROS_INICIALES, estado: 'todos' }, [{ activo: 0 }, { activo: 1 }]), false)

// Un servidor anterior a los filtros los ignora todos, no solo Estado: la guarda mira cada grupo con lo que trae la fila cruda.
// Nunca debe dar una falsa alarma en un servidor al día: lo que la fila no trae no se juzga, y la existencia se mira con las reglas
// que valen en los dos modos del interruptor "Bloquear ventas sin existencia" (en el estricto un Bien sin existencia es Agotado).
console.log('respuestaContradice: los demas filtros')
const TODOS = { ...FILTROS_INICIALES, estado: 'todos' as const }
const con = (c: Partial<typeof FILTROS_INICIALES>) => ({ ...TODOS, ...c })
igual('tipo: un servicio donde se pidieron bienes', respuestaContradice(con({ tipos: ['bien'] }), [{ indicador_bien_servicio: 1 }, { indicador_bien_servicio: '2' }]), true)
igual('tipo: lo pedido, lo que no se sabe y los dos tipos no contradicen', [
  respuestaContradice(con({ tipos: ['bien'] }), [{ indicador_bien_servicio: 1 }, {}]),
  respuestaContradice(con({ tipos: ['bien', 'servicio'] }), [{ indicador_bien_servicio: 2 }]),
], [false, false])
igual('falta SKU: con SKU contradice; vacio, solo espacios, NULL y sin dato no', [
  respuestaContradice(con({ falta: ['sku'] }), [{ sku: 'A-1' }]),
  respuestaContradice(con({ falta: ['sku'] }), [{ sku: '' }, { sku: '   ' }, { sku: null }, {}]),
], [true, false])
igual('falta categoria: con categoria contradice; sin ella no', [
  respuestaContradice(con({ falta: ['categoria'] }), [{ category_id: 3 }]),
  respuestaContradice(con({ falta: ['categoria'] }), [{ category_id: null }]),
], [true, false])
igual('falta costo: con costo contradice; 0, "0.00" y NULL no', [
  respuestaContradice(con({ falta: ['costo'] }), [{ costo: '12.50' }]),
  respuestaContradice(con({ falta: ['costo'] }), [{ costo: 0 }, { costo: '0.00' }, { costo: null }]),
], [true, false])
igual('falta varios es "cualquiera": contradice solo una fila que tiene todos los datos', [
  respuestaContradice(con({ falta: ['sku', 'costo'] }), [{ sku: 'A', costo: 5 }]),
  respuestaContradice(con({ falta: ['sku', 'costo'] }), [{ sku: 'A', costo: 0 }]),
  respuestaContradice(con({ falta: ['sku', 'costo'] }), [{ sku: 'A' }]),
], [true, false, false])
igual('almacen: otro almacen contradice; el mismo (o como texto) y la fila sin almacen no', [
  respuestaContradice(con({ warehouseId: 2 }), [{ warehouse_id: 1 }]),
  respuestaContradice(con({ warehouseId: 2 }), [{ warehouse_id: '2' }, {}]),
], [true, false])
const ex = (e: ExistenciaFiltro[], fila: object) => respuestaContradice(con({ existencia: e }), [fila])
igual('existencia agotado: con existencia positiva contradice; 0, negativa y NULL (el modo estricto lo cuenta) no',
  [ex(['agotado'], { stock: '10.000' }), ex(['agotado'], { stock: 0 }), ex(['agotado'], { stock: -3 }), ex(['agotado'], { stock: null })], [true, false, false, false])
igual('existencia bajo: solo existencia positiva que no pasa del minimo',
  [ex(['bajo'], { stock: 8, stock_minimo: 5 }), ex(['bajo'], { stock: 3, stock_minimo: 5 }), ex(['bajo'], { stock: 5, stock_minimo: '5.000' }),
    ex(['bajo'], { stock: 3, stock_minimo: null }), ex(['bajo'], { stock: 0, stock_minimo: 5 }), ex(['bajo'], { stock: null, stock_minimo: 5 })],
  [true, false, false, true, true, true])
igual('existencia disponible: positiva y por encima del minimo (o sin minimo)',
  [ex(['disponible'], { stock: 10, stock_minimo: 5 }), ex(['disponible'], { stock: 10, stock_minimo: null }), ex(['disponible'], { stock: 3, stock_minimo: 5 }),
    ex(['disponible'], { stock: 0, stock_minimo: 5 }), ex(['disponible'], { stock: null, stock_minimo: 5 })],
  [false, false, true, true, true])
igual('existencia sin control: solo la que no tiene cifra', [ex(['sin_control'], { stock: null }), ex(['sin_control'], { stock: 0 }), ex(['sin_control'], { stock: 5 })], [false, true, true])
igual('existencia varios es "cualquiera"', [ex(['agotado', 'bajo'], { stock: 3, stock_minimo: 5 }), ex(['agotado', 'bajo'], { stock: 10, stock_minimo: 5 }), ex(['agotado', 'bajo'], { stock: null })], [false, true, false])
igual('existencia: una fila sin existencia, o sin minimo donde hace falta, no se juzga', [ex(['agotado'], {}), ex(['disponible'], {}), ex(['bajo'], { stock: 3 })], [false, false, false])
igual('sin filtros nuevos nada contradice', respuestaContradice(TODOS, [{ activo: 0, sku: '', stock: 5, indicador_bien_servicio: 2 }]), false)

console.log('respuestaVigente')
igual('la respuesta de la misma consulta vale', respuestaVigente({ clave: 'a', respuesta: { total: 1 } }, 'a'), { total: 1 })
igual('la de otra consulta no vale (keepPrevious deja la de antes mientras llega la nueva)', respuestaVigente({ clave: 'a', respuesta: { total: 1 } }, 'b'), undefined)
igual('sin respuesta no hay nada (useApiQuery da null mientras no hay datos)', [respuestaVigente(undefined, 'a'), respuestaVigente(null, 'a')], [undefined, undefined])

console.log('idsQueCambian')
const estadosDe = new Map([[1, true], [2, false], [3, true]])
const leer = (id: number) => estadosDe.get(id)
igual('activar: los inactivos y los que no se conocen', idsQueCambian([1, 2, 3, 9], leer, true), [2, 9])
igual('desactivar: los activos y los que no se conocen', idsQueCambian([1, 2, 3, 9], leer, false), [1, 3, 9])
igual('si ya estan como se pide no hay nada que cambiar', [idsQueCambian([1, 3], leer, true), idsQueCambian([2], leer, false), idsQueCambian([], leer, true)], [[], [], []])

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
