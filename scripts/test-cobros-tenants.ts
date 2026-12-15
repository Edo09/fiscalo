// Cobros de tenants (la plataforma le cobra a las empresas que la usan: src/features/cobros con el ámbito 'tenants',
// src/api/rutas-cobros.ts y src/api/schemas/cobros.ts), sin navegador ni servidor:
//   1. CONTRATO: las respuestas REALES del modelo de la API en el ámbito de tenants (scripts/fixtures/cobros-tenants/*.json,
//      volcadas por `php tools/test_cobros_tenants.php --fixtures=<carpeta>` en api-gratex) pasan por los MISMOS esquemas Zod
//      que los cobros de una empresa, y el buscador de tenants por el suyo. Los tenants del fixture son inventados.
//   2. RUTAS: el servicio de cada ámbito pide la base correcta (/api/cobros o /api/cobros-tenants) y las mismas formas de ruta
//      que reconoce el servidor (CobroReglas::ruta); un ámbito no pide nunca la ruta del otro.
//   3. CLAVES de caché y frescura: cada ámbito tiene su raíz, así una mutación invalida solo lo suyo.
//   4. STORES de interfaz: uno por ámbito, independientes, y los dos se reinician al cambiar de sesión.
//   5. NAVEGACIÓN: la vista y su item del menú son solo para cuentas de soporte (acceso global), sin fail-open.
//   6. El texto del buscador de tenants.
//   7. El directorio de tenants (la pestaña Clientes): contrato con lo que debe cada uno, filtros, conteos y rótulos.
//   8. "No es cliente": quitar a un tenant de la lista (contrato de la respuesta, ruta, modal y lo que se ve y se cuenta).
//   9. Quién se cobra y los grupos: una fila por grupo, y lo que no se cobra con su razón.
//  10. La tarjeta del cobro mensual total.
//  11. Quién paga dentro de un grupo: la fila se nombra por quien paga, y cada empresa dice si paga.
//  12. El cobro mensual es por empresa que paga: el total de cada unidad y la tarjeta.
//  13. Aviso de vencimiento: el contrato de los ajustes de soporte (politica) y del banner de la empresa (aviso-pago), sus rutas y su servicio.
//  14. Pestaña Avisos (solo la plataforma): etiquetas, el borrador de los ajustes, la excepción de una empresa y su cableado.
//  15. Bloqueo de la emisión: los campos nuevos del contrato (lo general, la excepción de cinco claves, lo que bloquearía cada empresa), la simulación
//      del bloqueo, el aviso de una empresa bloqueada, la ruta y el hook de la simulación y las ayudas puras de la confirmación.
//
// Para regenerar los fixtures (en api-gratex, con pdo_sqlite):
//   php -d extension=php_pdo_sqlite.dll tools/test_cobros_tenants.php --fixtures=<ruta de fiscalo-react>/scripts/fixtures/cobros-tenants
// Los de las secciones 13 y 15 (politica, politica-general, politica-excepcion, politica-simulacion y aviso-pago-*) los vuelca otra suite:
//   php -d extension=php_pdo_sqlite.dll tools/test_cobros_politica.php --fixtures=<ruta de fiscalo-react>/scripts/fixtures/cobros-tenants
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-cobros-tenants.ts
import { readFileSync } from 'node:fs'
import {
  ESTADOS_COBRO, MOTIVOS_SIGUIENTE, NIVELES_PAGO, avisoPagoSchema, cobroDetalleSchema, cobroSchema, configCobroSchema, empresaPoliticaSchema, excepcionPoliticaSchema,
  excepcionResultadoSchema, exclusionResultadoSchema, pagaResultadoSchema, pagoAnuladoSchema, pagoResultadoSchema, panelClienteSchema, politicaCobrosSchema, politicaGeneralSchema,
  recordatorioResultadoSchema, recordatoriosCobrosSchema, resumenCobrosSchema, tenantBuscadoSchema, tenantsBuscadosSchema,
} from '../src/api/schemas/cobros.ts'
import { BASE_COBROS, BASE_COBROS_TENANTS, RUTA_AVISO_PAGO, consultaDeSimulacion, rutasCobros } from '../src/api/rutas-cobros.ts'
import { cobrosKeys, cobrosTenantsKeys, crearCobrosKeys } from '../src/features/cobros/claves.ts'
import {
  detalleCobroMensual, detalleTenant, empresasDelGrupo, etiquetaOculta, subtituloTenant, textoGrupo, textoQuitarGrupo, textoSiguiente, totalMensual,
} from '../src/features/cobros/format.ts'
import {
  FILTROS_DIRECTORIO, MAX_DIRECTORIO, TIPOS_DIRECTORIO, clientesDelDirectorio, conteoDeFiltro, contarOcultas, cumpleFiltro, filtrarDirectorio, totalCobroMensual,
  resumenDirectorio, type FiltroDirectorio, type TipoDirectorio,
} from '../src/features/cobros/directorio.ts'
import {
  DIAS_ANTES_MAX, DIAS_ANTES_MIN, EXCEPCION_VACIA, GRACIA_MAX, GRACIA_MIN, MARCADORES_AVISO, MAX_MOTIVO_EXCEPCION, MAX_TEXTO_AVISO, MAX_TEXTO_BLOQUEO, MSG_GRACIA, MSG_PRORROGA,
  OPCIONES_AVISAR, OPCIONES_BLOQUEAR, TEXTO_AVISO_POR_DEFECTO, TEXTO_BLOQUEO_POR_DEFECTO,
  avisarDeValor, bloquearDeValor, borradorDeExcepcion, borradorDeGeneral, detalleNivel, diasAntesDe, empresasQueSeBloquean, estadoDeExcepcion, estadoDelBorrador, etiquetaAvisar,
  etiquetaBloquear, etiquetaNivel, excepcionDeBorrador, fechaCorta as fechaCortaPolitica, graciaDe, prorrogaInicial, requiereConfirmarBloqueo, resumenExcepcion,
  textoConfirmarBloqueo, textoSeBloquearia, tonoNivel, valorDeAvisar, valorDeBloquear,
} from '../src/features/cobros/formatPolitica.ts'
import {
  NAV, TITLES, debeSalirDeVista, navModuleFor, navSoloAccesoGlobal, navSoloAdmin, navTopFor, puedeVerItem, puedeVerVista,
} from '../src/config/navigation.ts'
import { FRESCURA, staleTimeFor } from '../src/config/cache.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean, obtenido?: unknown) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}${ok || obtenido === undefined ? '' : ` → ${JSON.stringify(obtenido).slice(0, 400)}`}`)
}
const igual = (desc: string, obtenido: unknown, esperado: unknown) =>
  chk(desc, JSON.stringify(obtenido) === JSON.stringify(esperado), obtenido)

const fixture = (nombre: string): { data: unknown; pagination?: unknown } =>
  JSON.parse(readFileSync(new URL(`./fixtures/cobros-tenants/${nombre}.json`, import.meta.url), 'utf8'))

// ---------------------------------------------------------------------------
console.log('1. Contrato con la API: las respuestas reales del ámbito de tenants pasan por los esquemas')
const lista = fixture('lista')
const filas = (lista.data as unknown[]).map((f) => cobroSchema.safeParse(f))
chk(`la lista (${filas.length} cobros) pasa por cobroSchema, el mismo de los cobros de una empresa`, filas.length === 8 && filas.every((f) => f.success),
  filas.filter((f) => !f.success).map((f) => !f.success && f.error.issues[0]))
const cobros = filas.flatMap((f) => (f.success ? [f.data] : []))
chk('la lista trae los cinco estados', ESTADOS_COBRO.every((e) => cobros.some((c) => c.estado === e)), [...new Set(cobros.map((c) => c.estado))])
chk('la paginación del sobre trae page, pageSize, total y totalPages', ['page', 'pageSize', 'total', 'totalPages'].every((k) => typeof (lista.pagination as Record<string, unknown>)[k] === 'number'))
chk('el cliente de cada cobro es un tenant: su nombre hace de nombre, contacto y empresa, y trae su RNC',
  cobros.every((c) => c.cliente.nombre !== '' && c.cliente.nombre === c.cliente.contacto && c.cliente.nombre === c.cliente.empresa && /^\d{9}$/.test(c.cliente.rnc)))
chk('el teléfono de un tenant siempre viene vacío (no tiene)', cobros.every((c) => c.cliente.telefono === ''))
const clienteDe = (nombre: string) => cobros.find((c) => c.cliente.nombre === nombre)?.cliente
chk('el correo es el de su primer admin ("admin@alfa.test") y vacío si el tenant no tiene usuarios (integración)',
  clienteDe('Alfa Comercial SRL')?.email === 'admin@alfa.test' && clienteDe('Gamma Integraciones')?.email === '' && clienteDe('Delta 100% Pruebas')?.email === '')
chk('los montos son números, con saldo = monto - pagado (salvo cancelado = 0)', cobros.every((c) =>
  typeof c.monto === 'number' && Math.round(c.saldo * 100) === (c.estado === 'Cancelado' ? 0 : Math.round(c.monto * 100) - Math.round(c.monto_pagado * 100))))

const detalle = cobroDetalleSchema.safeParse(fixture('detalle').data)
chk('el detalle de un cobro pasa por cobroDetalleSchema', detalle.success && detalle.data.periodo === '2026-10' && detalle.data.cliente.nombre === 'Alfa Comercial SRL', !detalle.success && detalle.error.issues[0])
const pago = pagoResultadoSchema.safeParse(fixture('pago').data)
chk('el pago que completa un cobro pasa por pagoResultadoSchema y generó el del mes siguiente (6,000, el monto ACTUAL)',
  pago.success && pago.data.siguiente_motivo === 'generado' && pago.data.siguiente_nuevo === true && pago.data.siguiente?.monto === 6000 && pago.data.cobro.estado === 'Pagado',
  !pago.success && pago.error.issues[0])
const repetido = pagoResultadoSchema.safeParse(fixture('pago-repetido').data)
chk('repetir el pago con la misma clave: repetido = true y sin otro cobro', repetido.success && repetido.data.repetido === true && repetido.data.siguiente_nuevo === false, !repetido.success && repetido.error.issues[0])
const anulado = pagoAnuladoSchema.safeParse(fixture('anulado').data)
chk('un pago anulado pasa por pagoAnuladoSchema y se queda a la vista con su motivo', anulado.success && anulado.data.pago.anulado === true && anulado.data.pago.motivo_anulacion === 'Se digito mal', !anulado.success && anulado.error.issues[0])
const resumen = resumenCobrosSchema.safeParse(fixture('resumen').data)
chk('el dashboard pasa por resumenCobrosSchema, con los valores calculados a mano por el servidor (pendiente 11,000; vencido 2,300; 4 tenants con saldo)',
  resumen.success && resumen.data.totales.pendiente === 11000 && resumen.data.totales.vencido === 2300 && resumen.data.totales.clientes_con_saldo === 4
  && resumen.data.atrasados.map((a) => a.cliente.nombre).join('|') === 'Delta 100% Pruebas|Gamma Integraciones', !resumen.success && resumen.error.issues[0])
const recordatorios = recordatoriosCobrosSchema.safeParse(fixture('recordatorios').data)
chk('los recordatorios pasan por recordatoriosCobrosSchema: por tenant, con el correo de su admin',
  recordatorios.success && recordatorios.data.clientes.length === 3 && recordatorios.data.clientes.some((c) => c.cliente.email === 'admin@epsilon.test'), !recordatorios.success && recordatorios.error.issues[0])
const recordatorio = recordatorioResultadoSchema.safeParse(fixture('recordatorio').data)
chk('un recordatorio anotado pasa por recordatorioResultadoSchema', recordatorio.success && recordatorio.data.recordatorio.usuario === 'soporte', !recordatorio.success && recordatorio.error.issues[0])
const panel = panelClienteSchema.safeParse(fixture('panel').data)
chk('el panel de un tenant pasa por panelClienteSchema: su configuración, sus 2 cobros y lo sugerido (diciembre, 6,000, día 31)',
  panel.success && panel.data.cliente.nombre === 'Alfa Comercial SRL' && panel.data.cobros.length === 2 && panel.data.config?.monto_mensual === 6000
  && panel.data.sugerido.periodo === '2026-12' && panel.data.sugerido.fecha_vencimiento === '2026-12-31', !panel.success && panel.error.issues[0])
const panelSin = panelClienteSchema.safeParse(fixture('panel-sin-config').data)
chk('el panel de un tenant sin configuración: config null y sin monto sugerido', panelSin.success && panelSin.data.config === null && panelSin.data.sugerido.monto === null, !panelSin.success && panelSin.error.issues[0])
const config = configCobroSchema.safeParse(fixture('config').data)
chk('la configuración mensual de un tenant pasa por configCobroSchema', config.success && config.data.client_id === 1 && config.data.dia_vencimiento === 31, !config.success && config.error.issues[0])

const buscar = tenantsBuscadosSchema.safeParse(fixture('buscar').data)
chk('el buscador de tenants pasa por tenantsBuscadosSchema (5 tenants)', buscar.success && buscar.data.length === 5, !buscar.success && buscar.error.issues[0])
const tenants = buscar.success ? buscar.data : []
igual('...los activos primero, por nombre, y el inactivo al final', tenants.map((t) => t.id), [1, 2, 4, 3, 5])
chk('...cada uno dice qué es: integración, certificación, inactiva', tenants.find((t) => t.id === 3)?.tipo === 'integracion' && tenants.find((t) => t.id === 4)?.ambiente === 'certecf'
  && tenants.find((t) => t.id === 5)?.activo === false && tenants.find((t) => t.id === 1)?.activo === true)
