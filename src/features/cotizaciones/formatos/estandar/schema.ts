// Validación del formulario de cotización del formato Estándar y armado del
// cuerpo que espera el API (CotizacionEstandarInput, spec cotizacion-formato-
// estandar 4.2 y 4.7). Mismo enfoque que ferreteria/schema.ts: se valida el
// estado de la PANTALLA (líneas, cliente elegido, descuento, notas) y los
// errores salen con rutas que la pantalla sabe pintar junto a cada campo y
// cada línea.
//
// Las líneas y los totales son los de Ferretería (precio SIN ITBIS y el ITBIS
// encima: totalesFerreteria con cargos, abono y retención en 0, que aquí ni se
// ofrecen); lo propio de este formato es el descuento, las notas y el correo.
// Las reglas son las del backend (EstandarFormato::validarForma): si aquí pasa,
// allá también, salvo lo que solo sabe la base (que el cliente y el producto
// existan). Lo que el servidor rechace igual se muestra tal cual.
//
// Imports de valor SOLO por ruta relativa con .ts y '@/…' solo como
// `import type`: así `node` carga este archivo para
// scripts/test-schema-cotizacion-estandar.ts sin compilar nada. Por eso las
// reglas de la unidad (que necesitan el catálogo DGII, pedido al API) llegan
// como funciones: el formulario pasa las de components/unidadesMedida.
//
// La línea y los montos se copian de ferreteria/schema.ts (allí son privados y
// no se toca ese formato): si cambia una regla de línea, cambia en los dos.
import { z } from 'zod'
import type { CorreoCotizacion, CotizacionEstandarInput } from '@/api'
import type { Cliente } from '@/types/domain'
import { decimalesDe, fmt } from '../../../../lib/format.ts'
import { isoLocal } from '../../../../lib/date.ts'
import { r2, redondear } from '../../../invoices/montosLinea.ts'
import { MAX_DESCRIPCION } from '../ferreteria/schema.ts'
import type { ErroresLineaFerreteria, LineaFerreteriaForm, ReglasUnidad } from '../ferreteria/schema.ts'
import { totalesFerreteria } from '../ferreteria/totales.ts'
import type { TotalesFerreteria } from '../ferreteria/totales.ts'

// Lo de la línea que este formato usa tal cual: el formulario lo importa de aquí.
export { MAX_DESCRIPCION, lineaEnBlanco } from '../ferreteria/schema.ts'

/** Tope de las notas: el mismo que EstandarFormato::MAX_NOTAS (en caracteres, ya limpias). */
export const MAX_NOTAS = 2000

/** Todo lo que se valida antes de guardar o pedir la vista previa. */
export interface FormEstandar {
  cliente: Cliente | null
  /**
   * Lo escrito sin elegir un cliente: en el buscador, o como nombre libre que
   * todavía no se guardó. Se ve como un cliente puesto pero no lo es, y la
   * cotización exige `client_id`: el mensaje lo dice con ese mismo texto.
   */
  clienteEscrito: { buscador: string; libre: string }
  /** 'YYYY-MM-DD' del input de fecha. */
  fecha: string
  /** Solo las líneas con contenido (ver lineaEnBlanco de ferreteria/schema). */
  lineas: LineaFerreteriaForm[]
  /** Descuento en RD$ de la fila "Descuento" bajo el Sub-total (≥ 0). */
  descuento: number
  /** Notas y condiciones tal como están en la caja de texto (sin limpiar). */
  notas: string
}

/**
 * Los totales de la pantalla: las cuentas de Ferretería (las mismas que hace el
 * servidor al guardar) con cargos, mano de obra, abono y retención en 0. Un
 * solo lugar para esos ceros: el formulario y la validación piden los totales
 * por aquí.
 */
export function totalesEstandar(
  lineas: { cantidad: number; precio: number; indFact: number }[],
  descuento: number,
): TotalesFerreteria {
  return totalesFerreteria(lineas, {
    cargosBancarios: 0, manejoBancario: 0, manoObra: 0, abono: 0, retencion: false, descuento,
  })
}

// --- Notas -------------------------------------------------------------------

/** Las notas como las deja el backend: saltos de línea LF y sin espacios en los extremos. */
const limpiarNotas = (texto: string): string => texto.replace(/\r\n?/g, '\n').trim()

/**
 * Largo de las notas como lo cuenta el backend (mb_strlen sobre el texto ya
 * limpio): en caracteres, no en unidades UTF-16 (un emoji es 1, no 2). El
 * contador de la pantalla y el tope salen de aquí.
 */
export const largoNotas = (texto: string): number => {
  const limpio = limpiarNotas(texto)
  return limpio.length - (limpio.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g)?.length ?? 0)
}

