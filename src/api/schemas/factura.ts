// Esquemas Zod del payload e-CF (POST /api/facturas) — fuente única de verdad.
// Los tipos de CreateFacturaInput y derivados se infieren de aquí (z.infer) y se
// re-exportan desde ../types para no duplicar definiciones.
import { z } from 'zod'
import { decimalesDe } from '@/lib/format'

/** Tipos de comprobante fiscal electrónico (DGII). */
export const tipoEcfSchema = z.enum(['31', '32', '33', '34', '41', '43', '44', '45', '46', '47'])

/** 1=ITBIS 18%, 2=ITBIS 16%, 3=Tasa cero, 4=Exento. */
export const indicadorFacturacionSchema = z.union([
  z.literal(1), z.literal(2), z.literal(3), z.literal(4),
])

/** 1=Bien, 2=Servicio. */
export const indicadorBienServicioSchema = z.union([z.literal(1), z.literal(2)])

export const facturaItemSchema = z.object({
  numero_linea: z.number().int().optional(),
  // Producto del catalogo. No va al XML: el backend lo usa para descontar
  // inventario. Ausente = linea libre (mano de obra, flete), no mueve stock.
  product_id: z.number().int().positive().optional(),
  // DGII AlfNum80Type: máx. 80 caracteres. El nombre debe ser corto; el detalle
  // (material, medidas, color, sucursal) va en `descripcion`.
  nombre_item: z.string().min(1, 'El nombre del ítem es obligatorio.').max(80, 'El nombre del ítem no puede superar 80 caracteres (límite DGII).'),
  // DGII AlfNum1000Type: detalle largo opcional, hasta 1000 caracteres.
  descripcion: z.string().max(1000, 'La descripción no puede superar 1000 caracteres (límite DGII).').optional(),
  indicador_facturacion: indicadorFacturacionSchema,
  indicador_bien_servicio: indicadorBienServicioSchema,
  // XSD DGII: CantidadItem admite hasta 2 decimales (Decimal18D1or2) y
  // PrecioUnitarioItem hasta 4 (Decimal20D1or4). Con más, el XML los recortaba y
  // MontoItem dejaba de ser cantidad × precio. El formulario ya los redondea
  // (montosLinea); esto ataja a cualquier otro llamador. Se cuentan con
  // decimalesDe y no con multipleOf, que falla por el ruido binario (0.1 + 0.2).
  cantidad: z.number().positive('La cantidad debe ser mayor que 0.')
    .refine((n) => decimalesDe(n) <= 2, 'La cantidad admite hasta 2 decimales.'),
  unidad_medida: z.string().min(1, 'La unidad de medida es obligatoria.'),
  precio_unitario: z.number().nonnegative('El precio no puede ser negativo.')
    .refine((n) => decimalesDe(n) <= 4, 'El precio admite hasta 4 decimales.'),
  // Descuento de la línea EN MONTO (no en %), que es como lo pide DGII
  // (<DescuentoMonto>). El backend resta esto del MontoItem y calcula el ITBIS
  // sobre el neto, así que el total del documento coincide con lo que se ve.
  descuento_monto: z.number().nonnegative('El descuento no puede ser negativo.').optional(),
  // Retenciones (E41/E47) — opcionales, el backend las calcula si faltan.
  indicador_agente_retencion_percepcion: z.string().optional(),
  monto_itbis_retenido: z.number().optional(),
  monto_isr_retenido: z.number().optional(),
  // Retención de ISR del E31 (solo líneas de servicio): porcentaje de 0 a 100 con hasta 2
  // decimales. El API calcula el monto sobre la base sin ITBIS y neta de descuento, lo firma
  // en el XML y lo guarda. 0 o ausente = sin retención.
  isr_retencion_porcentaje: z.number().min(0, 'El porcentaje de ISR debe estar entre 0 y 100.').max(100, 'El porcentaje de ISR debe estar entre 0 y 100.')
    .refine((n) => decimalesDe(n) <= 2, 'El porcentaje de ISR admite hasta 2 decimales.').optional(),
})

export const compradorSchema = z.object({
  rnc: z.string().optional(),
  razon_social: z.string().optional(),
  identificador_extranjero: z.string().optional(),
  direccion: z.string().optional(),
  municipio: z.string().optional(),
  provincia: z.string().optional(),
  correo: z.string().optional(),
  contacto: z.string().optional(),
})