igual('...y si ya tiene su cobro mensual configurado (solo Alfa en ese momento)', tenants.map((t) => t.con_config), [true, false, false, false, false])
const dirResp = tenantsBuscadosSchema.safeParse(fixture('directorio').data)
chk('el directorio (con su cobro mensual y lo que debe cada uno) pasa por tenantsBuscadosSchema: 5 tenants', dirResp.success && dirResp.data.length === 5, !dirResp.success && dirResp.error.issues[0])
const dir = dirResp.success ? dirResp.data : []
const dirDe = (id: number) => dir.find((t) => t.id === id)
igual('...los activos primero y por nombre (Alfa, Beta, Delta, Gamma) y la inactiva al final', dir.map((t) => t.id), [1, 2, 4, 3, 5])
igual('...con lo que debe cada uno, calculado a mano por el servidor: [id, pendiente, vencido, abiertos, vencidos, días de atraso, próximo vencimiento]',
  dir.map((t) => [t.id, t.saldo_pendiente, t.saldo_vencido, t.cobros_abiertos, t.cobros_vencidos, t.dias_atraso, t.proximo_vencimiento]),
  [[1, 6000, 0, 1, 0, 0, '2026-11-30'], [2, 0, 0, 0, 0, 0, null], [4, 3500, 2000, 2, 1, 1, '2026-12-15'], [3, 300, 300, 1, 1, 15, null], [5, 1200, 0, 1, 0, 0, '2026-11-16']])
chk('...y su cobro mensual: el de Alfa (6,000, día 31, activo), el de Beta inactivo (1,000, día 10) y null en el que no tiene (Gamma y Epsilon)',
  dirDe(1)?.config?.monto_mensual === 6000 && dirDe(1)?.config?.dia_vencimiento === 31 && dirDe(1)?.config?.activo === true
  && dirDe(2)?.config?.monto_mensual === 1000 && dirDe(2)?.config?.activo === false && dirDe(3)?.config === null && dirDe(5)?.config === null
  && dir.every((t) => t.con_config === (t.config !== null)))
chk('...y lo que suma el directorio cuadra con el dashboard (pendiente 11,000 y vencido 2,300)',
  resumenDirectorio(dir).saldoPendiente === 11000 && resumenDirectorio(dir).saldoVencido === 2300
  && resumen.success && resumen.data.totales.pendiente === 11000 && resumen.data.totales.vencido === 2300)
const sinSaldo = { ...(fixture('directorio').data as Record<string, unknown>[])[0] }
delete sinSaldo.saldo_pendiente
chk('...y un tenant al que le falta un campo nuevo del contrato (saldo_pendiente) NO pasa por el esquema', !tenantBuscadoSchema.safeParse(sinSaldo).success)
const sinTipo = { ...(fixture('buscar').data as Record<string, unknown>[])[0] }
delete sinTipo.tipo
chk('un tenant al que le falta un campo del contrato NO pasa por tenantBuscadoSchema (el esquema no es de adorno)', !tenantBuscadoSchema.safeParse(sinTipo).success)
chk('un cobro de un tenant con el cliente mal formado tampoco pasa por cobroSchema',
  !cobroSchema.safeParse({ ...(lista.data as Record<string, unknown>[])[0], cliente: { id: 1, nombre: 'X' } }).success)
const dirExResp = tenantsBuscadosSchema.safeParse(fixture('directorio-con-excluidos').data)
chk('el directorio con una empresa marcada "no es cliente" pasa por tenantsBuscadosSchema: 5 tenants', dirExResp.success && dirExResp.data.length === 5, !dirExResp.success && dirExResp.error.issues[0])
const dirEx = dirExResp.success ? dirExResp.data : []
igual('...cada tenant dice si es cliente: solo Beta (2) está marcada, con su motivo; las demás excluido false y sin motivo',
  dirEx.map((t) => [t.id, t.excluido, t.motivo_exclusion]), [[1, false, null], [2, true, 'Solo certificacion'], [4, false, null], [3, false, null], [5, false, null]])
chk('...y el directorio y el buscador de siempre (sin pedir las excluidas) traen a todos con excluido false y motivo null',
  dir.length === 5 && tenants.length === 5 && [...dir, ...tenants].every((t) => t.excluido === false && t.motivo_exclusion === null))
const sinExcluido = { ...(fixture('directorio').data as Record<string, unknown>[])[0] }
delete sinExcluido.excluido
chk('...y un tenant al que le falta "excluido" NO pasa por el esquema (no es de adorno)', !tenantBuscadoSchema.safeParse(sinExcluido).success)
const exclusion = exclusionResultadoSchema.safeParse(fixture('exclusion').data)
chk('quitar a un tenant de la lista pasa por exclusionResultadoSchema: Beta (2), excluida con su motivo, no repetido, y lo que había antes (cliente, sin motivo)',
  exclusion.success && exclusion.data.client_id === 2 && exclusion.data.excluido === true && exclusion.data.motivo === 'Solo certificacion' && exclusion.data.repetido === false
  && exclusion.data.anterior.excluido === false && exclusion.data.anterior.motivo === null, !exclusion.success && exclusion.error.issues[0])
chk('...y una respuesta sin lo que había antes NO pasa por exclusionResultadoSchema',
  !exclusionResultadoSchema.safeParse({ client_id: 2, excluido: true, motivo: null, repetido: false }).success)

// ---------------------------------------------------------------------------
console.log('\n2. Rutas: cada ámbito pide la suya')
// Las formas que reconoce el servidor (api-gratex CobroReglas::ruta), sin el query string.
const formaServidor = (base: string) =>
  new RegExp(`^${base}(/(resumen|recordatorios|clientes|clientes/\\d+|clientes/\\d+/config|clientes/\\d+/excluido|clientes/\\d+/paga|clientes/\\d+/politica|politica|\\d+|\\d+/(pagos|cancelar|reabrir|recordatorios)|pagos/\\d+/anular))?$`)
for (const [base, nombre] of [[BASE_COBROS, 'empresa'], [BASE_COBROS_TENANTS, 'tenants']] as const) {
  const r = rutasCobros(base)
  const todas = [
    r.lista(), r.lista({ page: 2, pageSize: 25, query: 'alfa', client_id: 4, estado: 'Vencido' }), r.resumen(), r.resumen(30), r.recordatorios(),
    r.recordatorios({ dias: 15, cada: 7 }), r.buscar(), r.buscar('Alfa', 20), r.buscar('Alfa', 500, true), r.cliente(7), r.config(7), r.excluido(7), r.paga(7), r.politica(),
    r.politicaEmpresa(7), r.cobro(12), r.pagos(12), r.cancelar(12), r.reabrir(12), r.recordatorio(12), r.anularPago(9),
  ]
  chk(`ámbito ${nombre}: las ${todas.length} rutas empiezan por ${base} y tienen una forma que el servidor reconoce`,
    todas.every((p) => formaServidor(base).test(p.split('?')[0])), todas.filter((p) => !formaServidor(base).test(p.split('?')[0])))
  igual(`ámbito ${nombre}: los ids y los filtros van donde el servidor los espera`, [
    r.lista(), r.lista({ page: 2, pageSize: 25, query: 'alfa', client_id: 4, estado: 'Vencido' }), r.resumen(), r.resumen(30), r.recordatorios({ dias: 15, cada: 7 }),
    r.cliente(7), r.config(7), r.excluido(7), r.paga(7), r.politica(), r.politicaEmpresa(7), r.cobro(12), r.pagos(12), r.cancelar(12), r.reabrir(12), r.recordatorio(12), r.anularPago(9),
  ], [
    base, `${base}?page=2&pageSize=25&query=alfa&client_id=4&estado=Vencido`, `${base}/resumen`, `${base}/resumen?dias=30`, `${base}/recordatorios?dias=15&cada=7`,
    `${base}/clientes/7`, `${base}/clientes/7/config`, `${base}/clientes/7/excluido`, `${base}/clientes/7/paga`, `${base}/politica`, `${base}/clientes/7/politica`, `${base}/12`, `${base}/12/pagos`,
    `${base}/12/cancelar`, `${base}/12/reabrir`, `${base}/12/recordatorios`, `${base}/pagos/9/anular`,
  ])
}
const rt = rutasCobros(BASE_COBROS_TENANTS)
igual('el buscador de tenants: sin texto no manda query; con texto y límite, ambos; un % y un espacio van codificados',
  [rt.buscar(), rt.buscar(''), rt.buscar('Alfa', 20), rt.buscar('Delta 100%'), rt.buscar(undefined, 5)],
  ['/api/cobros-tenants/clientes', '/api/cobros-tenants/clientes', '/api/cobros-tenants/clientes?query=Alfa&limite=20', '/api/cobros-tenants/clientes?query=Delta+100%25', '/api/cobros-tenants/clientes?limite=5'])
igual('con las empresas "no es cliente" manda excluidos=1, y solo entonces: ni false ni sin decir nada lo mandan',
  [rt.buscar(undefined, undefined, true), rt.buscar('Alfa', 500, true), rt.buscar('Alfa', 500, false), rt.buscar('Alfa', 500)],
  ['/api/cobros-tenants/clientes?excluidos=1', '/api/cobros-tenants/clientes?query=Alfa&limite=500&excluidos=1', '/api/cobros-tenants/clientes?query=Alfa&limite=500', '/api/cobros-tenants/clientes?query=Alfa&limite=500'])
chk('las bases son las del servidor y ninguna es prefijo de la ruta de la otra (/api/cobros-tenants no empieza por /api/cobros/)',
  BASE_COBROS === '/api/cobros' && BASE_COBROS_TENANTS === '/api/cobros-tenants' && !`${BASE_COBROS_TENANTS}/resumen`.startsWith(`${BASE_COBROS}/`) && !formaServidor(BASE_COBROS).test(`${BASE_COBROS_TENANTS}/resumen`))

// ---------------------------------------------------------------------------
console.log('\n3. Claves de caché y frescura por ámbito')
const unaDeCada = (k: ReturnType<typeof crearCobrosKeys>) => [
  k.lista({ page: 1 }), k.resumen(7), k.recordatorios(7, 7), k.cliente(5), k.detalle(5), k.buscar('alfa'), k.directorio('alfa'),
]
chk('las claves de cada ámbito cuelgan de su raíz (invalidar ["cobros"] no toca ["cobros-tenants"] ni al revés)',
  cobrosKeys.todo[0] === 'cobros' && cobrosTenantsKeys.todo[0] === 'cobros-tenants'
  && unaDeCada(cobrosKeys).every((k) => k[0] === 'cobros') && unaDeCada(cobrosTenantsKeys).every((k) => k[0] === 'cobros-tenants'))
chk('el cliente 5 de una empresa y el tenant 5 son claves distintas (ids de tablas distintas)', JSON.stringify(cobrosKeys.cliente(5)) !== JSON.stringify(cobrosTenantsKeys.cliente(5))
  && JSON.stringify(cobrosKeys.detalle(5)) !== JSON.stringify(cobrosTenantsKeys.detalle(5)))
igual('las claves del ámbito de tenants, una por una', unaDeCada(cobrosTenantsKeys),
  [['cobros-tenants', 'lista', { page: 1 }], ['cobros-tenants', 'resumen', 7], ['cobros-tenants', 'recordatorios', 7, 7], ['cobros-tenants', 'cliente', 5], ['cobros-tenants', 'detalle', 5], ['cobros-tenants', 'buscar', 'alfa'], ['cobros-tenants', 'directorio', 'alfa']])
chk('la caché de cobros de tenants es volátil, como la de las empresas (otro usuario cobra; el estado cambia con la fecha)',
  staleTimeFor(['cobros-tenants', 'lista', {}]) === FRESCURA.VOLATIL && staleTimeFor(['cobros', 'lista', {}]) === FRESCURA.VOLATIL)

// ---------------------------------------------------------------------------
console.log('\n4. Stores de interfaz: uno por ámbito')
// El store de sesión persiste en localStorage: en Node no existe, así que se le da uno en memoria ANTES de importarlo.
const memoria = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => memoria.get(k) ?? null, setItem: (k: string, v: string) => void memoria.set(k, v), removeItem: (k: string) => void memoria.delete(k) },
})
const { cobrosUiEmpresa, cobrosUiTenants, crearCobrosUi, FILTROS_VACIOS, pestanaVisible } = await import('../src/features/cobros/store.ts')
const { useAuthStore } = await import('../src/stores/auth.ts')
const empresa = () => cobrosUiEmpresa.getState()
const tenantsUi = () => cobrosUiTenants.getState()
chk('son dos stores distintos, los dos en su estado inicial; cada pantalla abre en su pestaña (empresas: Cobros; plataforma: Clientes, el directorio)',
  cobrosUiEmpresa !== cobrosUiTenants
  && [empresa(), tenantsUi()].every((s) => s.page === 1 && s.pageSize === 10 && s.panelClienteId === null && s.modal === null && s.recordatoriosDias === 7)
  && empresa().tab === 'cobros' && tenantsUi().tab === 'clientes')
tenantsUi().abrirPanel(5, 'config')
tenantsUi().setFiltros({ clientId: 5, clienteNombre: 'Alfa Comercial SRL', estado: 'Vencido' })
tenantsUi().abrirModal({ tipo: 'pago', cobroId: 3 })
tenantsUi().setTab('recordatorios')
chk('lo que se hace en la pantalla de tenants no toca el store de las empresas (el panel del tenant 5 no abre el cliente 5)',
  empresa().panelClienteId === null && JSON.stringify(empresa().filtros) === JSON.stringify(FILTROS_VACIOS) && empresa().modal === null && empresa().tab === 'cobros'
  && tenantsUi().panelClienteId === 5 && tenantsUi().filtros.clientId === 5 && tenantsUi().tab === 'recordatorios')
empresa().abrirPanel(9)
empresa().setPageSize(50)
chk('...ni al revés', tenantsUi().panelClienteId === 5 && tenantsUi().pageSize === 10 && empresa().panelClienteId === 9 && empresa().pageSize === 50)
const nuevoStore = crearCobrosUi()
chk('crearCobrosUi() da un store nuevo, en su estado inicial, que no comparte nada con los otros', nuevoStore !== cobrosUiTenants
  && nuevoStore.getState().panelClienteId === null && nuevoStore.getState().filtros.clientId === null && nuevoStore.getState().page === 1)
const conClientes = crearCobrosUi('clientes')
conClientes.getState().setTab('recordatorios')
conClientes.getState().reset()
chk('crearCobrosUi: sin argumento abre en Cobros; con una pestaña, en esa, y al reiniciarse vuelve a ella (no a Cobros)',
  nuevoStore.getState().tab === 'cobros' && conClientes.getState().tab === 'clientes')
