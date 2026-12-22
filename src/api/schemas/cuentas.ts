// Esquemas Zod de Cuentas por cobrar y por pagar (api-gratex docs/modules/cuentas.md): la forma de las respuestas de
// /api/cuentas-cobrar y /api/cuentas-pagar y las reglas de los formularios. Los tipos se INFIEREN de aquí.
//
// Sin React: se prueba con Node (scripts/test-cuentas.ts). Las reglas de dinero y fechas son las de Cobros
// (centavos enteros, nunca float); el servidor valida igual y manda.
import { z } from 'zod'
import { MAX_TEXTO, centavosDeTexto, esFechaReal, problemaDeMonto, textoDinero } from './cobros.ts'

// ---------------------------------------------------------------------------
// Vocabulario
// ---------------------------------------------------------------------------

export type TipoCuenta = 'cobrar' | 'pagar'

/** Se derivan en el servidor (saldo, vencimiento y hoy): no se guardan. */
export const ESTADOS_CUENTA = ['Pendiente', 'Parcial', 'Vencida', 'Saldada', 'Anulada'] as const
export type EstadoCuenta = (typeof ESTADOS_CUENTA)[number]

export const METODOS_ABONO = ['efectivo', 'transferencia', 'cheque', 'tarjeta', 'retencion', 'nota_credito'] as const
export type MetodoAbono = (typeof METODOS_ABONO)[number]
/** Cómo se paga lo que se paga al registrarlo (una compra de contado o un gasto): solo dinero. */
export const METODOS_CONTADO = ['efectivo', 'transferencia', 'cheque', 'tarjeta'] as const satisfies readonly MetodoAbono[]
export type MetodoContado = (typeof METODOS_CONTADO)[number]
export const ETIQUETA_METODO_ABONO: Record<MetodoAbono, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  cheque: 'Cheque',
  tarjeta: 'Tarjeta',
  retencion: 'Retención',
  nota_credito: 'Nota de crédito',
}

/** De dónde sale una cuenta: una factura, una compra registrada, un e-CF recibido o un saldo inicial. */
export const ORIGENES_CUENTA = ['factura', 'gasto', 'recibido', 'saldo'] as const

export const MAX_DOCUMENTO = 40

// ---------------------------------------------------------------------------
// Respuestas de la API
// ---------------------------------------------------------------------------

export const cuentaSchema = z.object({
  id: z.number(),
  tipo: z.enum(['cobrar', 'pagar']),
  origen: z.enum(ORIGENES_CUENTA),
  /** e-NCF, NCF o «Saldo inicial». */
  documento: z.string(),
  tipo_documento: z.string(),
  fecha: z.string(),
  fecha_vencimiento: z.string(),
  tercero: z.object({ client_id: z.number().nullable(), nombre: z.string(), rnc: z.string().nullable() }),
  monto: z.number(),
  abonado: z.number(),
  saldo: z.number(),
  estado: z.enum(ESTADOS_CUENTA),
  /** Tiene abonos puestos a mano y vigentes. */
  con_abonos: z.boolean(),
  aviso: z.string().nullable(),
})
export type Cuenta = z.infer<typeof cuentaSchema>

export const abonoCuentaSchema = z.object({
  id: z.number(),
  monto: z.number(),
  fecha: z.string(),
  metodo: z.enum(METODOS_ABONO),
  observaciones: z.string().nullable(),
  /** Una nota de crédito aplicada sola: no se anula a mano. */
  automatico: z.boolean(),
  nota_ncf: z.string().nullable(),
  anulado: z.boolean(),
  motivo_anulacion: z.string().nullable(),
  created_at: z.string(),
})
export type AbonoCuenta = z.infer<typeof abonoCuentaSchema>

/** `arranque`: desde qué fecha se llevan las cuentas (null: no se ha elegido). `aviso`: no se pudieron poner al día. */
const contextoLista = { arranque: z.string().nullable(), aviso: z.string().nullable() }