export const totalesSchema = z.object({
  itbis1: z.string().optional(),
  itbis2: z.string().optional(),
  itbis3: z.string().optional(),
  total_itbis_retenido: z.number().optional(),
  total_isr_retencion: z.number().optional(),
})

/**
 * Código de modificación DGII (CodigoModificacionType): 1 = anula, 2 = corrige
 * texto, 3 = corrige montos, 4 = reemplaza un e-CF de contingencia,
 * 5 = referencia una factura de consumo. Etiquetas en config/ecf.ts.
 */
export const codigoModificacionSchema = z.enum(['1', '2', '3', '4', '5'])

/**
 * Comprobante que modifica una nota E33/E34 (InformacionReferencia). Mismas
 * reglas que el XSD de la DGII y que el backend (InformacionReferencia.php).
 */
export const informacionReferenciaSchema = z.object({
  // e-NCF (13) o NCF (11 a 19) del comprobante modificado.
  ncf_modificado: z.string().min(11, 'El número de la factura modificada no es válido.').max(19, 'El número de la factura modificada no es válido.'),
  // Vacío en E33/E34: con el RNC del comprador la DGII responde error 614.
  rnc_otro_contribuyente: z.string().nullable(),
  fecha_ncf_modificado: z.string().regex(/^\d{2}-\d{2}-\d{4}$/, 'La fecha de la factura modificada no es válida.'),
  codigo_modificacion: codigoModificacionSchema,
  razon_modificacion: z.string().max(90, 'La razón de la nota puede tener hasta 90 caracteres.'),
})

export const createFacturaSchema = z.object({
  // Opcional: E32 (Consumo) y E43 (Gastos Menores) se emiten sin comprador.
  client_id: z.number().int().positive().optional(),
  tipo_ecf: tipoEcfSchema,
  items: z.array(facturaItemSchema).min(1, 'Agrega al menos un producto o servicio.'),
  user_id: z.number().int().optional(),
  fecha_emision: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha no es válida.').optional(),
  tipo_pago: z.number().optional(),
  // FechaLimitePago (solo a crédito, TipoPago=2). Sin ella el backend pone
  // emisión + 30 días.
  fecha_limite_pago: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha límite de pago no es válida.').optional(),
  // % de descuento del documento. Si se omite, el backend aplica el del cliente
  // (clients.descuento). El formulario manda 0 porque ya baja el descuento a
  // cada línea como `descuento_monto`: lo que se ve es lo que se emite.
  descuento: z.number().min(0, 'El descuento debe estar entre 0 y 100.').max(100, 'El descuento debe estar entre 0 y 100.').optional(),
  tipo_ingresos: z.string().optional(),
  indicador_monto_gravado: z.string().optional(),
  indicador_nota_credito: z.string().optional(),
  comprador: compradorSchema.optional(),
  totales: totalesSchema.optional(),
  informacion_referencia: informacionReferenciaSchema.optional(),
  e_ncf: z.string().optional(),
}).superRefine((v, ctx) => {
  // Sin la factura que modifican, la DGII rechaza la nota: mejor cortar aquí.
  if ((v.tipo_ecf === '33' || v.tipo_ecf === '34') && !v.informacion_referencia) {
    ctx.addIssue({
      code: 'custom',
      path: ['informacion_referencia'],
      message: 'Elige la factura que modifica esta nota.',
    })
  }
})

// Tipos inferidos — fuente única de verdad para el contrato de la API.
export type TipoEcf = z.infer<typeof tipoEcfSchema>
export type IndicadorFacturacion = z.infer<typeof indicadorFacturacionSchema>
export type IndicadorBienServicio = z.infer<typeof indicadorBienServicioSchema>
export type FacturaItemInput = z.infer<typeof facturaItemSchema>
export type CompradorInput = z.infer<typeof compradorSchema>
export type TotalesInput = z.infer<typeof totalesSchema>
export type CodigoModificacion = z.infer<typeof codigoModificacionSchema>
export type InformacionReferencia = z.infer<typeof informacionReferenciaSchema>
export type CreateFacturaInput = z.infer<typeof createFacturaSchema>