const paraExcluir = crearCobrosUi('clientes')
paraExcluir.getState().abrirModal({ tipo: 'excluir', clientId: 2, nombre: 'Beta Servicios SA' })
const modalExcluir = paraExcluir.getState().modal
paraExcluir.getState().cerrarModal({ tipo: 'excluir', clientId: 2, nombre: 'Beta Servicios SA' })
const sigueAbierto = paraExcluir.getState().modal === modalExcluir
paraExcluir.getState().cerrarModal(modalExcluir ?? undefined)
chk('el modal "quitar de la lista de clientes" lleva el id y el nombre de la empresa; cerrar otro modal no lo cierra, cerrarlo a él sí',
  JSON.stringify(modalExcluir) === JSON.stringify({ tipo: 'excluir', clientId: 2, nombre: 'Beta Servicios SA' }) && sigueAbierto && paraExcluir.getState().modal === null)
useAuthStore.getState().setSession('token-de-otra-empresa', { id: 1, email: 'a@x.do', username: 'a', name: 'A', role: 'admin', permissions: ['*'] })
igual('al cambiar de sesión (otra empresa de soporte, otro usuario) los DOS stores vuelven al principio, cada uno a su pestaña', [
  empresa().panelClienteId, empresa().pageSize, tenantsUi().panelClienteId, tenantsUi().modal, tenantsUi().tab, tenantsUi().filtros,
], [null, 10, null, null, 'clientes', FILTROS_VACIOS])
tenantsUi().abrirPanel(33)
empresa().abrirPanel(34)
useAuthStore.getState().clearSession()
chk('al cerrar sesión también se reinician los dos', tenantsUi().panelClienteId === null && empresa().panelClienteId === null)

// ---------------------------------------------------------------------------
console.log('\n5. Navegación: solo cuentas de soporte')
const admin = NAV.find((g) => g.group === 'Administración')?.items ?? []
const iBitacora = admin.findIndex((i) => i.id === 'bitacora')
const item = admin[iBitacora + 1]
chk('el menú tiene "Cobros de tenants" en Administración, justo después de la Bitácora, solo para acceso global y sin módulo RBAC',
  item?.id === 'cobros-tenants' && item.label === 'Cobros de tenants' && item.soloAccesoGlobal === true && item.module === undefined && item.soloAdmin === undefined, item)
chk('la vista tiene título, es su propio item del menú y ni hereda un módulo ni es "solo admin"',
  TITLES['cobros-tenants'] === 'Cobros de tenants' && navTopFor('cobros-tenants') === 'cobros-tenants' && navModuleFor('cobros-tenants') === undefined && !navSoloAdmin('cobros-tenants'))
chk('navSoloAccesoGlobal: solo esa vista (ni Cobros de las empresas ni la Bitácora)', navSoloAccesoGlobal('cobros-tenants') && !navSoloAccesoGlobal('cobros') && !navSoloAccesoGlobal('bitacora') && !navSoloAccesoGlobal('dashboard'))
const soporte = { role: 'admin', permissions: ['*'], acceso_global: true }
chk('una cuenta de soporte la ve, y también con otro rol y sin el módulo cobros (el servidor solo mira el acceso global)',
  puedeVerVista(soporte, 'cobros-tenants') && puedeVerVista({ role: 'user', permissions: ['facturas'], acceso_global: true }, 'cobros-tenants') && puedeVerItem(soporte, item))
chk('el admin de una empresa NO la ve (ni con "*"), ni acceso_global false, ni una sesión previa a RBAC sin el dato (no es fail-open), ni sin sesión',
  !puedeVerVista({ role: 'admin', permissions: ['*'] }, 'cobros-tenants') && !puedeVerVista({ role: 'admin', permissions: ['*'], acceso_global: false }, 'cobros-tenants')
  && !puedeVerVista({ role: 'user' }, 'cobros-tenants') && !puedeVerVista(null, 'cobros-tenants') && !puedeVerVista(undefined, 'cobros-tenants'))
chk('el sidebar de un admin de empresa no la trae y el de soporte sí',
  !admin.filter((i) => puedeVerItem({ role: 'admin', permissions: ['*'] }, i)).some((i) => i.id === 'cobros-tenants')
  && admin.filter((i) => puedeVerItem(soporte, i)).some((i) => i.id === 'cobros-tenants'))
chk('debeSalirDeVista: a quien no es de soporte y llega a la vista (guardada en el navegador) lo saca; a soporte no',
  debeSalirDeVista({ role: 'admin', permissions: ['*'] }, 'cobros-tenants', null) && !debeSalirDeVista(soporte, 'cobros-tenants', null))
chk('el acceso global NO da el módulo Cobros de las empresas: sin él, esa vista sigue oculta (son cuentas por cobrar distintas)',
  !puedeVerVista({ role: 'user', permissions: ['facturas'], acceso_global: true }, 'cobros') && puedeVerVista({ role: 'user', permissions: ['cobros'] }, 'cobros'))

// ---------------------------------------------------------------------------
console.log('\n6. El buscador de tenants: la línea de detalle')
igual('un tenant normal (producción, con base propia): solo el RNC', detalleTenant({ rnc: '101000011', tipo: 'app', ambiente: 'ecf', activo: true, con_config: false, grupo: null }), 'RNC 101000011')
igual('de integración, en certificación, inactivo y con cobro mensual: todo lo que sale de lo normal',
  detalleTenant({ rnc: '101000033', tipo: 'integracion', ambiente: 'certecf', activo: false, con_config: true, grupo: null }),
  'RNC 101000033 · Integración · Certificación · Inactiva · Cobro mensual configurado')
igual('sin RNC lo dice, y un ambiente de pruebas también', detalleTenant({ rnc: '', tipo: 'app', ambiente: 'testecf', activo: true, con_config: false, grupo: null }), 'sin RNC · Pruebas')

// ---------------------------------------------------------------------------
console.log('\n7. El directorio de tenants (la pestaña Clientes): filtros, conteos y rótulos')
const ids = (xs: { id: number }[]) => xs.map((x) => x.id)
chk('el tope del directorio es el del servidor (500) y hay un filtro rápido por cada cosa que se quiere ver',
  MAX_DIRECTORIO === 500 && FILTROS_DIRECTORIO.map((f) => f.id).join() === 'todos,con-saldo,vencidos,sin-cobro' && TIPOS_DIRECTORIO.map((f) => f.id).join() === 'todas,app,integracion')
// Los ids que quedan al filtrar (por defecto sin las unidades que no se cobran, como la pantalla).
const filtra = (items: typeof dir, filtro: FiltroDirectorio, tipo: TipoDirectorio, conOcultas = false) => ids(filtrarDirectorio(items, { filtro, tipo, conOcultas }))
igual('sin filtros salen todos, en el orden que mandó el servidor', filtra(dir, 'todos', 'todas'), [1, 2, 4, 3, 5])
igual('con saldo: los que deben algo (Alfa, Delta, Gamma y Epsilon; Beta no)', filtra(dir, 'con-saldo', 'todas'), [1, 4, 3, 5])
igual('vencidos: los que ya pasaron su vencimiento (Delta y Gamma; Epsilon vence HOY, no está vencida)', filtra(dir, 'vencidos', 'todas'), [4, 3])
igual('sin cobro mensual: los que no lo tienen configurado (Gamma y Epsilon)', filtra(dir, 'sin-cobro', 'todas'), [3, 5])
igual('por tipo: con base propia (Alfa, Beta, Delta, Epsilon) y de integración (Gamma)', [filtra(dir, 'todos', 'app'), filtra(dir, 'todos', 'integracion')], [[1, 2, 4, 5], [3]])
igual('el filtro rápido y el tipo se combinan: con saldo y con base propia; vencidos y de integración; vencidos y con base propia',
  [filtra(dir, 'con-saldo', 'app'), filtra(dir, 'vencidos', 'integracion'), filtra(dir, 'vencidos', 'app')], [[1, 4, 5], [3], [4]])
const resumenFx = resumenDirectorio(dir)
igual('los contadores de los filtros y lo que deben todos (sumado en centavos)', resumenFx, { total: 5, conSaldo: 4, vencidos: 2, sinCobro: 2, saldoPendiente: 11000, saldoVencido: 2300 })
igual('conteoDeFiltro da el contador de cada filtro rápido', FILTROS_DIRECTORIO.map((f) => conteoDeFiltro(resumenFx, f.id)), [5, 4, 2, 2])
const dosCobros = (a: number, b: number) => [a, b].map((m) => ({ saldo_pendiente: m, saldo_vencido: 0, config: null, tipo: 'app', excluido: false, facturable: true }))
chk('sumar en centavos: 0.10 + 0.20 da exactamente 0.30 (en flotante daría 0.30000000000000004)', resumenDirectorio(dosCobros(0.1, 0.2)).saldoPendiente === 0.3 && 0.1 + 0.2 !== 0.3)
const sinNada = { saldo_pendiente: 0, saldo_vencido: 0, config: null, tipo: 'app', excluido: false, facturable: true }
chk('un saldo de cero no cuenta como "con saldo" ni como "vencido", y config null es "sin cobro mensual"',
  !cumpleFiltro(sinNada, 'con-saldo') && !cumpleFiltro(sinNada, 'vencidos') && cumpleFiltro(sinNada, 'sin-cobro'))
igual('un directorio vacío da todo en cero', resumenDirectorio([]), { total: 0, conSaldo: 0, vencidos: 0, sinCobro: 0, saldoPendiente: 0, saldoVencido: 0 })
igual('subtituloTenant: el RNC y solo lo que sale de lo normal (integración, certificación, inactiva), sin hablar del cobro',
  [subtituloTenant({ rnc: '101000011', tipo: 'app', ambiente: 'ecf', activo: true }), subtituloTenant({ rnc: '101000033', tipo: 'integracion', ambiente: 'certecf', activo: false }), subtituloTenant({ rnc: '', tipo: 'app', ambiente: 'testecf', activo: true })],
  ['RNC 101000011', 'RNC 101000033 · Integración · Certificación · Inactiva', 'sin RNC · Pruebas'])
igual('detalleCobroMensual: el día y si está activo', [detalleCobroMensual({ dia_vencimiento: 31, activo: true }), detalleCobroMensual({ dia_vencimiento: 10, activo: false })], ['día 31 · activo', 'día 10 · inactivo'])

// ---------------------------------------------------------------------------
console.log('\n8. "No es cliente": lo que se quita de la lista no se ve ni se cuenta, salvo que se pida')
igual('sin pedirlas, la lista no trae a Beta (marcada "no es cliente"); pidiéndolas, salen todas y en su orden',
  [ids(clientesDelDirectorio(dirEx, false)), ids(clientesDelDirectorio(dirEx, true))], [[1, 4, 3, 5], [1, 2, 4, 3, 5]])
igual('contarOcultas: una en ese directorio, ninguna en el de siempre ni en uno vacío', [contarOcultas(dirEx), contarOcultas(dir), contarOcultas([])], [1, 0, 0])
igual('filtrarDirectorio respeta conOcultas: sin ellas, sin Beta; con ellas, todas', [filtra(dirEx, 'todos', 'todas'), filtra(dirEx, 'todos', 'todas', true)], [[1, 4, 3, 5], [1, 2, 4, 3, 5]])
igual('...y se combina con el tipo: con base propia sin la excluida, con ella y de integración (no cambia)',
  [filtra(dirEx, 'todos', 'app'), filtra(dirEx, 'todos', 'app', true), filtra(dirEx, 'todos', 'integracion'), filtra(dirEx, 'todos', 'integracion', true)], [[1, 4, 5], [1, 2, 4, 5], [3], [3]])
igual('...y con el filtro rápido: Beta no debe nada y tiene cobro mensual (inactivo), así que ni con saldo ni vencidos ni sin cobro la traen aunque se pida',
  [filtra(dirEx, 'con-saldo', 'todas', true), filtra(dirEx, 'vencidos', 'todas', true), filtra(dirEx, 'sin-cobro', 'todas', true)], [[1, 4, 3, 5], [4, 3], [3, 5]])
const alfaExcluida = dir.map((t) => (t.id === 1 ? { ...t, excluido: true, motivo_exclusion: 'Es de prueba', facturable: false, motivo_oculto: 'excluido' as const } : t))
igual('los contadores y el pie cuentan lo que se ve: con Alfa (debe 6,000) marcada, sin pedirla son 4 empresas y 5,000; pidiéndola, 5 y 11,000',
  [resumenDirectorio(clientesDelDirectorio(alfaExcluida, false)), resumenDirectorio(clientesDelDirectorio(alfaExcluida, true))].map((r) => [r.total, r.saldoPendiente, r.saldoVencido]),
  [[4, 5000, 2300], [5, 11000, 2300]])
igual('...y con ella marcada, el filtro "con saldo" (sin pedirla) no la trae, y con la lista de siempre no cambia nada',
  [filtra(alfaExcluida, 'con-saldo', 'todas'), filtra(dir, 'con-saldo', 'todas'), ids(clientesDelDirectorio(dir, false))], [[4, 3, 5], [1, 4, 3, 5], [1, 2, 4, 3, 5]])
chk('no modifica lo que recibe: el arreglo original sigue con sus 5 empresas y en su orden', dirEx.length === 5 && ids(dirEx).join() === '1,2,4,3,5' && alfaExcluida.length === 5)

// ---------------------------------------------------------------------------
console.log('\n9. Quién se cobra y los grupos: una fila por grupo, y lo que no se cobra con su razón')
const grupResp = tenantsBuscadosSchema.safeParse(fixture('directorio-grupos').data)
chk('el directorio con grupos pasa por tenantsBuscadosSchema: 8 unidades', grupResp.success && grupResp.data.length === 8, !grupResp.success && grupResp.error.issues[0])
const dirG = grupResp.success ? grupResp.data : []
const deG = (id: number) => dirG.find((t) => t.id === id)!
igual('...en el orden del servidor, y son cabezas: nunca una hermana (11, 12, 15, 20, 23)', ids(dirG), [14, 16, 17, 10, 18, 19, 13, 22])
igual('...cada una dice si se cobra y por qué no: [id, facturable, motivo_oculto]', dirG.map((t) => [t.id, t.facturable, t.motivo_oculto]),
  [[14, true, null], [16, true, null], [17, false, 'solo_certificacion'], [10, true, null], [18, false, 'excluido'], [19, true, null], [13, false, 'solo_certificacion'], [22, true, null]])
