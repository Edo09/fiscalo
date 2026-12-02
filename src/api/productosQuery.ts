// Query string de GET /api/products (lista de Productos y servicios). Vive aparte de productosCatalogo.ts (que importa
// http.ts y con él la sesión del navegador) para poder probarlo con Node, igual que rutas-cobros.ts:
// `node scripts/test-productos-lista.ts` lo carga sin compilar.
import { qs } from './qs.ts'
import type { ProductCatalogoParams } from './types'

/**
 * Los parámetros de la lista como los entiende el API, en este orden: page, pageSize, query, category_id, activo,
 * tipo, existencia, falta, warehouse_id, sort, dir, lista. Los arreglos viajan separados por comas y los vacíos no
 * viajan; `dir` solo con `sort`, y `lista` solo cuando se ordena por precio (el API la usa solo ahí).
 */
export function productListQuery(p: ProductCatalogoParams): string {
  const coma = (a: readonly string[] | undefined) => (a && a.length > 0 ? a.join(',') : undefined)
  return qs({
    page: p.page,
    pageSize: p.pageSize,
    query: p.query,
    category_id: p.categoryId,
    activo: p.activo,
    tipo: coma(p.tipo),
    existencia: coma(p.existencia),
    falta: coma(p.falta),
    warehouse_id: p.warehouseId,
    sort: p.sort,
    dir: p.sort ? p.dir : undefined,
    lista: p.sort === 'precio' ? p.lista : undefined,
  })
}
