// Cuentas por cobrar y por pagar (src/features/cuentas + src/api/schemas/cuentas.ts), sin navegador ni servidor:
//   1. CONTRATO: las respuestas REALES del modelo de la API (scripts/fixtures/cuentas/*.json, volcadas por
//      `php tools/test_cuentas.php --fixtures=<carpeta>` en api-gratex) pasan por los esquemas Zod.
//   2. Reglas de los formularios (dinero en centavos, fechas, saldo) y sus mensajes.
//   3. Rutas: las mismas que atiende la API (api-gratex docs/modules/cuentas.md) y la frescura de la caché.
//
// Para regenerar los fixtures (en api-gratex, con pdo_sqlite):
//   php -d extension=php_pdo_sqlite.dll tools/test_cuentas.php --fixtures=<ruta de fiscalo-react>/scripts/fixtures/cuentas
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-cuentas.ts
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import { fileURLToPath } from 'node:url'
import {
  ESTADOS_CUENTA, METODOS_ABONO, abonoFormSchema, abonoResultadoSchema, arranqueSchema, cuentaDetalleSchema, cuentaResultadoSchema,
  estadoCuentaSchema, listaCuentasSchema, listaPagosSchema, resumenCuentasSchema, saldoFormSchema,
} from '../src/api/schemas/cuentas.ts'
import { erroresPorCampo } from '../src/api/schemas/cobros.ts'
import { rutasCuentas } from '../src/api/rutas-cuentas.ts'
import type { Cuenta, Pago } from '../src/api/schemas/cuentas.ts'
import { crearCuentasKeys } from '../src/features/cuentas/claves.ts'
import { NAV, TITLES, navModuleFor, puedeVerVista, type SesionNav } from '../src/config/navigation.ts'
import { MODULE_CATALOG } from '../src/config/permissions.ts'
import {
  ESTADOS_FILTRO, TEXTOS, TONO_ESTADO_CUENTA, admiteAbono, puedeAnularAbono, puedeAnularSaldo, saldoPendiente, sumarDias, textoOrigen,
  terceroDe, textoVencimiento, filtroProveedor, puedeAnularPago, textoComoPago, valorProveedor, cuentasPagables,
} from '../src/features/cuentas/format.ts'
import { staleTimeFor, FRESCURA } from '../src/config/cache.ts'
import { gastoFormSchema } from '../src/features/expenses/gasto.schema.ts'
import { admiteCondicion, admiteMetodo, cuerpoCondicion, puedeCambiarCondicion, vencimientoPorDefecto } from '../src/features/expenses/condicion.ts'
import type { GastoRow } from '../src/api/types.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean, obtenido?: unknown) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}${ok || obtenido === undefined ? '' : ` → ${JSON.stringify(obtenido).slice(0, 400)}`}`)
}
const igual = (desc: string, obtenido: unknown, esperado: unknown) =>
  chk(desc, JSON.stringify(obtenido) === JSON.stringify(esperado), obtenido)

const fixture = (nombre: string): unknown =>
  (JSON.parse(readFileSync(new URL(`./fixtures/cuentas/${nombre}.json`, import.meta.url), 'utf8')) as { data: unknown }).data

/** Parsea y devuelve el dato; si no pasa, anota el primer problema y devuelve null. */
function pasa<T>(desc: string, schema: { safeParse(d: unknown): { success: true; data: T } | { success: false; error: { issues: unknown[] } } }, dato: unknown): T | null {
  const r = schema.safeParse(dato)
  chk(desc, r.success, r.success ? undefined : r.error.issues[0])
  return r.success ? r.data : null
}

// ---------------------------------------------------------------------------
console.log('1. Contrato con la API: las respuestas reales pasan por los esquemas')
const lista = pasa('lista (GET /api/cuentas-cobrar) pasa por listaCuentasSchema', listaCuentasSchema, fixture('lista'))
chk('la lista trae los cinco estados', !!lista && ESTADOS_CUENTA.every((e) => lista.filas.some((f) => f.estado === e)), lista?.filas.map((f) => f.estado))
chk('la lista trae arranque, aviso de sincronización y paginación', !!lista && lista.arranque === '2026-12-01' && lista.aviso === null && lista.pagination.total === lista.filas.length)
chk('una anulada con abonos trae su aviso', !!lista && lista.filas.some((f) => f.estado === 'Anulada' && f.con_abonos && (f.aviso ?? '').includes('cuenta nueva')))
chk('saldo = monto - abonado en cada fila', !!lista && lista.filas.every((f) => Math.round((f.monto - f.abonado) * 100) === Math.round(f.saldo * 100)))

