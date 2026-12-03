// El mock del contrato de la lista de Productos (scripts/responsive-sweep/productos-mock.mjs) imita lo que hará
// GET /api/products con los filtros nuevos y /api/products/lote. Esta prueba lo compara con un clasificador
// independiente (que no comparte código con el mock) para que la pantalla se recorra contra algo fiel.
// Va en .mjs (no .ts) porque tsconfig incluye scripts/ con strict y un .ts no puede importar un .mjs sin tipos.
//
// Uso:
//   node scripts/test-productos-mock.mjs
import { productosCatalogo } from './responsive-sweep/fixtures.mjs'
import { aplicarLote, eliminarUno, listarCatalogo } from './responsive-sweep/productos-mock.mjs'
import { productListQuery } from '../src/api/productosQuery.ts'
import { FILTROS_INICIALES, parametrosDeLista, respuestaContradice } from '../src/lib/productosLista.ts'

let fallos = 0
let total = 0
const igual = (desc, obtenido, esperado) => {
  total++
  const ok = JSON.stringify(obtenido) === JSON.stringify(esperado)
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}${ok ? '' : ` → ${JSON.stringify(obtenido)}, se esperaba ${JSON.stringify(esperado)}`}`)
}

const filas = productosCatalogo()
const consulta = (s, estricto = false) => listarCatalogo(productosCatalogo(), new URLSearchParams(s), { estricto })
const ids = (r) => r.items.map((x) => x.id)
const TODO = 'pageSize=200'
// La regla de la pantalla (estadoExistencia + armarProducto), escrita aparte del mock.
const estadoDe = (r, estricto) => {
  const servicio = r.indicador_bien_servicio === 2
  const visto = estricto && !servicio && r.stock === null ? 0 : r.stock
  if (visto === null) return 'sin_control'
  if (visto <= 0) return 'agotado'
  if (r.stock_minimo !== null && visto <= r.stock_minimo) return 'bajo'
  return 'disponible'
}
const sinSku = (r) => r.sku === null || r.sku === ''

console.log('el catalogo de prueba')
igual('137 filas con ids 1 a 137', [filas.length, filas[0].id, filas[136].id], [137, 1, 137])
igual('14 servicios y 11 inactivos', [filas.filter((r) => r.indicador_bien_servicio === 2).length, filas.filter((r) => r.activo === 0).length], [14, 11])
const bienes = filas.filter((r) => r.indicador_bien_servicio === 1)
igual('9 bienes sin existencia, 30 negativos, 6 en cero, 20 bajos', [
  bienes.filter((r) => r.stock === null).length,
  bienes.filter((r) => r.stock !== null && r.stock < 0).length,
  bienes.filter((r) => r.stock === 0).length,
  bienes.filter((r) => r.stock > 0 && r.stock_minimo !== null && r.stock <= r.stock_minimo).length,
], [9, 30, 6, 20])
igual('30 sin SKU, 40 sin categoria, 5 con costo 0', [filas.filter(sinSku).length, filas.filter((r) => r.category_id === null).length, filas.filter((r) => Number(r.costo) === 0).length], [30, 40, 5])
igual('precio_2 en 60 filas y precio_3 en 10', [filas.filter((r) => r.precio_2 !== null).length, filas.filter((r) => r.precio_3 !== null).length], [60, 10])
igual('dos almacenes', [...new Set(filas.map((r) => r.warehouse_id))].sort(), [1, 2])

console.log('existencia: igual que la regla de la pantalla')
for (const estricto of [false, true]) {
  for (const v of ['agotado', 'bajo', 'disponible', 'sin_control']) {
    const esperados = filas.filter((r) => estadoDe(r, estricto) === v).map((r) => r.id).sort((a, b) => a - b)
    const r = consulta(`existencia=${v}&${TODO}`, estricto)
    igual(`${v}, interruptor ${estricto ? 'encendido' : 'apagado'}: ${esperados.length} filas`, [r.pagination.total, ids(r).sort((a, b) => a - b)], [esperados.length, esperados])
  }
}
igual('agotado o bajo (cualquiera de los dos)', consulta(`existencia=agotado,bajo&${TODO}`).pagination.total,
  filas.filter((r) => ['agotado', 'bajo'].includes(estadoDe(r, false))).length)

console.log('los demas filtros')
igual('activo 0 y activo 1', [consulta(`activo=0&${TODO}`).pagination.total, consulta(`activo=1&${TODO}`).pagination.total], [11, 126])
igual('tipo servicio, bien y los dos', [consulta(`tipo=servicio&${TODO}`).pagination.total, consulta(`tipo=bien&${TODO}`).pagination.total, consulta(`tipo=bien,servicio&${TODO}`).pagination.total], [14, 123, 137])
igual('falta sku', consulta(`falta=sku&${TODO}`).pagination.total, 30)
igual('falta sku o categoria es la union', consulta(`falta=sku,categoria&${TODO}`).pagination.total, filas.filter((r) => sinSku(r) || r.category_id === null).length)
igual('filtros de grupos distintos se suman', consulta(`activo=1&tipo=servicio&falta=categoria&${TODO}`).pagination.total,
  filas.filter((r) => r.activo === 1 && r.indicador_bien_servicio === 2 && r.category_id === null).length)
igual('un valor que no se entiende se ignora', [consulta(`existencia=zzz&${TODO}`).pagination.total, consulta(`sort=x&pageSize=25`).items.map((r) => r.id)[0]], [137, 137])

console.log('paginas y orden')
const pagina1 = consulta('pageSize=25')
igual('sin parametros: el mas reciente primero', ids(pagina1).slice(0, 3), [137, 136, 135])
igual('25 por pagina: 6 paginas y la sexta trae 12', [pagina1.pagination.totalPages, consulta('page=6&pageSize=25').items.length], [6, 12])
// Lo que la pantalla da por sentado al pasar a la ultima pagina cuando la que pide ya no existe (igual que el API real: el total sale de un COUNT aparte).
igual('una pagina que no existe: sin filas, pero con el total y las paginas de verdad', ((r) => [r.items.length, r.pagination.total, r.pagination.totalPages, r.pagination.page])(consulta('page=9&pageSize=25')), [0, 137, 6, 9])
const porPrecio2 = consulta(`sort=precio&dir=desc&lista=2&${TODO}`).items
const clave = (r) => (r.precio_2 === null || Number(r.precio_2) === 0 ? null : Number(r.precio_2))
const conClave = porPrecio2.filter((r) => clave(r) !== null)
igual('precio de la lista 2, de mayor a menor, y al final los que no la tienen', [
  conClave.every((r, i) => i === 0 || clave(conClave[i - 1]) >= clave(r)),
  porPrecio2.slice(conClave.length).every((r) => clave(r) === null),
  porPrecio2.length,
], [true, true, 137])
igual('empates por id descendente', conClave.every((r, i) => i === 0 || clave(conClave[i - 1]) !== clave(r) || conClave[i - 1].id > r.id), true)
{
  // La lista 1 trata el precio 0 (o ninguno) como "no tiene precio", igual que las listas 2 a 4: al final en los dos sentidos.
  // (La columna real `precio` es NOT NULL; el null de la fila 77 cubre la rama defensiva del orden.)
  const rows = productosCatalogo()
  for (const id of [5, 60, 100]) rows.find((r) => r.id === id).precio = '0.00'
  rows.find((r) => r.id === 77).precio = null
  const clave1 = (r) => (r.precio === null || Number(r.precio) === 0 ? null : Number(r.precio))
  for (const dir of ['asc', 'desc']) {
    const items = listarCatalogo(rows, new URLSearchParams(`sort=precio&dir=${dir}&${TODO}`), { estricto: false }).items
    const conPrecio = items.filter((r) => clave1(r) !== null)
    igual(`precio de la lista 1, ${dir}: en orden, y al final los de precio 0 o sin precio`, [
      conPrecio.every((r, i) => i === 0 || (dir === 'asc' ? clave1(conPrecio[i - 1]) <= clave1(r) : clave1(conPrecio[i - 1]) >= clave1(r))),
      items.slice(conPrecio.length).map((r) => r.id),
      items.length,
    ], [true, [100, 77, 60, 5], 137])
    igual(`precio de la lista 1, ${dir}: los empates van por id descendente`, conPrecio.every((r, i) => i === 0 || clave1(conPrecio[i - 1]) !== clave1(r) || conPrecio[i - 1].id > r.id), true)
  }
}
igual('nombre de la A a la Z', ((n) => n.every((x, i) => i === 0 || n[i - 1].localeCompare(x, 'es', { sensitivity: 'base' }) <= 0))(consulta(`sort=nombre&dir=asc&${TODO}`).items.map((r) => r.nombre)), true)

console.log('lote')
{
  const rows = productosCatalogo()
  const antes = rows.map((r) => JSON.stringify(r))
  const r = aplicarLote(rows, 'POST', { ids: [1, 2, 999], activo: 0 })
  igual('desactivar 1, 2 y uno que ya no existe', [r.status, r.body.data.ok, r.body.data.fallidos], [200, [1, 2], [{ id: 999, error: 'Este producto ya no existe; puede que otra persona lo haya eliminado.' }]])
  igual('solo cambia activo, en las filas 1 y 2; el resto queda igual', rows.every((x, i) => JSON.stringify(x) === JSON.stringify(i < 2 ? { ...JSON.parse(antes[i]), activo: 0 } : JSON.parse(antes[i]))), true)
  aplicarLote(rows, 'POST', { ids: [3], category_id: null })
  igual('category_id null quita la categoria', [rows[2].category_id, rows[2].categoria_nombre], [null, null])
}
{
  const rows = productosCatalogo()
  const r = aplicarLote(rows, 'DELETE', { ids: [7, 8] })
  igual('eliminar: el 8 se va y el 7 tiene movimientos', [r.status, r.body.data.ok, r.body.data.fallidos.map((f) => f.id), rows.length, rows.some((x) => x.id === 7), rows.some((x) => x.id === 8)], [200, [8], [7], 136, true, false])
  igual('el texto de lo que tiene movimientos, dicho para una lista (no el del formulario de un producto)', r.body.data.fallidos[0].error, 'Ya tiene movimientos de inventario (ventas, compras o ajustes), así que no se puede eliminar. Si ya no lo usas, desactívalo.')
}
console.log('eliminar de a uno (DELETE /api/products)')
{
  const rows = productosCatalogo()
  const bien = eliminarUno(rows, { id: 8 })
  igual('el 8 se elimina', [bien.status, bien.body.status, rows.length, rows.some((x) => x.id === 8)], [200, true, 136, false])
  const movs = eliminarUno(rows, { id: 7 })
  igual('el 7 tiene movimientos: vuelve con status false y el texto del servidor, y sigue ahí', [movs.status, movs.body.status, movs.body.error, rows.some((x) => x.id === 7)], [200, false, 'No puedes eliminar este producto porque ya tiene movimientos de inventario (ventas, compras o ajustes). Si ya no lo usas, desactívalo y guarda los cambios.', true])
  igual('uno que ya no existe (también con el id como texto): 404', [eliminarUno(rows, { id: 999 }).status, eliminarUno(rows, { id: '8' }).status], [404, 404])
  igual('sin un id válido: 422', [{}, { id: 0 }, { id: 'x' }, null].map((b) => eliminarUno(productosCatalogo(), b).status), [422, 422, 422, 422])
}
igual('201 ids: 422', aplicarLote(productosCatalogo(), 'POST', { ids: Array.from({ length: 201 }, (_, i) => i + 1), activo: 1 }).status, 422)
igual('sin ids o con ids malos: 422', [{}, { ids: [] }, { ids: [0] }, { ids: ['x'] }].map((b) => aplicarLote(productosCatalogo(), 'DELETE', b).status), [422, 422, 422, 422])
igual('POST sin nada que cambiar: 422', aplicarLote(productosCatalogo(), 'POST', { ids: [1] }).status, 422)

// La guarda del servidor viejo (respuestaContradice) contra este mock, que ya se comparó con el clasificador independiente de arriba:
// con un servidor al día NUNCA debe avisar (una falsa alarma le diría "avisa a soporte" a quien no tiene ningún problema), en los dos
// modos del interruptor de existencias; y con uno que ignora los filtros debe avisar cuando la página trae algo que el filtro deja fuera.
console.log('la guarda del servidor viejo contra el mock')
{
  const subconjuntos = (xs) => xs.reduce((acc, x) => acc.concat(acc.map((s) => [...s, x])), [[]])
  const catalogo = productosCatalogo()
  let combinaciones = 0
  const falsasAlarmas = []
  for (const estado of ['activos', 'inactivos', 'todos'])
    for (const tipos of subconjuntos(['bien', 'servicio']))
      for (const existencia of subconjuntos(['agotado', 'bajo', 'disponible', 'sin_control']))
        for (const falta of subconjuntos(['sku', 'categoria', 'costo']))
          for (const warehouseId of [null, 1, 2]) {
            const filtros = { ...FILTROS_INICIALES, estado, tipos, existencia, falta, warehouseId }
            const params = new URLSearchParams(productListQuery({ ...parametrosDeLista({ filtros, busqueda: '', orden: null, lista: 1, page: 1, pageSize: 200 }) }))
            for (const estricto of [false, true]) {
              combinaciones++
              const r = listarCatalogo(catalogo, params, { estricto })
              if (respuestaContradice(filtros, r.items)) falsasAlarmas.push(`${JSON.stringify(filtros)} estricto=${estricto}`)
            }
          }
  igual(`${combinaciones} combinaciones de filtros, en los dos modos: ninguna falsa alarma`, falsasAlarmas.slice(0, 3), [])
  const sinFiltrar = listarCatalogo(catalogo, new URLSearchParams('page=1&pageSize=25'), { estricto: false }).items // lo que contesta un servidor viejo
  const avisa = (c) => respuestaContradice({ ...FILTROS_INICIALES, estado: 'todos', ...c }, sinFiltrar)
  igual('un servidor viejo que no filtra: avisa en Estado, Tipo, Existencia, Falta y Almacen',
    [avisa({ estado: 'activos' }), avisa({ estado: 'inactivos' }), avisa({ tipos: ['servicio'] }), avisa({ existencia: ['agotado'] }), avisa({ existencia: ['sin_control'] }),
      avisa({ falta: ['sku'] }), avisa({ falta: ['costo'] }), avisa({ warehouseId: 2 })],
    [true, true, true, true, true, true, true, true])
}

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
