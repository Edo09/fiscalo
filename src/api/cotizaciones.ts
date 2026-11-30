// Servicio: cotizaciones (/api/cotizaciones).
import { getList, getJson, postJson, request, qs } from './http'
import type {
  CorreoCotizacion, CotizacionEstandarInput, CotizacionFerreteriaInput, CotizacionRow, CreateCotizacionInput,
  DocBase64, ListParams, ListResult,
} from './types'

export function listCotizaciones(params: ListParams = {}): Promise<ListResult<CotizacionRow>> {
  const query = qs({ page: params.page, pageSize: params.pageSize, query: params.query })
  return getList<CotizacionRow>(`/api/cotizaciones${query}`)
}

/** Detalle (el backend responde `data: [cotizacion]`, con `items` incluidos). */
export async function getCotizacion(id: number | string): Promise<CotizacionRow | null> {
  const data = await getJson<CotizacionRow[] | CotizacionRow>(`/api/cotizaciones${qs({ id })}`)
  if (Array.isArray(data)) return data[0] ?? null
  return data ?? null
}

/**
 * Crea una cotización en el formato del cuerpo. Gratex responde `message`;
 * Ferretería y Estándar, `numero` y el `total` que calculó el backend; Estándar,
 * además, `correo` (el resultado del envío) cuando el cuerpo pidió `sent_email`.
 */
export function createCotizacion(
  input: CreateCotizacionInput | CotizacionFerreteriaInput | CotizacionEstandarInput,
): Promise<{ id: number; code: string; message?: string; numero?: number; total?: number; correo?: CorreoCotizacion }> {
  return postJson('/api/cotizaciones', input)
}

/**
 * Reemplaza una cotización guardada. La respuesta de Estándar trae lo mismo que
 * la de crear (incluido `correo`, que se lee con correoDe de estandar/schema).
 */
export function updateCotizacion(
  input: (CreateCotizacionInput | CotizacionFerreteriaInput | CotizacionEstandarInput) & { id: number | string },
): Promise<unknown> {
  return request('/api/cotizaciones', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export function deleteCotizacion(id: number | string): Promise<unknown> {
  return request('/api/cotizaciones', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  })
}

/** PDF de una cotización guardada, en base64 (mismo formato que facturas). */
export function getCotizacionPdf(id: number | string): Promise<DocBase64> {
  return getJson<DocBase64>(`/api/cotizaciones/${id}/pdf${qs({ format: 'base64' })}`)
}

/**
 * Vista previa del PDF SIN guardar la cotización. En Ferretería y Estándar, `id`
 * (al editar) hace que el PDF salga con el formato y el código de esa fila. En Gratex,
 * `id` hace que el servidor use el formato de ESA cotización (una de Gratex en una
 * empresa que ya cotiza con otro formato); sin él responde 409 "desactualizada".
 */
export function previewCotizacion(
  input: (Omit<CreateCotizacionInput, 'user_id' | 'sent_email'> & { id?: number })
    | (CotizacionFerreteriaInput & { id?: number })
    | (CotizacionEstandarInput & { id?: number }),
): Promise<DocBase64> {
  return postJson<DocBase64>('/api/cotizaciones/preview', input)
}