const resumen = pasa('resumen pasa por resumenCuentasSchema', resumenCuentasSchema, fixture('resumen'))
chk('el total es la suma de los tramos', !!resumen && Math.round(resumen.total * 100) === Math.round(Object.values(resumen.tramos).reduce((a, b) => a + b, 0) * 100), resumen)

const estadoCuenta = pasa('estado de cuenta pasa por estadoCuentaSchema', estadoCuentaSchema, fixture('estado-cuenta'))
chk('...con el nombre del cliente y sus cuentas', estadoCuenta?.tercero.nombre === 'ACME Dominicana SRL' && estadoCuenta.filas.length === 2)

const detalle = pasa('detalle (GET /api/cuentas-cobrar/{id}) pasa por cuentaDetalleSchema', cuentaDetalleSchema, fixture('detalle'))
chk('el detalle trae un abono automático, uno anulado, la nota y la retención', !!detalle && detalle.abonos.some((a) => a.automatico)
  && detalle.abonos.some((a) => a.anulado) && detalle.notas[0]?.ncf === 'E340000000101' && detalle.desglose.retencion_itbis === 1350)

const arranque = pasa('arranque pasa por arranqueSchema', arranqueSchema, fixture('arranque'))
chk('con abonos ya no se puede cambiar', arranque?.editable === false)
const abono = pasa('abonar pasa por abonoResultadoSchema', abonoResultadoSchema, fixture('abono'))
chk('un abono nuevo no es repetido', abono?.repetido === false && abono.abono.metodo === 'transferencia')
const saldo = pasa('cargar un saldo inicial pasa por cuentaResultadoSchema', cuentaResultadoSchema, fixture('saldo'))
chk('el saldo inicial es una cuenta de origen saldo', saldo?.cuenta.origen === 'saldo')

const pagos = pasa('pagos (GET /api/cuentas-pagar/pagos) pasa por listaPagosSchema', listaPagosSchema, fixture('pagos'))
chk('trae abonos, lo pagado al registrar y anulados', !!pagos && pagos.filas.some((p) => p.tipo === 'abono' && !p.anulado)
  && pagos.filas.some((p) => p.tipo === 'contado') && pagos.filas.some((p) => p.anulado))
// Todo cabe en la primera página: los totales son los de sus filas vigentes, lo que no es dinero aparte.
const suma = (sinDinero: boolean) => (pagos?.filas ?? [])
  .filter((p) => !p.anulado && (p.metodo === 'retencion' || p.metodo === 'nota_credito') === sinDinero)
  .reduce((a, p) => a + Math.round(p.monto * 100), 0)
igual('los totales son los de las filas vigentes', [pagos?.pagination.total, pagos?.totales.pagado, pagos?.totales.no_monetario],
  [pagos?.filas.length, (suma(false) / 100).toFixed(2), (suma(true) / 100).toFixed(2)])
chk('trae los proveedores del filtro, con y sin RNC', !!pagos && pagos.proveedores.some((p) => p.rnc === null) && pagos.proveedores.some((p) => p.rnc !== null))