/** Lo que viaja en `notas`: el texto limpio, o null si no queda nada (sin notas). */
export const notasParaCuerpo = (texto: string): string | null => limpiarNotas(texto) || null

// --- Reglas de campo (copia de ferreteria/schema.ts) ---------------------------

/** ¿Una fecha 'YYYY-MM-DD' que existe? (2026-02-30 no.) */
function fechaReal(f: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return false
  const d = new Date(`${f}T12:00:00`)
  return !Number.isNaN(d.getTime()) && isoLocal(d) === f
}

/**
 * Un número con UN solo mensaje. Zod 4 corre todas las reglas de un campo, y
 * con .positive() + .refine() un mismo precio podía contar como dos errores.
 */
const numero = (problema: (n: number) => string | null) =>
  z.number().superRefine((n, ctx) => {
    const msg = problema(n)
    if (msg) ctx.addIssue({ code: 'custom', message: msg })
  })

/** Un monto: ≥ 0 y con centavos como mucho (DECIMAL(18,2) en el backend). */
const monto = (que: string) =>
  numero((n) => (n < 0
    ? `El monto de «${que}» no puede ser negativo.`
    : decimalesDe(n) > 2 ? `El monto de «${que}» admite hasta 2 decimales.` : null))

/** Esquema del formulario con las reglas de unidad del catálogo cargado. */
export function estandarFormSchema(reglas: ReglasUnidad) {
  const linea = z
    .object({
      id: z.number(),
      prodId: z.string(),
      descripcion: z.string().superRefine((d, ctx) => {
        const t = d.trim()
        const msg = t === ''
          ? 'Escribe la descripción.'
          : t.length > MAX_DESCRIPCION ? `La descripción admite hasta ${MAX_DESCRIPCION} caracteres.` : null
        if (msg) ctx.addIssue({ code: 'custom', message: msg })
      }),
      cantidad: z.number(),
      // amount del API: > 0 y hasta 4 decimales, como el precio del e-CF.
      precio: numero((n) => (!(n > 0)
        ? 'El precio debe ser mayor que 0.'
        : decimalesDe(n) > 4 ? 'El precio admite hasta 4 decimales.' : null)),
      indFact: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
      unidadMedida: z.number(),
      tipoItem: z.enum(['Bien', 'Servicio']),
    })
    .superRefine((l, ctx) => {
      // La unidad decide si la cantidad admite fracciones (metro sí, unidad
      // no) y el tope es de 2 decimales: lo que viaja al e-CF al facturar.
      const unidad = reglas.problemaUnidad(l.unidadMedida)
      if (unidad) ctx.addIssue({ code: 'custom', path: ['unidadMedida'], message: unidad })
      const cantidad = reglas.problemaCantidad(l.cantidad, l.unidadMedida)
      if (cantidad) ctx.addIssue({ code: 'custom', path: ['cantidad'], message: cantidad })
    })

  return z
    .object({
      cliente: z.custom<Cliente | null>(),
      clienteEscrito: z.object({ buscador: z.string(), libre: z.string() }),
      fecha: z.string().superRefine((f, ctx) => {
        const msg = f === '' ? 'Pon la fecha de la cotización.' : !fechaReal(f) ? 'La fecha no es válida.' : null
        if (msg) ctx.addIssue({ code: 'custom', message: msg })
      }),
      lineas: z.array(linea).min(1, 'Agrega al menos una línea: un producto del catálogo o una línea libre.'),
      // Que no pase del Sub-total se juzga abajo, con los totales ya calculados.
      descuento: monto('Descuento'),
      notas: z.string().superRefine((n, ctx) => {
        if (largoNotas(n) > MAX_NOTAS) {
          ctx.addIssue({ code: 'custom', message: `Las notas admiten hasta ${MAX_NOTAS} caracteres.` })
        }
      }),
    })
    .superRefine((val, ctx) => {
      if (!val.cliente) {
        const { buscador, libre } = val.clienteEscrito
        ctx.addIssue({
          code: 'custom',
          path: ['cliente'],
          message: libre
            ? `«${libre}» todavía no es un cliente: pulsa «Guardar» en el campo para registrarlo, o elígelo de la lista.`
            : buscador
              ? `«${buscador}» no está elegido: elígelo de la lista o créalo con el botón +.`
              : 'Elige un cliente de la lista o créalo con el botón +.',
        })
      }
      const t = totalesEstandar(
        val.lineas.map((l) => ({ cantidad: l.cantidad, precio: l.precio, indFact: l.indFact })),
        val.descuento,
      )
      // El descuento no puede pasar del Sub-total (el documento no queda en
      // negativo): se compara el monto escrito, ya a centavos, con el Sub-total
      // de las líneas, y totalesFerreteria no lo acota en silencio al guardar.
      // Mismo texto que EstandarFormato::aplicarCatalogo / FerreteriaFormato::errorDescuento.
      const descuento = r2(val.descuento)
      if (descuento > t.subtotal) {
        ctx.addIssue({
          code: 'custom',
          path: ['descuento'],
          message: `El descuento (RD$ ${fmt(descuento)}) no puede ser mayor que el sub-total (RD$ ${fmt(t.subtotal)}).`,
        })
      }
    })
}

