// Servicio: gastos (módulo de egresos / e-CF de compras).
import { errorDeValidacion, esTecnico, type TextosCampos } from './errores'
import { getJson, postJson, getBlob, getList, qs, request } from './http'
import { comoLecturaGasto, formularioLectura } from '@/lib/fotoFactura'
import { senalConLimite } from '@/lib/senalConLimite'
import { createGastoSchema } from './schemas/gasto'
import type {
  CreateGastoInput,
  GastoListParams,
  GastoRow,
  GastoStatsData,
  LecturaFacturaData,
  LecturaGastoData,
  ListResult,
} from './types'

export function listGastos(params: GastoListParams = {}): Promise<ListResult<GastoRow>> {
  const query = qs({
    page: params.page,
    pageSize: params.pageSize,
    query: params.query,
    categoria: params.categoria,
  })
  return getList<GastoRow>(`/api/gastos${query}`)
}

export function getGasto(id: number): Promise<GastoRow> {
  return getJson<GastoRow>(`/api/gastos${qs({ id })}`)
}

/** Cambia contado o crédito de una compra ya registrada. Devuelve el gasto como quedó. */
export function cambiarCondicionGasto(id: number, c: { tipo_pago: 1 | 2; fecha_limite_pago?: string; metodo_pago?: string }): Promise<GastoRow> {
  return postJson<GastoRow>(`/api/gastos/${id}/condicion`, c)
}

export function getGastoStats(): Promise<GastoStatsData> {
  return getJson<GastoStatsData>('/api/gastos/stats')
}

/** Consulta el estado del e-CF en DGII (solo gastos auto-emitidos). */
export function getGastoEstado(id: number): Promise<GastoRow> {
  return getJson<GastoRow>(`/api/gastos/${id}/estado`)
}

/** XML firmado del e-CF de un gasto auto-emitido. */
export function getGastoXml(id: number): Promise<{ blob: Blob; filename: string }> {
  return getBlob(`/api/gastos/${id}/xml`)
}

/** Texto por campo cuando el esquema no trae uno propio (ver errorDeValidacion). */
const TEXTOS_GASTO: TextosCampos = {
  categoria: 'Elige si es un gasto menor o una factura de proveedor.',
  tipo_gasto: 'Elige el tipo de comprobante.',
  tipo_bienes_servicios: 'Elige el tipo de costo o gasto.',
  rnc_proveedor: 'Revisa el RNC del proveedor.',
  nombre_proveedor: 'Escribe el nombre del proveedor.',
  ncf: 'Revisa el NCF del proveedor.',
  items: 'Agrega al menos una línea con descripción e importe.',
  description: 'Escribe la descripción.',
  amount: 'Escribe un importe válido.',
  quantity: 'Escribe una cantidad válida.',
  unidad_medida: 'Elige la unidad de medida.',
  product_id: 'El producto elegido no es válido. Quítalo y vuelve a agregarlo.',
  indicador_bien_servicio: 'Indica si es un bien o un servicio.',
  fecha: 'La fecha no es válida.',
  tipo_pago: 'Elige si la compra es a contado o a crédito.',
  fecha_limite_pago: 'La fecha de vencimiento no es válida.',
  metodo_pago: 'Elige cómo se pagó.',
  subtotal: 'Revisa los importes.',
  itbis: 'Revisa el ITBIS.',
  itbis_amount: 'Revisa el ITBIS.',
  total: 'Revisa los importes.',
  '*linea': 'Revisa los datos de esta línea.',
  '*': 'Hay un dato del gasto que no es válido. Revisa el formulario e inténtalo de nuevo.',
}

/**
 * Aviso del servidor cuando el gasto se guardó pero no se emitió a la DGII.
 * El backend viejo manda aquí la excepción cruda ("Fallo emision DGII: …",
 * "DGII_ECF_EMISSION_ENABLED=false…"), y la pantalla lo muestra en un toast.
 * El detalle técnico ya queda guardado en el gasto (respuesta_dgii).
 */
