// Esquemas Zod del payload de gastos (POST /api/gastos) — fuente única de verdad.
// Los tipos de CreateGastoInput y derivados se infieren de aquí (z.infer) y se
// re-exportan desde ../types para no duplicar definiciones.
import { z } from 'zod'
import { decimalesDe } from '@/lib/format'
import { METODOS_CONTADO } from './cuentas.ts'

export const gastoCategoriaSchema = z.enum(['gastos_menores', 'facturas_proveedores'])

/** Auto-emitidos por la empresa: E41/E43/E47. Recibidos: E31/E33/E34 (B01 solo en filas históricas). */
export const gastoTipoSchema = z.enum(['E43', 'E41', 'E47', 'E31', 'B01', 'E33', 'E34'])

export const gastoItemSchema = z.object({
  description: z.string().min(1, 'La descripción es obligatoria.'),
  amount: z.number(),
  quantity: z.number().optional(),
  subtotal: z.number().optional(),
  itbis_amount: z.number().optional(),
  unidad_medida: z.string().optional(),
  /** Producto del catálogo. En compras mueve inventario (ver efectoInventario). */
  product_id: z.number().int().positive().optional(),
  /** 1 = Bien, 2 = Servicio. En el 606 separa bienes (campo 9) de servicios (campo 8). */
  indicador_bien_servicio: z.union([z.literal(1), z.literal(2)]).optional(),
})

/**
 * Tipo de Bienes y Servicios Comprados — campo 3 del Formato 606 DGII.
 * Cadena de 2 dígitos ('01'..'11'), NUNCA número: '01' como number es 1 y la
 * DGII rechaza el archivo. El catálogo vive en /api/tipos-bienes-servicios.
 */
export const tipoBienesServiciosSchema = z
  .string()
  .regex(/^\d{2}$/, 'Elige el tipo de costo o gasto.')

export const createGastoSchema = z.object({
  categoria: gastoCategoriaSchema,
  tipo_gasto: gastoTipoSchema,
  tipo_bienes_servicios: tipoBienesServiciosSchema,
  rnc_proveedor: z.string(),
  nombre_proveedor: z.string(),
  // Solo para tipos recibidos (E31/E33/E34); en auto-emisión se ignora.
  ncf: z.string().optional(),
  items: z.array(gastoItemSchema).min(1, 'Agrega al menos una línea con descripción e importe.'),
  fecha: z.string().optional(),
  subtotal: z.number().optional(),
  itbis: z.number().optional(),
  total: z.number().optional(),
  user_id: z.number().optional(),
  /**
   * Solo E41/E43/E47. `false` = guardarlo «Por emitir», sin enviarlo a la DGII (se envía después desde el listado). Ausente = se
   * envía, como siempre. Debe estar aquí: Zod descarta en silencio las claves que no conoce y el cuerpo que sale es esta salida.
   */
  emitir: z.boolean().optional(),
  /** Compras: 1 contado, 2 crédito con vencimiento. Ausentes = contado. Deben estar aquí (ver `emitir`). */
  tipo_pago: z.union([z.literal(1), z.literal(2)]).optional(),
  fecha_limite_pago: z.string().optional(),
  /** Compras de contado y gastos menores: cómo se pagó (pantalla Pagos). A crédito no viaja. */
  metodo_pago: z.enum(METODOS_CONTADO).optional(),
}).superRefine((v, ctx) => {
  // Auto-emitidos (E41/E43/E47): van a la DGII, y su XML admite 2 decimales en
  // la cantidad y 4 en el precio. Recibidos: 3 en la cantidad, lo que guarda la
  // base. El formulario ya redondea; esto ataja a cualquier otro llamador.
  const maxCantidad = v.tipo_gasto === 'E41' || v.tipo_gasto === 'E43' || v.tipo_gasto === 'E47' ? 2 : 3
  v.items.forEach((it, i) => {
    if (it.quantity != null && decimalesDe(it.quantity) > maxCantidad) {
      ctx.addIssue({ code: 'custom', path: ['items', i, 'quantity'], message: `La cantidad admite hasta ${maxCantidad} decimales.` })
    }
    if (decimalesDe(it.amount) > 4) {
      ctx.addIssue({ code: 'custom', path: ['items', i, 'amount'], message: 'El precio admite hasta 4 decimales.' })
    }
  })
})

// Tipos inferidos — fuente única de verdad para el contrato de la API.
export type GastoCategoria = z.infer<typeof gastoCategoriaSchema>
export type GastoTipo = z.infer<typeof gastoTipoSchema>
export type GastoItemInput = z.infer<typeof gastoItemSchema>
export type CreateGastoInput = z.infer<typeof createGastoSchema>