igual('...el grupo 10 trae su cabeza y sus dos hermanas (11 en producción, 12 en certificación); una empresa sin grupo trae null',
  [deG(10).grupo?.cabeza_id, deG(10).grupo?.miembros.map((m) => [m.id, m.ambiente]), deG(16).grupo], [10, [[11, 'ecf'], [12, 'certecf']], null])
const sinFacturable = { ...(fixture('directorio-grupos').data as Record<string, unknown>[])[0] }
delete sinFacturable.facturable
chk('...y una unidad a la que le falta "facturable" NO pasa por el esquema (no es de adorno)', !tenantBuscadoSchema.safeParse(sinFacturable).success)
igual('textoGrupo: "Grupo · N empresas" con la cabeza y sus hermanas, y nada sin grupo', [10, 14, 16].map((id) => textoGrupo(deG(id))), ['Grupo · 3 empresas', 'Grupo · 2 empresas', null])
igual('textoGrupo: un grupo de una sola empresa (sin hermanas) dice "1 empresa"', textoGrupo({ grupo: { cabeza_id: 18, cabeza_nombre: 'Marcada Interna', cabeza_rnc: '102000018', cabeza_paga: true, cabeza_motivo_sin_pago: null, miembros: [] } }), 'Grupo · 1 empresa')
igual('etiquetaOculta: "Solo certificación", "No es cliente · <motivo>" y nada para la que se cobra', [17, 18, 14].map((id) => etiquetaOculta(deG(id))), ['Solo certificación', 'No es cliente · Interna', null])
igual('etiquetaOculta: una marca sin motivo dice solo "No es cliente"', etiquetaOculta({ motivo_oculto: 'excluido', motivo_exclusion: null }), 'No es cliente')
igual('lo que se ve: sin pedir las que no se cobran, 5 unidades; pidiéndolas, las 8', [ids(clientesDelDirectorio(dirG, false)), ids(clientesDelDirectorio(dirG, true))],
  [[14, 16, 10, 19, 22], [14, 16, 17, 10, 18, 19, 13, 22]])
igual('contarOcultas: 3 en ese directorio (17, 18 y 13)', contarOcultas(dirG), 3)
igual('empresasDelGrupo sin marcas: todas pagan, la cabeza primero y sus hermanas por id, con su nombre y RNC propios; nada sin grupo',
  [empresasDelGrupo(deG(10)).map((e) => [e.id, e.nombre, e.rnc, e.cabeza, e.paga, e.motivo]), empresasDelGrupo(deG(16))],
  [[[10, 'Holding Cabeza SRL', '102000010', true, true, null], [11, 'Holding Hermana Uno', '102000011', false, true, null], [12, 'Holding Hermana Dos', '102000012', false, true, null]], []])
igual('detalleTenant (buscador de los formularios) dice a qué grupo pertenece una unidad: sin él, escribir una hermana mostraría solo a la cabeza sin explicar por qué',
  [detalleTenant(deG(10)), detalleTenant(deG(14))],
  ['RNC 102000010 · Integración · Grupo · 3 empresas', 'RNC 102000014 · Integración · Certificación · Grupo · 2 empresas · Cobro mensual configurado'])
igual('textoQuitarGrupo: avisa que quitar a la cabeza de un grupo saca a todo el grupo; nada si es una sola empresa',
  [textoQuitarGrupo(1), textoQuitarGrupo(3)], [null, 'Es la cabeza de un grupo de 3 empresas: sale todo el grupo de la lista de clientes.'])
igual('por tipo (la unidad es de integración si su cabeza lo es): de integración, con base propia, y de integración pidiendo las ocultas',
  [filtra(dirG, 'todos', 'integracion'), filtra(dirG, 'todos', 'app'), filtra(dirG, 'todos', 'integracion', true)], [[14, 10, 19, 22], [16], [14, 17, 10, 19, 13, 22]])

// ---------------------------------------------------------------------------
console.log('\n10. La tarjeta del cobro mensual total: lo que la plataforma cobra cada mes a lo que se cobra')
const mensual = (monto: number, activo = true, facturable = true, empresas = 1) => ({ facturable, empresas_que_pagan: empresas, config: { client_id: 1, monto_mensual: monto, dia_vencimiento: 15, descripcion: null, activo, updated_at: null } })
igual('totalCobroMensual suma los cobros mensuales ACTIVOS de lo que se cobra: los seis de la pantalla (1,500 + 1,500 + 2,000 + 600 + 500 + 1,500) dan 7,600 en 6 empresas',
  totalCobroMensual([1500, 1500, 2000, 600, 500, 1500].map((m) => mensual(m))), { total: 7600, empresas: 6 })
igual('...no suma un cobro mensual apagado, ni una empresa que no se cobra aunque tenga uno activo, ni a quien no tiene cobro mensual',
  totalCobroMensual([mensual(1500), mensual(900, false), mensual(700, true, false), { facturable: true, config: null, empresas_que_pagan: 1 }]), { total: 1500, empresas: 1 })
igual('...suma en centavos: 0.10 + 0.20 da exactamente 0.30', totalCobroMensual([mensual(0.1), mensual(0.2)]), { total: 0.3, empresas: 2 })
igual('...y un directorio sin ningún cobro mensual (o vacío) da cero', [totalCobroMensual([]), totalCobroMensual([{ facturable: true, config: null, empresas_que_pagan: 1 }])], [{ total: 0, empresas: 0 }, { total: 0, empresas: 0 }])
igual('con el directorio de siempre: Alfa 6,000 y Delta 2,000 activos (el de Beta está inactivo) dan 8,000 en 2 empresas', totalCobroMensual(dir), { total: 8000, empresas: 2 })
igual('con el directorio de grupos: solo cuenta Agro, que ahora son 2 empresas a 1,500 cada una (3,000); el cobro mensual apagado de la que solo certificó (1,000) no suma', totalCobroMensual(dirG), { total: 3000, empresas: 1 })

// ---------------------------------------------------------------------------
console.log('\n11. Quién paga dentro de un grupo: la fila se nombra por quien paga, y cada empresa dice si paga')
const qpResp = tenantsBuscadosSchema.safeParse(fixture('directorio-quien-paga').data)
chk('el directorio con empresas que no pagan pasa por tenantsBuscadosSchema: 5 unidades', qpResp.success && qpResp.data.length === 5, !qpResp.success && qpResp.error.issues[0])
const dirQ = qpResp.success ? qpResp.data : []
const deQ = (id: number) => dirQ.find((t) => t.id === id)!
igual('...una fila por unidad (cabezas, nunca una hermana), por el nombre que se muestra: la del grupo 70 es Dist Pagadora y la del 30 Pago Hermana Uno',
  [ids(dirQ), dirQ.map((t) => t.nombre)], [[70, 30, 40, 50, 60], ['Dist Pagadora', 'Pago Hermana Uno', 'Prod Cabeza', 'Sola Marcada', 'Todas Marcadas A']])
chk('el grupo 30 (su cabeza no paga) se nombra por la que paga de menor id, y trae la cabeza, quién paga y quién no',
  deQ(30).nombre === 'Pago Hermana Uno' && deQ(30).grupo?.cabeza_nombre === 'Pago Cabeza' && deQ(30).grupo?.cabeza_paga === false
  && deQ(30).grupo?.cabeza_motivo_sin_pago === 'Cabeza no paga' && deQ(30).grupo?.miembros.map((m) => [m.id, m.paga]).join('|') === '31,true|32,true|33,false', deQ(30).grupo)
igual('empresasDelGrupo del grupo 30: las que pagan primero (por id) y después las que no (por id), cada una con su razón: [id, cabeza, paga, motivo]',
  empresasDelGrupo(deQ(30)).map((e) => [e.id, e.cabeza, e.paga, e.motivo]),
  [[31, false, true, null], [32, false, true, null], [30, true, false, 'Cabeza no paga'], [33, false, false, 'Solo certifico']])
igual('textoGrupo agrega cuántas pagan cuando hay alguna que no: "Grupo · 4 empresas · pagan 2"; sin marcas, igual que siempre',
  [textoGrupo(deQ(30)), textoGrupo(deG(10)), textoGrupo(deQ(60))], ['Grupo · 4 empresas · pagan 2', 'Grupo · 3 empresas', 'Grupo · 2 empresas'])
chk('un grupo donde ninguna marca aplica (60 y 61 todas marcadas) llega con todas pagando', deQ(60).grupo?.cabeza_paga === true && deQ(60).grupo?.miembros.every((m) => m.paga) === true)
const sinPaga = JSON.parse(JSON.stringify((fixture('directorio-quien-paga').data as Record<string, unknown>[]).find((t) => t.id === 30)))
delete sinPaga.grupo.miembros[0].paga
chk('...y un miembro al que le falta "paga" NO pasa por el esquema (no es de adorno)', !tenantBuscadoSchema.safeParse(sinPaga).success)
const sinCabezaPaga = JSON.parse(JSON.stringify((fixture('directorio-quien-paga').data as Record<string, unknown>[]).find((t) => t.id === 30)))
delete sinCabezaPaga.grupo.cabeza_paga
chk('...ni un grupo al que le falta "cabeza_paga"', !tenantBuscadoSchema.safeParse(sinCabezaPaga).success)
const paga = pagaResultadoSchema.safeParse(fixture('paga').data)
chk('marcar que una empresa no paga pasa por pagaResultadoSchema: la 30, no paga, con su motivo, no repetido, y lo de antes (pagaba, sin motivo)',
  paga.success && paga.data.client_id === 30 && paga.data.paga === false && paga.data.motivo === 'Cabeza no paga' && paga.data.repetido === false
  && paga.data.anterior.paga === true && paga.data.anterior.motivo === null, !paga.success && paga.error.issues[0])
chk('...y una respuesta sin lo que había antes NO pasa por pagaResultadoSchema',
  !pagaResultadoSchema.safeParse({ client_id: 30, paga: false, motivo: null, repetido: false }).success)
igual('la ruta de marcar quién paga cuelga del cliente en la plataforma', rutasCobros(BASE_COBROS_TENANTS).paga(7), '/api/cobros-tenants/clientes/7/paga')

// ---------------------------------------------------------------------------
console.log('\n12. El cobro mensual es por empresa que paga: el total de cada unidad y la tarjeta')
const mxResp = tenantsBuscadosSchema.safeParse(fixture('directorio-monto-por-empresa').data)
chk('el directorio con montos por empresa pasa por tenantsBuscadosSchema: 5 unidades', mxResp.success && mxResp.data.length === 5, !mxResp.success && mxResp.error.issues[0])
const dirX = mxResp.success ? mxResp.data : []
igual('cada unidad dice cuántas empresas pagan: [id, empresas_que_pagan] (30: 2, 40: 3, 50: 1, 60: 2, 70: 1)',
  dirX.map((t) => [t.id, t.empresas_que_pagan]).sort((a, b) => a[0] - b[0]), [[30, 2], [40, 3], [50, 1], [60, 2], [70, 1]])
igual('la tarjeta suma monto × empresas que pagan: 500 × 2 + 300 × 3 + 700 × 1 = 2,600 en 3 empresas', totalCobroMensual(dirX), { total: 2600, empresas: 3 })
igual('...sintético: 500 por empresa con 3 que pagan da 1,500; una unidad que no se cobra no suma; 0.10 × 3 da exactamente 0.30',
  [totalCobroMensual([mensual(500, true, true, 3)]), totalCobroMensual([mensual(500, true, false, 3)]), totalCobroMensual([mensual(0.1, true, true, 3)])],
  [{ total: 1500, empresas: 1 }, { total: 0, empresas: 0 }, { total: 0.3, empresas: 1 }])
igual('totalMensual: el monto por empresa por las que pagan (en centavos)',
  [totalMensual({ monto_mensual: 500 }, 3), totalMensual({ monto_mensual: 500 }, 1), totalMensual({ monto_mensual: 0.1 }, 3)], [1500, 500, 0.3])
const detalle3 = detalleCobroMensual({ dia_vencimiento: 15, activo: true, monto_mensual: 500 }, 3)
chk('detalleCobroMensual con una sola empresa queda como siempre, y con varias dice el monto por empresa y cuántas',
  detalleCobroMensual({ dia_vencimiento: 15, activo: true, monto_mensual: 500 }, 1) === 'día 15 · activo' && detalle3.includes('× 3 empresas') && detalle3.endsWith('día 15 · activo'), detalle3)
const panelG = panelClienteSchema.safeParse(fixture('panel-grupo').data)
chk('el panel del grupo 30 pasa por panelClienteSchema: pagan 2, el monto configurado es por empresa (500) y lo sugerido es el total (1,000)',
  panelG.success && panelG.data.empresas_que_pagan === 2 && panelG.data.config?.monto_mensual === 500 && panelG.data.sugerido.monto === 1000, !panelG.success && panelG.error.issues[0])
const sinN = JSON.parse(JSON.stringify((fixture('directorio-monto-por-empresa').data as Record<string, unknown>[])[0]))
delete sinN.empresas_que_pagan
const sinNPanel = JSON.parse(JSON.stringify(fixture('panel-grupo').data))
delete sinNPanel.empresas_que_pagan
chk('...una unidad a la que le falta "empresas_que_pagan" NO pasa por el esquema (la plataforma exige la API nueva)', !tenantBuscadoSchema.safeParse(sinN).success)
const panelAntiguo = panelClienteSchema.safeParse(sinNPanel)
chk('...pero el panel (que comparte esquema con el ámbito de una empresa) de una API que aún no manda el campo pasa con 1 empresa: así la web nueva nunca rompe el panel de las empresas si llega antes que la API',
  panelAntiguo.success && panelAntiguo.data.empresas_que_pagan === 1, !panelAntiguo.success && panelAntiguo.error.issues[0])