// ---------------------------------------------------------------------------
console.log('2. Reglas de los formularios')
const HOY = '2026-12-22'
const abonoForm = abonoFormSchema(10000, HOY)
const errores = (v: Record<string, unknown>) => {
  const r = abonoForm.safeParse({ monto: '100', fecha: HOY, metodo: 'efectivo', observaciones: '', ...v })
  return r.success ? {} : erroresPorCampo(r.error)
}
igual('un abono por el saldo exacto vale', errores({}), {})
igual('retención es un método', errores({ metodo: 'retencion' }), {})
chk('más que el saldo no', errores({ monto: '100.01' }).monto?.includes('RD$ 100.00') === true, errores({ monto: '100.01' }))
chk('una fecha futura no', errores({ fecha: '2026-12-23' }).fecha === 'La fecha del abono no puede ser posterior a hoy.', errores({ fecha: '2026-12-23' }))
chk('sin método no', errores({ metodo: '' }).metodo === 'Elige cómo se pagó.', errores({ metodo: '' }))
chk('monto vacío, cero o con letras no', !!errores({ monto: '' }).monto && !!errores({ monto: '0' }).monto && !!errores({ monto: 'mil' }).monto)
chk('observaciones de más de 255 no', !!errores({ observaciones: 'x'.repeat(256) }).observaciones)
chk('con nota de crédito hay que anotar su NCF', errores({ metodo: 'nota_credito', observaciones: '  ' }).observaciones === 'Anota el NCF de la nota de crédito.'
  && JSON.stringify(errores({ metodo: 'nota_credito', observaciones: 'E340000000101' })) === '{}')
chk('los seis métodos del servidor, ni uno más', METODOS_ABONO.join() === 'efectivo,transferencia,cheque,tarjeta,retencion,nota_credito')

const saldoForm = saldoFormSchema('cobrar', HOY)
const base = { terceroId: 1, monto: '8,200.00', fecha: '2026-12-01', fechaVencimiento: '2026-12-31', documento: '' }
const eSaldo = (v: Record<string, unknown>) => {
  const r = saldoForm.safeParse({ ...base, ...v })
  return r.success ? {} : erroresPorCampo(r.error)
}
igual('un saldo inicial con monto escrito con comas vale', eSaldo({}), {})
chk('sin cliente, futuro, sin vencimiento o documento largo no', eSaldo({ terceroId: null }).terceroId === 'Elige un cliente.' && !!eSaldo({ fecha: '2026-12-23' }).fecha
  && !!eSaldo({ fechaVencimiento: '' }).fechaVencimiento && !!eSaldo({ documento: 'x'.repeat(41) }).documento)
chk('por pagar pide un proveedor', (() => {
  const r = saldoFormSchema('pagar', HOY).safeParse({ ...base, terceroId: null })
  return !r.success && erroresPorCampo(r.error).terceroId === 'Elige un proveedor.'
})())

// ---------------------------------------------------------------------------
console.log('3. Rutas y caché')
const r = rutasCuentas('cobrar')
igual('lista con filtros', r.lista({ page: 2, estado: 'todas', query: 'acme' }), '/api/cuentas-cobrar?page=2&estado=todas&query=acme')
igual('resumen, detalle, abonos y anular abono', [r.resumen(), r.detalle(5), r.abonos(5), r.anularAbono(9)],
  ['/api/cuentas-cobrar/resumen', '/api/cuentas-cobrar/5', '/api/cuentas-cobrar/5/abonos', '/api/cuentas-cobrar/abonos/9/anular'])
igual('estado de cuenta, saldos, anular saldo y arranque', [r.estadoCuenta({ client_id: 3 }), r.saldos(), r.anularSaldo(4), r.arranque()],
  ['/api/cuentas-cobrar/estado-cuenta?client_id=3', '/api/cuentas-cobrar/saldos', '/api/cuentas-cobrar/4/anular', '/api/cuentas-cobrar/arranque'])
igual('por pagar usa su segmento', rutasCuentas('pagar').estadoCuenta({ nombre: 'Suplidora X' }), '/api/cuentas-pagar/estado-cuenta?nombre=Suplidora+X')
chk('las cuentas son datos volátiles', staleTimeFor(['cuentas-cobrar', 'lista']) === FRESCURA.VOLATIL && staleTimeFor(['cuentas-pagar']) === FRESCURA.VOLATIL)
igual('pagos: los cinco filtros; lo vacío no se manda', [
  rutasCuentas('pagar').pagos({ page: 2, pageSize: 25, proveedor_rnc: '101023456', documento: 'E31', desde: '2026-12-01', hasta: '2026-12-31' }),
  rutasCuentas('pagar').pagos({ proveedor: 'Gasto menor', documento: '', desde: undefined }),
], [
  '/api/cuentas-pagar/pagos?page=2&pageSize=25&proveedor_rnc=101023456&documento=E31&desde=2026-12-01&hasta=2026-12-31',
  '/api/cuentas-pagar/pagos?proveedor=Gasto+menor',
])
chk('abonar y anular refrescan la lista de pagos', crearCuentasKeys('pagar').pagos({})[0] === crearCuentasKeys('pagar').todo[0])

