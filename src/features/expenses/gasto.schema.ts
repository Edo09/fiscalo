// Validación a nivel de FORMULARIO del modal "Registrar gasto/compra". La forma
// de la UI (Linea, Proveedor) difiere del payload de la API, así que validamos el
// estado del form y producimos rutas amigables para errores en línea.
import { z } from 'zod'

/** e-NCF de Crédito Fiscal: E31 + 10 dígitos. Mismo formato que exige el backend. */
const E31_RE = /^E31\d{10}$/
/** Lo que entrega un <input type="date"> completo; vacío si se borró o quedó a medias. */
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/

const gastoLineaSchema = z.object({
  id: z.number(),
  description: z.string().trim().min(1, 'La descripción es obligatoria.'),
  quantity: z.number().positive('La cantidad debe ser mayor que 0.'),
  amount: z.number().positive('El importe debe ser mayor que 0.'),
  itbis_amount: z.number().nonnegative('El ITBIS no puede ser negativo.'),
  unidad_medida: z.number().positive('Selecciona una unidad de medida.'),
})

export const gastoFormSchema = z
  .object({
    esCompra: z.boolean(),
    recibido: z.boolean(),
    tipo: z.string(),
    // Tipo de Costos y Gastos (campo 3 del 606). Obligatorio en las dos
    // categorias: el reporte lo declara igual para gastos menores y compras.
    tipoBienes: z.string().regex(/^\d{2}$/, 'Elige el tipo de costo o gasto.'),
    proveedor: z.any(),
    ncf: z.string(),
    fecha: z.string(),
    /** Compras que no son E34: 1 contado, 2 crédito con vencimiento. */
    condicion: z.number().optional(),
    vence: z.string().optional(),
    lineas: z.array(gastoLineaSchema).min(1, 'Agrega al menos una línea con descripción e importe.'),
  })
  .superRefine((val, ctx) => {
    if (val.esCompra) {
      // La compra recibida viaja con la fecha de la factura del proveedor; vacía,
      // el servidor fallaba con un error técnico. Solo se exige cuando el campo se
      // ve (tipos recibidos): en las auto-emitidas está oculto y un error ahí no se
      // podría corregir; si llega vacía, el servidor pone la de hoy.
      if (val.recibido && !FECHA_RE.test(val.fecha)) {
        ctx.addIssue({ code: 'custom', path: ['fecha'], message: 'Pon la fecha de la factura del proveedor.' })
      }
      if (!val.proveedor) {
        ctx.addIssue({ code: 'custom', path: ['proveedor'], message: 'Selecciona un proveedor del directorio o crea uno nuevo.' })
      } else if (!val.proveedor.rnc) {
        ctx.addIssue({ code: 'custom', path: ['proveedor'], message: 'El proveedor seleccionado no tiene RNC; complétalo en Proveedores.' })
      }
      if (val.tipo !== 'E34' && val.condicion === 2) {
        const vence = val.vence ?? ''
        if (!FECHA_RE.test(vence)) {
          ctx.addIssue({ code: 'custom', path: ['vence'], message: 'Pon la fecha de vencimiento.' })
        } else if (FECHA_RE.test(val.fecha) && vence < val.fecha) {
          ctx.addIssue({ code: 'custom', path: ['vence'], message: 'El vencimiento no puede ser anterior a la fecha de la compra.' })
        }
      }
      if (val.recibido && !val.ncf.trim()) {
        ctx.addIssue({ code: 'custom', path: ['ncf'], message: `El tipo ${val.tipo} es recibido: digita el NCF que entregó el proveedor.` })
      } else if (val.tipo === 'E31' && !E31_RE.test(val.ncf.trim().toUpperCase())) {
        ctx.addIssue({ code: 'custom', path: ['ncf'], message: 'El e-NCF E31 lleva 10 dígitos después de E31 (ej. E310000000123).' })
      }
    }
  })

/** Errores por campo, listos para render en línea. `lineas` se indexa por `Linea.id`. */
export interface GastoFormErrors {
  proveedor?: string
  ncf?: string
  tipoBienes?: string
  fecha?: string
  vence?: string
  /** Error a nivel de formulario (ej. sin líneas). */
  form?: string
  lineas: Record<number, GastoLineaErrors>
}

export interface GastoLineaErrors {
  description?: string
  quantity?: string
  amount?: string
  itbis_amount?: string
  unidad_medida?: string
}

export const emptyGastoErrors = (): GastoFormErrors => ({ lineas: {} })

/**
 * Traduce las incidencias de Zod a `GastoFormErrors`. `lineas` es el subconjunto de
 * líneas con contenido que se validó; el índice de la ruta se resuelve a su `id`.
 */
export function mapGastoIssues(error: z.ZodError, lineas: { id: number }[]): GastoFormErrors {
  const out = emptyGastoErrors()
  for (const issue of error.issues) {
    const [head, idx, field] = issue.path
    if (head === 'proveedor') {
      out.proveedor ??= issue.message
    } else if (head === 'tipoBienes') {
      out.tipoBienes ??= issue.message
    } else if (head === 'ncf') {
      out.ncf ??= issue.message
    } else if (head === 'fecha') {
      out.fecha ??= issue.message
    } else if (head === 'vence') {
      out.vence ??= issue.message
    } else if (head === 'lineas') {
      if (typeof idx === 'number' && typeof field === 'string') {
        const lineId = lineas[idx]?.id
        if (lineId != null) {
          const bucket = (out.lineas[lineId] ??= {})
          if (!(field in bucket)) (bucket as Record<string, string>)[field] = issue.message
        }
      } else {
        out.form ??= issue.message
      }
    }
  }
  return out
}