chk('el motivo monto_excedido del cobro siguiente es válido y tiene su texto: avisa que no se generó y que el máximo se pasó',
  (MOTIVOS_SIGUIENTE as readonly string[]).includes('monto_excedido') && (textoSiguiente('monto_excedido', null) ?? '').includes('máximo') && (textoSiguiente('monto_excedido', null) ?? '').includes('No se generó'))

// ---------------------------------------------------------------------------
console.log('\n13. Aviso de vencimiento: los ajustes de soporte (politica) y el banner de la empresa (aviso-pago)')
const polResp = politicaCobrosSchema.safeParse(fixture('politica').data)
chk('los ajustes (GET politica) pasan por politicaCobrosSchema: la fecha de RD del servidor y 3 empresas',
  polResp.success && polResp.data.hoy === '2026-12-14' && polResp.data.empresas.length === 3, !polResp.success && polResp.error.issues[0])
const pol = polResp.success ? polResp.data : null
igual('...lo general: el aviso encendido, 3 días antes, sin texto propio; el bloqueo APAGADO, con 5 días de gracia y sin texto propio; y los textos por defecto con sus marcadores todavía sin sustituir',
  pol?.general, {
    aviso_activo: true, aviso_dias_antes: 3, aviso_texto: null, texto_aviso_efectivo: 'Tu suscripción {cuando}. {bloqueo}',
    bloqueo_activo: false, bloqueo_dias_gracia: 5, bloqueo_texto: null,
    texto_bloqueo_efectivo: 'La emisión de comprobantes electrónicos está suspendida porque tu suscripción venció el {vence}. Se reactiva cuando se registre el pago; contacta a soporte.',
  })
igual('...cada empresa, en el orden del servidor: [id, ambiente, nivel, vence, días para vencer, días de atraso]',
  pol?.empresas.map((e) => [e.id, e.ambiente, e.nivel, e.vence, e.dias_para_vencer, e.dias_atraso]),
  [[2, 'testecf', 'al_dia', null, null, 0], [3, 'ecf', 'vencido', '2026-12-10', null, 4], [1, 'ecf', 'por_vencer', '2026-12-15', 1, 0]])
igual('...y solo la empresa 1 tiene excepción: no avisarle, con su motivo y lo demás en lo general (cinco claves)',
  pol?.empresas.map((e) => [e.id, e.excepcion]),
  [[2, null], [3, null], [1, { avisar: false, bloquear: null, dias_gracia: null, prorroga_hasta: null, motivo: 'Prefiere llamada' }]])
const polGeneral = politicaGeneralSchema.safeParse(fixture('politica-general').data)
chk('guardar lo general (PUT politica) responde por politicaGeneralSchema: con texto propio, ese es el que se usa',
  polGeneral.success && polGeneral.data.aviso_texto === 'Paga ya' && polGeneral.data.texto_aviso_efectivo === 'Paga ya' && polGeneral.data.aviso_dias_antes === 3,
  !polGeneral.success && polGeneral.error.issues[0])
const polExcepcion = excepcionResultadoSchema.safeParse(fixture('politica-excepcion').data)
chk('guardar la excepción de una empresa (PUT clientes/{id}/politica) responde por excepcionResultadoSchema: la 1, sin avisar, con su motivo',
  polExcepcion.success && polExcepcion.data.client_id === 1 && polExcepcion.data.excepcion?.avisar === false && polExcepcion.data.excepcion?.motivo === 'Prefiere llamada',
  !polExcepcion.success && polExcepcion.error.issues[0])
const sinCampo = (o: Record<string, unknown>, k: string) => { const c = { ...o }; delete c[k]; return c }
const excepcionTodoNull = { avisar: null, bloquear: null, dias_gracia: null, prorroga_hasta: null, motivo: null }
chk('...quitar la excepción responde con excepcion null, y una que deja "avisar" en lo general (null) o sin motivo también pasan',
  excepcionResultadoSchema.safeParse({ client_id: 1, excepcion: null }).success
  && excepcionPoliticaSchema.safeParse(excepcionTodoNull).success && excepcionPoliticaSchema.safeParse({ ...excepcionTodoNull, avisar: true }).success)
chk('...pero una excepción a la que le falta cualquiera de sus cinco claves (avisar, bloquear, días de gracia, prórroga o motivo) no pasa: el contrato las manda siempre',
  ['avisar', 'bloquear', 'dias_gracia', 'prorroga_hasta', 'motivo'].every((k) => !excepcionPoliticaSchema.safeParse(sinCampo(excepcionTodoNull, k)).success))
const polCruda = fixture('politica').data as { general: Record<string, unknown>; empresas: Record<string, unknown>[] }
chk('...a lo general le hace falta cada campo del aviso (el texto que se usa, los días, si está activo) y a cada empresa su nivel, su vencimiento y sus días de atraso: sin ellos no pasa',
  ['texto_aviso_efectivo', 'aviso_dias_antes', 'aviso_activo', 'aviso_texto'].every((k) => !politicaGeneralSchema.safeParse(sinCampo(polCruda.general, k)).success)
  && ['nivel', 'vence', 'dias_para_vencer', 'dias_atraso', 'excepcion', 'nombre'].every((k) => !empresaPoliticaSchema.safeParse(sinCampo(polCruda.empresas[0], k)).success))
chk('...y los ajustes validan por dentro: una empresa con un nivel desconocido, o lo general sin el texto que se usa, hacen que no pasen',
  !politicaCobrosSchema.safeParse({ ...polCruda, empresas: [{ ...polCruda.empresas[0], nivel: 'moroso' }] }).success
  && !politicaCobrosSchema.safeParse({ ...polCruda, general: sinCampo(polCruda.general, 'texto_aviso_efectivo') }).success)

const avisos = (['por-vencer', 'vencido', 'nada'] as const).map((n) => ({ n, r: avisoPagoSchema.safeParse(fixture(`aviso-pago-${n}`).data) }))
chk('los tres avisos reales (por vencer, vencido y nada que mostrar) pasan por avisoPagoSchema', avisos.every((a) => a.r.success), avisos.filter((a) => !a.r.success).map((a) => a.n))
const avisoDe = (n: string) => { const a = avisos.find((x) => x.n === n)?.r; return a?.success ? a.data : null }
const cuentaAviso = (a: ReturnType<typeof avisoDe>) => [a?.mostrar, a?.nivel, a?.vence, a?.dias_para_vencer, a?.dias_atraso, a?.bloqueada, a?.mensaje]
igual('...el de por vencer: [mostrar, nivel, vence, días para vencer, días de atraso, bloqueada, mensaje]', cuentaAviso(avisoDe('por-vencer')),
  [true, 'por_vencer', '2026-12-15', 1, 0, false, 'Tu suscripción vence mañana.'])
igual('...el vencido (ya no faltan días: null): lo mismo', cuentaAviso(avisoDe('vencido')),
  [true, 'vencido', '2026-12-10', null, 4, false, 'Tu suscripción venció el 10 de diciembre (hace 4 días).'])
const sinAviso = fixture('aviso-pago-nada').data as Record<string, unknown>
chk('...y sin nada que mostrar la respuesta es solo mostrar false, al día y la fecha: sin mensaje ni ningún otro campo',
  sinAviso.mostrar === false && sinAviso.nivel === 'al_dia' && Object.keys(sinAviso).sort().join() === 'hoy,mostrar,nivel' && avisoDe('nada')?.mensaje === undefined, sinAviso)

const avBase = fixture('aviso-pago-por-vencer').data as Record<string, unknown>
igual('NIVELES_PAGO son los cuatro del servidor: al día, por vencer, vencido y bloqueada', [...NIVELES_PAGO], ['al_dia', 'por_vencer', 'vencido', 'bloqueada'])
chk('...los cuatro pasan en el aviso, y un nivel que no está ahí no pasa ni en el aviso ni en una empresa de los ajustes',
  NIVELES_PAGO.every((n) => avisoPagoSchema.safeParse({ mostrar: false, nivel: n, hoy: '2026-12-14' }).success)
  && !avisoPagoSchema.safeParse({ ...avBase, nivel: 'moroso' }).success
  && !empresaPoliticaSchema.safeParse({ ...(fixture('politica').data as { empresas: Record<string, unknown>[] }).empresas[0], nivel: 'moroso' }).success)
chk('un aviso que se muestra sin mensaje, o con el mensaje en blanco, no pasa: un banner nunca sale vacío',
  !avisoPagoSchema.safeParse({ ...avBase, mensaje: undefined }).success && !avisoPagoSchema.safeParse({ ...avBase, mensaje: '' }).success
  && !avisoPagoSchema.safeParse({ ...avBase, mensaje: '   ' }).success)
chk('...ni uno al que le falta el nivel o la fecha de hoy', (['nivel', 'hoy'] as const).every((k) => { const sin = { ...avBase }; delete sin[k]; return !avisoPagoSchema.safeParse(sin).success }))
const avExtra = avisoPagoSchema.safeParse({ ...avBase, campo_nuevo: 1, monto: 6000, bloquearia_desde: '2026-12-20' })
chk('el esquema no es estricto: un campo que la API sume después (la Entrega 2) no lo rompe, y lo que no es del contrato (un monto, bloquearia_desde) no llega a la web',
  avExtra.success && !('monto' in avExtra.data) && !('bloquearia_desde' in avExtra.data) && !('campo_nuevo' in avExtra.data), avExtra.success ? avExtra.data : avExtra.error.issues[0])

igual('las rutas de los ajustes cuelgan de la base de tenants: lo general y la excepción de una empresa', [rt.politica(), rt.politicaEmpresa(7)],
  ['/api/cobros-tenants/politica', '/api/cobros-tenants/clientes/7/politica'])
igual('el banner de la empresa no cuelga de ninguna base de cobros (lo lee cualquier empresa, no solo soporte): /api/aviso-pago', RUTA_AVISO_PAGO, '/api/aviso-pago')
chk('...y ninguna de las dos bases es prefijo de su ruta', !RUTA_AVISO_PAGO.startsWith(BASE_COBROS) && !RUTA_AVISO_PAGO.startsWith(BASE_COBROS_TENANTS))

// Los servicios importan por rutas sin extensión (no cargan en Node): se leen como texto para fijar verbo, ruta y esquema de cada uno.
const fuente = (archivo: string) => readFileSync(new URL(`../src/api/${archivo}`, import.meta.url), 'utf8')
const srcCobros = fuente('cobros.ts')
chk('el servicio de cobros pide los ajustes con GET a r.politica(...) y los valida con politicaCobrosSchema; la simulación del bloqueo es un argumento opcional',
  /politicaCobrosSchema,\s*await getJson<unknown>\(r\.politica\(consultaDeSimulacion\(simulacion\)\)\)/.test(srcCobros)
  && /getPolitica\(simulacion\?: SimulacionBloqueo\): Promise<PoliticaCobros>/.test(srcCobros))
chk('...guarda lo general con PUT a r.politica() y lo valida con politicaGeneralSchema',
  /politicaGeneralSchema,\s*await enviar\(r\.politica\(\),\s*'PUT',\s*input\)/.test(srcCobros) && /guardarPolitica\(input: PoliticaGeneralInput\): Promise<PoliticaGeneral>/.test(srcCobros))
chk('...y la excepción de una empresa con PUT a r.politicaEmpresa(clientId) y excepcionResultadoSchema',
  /excepcionResultadoSchema,\s*await enviar\(r\.politicaEmpresa\(clientId\),\s*'PUT',\s*input\)/.test(srcCobros)
  && /guardarExcepcionPolitica\(clientId: number, input: ExcepcionPoliticaInput\): Promise<ExcepcionResultado>/.test(srcCobros))
const srcAviso = fuente('avisoPago.ts')
chk('el servicio del banner pide RUTA_AVISO_PAGO con GET y lo valida con avisoPagoSchema; falla con un error si la respuesta no encaja',
  /export (async )?function getAvisoPago\(\): Promise<AvisoPago>/.test(srcAviso) && /getJson<unknown>\(RUTA_AVISO_PAGO\)/.test(srcAviso)
  && /avisoPagoSchema\.safeParse/.test(srcAviso) && /throw new ApiError/.test(srcAviso))
const srcIndice = fuente('index.ts')
chk('src/api/index.ts exporta el servicio del banner y los tipos nuevos',
  /getAvisoPago/.test(srcIndice) && ['NivelPago', 'PoliticaGeneral', 'ExcepcionPolitica', 'EmpresaPolitica', 'PoliticaCobros', 'ExcepcionResultado', 'AvisoPago', 'PoliticaGeneralInput', 'ExcepcionPoliticaInput', 'SimulacionBloqueo']
    .every((t) => new RegExp(`\\b${t}\\b`).test(srcIndice)))

// ---------------------------------------------------------------------------
console.log('\n14. Pestaña Avisos (solo la plataforma): etiquetas, borrador de los ajustes, excepción de una empresa y su cableado')
igual('etiquetaNivel: los cuatro niveles del servidor, con su texto', NIVELES_PAGO.map(etiquetaNivel), ['Al día', 'Por vencer', 'Vencido', 'Bloqueada'])
igual('etiquetaAvisar: lo general, sí avisar y no avisar', [null, true, false].map(etiquetaAvisar), ['Lo general', 'Sí avisar', 'No avisar'])
igual('el tono de cada nivel (la escala de soporte): al día en verde, por vencer informa, vencido avisa y bloqueada es de peligro; el banner de la empresa, en cambio, va siempre en rojo',
  NIVELES_PAGO.map(tonoNivel), ['success', 'info', 'warning', 'danger'])
const empPol = (id: number) => pol?.empresas.find((e) => e.id === id)
const excUno = empPol(1)?.excepcion ?? null
const excConAviso = (avisar: boolean | null, motivo: string | null) => ({ avisar, bloquear: null, dias_gracia: null, prorroga_hasta: null, motivo })
igual('resumenExcepcion: Ninguna sin excepción; con una, lo que cambia (no avisar, sí avisar); y una que solo trae una nota queda en lo general',
  [resumenExcepcion(null), resumenExcepcion(excUno), resumenExcepcion(excConAviso(true, null)), resumenExcepcion(excConAviso(null, 'Solo una nota'))],
  ['Ninguna', 'No avisar', 'Sí avisar', 'Lo general'])