export const listaCuentasSchema = z.object({
  filas: z.array(cuentaSchema),
  pagination: z.object({ page: z.number(), pageSize: z.number(), total: z.number(), totalPages: z.number() }),
  ...contextoLista,
})
export type ListaCuentas = z.infer<typeof listaCuentasSchema>

/** Lo que falta por cobrar o pagar y su antigüedad (lo vigente y lo vencido por tramos). */
const totalesSchema = z.object({
  total: z.number(),
  vencido: z.number(),
  tramos: z.object({ vigente: z.number(), d1_30: z.number(), d31_60: z.number(), d61_90: z.number(), d90_mas: z.number() }),
})
export const resumenCuentasSchema = totalesSchema.extend(contextoLista)
export type ResumenCuentas = z.infer<typeof resumenCuentasSchema>

/** El estado de cuenta de un cliente o proveedor. */
export const estadoCuentaSchema = z.object({
  tercero: z.object({ client_id: z.number().nullable(), nombre: z.string(), rnc: z.string().nullable() }),
  resumen: totalesSchema,
  filas: z.array(cuentaSchema),
  ...contextoLista,
})
export type ExtractoTercero = z.infer<typeof estadoCuentaSchema>

export const cuentaDetalleSchema = z.object({
  cuenta: cuentaSchema,
  abonos: z.array(abonoCuentaSchema),
  /** Cómo se llegó al monto: el total del documento y lo que se le resta. */
  desglose: z.object({ total: z.number(), retencion_itbis: z.number(), retencion_isr: z.number(), abono_documento: z.number() }),
  /** Las notas de crédito aplicadas; el excedente no queda como saldo a favor. */
  notas: z.array(z.object({ ncf: z.string(), fecha: z.string(), monto: z.number(), aplicado: z.number(), excedente: z.number() })),
})
export type CuentaDetalle = z.infer<typeof cuentaDetalleSchema>

/** Abonar o anular un abono. `repetido`: ya estaba hecho (misma clave), no se anotó otra vez. */
export const abonoResultadoSchema = z.object({ cuenta: cuentaSchema, abono: abonoCuentaSchema, repetido: z.boolean() })
export type AbonoResultado = z.infer<typeof abonoResultadoSchema>

/** Cargar o anular un saldo inicial. */
export const cuentaResultadoSchema = z.object({ cuenta: cuentaSchema, repetido: z.boolean() })
export type CuentaResultado = z.infer<typeof cuentaResultadoSchema>

export const arranqueSchema = z.object({ fecha_arranque: z.string().nullable(), editable: z.boolean() })
export type Arranque = z.infer<typeof arranqueSchema>

/** El proveedor de un pago: sin RNC los que no lo tienen (un gasto menor). */
const proveedorPagoSchema = z.object({ nombre: z.string(), rnc: z.string().nullable() })

/** Un pago a un proveedor: un abono puesto a mano, o lo pagado al registrar una compra de contado o un gasto. */
export const pagoSchema = z.object({
  tipo: z.enum(['abono', 'contado']),
  /** Del abono o de la compra. */
  id: z.number(),
  cuenta_id: z.number().nullable(),
  gasto_id: z.number().nullable(),
  fecha: z.string(),
  proveedor: proveedorPagoSchema,
  /** NCF, «Saldo inicial» o «Por emitir». */
  documento: z.string(),
  /** null en una compra de contado o un gasto anterior a que se preguntara. */
  metodo: z.enum(METODOS_ABONO).nullable(),
  monto: z.number(),
  anulado: z.boolean(),
  anulado_motivo: z.string().nullable(),
  observaciones: z.string().nullable(),
})
export type Pago = z.infer<typeof pagoSchema>