// ---------------------------------------------------------------------------
console.log('4. Menú y permisos')
const finanzas = NAV.find((g) => g.group === 'Finanzas')?.items ?? []
igual('Finanzas: Por cobrar, Por pagar y Pagos antes de Tesorería', finanzas.map((i) => i.id), ['por-cobrar', 'por-pagar', 'pagos', 'tesoreria', 'reportes'])
igual('Pagos va con el permiso de Por pagar', [finanzas[2]?.label, finanzas[2]?.icon, finanzas[2]?.module, TITLES.pagos, navModuleFor('pagos')],
  ['Pagos', 'credit-card', 'cuentas-pagar', 'Pagos a proveedores', 'cuentas-pagar'])
igual('...cada una con su icono y su módulo', finanzas.slice(0, 2).map((i) => [i.label, i.icon, i.module]),
  [['Por cobrar', 'hand-coins', 'cuentas-cobrar'], ['Por pagar', 'banknote', 'cuentas-pagar']])
igual('títulos de las dos vistas', [TITLES['por-cobrar'], TITLES['por-pagar']], ['Cuentas por cobrar', 'Cuentas por pagar'])
igual('el módulo sale de la vista', [navModuleFor('por-cobrar'), navModuleFor('por-pagar')], ['cuentas-cobrar', 'cuentas-pagar'])
const solo: SesionNav = { role: 'cajero', permissions: ['cuentas-pagar'] }
chk('sin el módulo no se ve', !puedeVerVista(solo, 'por-cobrar') && puedeVerVista(solo, 'por-pagar') && puedeVerVista(solo, 'pagos'))
chk('con solo por cobrar no se ven los pagos', !puedeVerVista({ role: 'cajero', permissions: ['cuentas-cobrar'] }, 'pagos'))
chk('MODULE_CATALOG los trae con su nombre', MODULE_CATALOG.some((m) => m.id === 'cuentas-cobrar' && m.label === 'Cuentas por cobrar')
  && MODULE_CATALOG.some((m) => m.id === 'cuentas-pagar' && m.label === 'Cuentas por pagar'))

// ---------------------------------------------------------------------------
console.log('5. Reglas de pantalla')
const pago = (p: Partial<Pago>): Pago => ({
  tipo: 'abono', id: 1, cuenta_id: 1, gasto_id: null, fecha: '2026-12-10', proveedor: { nombre: 'Suplidora X', rnc: '101023456' },
  documento: 'E310000000001', metodo: 'efectivo', monto: 10, anulado: false, anulado_motivo: null, observaciones: null, ...p,
})
igual('cómo se pagó: la forma; una compra de contado sin ella dice «Contado»',
  [textoComoPago(pago({ metodo: 'transferencia' })), textoComoPago(pago({ tipo: 'contado', metodo: null }))], ['Transferencia', 'Contado'])
igual('solo se anula un abono vigente', [
  puedeAnularPago(pago({})), puedeAnularPago(pago({ anulado: true })), puedeAnularPago(pago({ tipo: 'contado' })),
], [true, false, false])
igual('el filtro de proveedor viaja por RNC, o por nombre si no lo tiene', [
  filtroProveedor(valorProveedor({ nombre: 'Suplidora X', rnc: '101023456' })),
  filtroProveedor(valorProveedor({ nombre: 'Gasto menor', rnc: null })), filtroProveedor(''),
], [{ proveedor_rnc: '101023456' }, { proveedor: 'Gasto menor' }, {}])
const deuda = (id: number, estado: Cuenta['estado'], saldo: number, vence: string): Cuenta =>
  ({ ...(lista?.filas[0] as Cuenta), id, estado, saldo, fecha_vencimiento: vence })
