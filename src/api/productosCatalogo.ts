// Servicio de la lista de Productos y servicios con filtros, orden y lote (/api/products y /api/products/lote).
//
// Vive aparte de products.ts a propósito: Express importa products.ts por su ruta exacta y solo lo que esa ruta ya importaba
// (express/dev/graph-rules.mjs, PERMITIDOS). Un import nuevo en ese archivo —aunque fuera de este mismo servicio— hace fallar el
// build de Express al traer main a su rama.
import { getList, postJson, request } from './http'
import { productListQuery } from './productosQuery'
import type { ListResult, LoteCambios, LoteRespuesta, ProductCatalogoParams, ProductRow } from './types'

/** GET /api/products con los filtros y el orden nuevos. Sin ellos manda lo mismo que `listProducts`. */
export function listProductsCatalogo(params: ProductCatalogoParams = {}): Promise<ListResult<ProductRow>> {
  return getList<ProductRow>(`/api/products${productListQuery(params)}`)
}

/**
 * Cambia el estado o la categoría de varios productos a la vez (POST /api/products/lote). El servidor escribe solo esas
 * columnas: nada de PUT, que reescribe la fila entera. Lo que no se pudo vuelve en `fallidos`, con su razón.
 */
export function bulkUpdateProducts(ids: number[], cambios: LoteCambios): Promise<LoteRespuesta> {
  return postJson<LoteRespuesta>('/api/products/lote', { ids, ...cambios })
}

/** Elimina varios productos a la vez (DELETE /api/products/lote). Los que no se pueden eliminar vuelven en `fallidos`. */
export function bulkDeleteProducts(ids: number[]): Promise<LoteRespuesta> {
  return request<LoteRespuesta>('/api/products/lote', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  })
}