export const listaPagosSchema = z.object({
  filas: z.array(pagoSchema),
  /** Del filtro completo y sin lo anulado, en texto decimal. `no_monetario`: retenciones y notas de crédito. */
  totales: z.object({ pagado: z.string(), no_monetario: z.string() }),
  /** Todos los que tienen algún pago, para el filtro. */
  proveedores: z.array(proveedorPagoSchema),
  pagination: z.object({ page: z.number(), pageSize: z.number(), total: z.number(), totalPages: z.number() }),
  ...contextoLista,
})
export type ListaPagos = z.infer<typeof listaPagosSchema>

// ---------------------------------------------------------------------------
// Formularios
// ---------------------------------------------------------------------------

const montoCampo = z.string().superRefine((s, ctx) => {
  const p = problemaDeMonto(s)
  if (p) ctx.addIssue({ code: 'custom', message: p })
})

/** Una fecha obligatoria y real; con `hoy`, además no futura. */
const fechaCampo = (vacio: string, hoy?: string, futura?: string) => z.string().superRefine((s, ctx) => {
  if (s === '') ctx.addIssue({ code: 'custom', message: vacio })
  else if (!esFechaReal(s)) ctx.addIssue({ code: 'custom', message: 'La fecha no es válida.' })
  else if (hoy !== undefined && s > hoy) ctx.addIssue({ code: 'custom', message: futura ?? 'La fecha no puede ser posterior a hoy.' })
})

/** Registrar un abono: el monto no pasa del saldo ni la fecha de hoy (`saldoCentavos` y `hoy` de la apertura). */
export function abonoFormSchema(saldoCentavos: number, hoy: string) {
  return z.object({
    monto: montoCampo,
    fecha: fechaCampo('Elige la fecha del abono.', hoy, 'La fecha del abono no puede ser posterior a hoy.'),
    metodo: z.enum(METODOS_ABONO, { error: 'Elige cómo se pagó.' }),
    observaciones: z.string().trim().max(MAX_TEXTO, `Las observaciones pueden tener como máximo ${MAX_TEXTO} caracteres.`),
  }).superRefine((v, ctx) => {
    const c = centavosDeTexto(v.monto)
    if (c !== null && c > saldoCentavos) {
      ctx.addIssue({ code: 'custom', path: ['monto'], message: `El abono no puede ser mayor que el saldo (${textoDinero(saldoCentavos)}).` })
    }
    // Lo que salda una nota de crédito tiene que poder rastrearse a la nota.
    if (v.metodo === 'nota_credito' && v.observaciones === '') {
      ctx.addIssue({ code: 'custom', path: ['observaciones'], message: 'Anota el NCF de la nota de crédito.' })
    }
  })
}
export type AbonoForm = { monto: string; fecha: string; metodo: MetodoAbono | ''; observaciones: string }

/** Cargar un saldo inicial: por cobrar de un cliente, por pagar de un proveedor. `terceroId` es null hasta elegirlo. */
export function saldoFormSchema(tipo: TipoCuenta, hoy: string) {
  const elige = tipo === 'cobrar' ? 'Elige un cliente.' : 'Elige un proveedor.'
  return z.object({
    terceroId: z.number({ error: elige }).int().positive(elige),
    monto: montoCampo,
    fecha: fechaCampo('Elige la fecha del saldo.', hoy),
    fechaVencimiento: fechaCampo('Elige la fecha de vencimiento.'),
    documento: z.string().trim().max(MAX_DOCUMENTO, `El documento puede tener como máximo ${MAX_DOCUMENTO} caracteres.`),
  })
}
export type SaldoForm = { terceroId: number | null; monto: string; fecha: string; fechaVencimiento: string; documento: string }

/** Desde qué fecha se llevan las cuentas. */
export function arranqueFormSchema(hoy: string) {
  return z.object({ fechaArranque: fechaCampo('Elige desde qué fecha quieres llevar las cuentas.', hoy, 'La fecha de arranque no puede ser posterior a hoy.') })
}