const AVISO_NO_ENVIADO = 'El gasto se guardó, pero no se envió a la DGII. Revisa su estado en el detalle del gasto.'

/**
 * Envía a la DGII un gasto o compra guardado «Por emitir» (POST /api/gastos/{id}/emitir, sin cuerpo). Gasta un e-NCF y no se
 * deshace: el API reclama el comprobante antes de enviarlo, así que un segundo envío del mismo recibe 409. Responde el gasto ya
 * enviado. Los errores traen texto en llano (404, 409, 422) y el 502 dudoso dice que no se envíe de nuevo: se muestran tal cual.
 */
export function emitirGasto(id: number): Promise<GastoRow> {
  return postJson<GastoRow>(`/api/gastos/${id}/emitir`, {})
}

/**
 * Cuánto espera el navegador la lectura de una factura: más que lo que el API le da a la IA (45 s) y a PHP (60 s), para que
 * su respuesta, con su texto en llano, llegue antes que el «tardó demasiado» del navegador.
 */
const TIEMPO_LECTURA_MS = 75_000

export interface OpcionesLectura {
  /** Cancela la lectura (el botón «Cancelar» del panel). */
  signal?: AbortSignal
  /** Nombre del archivo en el formulario; por defecto sale de su tipo (factura.jpg…). El API reconoce el tipo por el contenido. */
  nombre?: string
}

/**
 * Lee una factura de proveedor de una foto o un PDF (POST /api/gastos/leer-factura, multipart con el campo `archivo`, sin
 * Content-Type propio: el navegador pone el boundary) y devuelve lo leído campo por campo, con su confianza y lo que le queda
 * al mes a la empresa. No guarda nada. Los errores traen texto en llano (400, 403, 413, 422, 429, 502, 503): se muestran tal cual.
 */
export function leerFacturaFoto(archivo: Blob, opciones: OpcionesLectura = {}): Promise<LecturaFacturaData> {
  return request<LecturaFacturaData>('/api/gastos/leer-factura', {
    method: 'POST',
    body: formularioLectura(archivo, opciones.nombre),
    signal: senalConLimite(opciones.signal, TIEMPO_LECTURA_MS),
  })
}

/**
 * Lee un ticket, recibo o factura para «Registrar gasto»: el mismo POST /api/gastos/leer-factura con el campo `perfil` = «gasto».
 * Devuelve proveedor, concepto, total, ITBIS y tipo (bien o servicio), cada uno con su confianza. Es la misma función del
 * servidor: un solo cupo del mes para compras y gastos. Una API anterior ignora el campo `perfil` y lee con las reglas de la
 * compra: esa respuesta se descarta (`comoLecturaGasto`). No guarda nada; los errores traen texto en llano, como en la compra.
 */
export async function leerGastoFoto(archivo: Blob, opciones: OpcionesLectura = {}): Promise<LecturaGastoData> {
  return comoLecturaGasto(await request<unknown>('/api/gastos/leer-factura', {
    method: 'POST',
    body: formularioLectura(archivo, opciones.nombre, 'gasto'),
    signal: senalConLimite(opciones.signal, TIEMPO_LECTURA_MS),
  }))
}

export async function createGasto(input: CreateGastoInput): Promise<GastoRow> {
  // Validación de frontera: ningún payload malformado llega al backend. El
  // fallo sale como ApiError con un texto claro (un ZodError no es ApiError).
  const r = createGastoSchema.safeParse(input)
  if (!r.success) throw errorDeValidacion(r.error.issues, TEXTOS_GASTO, { metodo: 'POST', path: '/api/gastos' })
  const g = await postJson<GastoRow>('/api/gastos', r.data)
  if (g && typeof g.aviso === 'string' && esTecnico(g.aviso)) {
    console.warn('[API] aviso técnico reemplazado', { path: '/api/gastos', original: g.aviso })
    return { ...g, aviso: AVISO_NO_ENVIADO }
  }
  return g
}
