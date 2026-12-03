// El contrato nuevo de la lista de Productos, para recorrer la pantalla sin el API real (nunca toca producción).
// Imita GET /api/products con los filtros nuevos y /api/products/lote tal como los define el plan del API
// (docs/superpowers/plans/2026-12-02-productos-lista-api.md). scripts/test-productos-mock.mjs lo comprueba contra un
// clasificador independiente. Lógica pura, sin servidor: mock-api.mjs solo la conecta a sus rutas.
import { categories } from './fixtures.mjs'

/** Los parámetros que un API anterior a los filtros ignora. */
export const PARAMETROS_NUEVOS = ['activo', 'tipo', 'existencia', 'falta', 'warehouse_id', 'sort', 'dir', 'lista']

export const traeParametrosNuevos = (params) => PARAMETROS_NUEVOS.some((k) => params.has(k))

const entero = (v) => (v !== null && /^\d+$/.test(v) && Number(v) > 0 ? Number(v) : null)
/** Los valores que se entienden de una lista separada por comas (lo demás se ignora). */
const valores = (params, nombre, validos) => {
  const v = params.get(nombre)
  return v === null ? [] : validos.filter((x) => v.split(',').includes(x))
}

/** La existencia que muestra la pantalla: con el interruptor encendido, un bien en blanco vale 0. */
const existenciaVista = (r, estricto) => (estricto && r.indicador_bien_servicio !== 2 && r.stock === null ? 0 : r.stock)

function estadoStock(r, estricto) {
  const visto = existenciaVista(r, estricto)
  if (visto === null) return 'sin_control'
  if (visto <= 0) return 'agotado'
  if (r.stock_minimo !== null && visto <= r.stock_minimo) return 'bajo'
  return 'disponible'
}

const sinSku = (r) => r.sku === null || r.sku === ''

/**
 * La clave de orden de una fila; null = no la tiene (va al final en los dos sentidos). En el precio, de las cuatro listas, tanto
 * NULL como 0 quieren decir "esta lista no aplica" (la pantalla los pinta "—"); el costo 0 sí es un valor.
 */
function claveDeOrden(r, sort, lista, estricto) {
  if (sort === 'nombre') return r.nombre
  if (sort === 'costo') return Number(r.costo)
  if (sort === 'existencia') return existenciaVista(r, estricto)
  const p = lista === 1 ? r.precio : r[`precio_${lista}`]
  return p === null || Number(p) === 0 ? null : Number(p)
}

/**
 * GET /api/products con los filtros nuevos: `activo`, `tipo`, `existencia`, `falta`, `warehouse_id`, `sort`, `dir` y
 * `lista`, además de `page`, `pageSize`, `query` y `category_id`. Varios valores dentro de un parámetro valen
 * "cualquiera"; parámetros distintos se suman. Un valor que no se entiende se ignora. Sin `sort`, el más reciente primero.
 */
export function listarCatalogo(rows, params, { estricto }) {
  const activo = params.get('activo') === '1' ? 1 : params.get('activo') === '0' ? 0 : null
  const tipos = valores(params, 'tipo', ['bien', 'servicio'])
  const existencia = valores(params, 'existencia', ['agotado', 'bajo', 'disponible', 'sin_control'])
  const falta = valores(params, 'falta', ['sku', 'categoria', 'costo'])
  const almacen = entero(params.get('warehouse_id'))
  const categoria = entero(params.get('category_id'))
  const sort = ['nombre', 'costo', 'precio', 'existencia'].includes(params.get('sort')) ? params.get('sort') : null
  const dir = (params.get('dir') || '').toLowerCase() === 'desc' ? 'desc' : 'asc'
  const lista = [1, 2, 3, 4].includes(Number(params.get('lista'))) ? Number(params.get('lista')) : 1
  const q = (params.get('query') || '').trim().toLowerCase()

  const FALTA = { sku: sinSku, categoria: (r) => r.category_id === null, costo: (r) => Number(r.costo) === 0 }
  const pasa = (r) => {
    if (activo !== null && Number(r.activo) !== activo) return false
    if (tipos.length === 1 && r.indicador_bien_servicio !== (tipos[0] === 'bien' ? 1 : 2)) return false
    if (existencia.length > 0 && !existencia.includes(estadoStock(r, estricto))) return false
    if (falta.length > 0 && !falta.some((x) => FALTA[x](r))) return false
    if (almacen !== null && r.warehouse_id !== almacen) return false
    if (categoria !== null && r.category_id !== categoria) return false
    if (q && ![r.nombre, r.sku, r.descripcion, r.categoria_nombre, r.almacen_nombre].some((v) => v && String(v).toLowerCase().includes(q))) return false
    return true
  }

  const filtradas = rows.filter(pasa)
  filtradas.sort((a, b) => {
    if (sort) {
      const ka = claveDeOrden(a, sort, lista, estricto)
      const kb = claveDeOrden(b, sort, lista, estricto)
      if (ka === null && kb !== null) return 1
      if (ka !== null && kb === null) return -1
      if (ka !== null && kb !== null) {
        const c = typeof ka === 'string' ? ka.localeCompare(kb, 'es', { sensitivity: 'base' }) : ka - kb
        if (c !== 0) return dir === 'desc' ? -c : c
      }
    }
    return b.id - a.id
  })

  const pageSize = Math.max(1, Number(params.get('pageSize')) || 10)
  const page = Math.max(1, Number(params.get('page')) || 1)
  const total = filtradas.length
  return {
    items: filtradas.slice((page - 1) * pageSize, page * pageSize),
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  }
}

