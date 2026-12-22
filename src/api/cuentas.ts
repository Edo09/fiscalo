// Servicio: Cuentas por cobrar (a clientes) y por pagar (a proveedores). Contrato: api-gratex docs/modules/cuentas.md.
// Cada respuesta se valida con su esquema Zod (schemas/cuentas.ts): si el servidor cambia de forma, falla aquí con un
// texto claro y no más adelante con un "undefined" en pantalla.
import type { z } from 'zod'
import { ApiError } from './errores'
import { getJson, request } from './http'
import { rutasCuentas } from './rutas-cuentas'
import {
  abonoResultadoSchema, arranqueSchema, cuentaDetalleSchema, cuentaResultadoSchema, estadoCuentaSchema, listaCuentasSchema,
  listaPagosSchema, resumenCuentasSchema,
  type AbonoResultado, type Arranque, type CuentaDetalle, type CuentaResultado, type EstadoCuenta, type ExtractoTercero,
  type ListaCuentas, type ListaPagos, type MetodoAbono, type ResumenCuentas, type TipoCuenta,
} from './schemas/cuentas'

const MSG_RESPUESTA = 'Recibimos del servidor una respuesta que no entendemos. Actualiza la página e inténtalo de nuevo; si sigue pasando, avisa a soporte.'

/** Valida lo que mandó el servidor; si no encaja, un ApiError con texto claro (el detalle va a la consola). */
function parsear<T extends z.ZodType>(schema: T, datos: unknown, que: string): z.infer<T> {
  const r = schema.safeParse(datos)
  if (r.success) return r.data
  const i = r.error.issues[0]
  console.error('[cuentas] respuesta inesperada de', que, r.error.issues.slice(0, 5))
  throw new ApiError(MSG_RESPUESTA, 200, { original: `${que}: ${i?.path.join('.') ?? ''} ${i?.message ?? ''}`.trim() })
}

const enviar = (path: string, method: 'POST' | 'PUT', cuerpo: unknown) =>
  request<unknown>(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo ?? {}) })

export interface ListarCuentasParams {
  page?: number
  pageSize?: number
  /** Nombre, RNC o documento. */
  query?: string
  /** Sin él, las abiertas (con saldo, más las anuladas que tienen abonos). */
  estado?: EstadoCuenta | 'abiertas' | 'todas'
}

export interface ListarPagosParams {
  page?: number
  pageSize?: number
  /** RNC o cédula del proveedor. */
  proveedor_rnc?: string
  /** Nombre, para los que no tienen RNC. */
  proveedor?: string
  /** Parte del número de factura. */
  documento?: string
  /** Fecha del pago (AAAA-MM-DD), inclusive. */
  desde?: string
  hasta?: string
}

/** A quién pertenece un estado de cuenta: el cliente, o el RNC o el nombre guardado. */
export type TerceroCuenta = { client_id: number } | { rnc: string } | { nombre: string }

export interface AbonoInput {
  monto: number
  /** AAAA-MM-DD, nunca futura. */
  fecha: string
  metodo: MetodoAbono
  observaciones?: string
  /** UUID de este intento: repetir la petición con la misma clave no registra otro abono. */
  idempotency_key: string
}

export interface SaldoInput {
  /** Por cobrar. */
  client_id?: number
  /** Por pagar. */
  proveedor_id?: number
  monto: number
  fecha: string
  fecha_vencimiento: string
  documento?: string
  idempotency_key: string
}

export interface ApiCuentas {
  /** La lista, de la que vence antes a la que vence después. */
  listar(params?: ListarCuentasParams): Promise<ListaCuentas>
  resumen(): Promise<ResumenCuentas>
  estadoCuenta(tercero: TerceroCuenta): Promise<ExtractoTercero>
  detalle(id: number): Promise<CuentaDetalle>
  registrarAbono(cuentaId: number, input: AbonoInput): Promise<AbonoResultado>
  anularAbono(abonoId: number, motivo?: string): Promise<AbonoResultado>
  crearSaldo(input: SaldoInput): Promise<CuentaResultado>
  /** Solo un saldo inicial sin abonos. */
  anularSaldo(cuentaId: number, motivo?: string): Promise<CuentaResultado>
  arranque(): Promise<Arranque>
  guardarArranque(fecha: string): Promise<Arranque>
  /** Lo pagado a proveedores, de lo más nuevo a lo más viejo. Solo en por pagar. */
  listarPagos(params?: ListarPagosParams): Promise<ListaPagos>
}

/** El servicio de un lado: 'cobrar' (/api/cuentas-cobrar) o 'pagar' (/api/cuentas-pagar). */
export function apiCuentas(tipo: TipoCuenta): ApiCuentas {
  const r = rutasCuentas(tipo)
  return {
    async listar(params = {}) {
      return parsear(listaCuentasSchema, await getJson<unknown>(r.lista({ ...params })), `GET cuentas-${tipo}`)
    },
    async resumen() {
      return parsear(resumenCuentasSchema, await getJson<unknown>(r.resumen()), 'GET resumen')
    },
    async estadoCuenta(tercero) {
      return parsear(estadoCuentaSchema, await getJson<unknown>(r.estadoCuenta(tercero)), 'GET estado-cuenta')
    },
    async detalle(id) {
      return parsear(cuentaDetalleSchema, await getJson<unknown>(r.detalle(id)), `GET ${id}`)
    },
    async registrarAbono(cuentaId, input) {
      return parsear(abonoResultadoSchema, await enviar(r.abonos(cuentaId), 'POST', input), 'POST abonos')
    },
    async anularAbono(abonoId, motivo) {
      return parsear(abonoResultadoSchema, await enviar(r.anularAbono(abonoId), 'POST', { motivo }), 'POST anular abono')
    },
    async crearSaldo(input) {
      return parsear(cuentaResultadoSchema, await enviar(r.saldos(), 'POST', input), 'POST saldos')
    },
    async anularSaldo(cuentaId, motivo) {
      return parsear(cuentaResultadoSchema, await enviar(r.anularSaldo(cuentaId), 'POST', { motivo }), 'POST anular saldo')
    },
    async arranque() {
      return parsear(arranqueSchema, await getJson<unknown>(r.arranque()), 'GET arranque')
    },
    async guardarArranque(fecha) {
      return parsear(arranqueSchema, await enviar(r.arranque(), 'PUT', { fecha_arranque: fecha }), 'PUT arranque')
    },
    async listarPagos(params = {}) {
      return parsear(listaPagosSchema, await getJson<unknown>(r.pagos({ ...params })), 'GET pagos')
    },
  }
}