igual('fechaCorta: el día y el mes sin el año ("15 dic"), también si la fecha trae hora, y un guion largo si no hay fecha',
  [fechaCortaPolitica('2026-12-15'), fechaCortaPolitica('2026-01-05'), fechaCortaPolitica('2026-12-15 09:30:00'), fechaCortaPolitica(null)], ['15 dic', '5 ene', '15 dic', '—'])
igual('...con la fecha de hoy, el año solo sale si es de otro año: un vencimiento de hace más de un año no se confunde con el de este',
  [fechaCortaPolitica('2025-12-15', '2026-12-14'), fechaCortaPolitica('2026-12-15', '2026-12-14'), fechaCortaPolitica('2027-01-05', '2026-12-31')], ['15 dic 2025', '15 dic', '5 ene 2027'])
igual('...y lo que no es una fecha se devuelve tal cual (aunque termine en cuatro cifras)', [fechaCortaPolitica('pronto'), fechaCortaPolitica('fin 2026')], ['pronto', 'fin 2026'])
igual('detalleNivel con las empresas reales: al día no dice nada, por vencer dice cuándo y vencido cuántos días lleva',
  [empPol(2), empPol(1), empPol(3)].map((e) => (e ? detalleNivel(e) : 'sin empresa')), [null, 'vence mañana', 'hace 4 días'])
igual('...y los demás casos: hoy, en varios días, un día de atraso, bloqueada, y sin el dato de los días no hay nada que decir',
  [
    detalleNivel({ nivel: 'por_vencer', dias_para_vencer: 0, dias_atraso: 0 }), detalleNivel({ nivel: 'por_vencer', dias_para_vencer: 3, dias_atraso: 0 }),
    detalleNivel({ nivel: 'vencido', dias_para_vencer: null, dias_atraso: 1 }), detalleNivel({ nivel: 'bloqueada', dias_para_vencer: null, dias_atraso: 9 }),
    detalleNivel({ nivel: 'por_vencer', dias_para_vencer: null, dias_atraso: 0 }), detalleNivel({ nivel: 'vencido', dias_para_vencer: null, dias_atraso: 0 }),
  ],
  ['vence hoy', 'vence en 3 días', 'hace 1 día', 'hace 9 días', null, null])

// El texto por defecto y los marcadores: la copia de la pantalla tiene que decir lo mismo que el servidor.
igual('el texto por defecto que la pantalla muestra de ayuda es el que usa el servidor (el de politica.json, que no trae texto propio)',
  TEXTO_AVISO_POR_DEFECTO, pol?.general.texto_aviso_efectivo)
igual('los marcadores del texto: los cinco que sustituye el servidor, en este orden', MARCADORES_AVISO.map((m) => m.marcador),
  ['{cuando}', '{vence}', '{bloqueo}', '{bloqueo_desde}', '{gracia}'])
chk('...cada uno con su explicación, y todos los marcadores del texto por defecto están en la lista',
  MARCADORES_AVISO.every((m) => m.significa.trim() !== '')
  && [...TEXTO_AVISO_POR_DEFECTO.matchAll(/\{[a-z_]+\}/g)].every((m) => MARCADORES_AVISO.some((x) => x.marcador === m[0])))
igual('los topes de los formularios son los del servidor: de 1 a 30 días antes, 500 caracteres de texto y 150 de motivo; y del bloqueo, de 0 a 60 días de gracia y 500 caracteres de texto',
  [DIAS_ANTES_MIN, DIAS_ANTES_MAX, MAX_TEXTO_AVISO, MAX_MOTIVO_EXCEPCION, GRACIA_MIN, GRACIA_MAX, MAX_TEXTO_BLOQUEO], [1, 30, 500, 150, 0, 60, 500])

// El borrador de los ajustes generales: qué se manda y cuándo se puede guardar.
const general = pol?.general
const generalConTexto = polGeneral.success ? polGeneral.data : null
if (!general || !generalConTexto) throw new Error('faltan los fixtures de los ajustes (politica y politica-general)')
const borrador0 = borradorDeGeneral(general)
igual('borradorDeGeneral: lo que se ve en el formulario — el aviso (activo, los días como texto, el texto propio) y el bloqueo (activo, los días de gracia como texto, el texto propio); el texto vacío si usa el por defecto',
  borrador0, { activo: true, dias: '3', texto: '', bloqueoActivo: false, gracia: '5', textoBloqueo: '' })
igual('...con texto propio, ese es el que se edita', borradorDeGeneral(generalConTexto).texto, 'Paga ya')
igual('...y con un texto de bloqueo propio también', borradorDeGeneral({ ...general, bloqueo_texto: 'Paga para emitir' }).textoBloqueo, 'Paga para emitir')
const estado0 = estadoDelBorrador(general, borrador0)
igual('sin tocar nada no hay cambios y no se puede guardar: el botón Guardar queda apagado', [estado0.cambios, estado0.puedeGuardar], [{}, false])
igual('cambiar solo los días manda solo los días; apagar el banner, solo aviso_activo',
  [estadoDelBorrador(general, { ...borrador0, dias: '5' }).cambios, estadoDelBorrador(general, { ...borrador0, activo: false }).cambios],
  [{ aviso_dias_antes: 5 }, { aviso_activo: false }])
igual('escribir un texto lo manda sin los espacios de los lados; borrar el propio vuelve al por defecto (null); un texto en blanco cuando ya usa el por defecto no es un cambio',
  [
    estadoDelBorrador(general, { ...borrador0, texto: '  Paga ya  ' }).cambios,
    estadoDelBorrador(generalConTexto, { ...borradorDeGeneral(generalConTexto), texto: '' }).cambios,
    estadoDelBorrador(general, { ...borrador0, texto: '   ' }).cambios,
  ],
  [{ aviso_texto: 'Paga ya' }, { aviso_texto: null }, {}])
const variosCambios = estadoDelBorrador(general, { ...borrador0, activo: false, dias: '7', texto: 'Hola' })
igual('varios cambios van juntos en una sola llamada, y entonces sí se puede guardar',
  [variosCambios.cambios, variosCambios.puedeGuardar], [{ aviso_activo: false, aviso_dias_antes: 7, aviso_texto: 'Hola' }, true])
igual('diasAntesDe: enteros de 1 a 30 (con espacios de los lados), y nada más', ['1', '30', ' 7 ', '07'].map(diasAntesDe), [1, 30, 7, 7])
igual('...rechaza 0, 31, vacío, decimales, texto, negativos, notación científica y tres cifras',
  ['0', '31', '', '3.5', 'abc', '-1', '1e1', '100'].map(diasAntesDe), [null, null, null, null, null, null, null, null])
const diasMalos = estadoDelBorrador(general, { ...borrador0, dias: '31', texto: 'Hola' })
chk('unos días fuera de rango apagan Guardar aunque haya otro cambio, y el error dice el rango; con unos días buenos no hay error',
  !diasMalos.puedeGuardar && (diasMalos.errorDias ?? '').includes('entre 1 y 30') && estado0.errorDias === null, diasMalos)

// La excepción de una empresa.
igual('Quitar excepción manda las cinco claves en null (la API borra la fila; una clave ausente es un 422)', EXCEPCION_VACIA,
  { avisar: null, bloquear: null, dias_gracia: null, prorroga_hasta: null, motivo: null })
igual('las tres opciones de "Avisar", en el orden de la pantalla, con su valor y su etiqueta',
  OPCIONES_AVISAR.map((o) => [o.valor, o.avisar, o.etiqueta]), [['general', null, 'Lo general'], ['si', true, 'Sí avisar'], ['no', false, 'No avisar']])
igual('valorDeAvisar y avisarDeValor son inversos, y un valor desconocido es lo general',
  [[null, true, false].map(valorDeAvisar), ['general', 'si', 'no', 'otro'].map(avisarDeValor)], [['general', 'si', 'no'], [null, true, false, null]])
const HOY = '2026-12-14'
const borradorVacio = borradorDeExcepcion(null, HOY)
igual('borradorDeExcepcion: sin excepción todo en lo general y en blanco; con la de la empresa 1, lo que tiene (los días y la prórroga como texto, vacío si no hay)',
  [borradorVacio, borradorDeExcepcion(excUno, HOY)],
  [{ avisar: null, bloquear: null, gracia: '', prorroga: '', motivo: '' }, { avisar: false, bloquear: null, gracia: '', prorroga: '', motivo: 'Prefiere llamada' }])
igual('excepcionDeBorrador: las cinco claves siempre; el motivo sin espacios de los lados y en blanco es null; los días como número y en blanco es null; la prórroga en blanco es null',
  [
    excepcionDeBorrador({ ...borradorVacio, avisar: false, motivo: '  Prefiere llamada ' }),
    excepcionDeBorrador({ ...borradorVacio, motivo: '   ' }),
    excepcionDeBorrador({ avisar: true, bloquear: false, gracia: ' 10 ', prorroga: ' 2026-12-23 ', motivo: '' }),
    excepcionDeBorrador({ ...borradorVacio, gracia: '0' }),
  ],
  [
    { avisar: false, bloquear: null, dias_gracia: null, prorroga_hasta: null, motivo: 'Prefiere llamada' },
    { avisar: null, bloquear: null, dias_gracia: null, prorroga_hasta: null, motivo: null },
    { avisar: true, bloquear: false, dias_gracia: 10, prorroga_hasta: '2026-12-23', motivo: null },
    { avisar: null, bloquear: null, dias_gracia: 0, prorroga_hasta: null, motivo: null },
  ])
const sinCambiosDe = (actual: Parameters<typeof estadoDeExcepcion>[0], b: Parameters<typeof estadoDeExcepcion>[1], hoy = HOY) => estadoDeExcepcion(actual, b, hoy).sinCambios
igual('estadoDeExcepcion.sinCambios: sin excepción y sin tocar nada, o con la que ya tiene (el motivo sin espacios), no hay cambio',
  [sinCambiosDe(null, borradorVacio), sinCambiosDe(null, { ...borradorVacio, motivo: '  ' }), sinCambiosDe(excUno, { ...borradorDeExcepcion(excUno, HOY), motivo: ' Prefiere llamada ' }),
    sinCambiosDe(excConAviso(null, null), borradorVacio)],
  [true, true, true, true])
igual('...y cualquier cambio se nota: elegir avisar, escribir un motivo, cambiar uno, o dejarlo todo en blanco (que borra la excepción)',
  [sinCambiosDe(null, { ...borradorVacio, avisar: false }), sinCambiosDe(null, { ...borradorVacio, motivo: 'x' }), sinCambiosDe(excUno, { ...borradorDeExcepcion(excUno, HOY), avisar: true }),
    sinCambiosDe(excUno, { ...borradorDeExcepcion(excUno, HOY), motivo: 'Otro' }), sinCambiosDe(excUno, borradorVacio)],
  [false, false, false, false, false])

// El cableado: la clave de caché, qué pestaña se ve y los componentes (Node no los carga: se leen como texto, sin los comentarios).
igual('la clave de los ajustes cuelga de la raíz de cada ámbito: lo que invalida una mutación de tenants (la raíz entera) la incluye',
  [cobrosTenantsKeys.politica(), cobrosKeys.politica()], [['cobros-tenants', 'politica'], ['cobros', 'politica']])
igual('pestanaVisible: la plataforma ve Clientes y Avisos; una pantalla sin directorio no las tiene, y si el store dijera una de ellas se muestra Cobros',
  [pestanaVisible('avisos', true), pestanaVisible('clientes', true), pestanaVisible('avisos', false), pestanaVisible('clientes', false), pestanaVisible('cobros', false), pestanaVisible('recordatorios', false)],
  ['avisos', 'clientes', 'cobros', 'cobros', 'cobros', 'recordatorios'])
const vistaCobros = (ruta: string) => readFileSync(new URL(`../src/features/cobros/${ruta}`, import.meta.url), 'utf8')
const sinCom = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
chk('TabCobros incluye avisos', /export type TabCobros =[^\n]*'avisos'/.test(sinCom(vistaCobros('store.ts'))))
const srcPantalla = sinCom(vistaCobros('CobrosView.tsx'))
const listaTabs = /tabs=\{\[([\s\S]*?)\]\}\s*active=/.exec(srcPantalla)?.[1] ?? ''
const bloquesDirectorio = [...listaTabs.matchAll(/\.\.\.\(conDirectorio \? \[([\s\S]*?)\] : \[\]\)/g)].map((m) => m[1])
chk('CobrosView lista la pestaña «Avisos y bloqueo» (con el id de siempre, avisos) una sola vez, después de Recordatorios y solo dentro del bloque conDirectorio (las empresas no la tienen)',
  (listaTabs.match(/id: 'avisos'/g) ?? []).length === 1 && bloquesDirectorio.some((b) => /id: 'avisos', label: 'Avisos y bloqueo'/.test(b))
  && listaTabs.indexOf("id: 'recordatorios'") >= 0 && listaTabs.indexOf("id: 'avisos'") > listaTabs.indexOf("id: 'recordatorios'"), listaTabs)
chk('...la pinta con AvisosBloqueoTab y toma la pestaña de pestanaVisible (sin directorio nunca se queda en Avisos)',
  /tabActiva === 'avisos' \? <AvisosBloqueoTab \/>/.test(srcPantalla) && /pestanaVisible\(tab, conDirectorio\)/.test(srcPantalla))
const srcHooks = sinCom(vistaCobros('hooks.ts'))
chk('usePoliticaCobros lee la clave y el servicio del ámbito: keys.politica() y api.getPolitica()',
  /export function usePoliticaCobros\(\)[\s\S]*?keys\.politica\(\)[\s\S]*?api\.getPolitica\(\)/.test(srcHooks))