/** Errores por campo, listos para pintar. `lineas` se indexa por `LineaFerreteriaForm.id`. */
export interface ErroresEstandar {
  cliente?: string
  fecha?: string
  /** Error del formulario entero (sin líneas). */
  form?: string
  descuento?: string
  notas?: string
  lineas: Record<number, ErroresLineaFerreteria>
}

export const sinErrores = (): ErroresEstandar => ({ lineas: {} })

/**
 * Traduce las incidencias de Zod a ErroresEstandar. Las rutas de línea llegan
 * como ['lineas', i, campo]; `i` se resuelve al id de la línea de `lineas`, que
 * debe ser la misma lista que se validó.
 */
export function mapearErrores(error: z.ZodError, lineas: { id: number }[]): ErroresEstandar {
  const out = sinErrores()
  for (const issue of error.issues) {
    const [head, a, b] = issue.path
    if (head === 'cliente') {
      out.cliente ??= issue.message
    } else if (head === 'fecha') {
      out.fecha ??= issue.message
    } else if (head === 'descuento') {
      out.descuento ??= issue.message
    } else if (head === 'notas') {
      out.notas ??= issue.message
    } else if (head === 'lineas') {
      if (typeof a === 'number' && typeof b === 'string') {
        const id = lineas[a]?.id
        if (id != null) {
          const bucket = (out.lineas[id] ??= {})
          bucket[b as keyof ErroresLineaFerreteria] ??= issue.message
        }
      } else {
        // ['lineas'] sin índice: no hay ninguna.
        out.form ??= issue.message
      }
    }
  }
  return out
}

/**
 * Cuerpo de POST / PUT / preview (sin `id`: lo agrega quien llama). Las
 * cantidades y los precios viajan con el redondeo con que la pantalla calculó
 * los totales (2 y 4 decimales) y el descuento, a centavos. `ajustes` lleva el
 * descuento solo si hay uno (`{}` si no): este formato no tiene cargos, abono
 * ni retención. `notas` va limpia, o null para ninguna (el PUT reemplaza: así
 * se borran). `sent_email` va siempre como booleano: el backend solo envía con
 * `true`. `date` ausente = el backend usa ahora (POST) o conserva la guardada
 * (PUT).
 */
export function cuerpoEstandar(datos: {
  clienteId: number
  lineas: LineaFerreteriaForm[]
  descuento: number
  notas: string
  enviarCorreo: boolean
  date?: string
}): CotizacionEstandarInput {
  const descuento = r2(datos.descuento)
  return {
    // Siempre: si el formato del tenant ya no es este (pantalla vieja), el
    // backend responde 409 en vez de guardar con reglas de otro formato.
    formato: 'estandar',
    client_id: datos.clienteId,
    ...(datos.date ? { date: datos.date } : {}),
    items: datos.lineas.map((l) => ({
      product_id: l.prodId ? Number(l.prodId) : null,
      description: l.descripcion.trim(),
      quantity: redondear(l.cantidad, 2),
      amount: redondear(l.precio, 4),
      unidad_medida: String(l.unidadMedida),
      indicador_facturacion: l.indFact,
      indicador_bien_servicio: l.tipoItem === 'Servicio' ? 2 : 1,
    })),
    ajustes: descuento > 0 ? { descuento } : {},
    notas: notasParaCuerpo(datos.notas),
    sent_email: datos.enviarCorreo,
  }
}

/**
 * El resultado del envío por correo (`data.correo`) en lo que respondió un
 * POST o un PUT; null si no viene (no se pidió el correo, o el backend no lo
 * conoce) o no tiene la forma esperada.
 */
export function correoDe(respuesta: unknown): CorreoCotizacion | null {
  if (respuesta == null || typeof respuesta !== 'object') return null
  const correo = (respuesta as { correo?: unknown }).correo
  if (correo == null || typeof correo !== 'object') return null
  const { enviado, aviso } = correo as { enviado?: unknown; aviso?: unknown }
  if (typeof enviado !== 'boolean') return null
  return { enviado, aviso: typeof aviso === 'string' ? aviso : null }
}