igual('se le paga a lo que tiene saldo y no está anulada, primero lo que vence antes', cuentasPagables([
  deuda(1, 'Saldada', 0, '2026-12-01'), deuda(2, 'Anulada', 50, '2026-12-02'), deuda(3, 'Pendiente', 80, '2027-01-15'), deuda(4, 'Parcial', 20, '2026-12-30'),
]).map((c) => c.id), [4, 3])
const filas = lista?.filas ?? []
const por = (estado: string) => filas.find((f) => f.estado === estado) as Cuenta
igual('admite abono: con saldo y sin anular', filas.map((f) => admiteAbono(f)), filas.map((f) => f.estado !== 'Saldada' && f.estado !== 'Anulada'))
const s1 = saldo?.cuenta as Cuenta
igual('lo que se suma en la página no incluye las anuladas: da el total del resumen', saldoPendiente(filas), resumen?.total)
chk('anular saldo inicial: solo un saldo sin abonos y sin anular', puedeAnularSaldo(s1) && !puedeAnularSaldo({ ...s1, con_abonos: true })
  && !puedeAnularSaldo({ ...s1, estado: 'Anulada' }) && !puedeAnularSaldo(por('Parcial')))
const abonos = detalle?.abonos ?? []
chk('anular abono: ni los automáticos ni los ya anulados', abonos.length > 2 && abonos.every((a) => puedeAnularAbono(a) === (!a.automatico && !a.anulado)))
const v = { ...por('Pendiente'), fecha_vencimiento: '2026-12-22' }
igual('textos de vencimiento', [
  textoVencimiento(v, '2026-12-22'), textoVencimiento({ ...v, fecha_vencimiento: '2026-12-23' }, '2026-12-22'),
  textoVencimiento({ ...v, fecha_vencimiento: '2026-12-21', estado: 'Vencida' }, '2026-12-22'),
  textoVencimiento({ ...v, fecha_vencimiento: '2027-01-01' }, '2026-12-22'), textoVencimiento({ ...v, estado: 'Saldada' }, '2026-12-22'),
], ['Vence hoy', 'Vence mañana', 'Vencida hace 1 día', 'Vence en 10 días', ''])
igual('origen en palabras', ['factura', 'gasto', 'recibido', 'saldo'].map((o) => textoOrigen({ ...v, origen: o as Cuenta['origen'], tipo_documento: o === 'saldo' ? 'Saldo' : 'E31' })),
  ['Factura E31', 'Compra E31', 'e-CF recibido E31', 'Saldo inicial'])
igual('una factura simple se dice así, no «Factura Factura»', textoOrigen({ ...v, origen: 'factura', tipo_documento: 'Factura' }), 'Factura simple')
igual('el filtro empieza en Abiertas y ofrece todos los estados', ESTADOS_FILTRO.map((e) => e.id),
  ['abiertas', 'Pendiente', 'Parcial', 'Vencida', 'Saldada', 'Anulada', 'todas'])
igual('cada estado tiene su tono', ESTADOS_CUENTA.map((e) => TONO_ESTADO_CUENTA[e]), ['info', 'warning', 'danger', 'success', 'neutral'])
igual('textos de cada lado', [TEXTOS.cobrar.tercero, TEXTOS.cobrar.monto, TEXTOS.pagar.tercero, TEXTOS.pagar.monto], ['Cliente', 'A cobrar', 'Proveedor', 'A pagar'])
igual('sumar días cruza meses y años', [sumarDias('2026-12-01', 30), sumarDias('2026-12-22', 30), sumarDias('2028-02-28', 1)], ['2026-12-31', '2027-01-21', '2028-02-29'])

const conTercero = (tercero: Cuenta['tercero']) => terceroDe({ tercero })
igual('el estado de cuenta se pide por cliente, si no por RNC, si no por nombre', [
  conTercero({ client_id: 3, nombre: 'ACME', rnc: '101' }), conTercero({ client_id: null, nombre: 'Suplidora', rnc: '131880681' }),
  conTercero({ client_id: null, nombre: 'Don Pepe', rnc: null }),
], [{ client_id: 3 }, { rnc: '131880681' }, { nombre: 'Don Pepe' }])