chk('...y las dos mutaciones pasan por useMutacion, que invalida la raíz del ámbito: lo general y la excepción de una empresa',
  /useGuardarPolitica = \(\) =>\s*useMutacion\(\(api, [^)]*\) => api\.guardarPolitica\(/.test(srcHooks)
  && /useGuardarExcepcionPolitica = \(\) =>\s*useMutacion\([\s\S]*?api\.guardarExcepcionPolitica\(clientId, excepcion\)/.test(srcHooks))
const srcTab = sinCom(vistaCobros('components/AvisosBloqueoTab.tsx'))
const srcModalExcepcion = sinCom(vistaCobros('components/ExcepcionPoliticaModal.tsx'))
const srcFormatoPolitica = sinCom(vistaCobros('formatPolitica.ts'))
chk('RF4: nada de lo que viene del servidor o de soporte (el texto del aviso, el motivo de una excepción, el nombre de la empresa) se pinta como HTML',
  [srcTab, srcModalExcepcion, srcFormatoPolitica].every((s) => !/dangerouslySetInnerHTML|innerHTML/.test(s)))
chk('la pestaña dice lo que dice la copia: «Mostrar el banner», los días antes del vencimiento, el texto por defecto de ayuda con los marcadores y la tabla Empresas (hoy …) con su botón Excepción…',
  /label="Mostrar el banner"/.test(srcTab) && /Días antes del vencimiento/.test(srcTab) && /placeholder=\{TEXTO_AVISO_POR_DEFECTO\}/.test(srcTab) && /MARCADORES_AVISO\.map/.test(srcTab)
  && /Empresas \(hoy /.test(srcTab) && /Excepción…/.test(srcTab))
const columnas = [...(/<thead>([\s\S]*?)<\/thead>/.exec(srcTab)?.[1] ?? '').matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1])
igual('...y las columnas de la tabla, en el orden de la pantalla (Se bloquearía va entre el nivel y la excepción; la última es del botón Excepción…)',
  columnas, ['Empresa', 'Ambiente', 'Vence', 'Nivel', 'Se bloquearía', 'Excepción', ''])
chk('...apaga Guardar sin cambios (puedeGuardar), guarda solo los cambios de estadoDelBorrador y muestra el texto del error que trae la API, no uno genérico',
  /disabled=\{[^}]*puedeGuardar/.test(srcTab) && /guardar\.mutateAsync\(estado\.cambios\)/.test(srcTab) && /e instanceof ApiError \? e\.message/.test(srcTab))
chk('...y guarda solo el id de la empresa que se edita: el modal recibe la fila de AHORA (con la excepción recién guardada), no una copia vieja',
  /useState<number \| null>/.test(srcTab) && /empresas\.find\(\(e\) => e\.id === /.test(srcTab))
chk('el modal de la excepción: recibe { empresa, hoy, onCerrar }, arranca su borrador de la excepción guardada (lo que no edita viaja igual), ofrece Quitar excepción solo si ya hay una (y manda las cinco claves en null), apaga Guardar con estado.puedeGuardar y muestra el error de la API',
  /export function ExcepcionPoliticaModal\(\{ empresa, hoy, onCerrar \}/.test(srcModalExcepcion)
  && /useState\(\(\) => borradorDeExcepcion\(empresa\.excepcion, hoy\)\)/.test(srcModalExcepcion)
  && /empresa\.excepcion !== null[\s\S]{0,300}Quitar excepción/.test(srcModalExcepcion)
  && /enviar\(EXCEPCION_VACIA/.test(srcModalExcepcion) && /enviar\(estado\.excepcion/.test(srcModalExcepcion)
  && /disabled=\{[^}]*puedeGuardar/.test(srcModalExcepcion) && /e instanceof ApiError \? e\.message/.test(srcModalExcepcion))
chk('...y la pestaña le pasa la fecha de hoy del servidor (la de RD, no la del navegador) al modal y al resumen de cada excepción: hoy={data.hoy}',
  /<ExcepcionPoliticaModal key=\{empresa\.id\} empresa=\{empresa\} hoy=\{data\.hoy\}/.test(srcTab) && /resumenExcepcion\(e\.excepcion, data\.hoy\)/.test(srcTab))

// ---------------------------------------------------------------------------
console.log('\n15. Bloqueo de la emisión: los campos nuevos del contrato, la simulación, el aviso bloqueado y las ayudas de la confirmación')
const simResp = politicaCobrosSchema.safeParse(fixture('politica-simulacion').data)
chk('la simulación (GET politica?bloqueo_activo=1&dias_gracia=5) pasa por politicaCobrosSchema: la fecha de RD del servidor y las mismas 3 empresas',
  simResp.success && simResp.data.hoy === '2026-12-21' && simResp.data.empresas.length === 3, !simResp.success && simResp.error.issues[0])
const sim = simResp.success ? simResp.data : null
if (!sim) throw new Error('falta el fixture de la simulación (politica-simulacion)')
igual('...lo general sigue siendo lo GUARDADO (el bloqueo apagado, 5 días de gracia): la simulación solo cambia el estado de cada empresa',
  [sim.general.bloqueo_activo, sim.general.bloqueo_dias_gracia], [false, 5])
igual('...cada empresa, en el orden del servidor: [id, ambiente, nivel, días de atraso, bloquearía desde, bloqueo desde, bloqueada]',
  sim.empresas.map((e) => [e.id, e.ambiente, e.nivel, e.dias_atraso, e.bloquearia_desde, e.bloqueo_desde, e.bloqueada]),
  [[2, 'testecf', 'vencido', 31, '2026-11-26', null, false], [3, 'ecf', 'bloqueada', 11, '2026-12-16', '2026-12-16', true], [1, 'ecf', 'bloqueada', 6, '2026-12-21', '2026-12-21', true]])
igual('...y lo que se les aplica (efectivo): con la simulación todas bloquean, con 5 días de gracia y sin prórroga; la 1 sigue sin aviso por su excepción',
  sim.empresas.map((e) => [e.id, e.efectivo]),
  [
    [2, { aplica_aviso: true, dias_antes: 3, bloquea: true, gracia: 5, prorroga_hasta: null }],
    [3, { aplica_aviso: true, dias_antes: 3, bloquea: true, gracia: 5, prorroga_hasta: null }],
    [1, { aplica_aviso: false, dias_antes: 3, bloquea: true, gracia: 5, prorroga_hasta: null }],
  ])
chk('...la empresa en pruebas (testecf) nunca queda bloqueada aunque lleve 31 días de atraso: trae solo la fecha en que bloquearía',
  sim.empresas[0].bloqueada === false && sim.empresas[0].nivel === 'vencido' && sim.empresas[0].bloqueo_desde === null && sim.empresas[0].bloquearia_desde === '2026-11-26')
igual('los ajustes reales (con el bloqueo apagado) traen a cada empresa con lo que bloquearía y si bloquea: [id, bloquearía desde, bloqueo desde, bloqueada, bloquea]',
  pol?.empresas.map((e) => [e.id, e.bloquearia_desde, e.bloqueo_desde, e.bloqueada, e.efectivo.bloquea]),
  [[2, null, null, false, false], [3, '2026-12-16', null, false, false], [1, '2026-12-21', null, false, false]])
const avBloq = avisoPagoSchema.safeParse(fixture('aviso-pago-bloqueada').data)
chk('el aviso de una empresa bloqueada (aviso-pago-bloqueada) pasa por avisoPagoSchema', avBloq.success, !avBloq.success && avBloq.error.issues[0])
igual('...[mostrar, nivel, vence, días para vencer, días de atraso, bloqueada, desde cuándo no emite]',
  avBloq.success ? [avBloq.data.mostrar, avBloq.data.nivel, avBloq.data.vence, avBloq.data.dias_para_vencer, avBloq.data.dias_atraso, avBloq.data.bloqueada, avBloq.data.bloqueo_desde] : null,
  [true, 'bloqueada', '2026-12-10', null, 4, true, '2026-12-11'])
chk('...y su mensaje es el texto de bloqueo ya con la fecha sustituida: dice que la emisión está suspendida y cuándo venció',
  avBloq.success && (avBloq.data.mensaje ?? '').startsWith('La emisión de comprobantes electrónicos está suspendida') && (avBloq.data.mensaje ?? '').includes('venció el 10 de diciembre'))

const polSim = fixture('politica-simulacion').data as { general: Record<string, unknown>; empresas: Record<string, unknown>[] }
chk('a lo general le hace falta cada campo del bloqueo (si está activo, los días de gracia, el texto propio y el que se usa) y a cada empresa lo que bloquearía, desde cuándo, si está bloqueada y lo que se le aplica: sin ellos no pasa',
  ['bloqueo_activo', 'bloqueo_dias_gracia', 'bloqueo_texto', 'texto_bloqueo_efectivo'].every((k) => !politicaGeneralSchema.safeParse(sinCampo(polSim.general, k)).success)
  && ['bloquearia_desde', 'bloqueo_desde', 'bloqueada', 'efectivo'].every((k) => !empresaPoliticaSchema.safeParse(sinCampo(polSim.empresas[0], k)).success))
chk('...y el efectivo necesita sus cinco campos (si aplica el aviso, los días antes, si bloquea, la gracia y la prórroga)',
  ['aplica_aviso', 'dias_antes', 'bloquea', 'gracia', 'prorroga_hasta'].every((k) =>
    !empresaPoliticaSchema.safeParse({ ...polSim.empresas[0], efectivo: sinCampo(polSim.empresas[0].efectivo as Record<string, unknown>, k) }).success))
chk('...y los tipos cuentan: el bloqueo activo es sí/no (no un número), los días de gracia son un número (no un texto) y "bloqueada" es sí/no',
  !politicaGeneralSchema.safeParse({ ...polSim.general, bloqueo_activo: 0 }).success && !politicaGeneralSchema.safeParse({ ...polSim.general, bloqueo_dias_gracia: '5' }).success
  && !empresaPoliticaSchema.safeParse({ ...polSim.empresas[0], bloqueada: 'si' }).success)
chk('la excepción acepta lo que el servidor guarda: bloquear sí, no o lo general; los días de gracia (también el 0) o lo general; una prórroga con fecha o ninguna',
  [true, false, null].every((b) => excepcionPoliticaSchema.safeParse({ ...excepcionTodoNull, bloquear: b, dias_gracia: 0, prorroga_hasta: '2026-12-23' }).success)
  && excepcionPoliticaSchema.safeParse({ avisar: true, bloquear: true, dias_gracia: 10, prorroga_hasta: null, motivo: 'Ensayo' }).success)
chk('...y no acepta un "bloquear" que no sea sí/no/nulo, unos días de gracia en texto ni una prórroga que no sea texto',
  !excepcionPoliticaSchema.safeParse({ ...excepcionTodoNull, bloquear: 'si' }).success && !excepcionPoliticaSchema.safeParse({ ...excepcionTodoNull, dias_gracia: '5' }).success
  && !excepcionPoliticaSchema.safeParse({ ...excepcionTodoNull, prorroga_hasta: 20261223 }).success)

// La ruta y el servicio de la simulación.
igual('la ruta de los ajustes lleva la simulación en la consulta: el bloqueo encendido con 5 días de gracia',
  rt.politica({ bloqueo_activo: 1, dias_gracia: 5 }), '/api/cobros-tenants/politica?bloqueo_activo=1&dias_gracia=5')
igual('...el 0 SÍ viaja (simular el bloqueo apagado o con cero días de gracia vale); sin argumentos, o con uno vacío, no hay consulta',
  [rt.politica({ bloqueo_activo: 0 }), rt.politica({ dias_gracia: 0 }), rt.politica({}), rt.politica()],
  ['/api/cobros-tenants/politica?bloqueo_activo=0', '/api/cobros-tenants/politica?dias_gracia=0', '/api/cobros-tenants/politica', '/api/cobros-tenants/politica'])
igual('consultaDeSimulacion: el bloqueo es 1 o 0 (el servidor lee la consulta como texto), los días de gracia pasan tal cual, y sin simulación no hay nada',
  [
    consultaDeSimulacion({ bloqueo_activo: true, dias_gracia: 5 }), consultaDeSimulacion({ bloqueo_activo: false }), consultaDeSimulacion({ dias_gracia: 0 }),
    consultaDeSimulacion({}), consultaDeSimulacion(undefined),
  ],
  [{ bloqueo_activo: 1, dias_gracia: 5 }, { bloqueo_activo: 0 }, { dias_gracia: 0 }, {}, {}])
chk('...y el servicio la usa con el verbo GET de siempre; el tipo de lo que se manda al guardar suma el bloqueo (activo, días de gracia, texto) y la excepción trae sus cinco claves',
  /interface PoliticaGeneralInput[\s\S]*?bloqueo_activo\?: boolean[\s\S]*?bloqueo_dias_gracia\?: number[\s\S]*?bloqueo_texto\?: string \| null[\s\S]*?\n\}/.test(srcCobros)
  && /interface ExcepcionPoliticaInput[\s\S]*?avisar: boolean \| null[\s\S]*?bloquear: boolean \| null[\s\S]*?dias_gracia: number \| null[\s\S]*?prorroga_hasta: string \| null[\s\S]*?motivo: string \| null/.test(srcCobros))
const cuerpoSimular = /export function useSimularBloqueo\(\) \{([\s\S]*?)\n\}/.exec(srcHooks)?.[1] ?? ''
chk('useSimularBloqueo pide los ajustes con la simulación (api.getPolitica(simulacion)) y es una LECTURA: usa useMutation y no invalida nada',
  cuerpoSimular.includes('useMutation(') && cuerpoSimular.includes('api.getPolitica(simulacion)') && !cuerpoSimular.includes('invalidateQueries') && !cuerpoSimular.includes('useMutacion'), cuerpoSimular)

// Las ayudas puras de la confirmación y de la tabla.
igual('empresasQueSeBloquean: solo las que quedan bloqueadas ahora, en el orden del servidor (en la simulación, la 3 y la 1; en los ajustes reales con el bloqueo apagado, ninguna)',
  [empresasQueSeBloquean(sim.empresas).map((e) => e.id), empresasQueSeBloquean(pol?.empresas ?? []).map((e) => e.id)], [[3, 1], []])
igual('textoSeBloquearia: "No aplica" si no es producción (testecf, certecf), un guion largo si no hay fecha, y si no, el día y el mes ("21 dic"); con la fecha de hoy el año sale si es de otro año',
  [
    textoSeBloquearia({ ambiente: 'testecf', bloquearia_desde: '2026-11-26' }), textoSeBloquearia({ ambiente: 'certecf', bloquearia_desde: null }),
    textoSeBloquearia({ ambiente: 'ecf', bloquearia_desde: null }), textoSeBloquearia({ ambiente: 'ecf', bloquearia_desde: '2026-12-21' }),
    textoSeBloquearia({ ambiente: 'ecf', bloquearia_desde: '2027-01-21' }, '2026-12-14'), textoSeBloquearia({ ambiente: 'ecf', bloquearia_desde: '2026-12-21' }, '2026-12-14'),
  ],
  ['No aplica', 'No aplica', '—', '21 dic', '21 ene 2027', '21 dic'])
const guardado = { bloqueo_activo: false, bloqueo_dias_gracia: 5 }
igual('requiereConfirmarBloqueo: sí al encender el bloqueo, y sí al bajar los días de gracia con el bloqueo ya encendido; no al subirlos, ni al dejarlo como está, ni al apagarlo',
  [
    requiereConfirmarBloqueo(guardado, { bloqueo_activo: true, bloqueo_dias_gracia: 5 }),
    requiereConfirmarBloqueo({ bloqueo_activo: true, bloqueo_dias_gracia: 5 }, { bloqueo_activo: true, bloqueo_dias_gracia: 3 }),
    requiereConfirmarBloqueo({ bloqueo_activo: true, bloqueo_dias_gracia: 5 }, { bloqueo_activo: true, bloqueo_dias_gracia: 7 }),
    requiereConfirmarBloqueo({ bloqueo_activo: true, bloqueo_dias_gracia: 5 }, { bloqueo_activo: true, bloqueo_dias_gracia: 5 }),
    requiereConfirmarBloqueo(guardado, { bloqueo_activo: false, bloqueo_dias_gracia: 5 }),
    requiereConfirmarBloqueo(guardado, { bloqueo_activo: false, bloqueo_dias_gracia: 1 }),
    requiereConfirmarBloqueo({ bloqueo_activo: true, bloqueo_dias_gracia: 5 }, { bloqueo_activo: false, bloqueo_dias_gracia: 5 }),
  ],
  [true, true, false, false, false, false, false])
igual('textoConfirmarBloqueo: sin nombres "Nadie quedaría bloqueado hoy"; con uno, dos o tres los nombra con "y" antes del último',
  [textoConfirmarBloqueo([]), textoConfirmarBloqueo(['Ventura']), textoConfirmarBloqueo(['Ventura', 'Dicamag']), textoConfirmarBloqueo(['Ventura', 'Dicamag', 'Q & F Variedades'])],
  [
    'Nadie quedaría bloqueado hoy. ¿Activar el bloqueo de la emisión?',
    'Con esto quedarían sin poder emitir ahora mismo: Ventura. ¿Activar el bloqueo de la emisión?',
    'Con esto quedarían sin poder emitir ahora mismo: Ventura y Dicamag. ¿Activar el bloqueo de la emisión?',
    'Con esto quedarían sin poder emitir ahora mismo: Ventura, Dicamag y Q & F Variedades. ¿Activar el bloqueo de la emisión?',
  ])
igual('prorrogaInicial: la prórroga vigente se conserva (la de hoy también); una vencida o ninguna es null, porque el servidor rechaza una prórroga anterior a hoy al guardar',
  [
    prorrogaInicial({ ...excepcionTodoNull, prorroga_hasta: '2026-12-23' }, '2026-12-14'), prorrogaInicial({ ...excepcionTodoNull, prorroga_hasta: '2026-12-14' }, '2026-12-14'),
    prorrogaInicial({ ...excepcionTodoNull, prorroga_hasta: '2026-12-13' }, '2026-12-14'), prorrogaInicial(excepcionTodoNull, '2026-12-14'), prorrogaInicial(null, '2026-12-14'),
  ],
  ['2026-12-23', '2026-12-14', null, null, null])
igual('etiquetaBloquear: lo general, siempre y nunca; las opciones del formulario van en ese orden y valorDeBloquear y bloquearDeValor son inversos (un valor desconocido es lo general)',
  [[null, true, false].map(etiquetaBloquear), OPCIONES_BLOQUEAR.map((o) => [o.valor, o.bloquear, o.etiqueta]), [null, true, false].map(valorDeBloquear), ['general', 'siempre', 'nunca', 'otro'].map(bloquearDeValor)],
  [['Lo general', 'Siempre', 'Nunca'], [['general', null, 'Lo general'], ['siempre', true, 'Siempre'], ['nunca', false, 'Nunca']], ['general', 'siempre', 'nunca'], [null, true, false, null]])
igual('resumenExcepcion junta con " · " lo que la excepción cambia: avisar, bloquear (siempre o nunca), días de gracia (con el 0 y el singular) y la prórroga con su fecha',
  [
    resumenExcepcion({ avisar: false, bloquear: true, dias_gracia: 0, prorroga_hasta: '2026-12-23', motivo: 'x' }),
    resumenExcepcion({ ...excepcionTodoNull, bloquear: false }), resumenExcepcion({ ...excepcionTodoNull, dias_gracia: 1 }), resumenExcepcion({ ...excepcionTodoNull, dias_gracia: 10 }),
    resumenExcepcion({ ...excepcionTodoNull, prorroga_hasta: '2026-12-23' }), resumenExcepcion({ ...excepcionTodoNull, prorroga_hasta: '2027-01-05' }, '2026-12-14'), resumenExcepcion(excepcionTodoNull),
  ],
  ['No avisar · Siempre bloquear · 0 días de gracia · Prórroga hasta 23 dic', 'Nunca bloquear', '1 día de gracia', '10 días de gracia', 'Prórroga hasta 23 dic', 'Prórroga hasta 5 ene 2027', 'Lo general'])
igual('graciaDe: enteros de 0 a 60 (con espacios de los lados), y nada más', ['0', '60', ' 7 ', '05'].map(graciaDe), [0, 60, 7, 5])
igual('...rechaza 61, vacío, decimales, texto, negativos, notación científica y tres cifras', ['61', '', '3.5', 'abc', '-1', '1e1', '100'].map(graciaDe), [null, null, null, null, null, null, null])
igual('el texto por defecto del bloqueo que la pantalla muestra de ayuda es el que usa el servidor (el de politica.json, que no trae texto propio)',
  TEXTO_BLOQUEO_POR_DEFECTO, pol?.general.texto_bloqueo_efectivo)
chk('...y todos sus marcadores están en la lista que se explica (MARCADORES_AVISO)', [...TEXTO_BLOQUEO_POR_DEFECTO.matchAll(/\{[a-z_]+\}/g)].every((m) => MARCADORES_AVISO.some((x) => x.marcador === m[0])))
igual('los textos de error son los del servidor (CobroPolitica::MSG_BLOQUEO_GRACIA y MSG_PRORROGA), para decirlos antes de enviar',
  [MSG_GRACIA, MSG_PRORROGA], ['Los días de gracia tienen que ser un número entero entre 0 y 60.', 'La prórroga tiene que ser una fecha válida (año-mes-día) de hoy en adelante.'])

// El borrador del bloqueo general: qué se manda y cuándo se puede guardar.
const bloqueoEncendido = estadoDelBorrador(general, { ...borrador0, bloqueoActivo: true })
igual('encender el bloqueo manda solo bloqueo_activo; cambiar los días de gracia, solo bloqueo_dias_gracia; escribir un texto de bloqueo lo manda sin los espacios de los lados',
  [bloqueoEncendido.cambios, estadoDelBorrador(general, { ...borrador0, gracia: '10' }).cambios, estadoDelBorrador(general, { ...borrador0, textoBloqueo: '  Paga para emitir ' }).cambios],
  [{ bloqueo_activo: true }, { bloqueo_dias_gracia: 10 }, { bloqueo_texto: 'Paga para emitir' }])
igual('...el 0 es una gracia válida (no se confunde con "sin dato"); un texto de bloqueo en blanco cuando ya usa el por defecto no es un cambio, y borrar el propio vuelve al por defecto (null)',
  [
    estadoDelBorrador(general, { ...borrador0, gracia: '0' }).cambios, estadoDelBorrador(general, { ...borrador0, textoBloqueo: '   ' }).cambios,
    estadoDelBorrador({ ...general, bloqueo_texto: 'Paga para emitir' }, { ...borrador0, textoBloqueo: '' }).cambios,
  ],
  [{ bloqueo_dias_gracia: 0 }, {}, { bloqueo_texto: null }])
igual('borradorDeGeneral con el bloqueo encendido y 0 días de gracia: lo que está guardado, y el 0 también como texto',
  borradorDeGeneral({ ...general, bloqueo_activo: true, bloqueo_dias_gracia: 0 }), { ...borrador0, bloqueoActivo: true, gracia: '0' })
const graciaMala = estadoDelBorrador(general, { ...borrador0, gracia: '61', bloqueoActivo: true })
chk('unos días de gracia fuera de rango apagan Guardar aunque haya otro cambio, y el error dice el rango; con unos buenos no hay error',
  !graciaMala.puedeGuardar && graciaMala.errorGracia === MSG_GRACIA && estado0.errorGracia === null && bloqueoEncendido.puedeGuardar, graciaMala)
igual('el aviso y el bloqueo se guardan juntos, en el orden del servidor, en una sola llamada',
  estadoDelBorrador(general, { activo: false, dias: '7', texto: 'Hola', bloqueoActivo: true, gracia: '3', textoBloqueo: 'Paga' }).cambios,
  { aviso_activo: false, aviso_dias_antes: 7, aviso_texto: 'Hola', bloqueo_activo: true, bloqueo_dias_gracia: 3, bloqueo_texto: 'Paga' })

// El borrador de la excepción: los días de gracia y la prórroga.
const excHoy = (b: Partial<Parameters<typeof estadoDeExcepcion>[1]>) => estadoDeExcepcion(null, { ...borradorVacio, ...b }, HOY)
const conPropia = { avisar: null, bloquear: true, dias_gracia: 0, prorroga_hasta: '2026-12-23', motivo: 'Ensayo del bloqueo' }
igual('borradorDeExcepcion con una excepción propia: lo que tiene, y una prórroga ya vencida no se reenvía (arranca en blanco)',
  [borradorDeExcepcion(conPropia, HOY), borradorDeExcepcion({ ...conPropia, prorroga_hasta: '2026-12-13' }, HOY).prorroga],
  [{ avisar: null, bloquear: true, gracia: '0', prorroga: '2026-12-23', motivo: 'Ensayo del bloqueo' }, ''])
igual('estadoDeExcepcion manda las cinco claves: bloquear siempre con 0 días de gracia y prórroga hasta el 23',
  excHoy({ bloquear: true, gracia: '0', prorroga: '2026-12-23', motivo: 'Ensayo del bloqueo' }).excepcion,
  { avisar: null, bloquear: true, dias_gracia: 0, prorroga_hasta: '2026-12-23', motivo: 'Ensayo del bloqueo' })
igual('...unos días de gracia que no valen (61, texto, decimales, negativo) apagan Guardar aunque haya otro cambio (el motivo) y dicen el rango; en blanco es lo general y el 0 y el 60 valen',
  [
    ['61', 'abc', '2.5', '-1'].map((g) => [excHoy({ gracia: g, motivo: 'Ensayo' }).errorGracia, excHoy({ gracia: g, motivo: 'Ensayo' }).puedeGuardar]),
    ['', '0', '60'].map((g) => excHoy({ gracia: g }).errorGracia),
  ],
  [[[MSG_GRACIA, false], [MSG_GRACIA, false], [MSG_GRACIA, false], [MSG_GRACIA, false]], [null, null, null]])
// Las malas: todas menos la primera son "de hoy en adelante" si se comparan como texto, así que lo que las rechaza es que no sean una fecha real (el 30 de febrero, el
// día 32, un 29 de febrero sin año bisiesto) y no solo que sean anteriores a hoy; la de la hora es lo que el servidor tampoco acepta.
const prorrogasMalas = ['2026-12-13', '23/12/2026', '2027-02-30', '2027-02-29', '2026-12-32', '2026-12-23T10:00', 'pronto']
igual('...una prórroga anterior a hoy, que no es una fecha, que no existe (30 de febrero, 29 en un año que no es bisiesto, día 32) o que trae hora apaga Guardar y dice qué se espera; hoy, los días que vienen y el 29 de un año bisiesto valen; en blanco es ninguna',
  [
    prorrogasMalas.map((p) => [excHoy({ prorroga: p }).errorProrroga, excHoy({ prorroga: p }).puedeGuardar]),
    ['2026-12-14', '2026-12-23', '2028-02-29', ''].map((p) => excHoy({ prorroga: p }).errorProrroga),
  ],
  [prorrogasMalas.map(() => [MSG_PRORROGA, false]), [null, null, null, null]])
igual('...Guardar se enciende al cambiar algo que vale y se apaga al volver a lo guardado; con una prórroga vencida guardada, no tocarla no es un cambio (y al guardar otra cosa ya no viaja)',
  [
    excHoy({ bloquear: true }).puedeGuardar, estadoDeExcepcion(conPropia, borradorDeExcepcion(conPropia, HOY), HOY).puedeGuardar,
    estadoDeExcepcion(conPropia, { ...borradorDeExcepcion(conPropia, HOY), gracia: '' }, HOY).puedeGuardar,
    estadoDeExcepcion({ ...conPropia, prorroga_hasta: '2026-12-13' }, borradorDeExcepcion({ ...conPropia, prorroga_hasta: '2026-12-13' }, HOY), HOY).sinCambios,
    estadoDeExcepcion({ ...conPropia, prorroga_hasta: '2026-12-13' }, { ...borradorDeExcepcion({ ...conPropia, prorroga_hasta: '2026-12-13' }, HOY), motivo: 'Otro' }, HOY).excepcion.prorroga_hasta,
  ],
  [true, false, true, true, null])

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
