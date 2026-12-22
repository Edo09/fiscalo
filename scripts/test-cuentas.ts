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
import {
  ESTADOS_CUENTA, METODOS_ABONO, abonoFormSchema, abonoResultadoSchema, arranqueSchema, cuentaDetalleSchema, cuentaResultadoSchema,
  estadoCuentaSchema, listaCuentasSchema, resumenCuentasSchema, saldoFormSchema,
} from '../src/api/schemas/cuentas.ts'
import { erroresPorCampo } from '../src/api/schemas/cobros.ts'
import { rutasCuentas } from '../src/api/rutas-cuentas.ts'
import { staleTimeFor, FRESCURA } from '../src/config/cache.ts'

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

console.log(`\n${total - fallos}/${total} OK`)
process.exit(fallos === 0 ? 0 : 1)