// ── 6. Condición de pago en Compras (contado o crédito) ──────────────────────────────────────────────────────────────
console.log('condición de pago de una compra')
// El esquema del alta importa `@/lib/format` (alias de Vite): se le enseña a Node a resolver `@/` (como test-gasto-envio-diferido).
const RESOLVER_ALIAS = `
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
let raiz = ''
export function initialize(datos) { raiz = datos.raiz }
export async function resolve(especificador, contexto, siguiente) {
  if (especificador.startsWith('@/')) {
    const base = join(raiz, especificador.slice(2))
    for (const candidato of [base + '.ts', join(base, 'index.ts')]) {
      if (existsSync(candidato)) return siguiente(pathToFileURL(candidato).href, contexto)
    }
  }
  return siguiente(especificador, contexto)
}
`
register('data:text/javascript,' + encodeURIComponent(RESOLVER_ALIAS), {
  parentURL: import.meta.url,
  data: { raiz: fileURLToPath(new URL('../src/', import.meta.url)) },
})
const { createGastoSchema } = await import('../src/api/schemas/gasto.ts')

const alta = {
  categoria: 'facturas_proveedores', tipo_gasto: 'E31', tipo_bienes_servicios: '02', rnc_proveedor: '131880681', nombre_proveedor: 'Suplidora',
  ncf: 'E310000000123', items: [{ description: 'Cemento', amount: 100, quantity: 1 }],
}
const salida = (extra: Record<string, unknown>) => {
  const r = createGastoSchema.safeParse({ ...alta, ...extra })
  return r.success ? (r.data as Record<string, unknown>) : null
}
igual('a crédito, la condición y el vencimiento llegan al cuerpo', [salida({ tipo_pago: 2, fecha_limite_pago: '2026-12-31' })?.tipo_pago,
  salida({ tipo_pago: 2, fecha_limite_pago: '2026-12-31' })?.fecha_limite_pago], [2, '2026-12-31'])
chk('a contado el cuerpo es el de hoy, sin las dos claves', salida({}) !== null && !('tipo_pago' in salida({})!) && !('fecha_limite_pago' in salida({})!))
chk('una condición que no es 1 ni 2 se rechaza', salida({ tipo_pago: 3 }) === null)

igual('vence 30 días después de la compra; sin fecha no hay sugerencia',
  [vencimientoPorDefecto('2026-12-01'), vencimientoPorDefecto('2026-12-22'), vencimientoPorDefecto('')], ['2026-12-31', '2027-01-21', ''])
igual('piden condición las compras, no las notas de crédito ni los gastos menores', [
  ...['E31', 'E33', 'E41', 'E47', 'E34'].map((t) => admiteCondicion('facturas_proveedores', t)), admiteCondicion('gastos_menores', 'E43'),
], [true, true, true, true, false, false])
igual('lo que viaja: a contado solo la condición; a crédito, también el vencimiento',
  [cuerpoCondicion(1, '2026-12-31'), cuerpoCondicion(2, '2026-12-31')], [{ tipo_pago: 1 }, { tipo_pago: 2, fecha_limite_pago: '2026-12-31' }])
igual('a contado viaja cómo se pagó; a crédito no',
  [cuerpoCondicion(1, '', 'cheque'), cuerpoCondicion(2, '2027-01-01', 'cheque')],
  [{ tipo_pago: 1, metodo_pago: 'cheque' }, { tipo_pago: 2, fecha_limite_pago: '2027-01-01' }])
igual('se pregunta cómo se pagó a contado y en los gastos menores, no a crédito ni en una nota de crédito', [
  admiteMetodo('facturas_proveedores', 'E31', 1), admiteMetodo('facturas_proveedores', 'E41', 1), admiteMetodo('gastos_menores', 'E43', 1),
  admiteMetodo('facturas_proveedores', 'E31', 2), admiteMetodo('facturas_proveedores', 'E34', 1),
], [true, true, true, false, false])
const conMetodo = createGastoSchema.safeParse({ ...alta, tipo_pago: 1, metodo_pago: 'transferencia' })
chk('cómo se pagó llega al cuerpo (Zod no lo descarta)', conMetodo.success && conMetodo.data.metodo_pago === 'transferencia')
chk('una forma que no es de contado se rechaza', !createGastoSchema.safeParse({ ...alta, metodo_pago: 'retencion' }).success)