const NO_EXISTE = 'Este producto ya no existe; puede que otra persona lo haya eliminado.'
const CON_MOVIMIENTOS = 'No puedes eliminar este producto porque ya tiene movimientos de inventario (ventas, compras o ajustes). Si ya no lo usas, desactívalo y guarda los cambios.'
/** Lo mismo, dicho para una lista (el aviso de un lote junto al botón "Desactivar esos"): así lo contesta DELETE /api/products/lote. */
const CON_MOVIMIENTOS_LOTE = 'Ya tiene movimientos de inventario (ventas, compras o ajustes), así que no se puede eliminar. Si ya no lo usas, desactívalo.'
const invalido = (error) => ({ status: 422, body: { status: false, error } })
/** Un entero positivo, como número o como texto de dígitos; 0 si es otra cosa (así lo lee el servidor). */
const aEntero = (x) => (typeof x === 'number' && Number.isInteger(x) ? x : typeof x === 'string' && /^\d+$/.test(x) ? Number(x) : 0)

/**
 * POST /api/products/lote (cambia `activo` y/o `category_id` de varios) y DELETE /api/products/lote (elimina varios).
 * Muta `rows`. Cada id va por su cuenta: lo hecho en `ok` y lo que no, con su razón, en `fallidos`, con 200; un cuerpo
 * inválido, 422. En DELETE, un id múltiplo de 7 "tiene movimientos de inventario" y no se elimina (con el texto de una lista, no el
 * del formulario de un producto).
 */
export function aplicarLote(rows, metodo, body) {
  if (metodo !== 'POST' && metodo !== 'DELETE') return { status: 405, body: { status: false, error: 'Usa POST para cambiar o DELETE para eliminar.' } }
  const crudos = body && typeof body === 'object' ? body.ids : undefined
  if (!Array.isArray(crudos) || crudos.length === 0) return invalido('Elige al menos un producto.')
  const ids = []
  for (const x of crudos) {
    const n = aEntero(x)
    if (n <= 0) return invalido('Los productos elegidos no son válidos.')
    if (!ids.includes(n)) ids.push(n)
  }
  if (ids.length > 200) return invalido('Puedes elegir hasta 200 productos a la vez.')

  const ok = []
  const fallidos = []
  if (metodo === 'DELETE') {
    for (const id of ids) {
      const i = rows.findIndex((r) => r.id === id)
      if (i < 0) fallidos.push({ id, error: NO_EXISTE })
      else if (id % 7 === 0) fallidos.push({ id, error: CON_MOVIMIENTOS_LOTE })
      else {
        rows.splice(i, 1)
        ok.push(id)
      }
    }
    return { status: 200, body: { status: true, data: { ok, fallidos } } }
  }

  const cambios = {}
  if ('activo' in body) {
    const a = body.activo
    if (![0, 1, true, false, '0', '1'].includes(a)) return invalido('El estado tiene que ser activo o inactivo.')
    cambios.activo = Number(a === true || a === '1' || a === 1)
  }
  if ('category_id' in body) {
    const c = body.category_id
    const n = c === null ? null : typeof c === 'number' && Number.isInteger(c) ? c : typeof c === 'string' && /^\d+$/.test(c) ? Number(c) : 0
    if (n !== null && n <= 0) return invalido('La categoría elegida no es válida. Elige otra de la lista.')
    const cats = categories()
    if (n !== null && !cats.some((x) => x.id === n)) return invalido('La categoría elegida no existe. Elige otra de la lista.')
    cambios.category_id = n
    cambios.categoria_nombre = n === null ? null : cats.find((x) => x.id === n).nombre
  }
  if (!('activo' in cambios) && !('category_id' in cambios)) return invalido('No hay nada que cambiar: manda «activo» o «category_id».')
  for (const id of ids) {
    const r = rows.find((x) => x.id === id)
    if (!r) {
      fallidos.push({ id, error: NO_EXISTE })
      continue
    }
    Object.assign(r, cambios)
    if ('categoria_nombre' in cambios) r.categoria = cambios.categoria_nombre
    ok.push(id)
  }
  return { status: 200, body: { status: true, data: { ok, fallidos } } }
}

/**
 * DELETE /api/products (un producto, cuerpo `{ id }`), como lo contesta el servidor de hoy: una negativa vuelve con 200 y
 * `status: false`. Muta `rows`. Un id múltiplo de 7 "tiene movimientos de inventario" (igual que en el lote).
 */
export function eliminarUno(rows, body) {
  const id = aEntero(body && typeof body === 'object' ? body.id : undefined)
  if (id <= 0) return invalido('No se pudo identificar el producto. Cierra la ventana y ábrelo de nuevo.')
  const i = rows.findIndex((r) => r.id === id)
  if (i < 0) return { status: 404, body: { status: false, error: NO_EXISTE } }
  if (id % 7 === 0) return { status: 200, body: { status: false, error: CON_MOVIMIENTOS } }
  rows.splice(i, 1)
  return { status: 200, body: { status: true, data: { message: 'Producto eliminado.' } } }
}