const compra = (extra: Partial<GastoRow>): GastoRow => ({ id: 1, categoria: 'facturas_proveedores', tipo_gasto: 'E31', es_auto_emision: 0, estado_dgii: null, ...extra })
const e41 = (estado: string | null) => compra({ tipo_gasto: 'E41', es_auto_emision: 1, estado_dgii: estado })
igual('se cambia: registrada a mano, o E41 que la DGII no aceptó', [
  puedeCambiarCondicion(compra({})), puedeCambiarCondicion(e41('RECHAZADO')), puedeCambiarCondicion(e41('PENDIENTE_EMISION')),
  puedeCambiarCondicion(e41('ERROR')), puedeCambiarCondicion(e41('NO_ENCONTRADO')),
], [true, true, true, true, true])
igual('no se cambia: aceptada, enviándose, sin estado, nota de crédito o gasto menor', [
  puedeCambiarCondicion(e41('ACEPTADO')), puedeCambiarCondicion(e41('EN_ENVIO')), puedeCambiarCondicion(e41(null)),
  puedeCambiarCondicion(compra({ tipo_gasto: 'E34' })), puedeCambiarCondicion(compra({ categoria: 'gastos_menores', tipo_gasto: 'E43', es_auto_emision: 1 })),
], [false, false, false, false, false])
chk('el indicador de emisión propia como texto "1" (lo que manda PHP) cuenta igual',
  !puedeCambiarCondicion(compra({ tipo_gasto: 'E41', es_auto_emision: '1' as unknown as number, estado_dgii: 'ACEPTADO' })))

const formulario = {
  esCompra: true, recibido: true, tipo: 'E31', tipoBienes: '02', proveedor: { rnc: '131880681' }, ncf: 'E310000000123', fecha: '2026-12-22',
  lineas: [{ id: 1, description: 'Cemento', quantity: 1, amount: 100, itbis_amount: 0, unidad_medida: 43 }],
}
const erroresDe = (extra: Record<string, unknown>) => {
  const r = gastoFormSchema.safeParse({ ...formulario, ...extra })
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
}
igual('a crédito el vencimiento es obligatorio y no puede quedar antes de la compra', [
  erroresDe({ condicion: 2, vence: '' }), erroresDe({ condicion: 2, vence: '2026-12-21' }),
  erroresDe({ condicion: 2, vence: '2026-12-22' }), erroresDe({ condicion: 1, vence: '' }),
], [['vence: Pon la fecha de vencimiento.'], ['vence: El vencimiento no puede ser anterior a la fecha de la compra.'], [], []])

// ── 7. Hallazgos de la revisión final (lo que solo React ejecuta se mira en el texto de los archivos) ─────────────────
console.log('revisión final')
const fuente = (ruta: string) => readFileSync(new URL(`../src/features/cuentas/${ruta}`, import.meta.url), 'utf8')
chk('la lista muestra el aviso de cada cuenta (una compra rechazada y repetida se ve sin abrirla)', fuente('components/TablaCuentas.tsx').includes('<AvisoDeCuenta cuenta={c} />'))
chk('el estado de cuenta también', fuente('components/EstadoCuentaPanel.tsx').includes('<AvisoDeCuenta cuenta={c} />'))
// TblWrap pone display:block a .cell-sub con dos clases de peso: la regla que esconde la línea de teléfono necesita más que una.
const css = readFileSync(new URL('../src/styles/cuentas.css', import.meta.url), 'utf8')
chk('la línea de teléfono bajo el nombre no se ve cuando las columnas sí están', /^\.tbl-ajusta \.cell-sub\.cuentas-movil \{ display: none; \}/m.test(css))
const saldoModal = fuente('components/SaldoInicialModal.tsx')
chk('un saldo inicial no trae la fecha de hoy: es una deuda vieja y la persona escribe su fecha', /const \[fecha, setFecha\] = useState\(''\)/.test(saldoModal))

console.log(`\n${total - fallos}/${total} OK`)
process.exit(fallos === 0 ? 0 : 1)
