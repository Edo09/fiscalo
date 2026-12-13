// Lectura de una factura por foto (spec api-gratex docs/specs/lectura-factura-foto.md, entrega B): qué de lo que leyó el
// servidor se vuelca al formulario de compra y qué se le deja a la persona. El servidor da los hechos (valor, confianza,
// validez, cuadre); la política vive aquí: un dato dudoso o que podría contaminar el 606 NO se rellena.
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-lectura-factura.ts
import { deepStrictEqual } from 'node:assert'
import type { CampoLeido, Confianza, LecturaFacturaData } from '../src/api/types.ts'
import type { Proveedor } from '../src/types/domain.ts'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ApiError, errorDeRespuesta, esEscritura, humanizar, networkError } from '../src/api/errores.ts'
import { senalConLimite } from '../src/lib/senalConLimite.ts'
import { reducirFoto } from '../src/lib/fotoProducto.ts'
import {
  CALIDADES_JPEG, LADO_MAX_FACTURA, PESO_MAX_ENVIO, TIPOS_FACTURA, decidirArchivo, formularioLectura, nombreEnvio, prepararFactura,
} from '../src/lib/fotoFactura.ts'
import { elegirPorRnc, resolverProveedor, type DepsProveedor } from '../src/features/expenses/proveedorDeLectura.ts'
import {
  aplicarLectura, crearGuardaLecturas, instantaneaDe, lecturaFacturaActiva, lineasSinSeguridad, resumenRellenado, textoMontos,
  type CamposLectura, type EstadoLectura,
} from '../src/features/expenses/lecturaFactura.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean, obtenido?: unknown) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}${ok || obtenido === undefined ? '' : ` → ${JSON.stringify(obtenido)}`}`)
}
/** Igualdad estricta de objetos sin importar el orden de las claves (un `undefined` de más cuenta como diferencia). */
const igual = (a: unknown, b: unknown): boolean => {
  try { deepStrictEqual(a, b); return true } catch { return false }
}

// ---- Fixtures: una lectura limpia de un E31 y variaciones sobre ella ------------------------------------------------
const campo = <T>(valor: T | null, confianza: Confianza = 'alta'): CampoLeido<T> => ({ valor, confianza, valido: valor !== null })
/** Legible pero con confianza baja: el servidor lo manda como `posible`, nunca como `valor`. */
const baja = <T>(posible: T): CampoLeido<T> => ({ valor: null, posible, confianza: 'baja', valido: true })
/** No pasó las reglas del servidor (confianza alta a propósito: lo que manda es la validez). */
const invalido = <T>(motivo?: string): CampoLeido<T> =>
  ({ valor: null, confianza: 'alta', valido: false, ...(motivo === undefined ? {} : { motivo }) })

const limpia = (): LecturaFacturaData => ({
  tipo_comprobante: 'E31',
  moneda: 'DOP',
  nombre_proveedor: 'Acme Comercial S.R.L.',
  campos: {
    rnc_proveedor: campo('131234567'),
    ncf: campo('E310000000123'),
    fecha: campo('2026-12-10'),
    total: campo(1180),
    itbis: campo(180),
    bien_servicio: campo<1 | 2>(2),
  },
  cuadre: { estado: 'cuadra', subtotal: 1000, otros_cargos: 0, diferencia: 0 },
  avisos: [],
  uso: { limite: 100, restantes: 87 },
})
const con = (cambiar: (l: LecturaFacturaData) => void): LecturaFacturaData => {
  const l = limpia()
  cambiar(l)
  return l
}
const E31: EstadoLectura = { tipo: 'E31', detallar: false }
const E41: EstadoLectura = { tipo: 'E41', detallar: false }
/** Las únicas claves que una lectura puede tocar. «Tipo de Costos y Gastos» (campo 3 del 606) nunca está aquí. */
const CLAVES_PERMITIDAS = ['tipo', 'ncf', 'fecha', 'totalTxt', 'itbisTxt', 'bienServicio']
const sinClavesExtra = (c: object) => Object.keys(c).every((k) => CLAVES_PERMITIDAS.includes(k))
const tiene = (c: object, k: string) => k in c

console.log('lecturaFacturaActiva')
chk('solo el booleano true la activa', lecturaFacturaActiva({ lectura_factura_foto: true }) === true)
for (const v of [undefined, null, 'true', 1, 0, false, {}, []]) {
  chk(`${JSON.stringify(v) ?? 'undefined'} no la activa`, lecturaFacturaActiva({ lectura_factura_foto: v } as never) === false)
}
chk('sin branding (null o undefined) no la activa', lecturaFacturaActiva(null) === false && lecturaFacturaActiva(undefined) === false)
chk('un branding de un API anterior (sin el campo) no la activa', lecturaFacturaActiva({}) === false)

console.log('una lectura limpia en un E31 «solo el total»')
const limpiaR = aplicarLectura(E31, limpia())
chk('rellena e-NCF, fecha, total, ITBIS y servicio o bien', igual(limpiaR.cambios, {
  ncf: 'E310000000123', fecha: '2026-12-10', totalTxt: '1180.00', itbisTxt: '180.00', bienServicio: 2,
}))
chk('los rellenados salen en el orden del formulario', igual(limpiaR.rellenados, ['e-NCF', 'fecha', 'total', 'ITBIS', 'servicio o bien']))
chk('todo con confianza alta: nada que revisar ni sin seguridad', igual(limpiaR.revisar, []) && igual(limpiaR.sinSeguridad, []))
chk('montos «rellenados» y el tipo no cambia', limpiaR.montos === 'rellenados' && limpiaR.cambioTipo === false && !tiene(limpiaR.cambios, 'tipo'))
chk('el RNC del proveedor sale solo con dígitos', limpiaR.rncProveedor === '131234567')
chk('sin avisos, y no hay nada que explicar de los montos', igual(limpiaR.avisos, []) && textoMontos(limpiaR, limpia()) === null)
chk('la lectura de entrada no se modifica', (() => {
  const l = limpia()
  const antes = JSON.stringify(l)
  aplicarLectura(E41, l)
  return JSON.stringify(l) === antes
})())

console.log('el formulario abre en E41: el e-NCF leído cambia el tipo')
const aE31 = aplicarLectura(E41, limpia())
chk('NCF E31: el tipo pasa a E31 y se avisa (cambioTipo)', aE31.cambios.tipo === 'E31' && aE31.cambioTipo === true)
chk('...y los montos se evalúan ya como E31: se rellenan total, ITBIS y servicio o bien',
  aE31.montos === 'rellenados' && aE31.cambios.totalTxt === '1180.00' && aE31.cambios.itbisTxt === '180.00' && aE31.cambios.bienServicio === 2)
chk('...y el e-NCF y la fecha se rellenan (ya es un comprobante recibido)', aE31.cambios.ncf === 'E310000000123' && aE31.cambios.fecha === '2026-12-10')
for (const t of ['E33', 'E34'] as const) {
  const r = aplicarLectura(E41, con((x) => { x.tipo_comprobante = t; x.campos.ncf = campo(`${t}0000000123`) }))
  chk(`NCF ${t}: el tipo cambia`, r.cambios.tipo === t && r.cambioTipo === true)
  chk(`NCF ${t}: los montos quedan de referencia, sin total, ITBIS ni servicio o bien`,
    r.montos === 'referencia' && !tiene(r.cambios, 'totalTxt') && !tiene(r.cambios, 'itbisTxt') && !tiene(r.cambios, 'bienServicio'))
  chk(`NCF ${t}: el e-NCF y la fecha sí se rellenan`, r.cambios.ncf === `${t}0000000123` && r.cambios.fecha === '2026-12-10')
}
const deE33aE31 = aplicarLectura({ tipo: 'E33', detallar: false }, limpia())
chk('el formulario en E33 y un NCF E31: pasa a E31 y rellena los montos', deE33aE31.cambios.tipo === 'E31' && deE33aE31.montos === 'rellenados')
const deE31aE34 = aplicarLectura(E31, con((x) => { x.campos.ncf = campo('E340000000123') }))
chk('el formulario en E31 y un NCF E34: pasa a E34 y los montos quedan de referencia', deE31aE34.cambios.tipo === 'E34' && deE31aE34.montos === 'referencia')
for (const [desc, ncf] of [
  ['inválido', invalido<string>('Es un E32; aquí se registran E31, E33 y E34.')],
  ['de confianza baja', baja('E310000000123')],
  ['ausente', campo<string>(null)],
] as const) {
  const r = aplicarLectura(E41, con((x) => { x.campos.ncf = ncf }))
  chk(`un NCF ${desc}: el tipo no cambia`, r.cambioTipo === false && !tiene(r.cambios, 'tipo'))
}
chk('un NCF usable pero que no es E31, E33 ni E34 no cambia el tipo ni se rellena',
  (() => { const r = aplicarLectura(E41, con((x) => { x.campos.ncf = campo('E320000000123') })); return !r.cambioTipo && !tiene(r.cambios, 'ncf') })())
chk('ya en E31: no hay cambio de tipo', limpiaR.cambioTipo === false)
for (const [desc, ncf] of [
  ['con nueve dígitos', 'E31000000012'],
  ['con once dígitos', 'E3100000001234'],
  ['con letras al final', 'E310000000123X'],
  ['sin la E', '310000000123'],
] as const) {
  const r = aplicarLectura(E41, con((x) => { x.campos.ncf = campo(ncf) }))
  chk(`un NCF «válido» ${desc} no cambia el tipo`, r.cambioTipo === false && !tiene(r.cambios, 'tipo'))
  const enE31 = aplicarLectura(E31, con((x) => { x.campos.ncf = campo(ncf) }))
  chk(`...y tampoco se rellena en un E31 (queda «sin seguridad»)`, !tiene(enE31.cambios, 'ncf') && enE31.sinSeguridad.some((s) => s.campo === 'e-NCF'))
}
chk('un NCF E32 «válido» en un formulario E31 tampoco se rellena', (() => {
  const r = aplicarLectura(E31, con((x) => { x.campos.ncf = campo('E320000000123') }))
  return !tiene(r.cambios, 'ncf') && !r.cambioTipo && r.sinSeguridad.some((s) => s.campo === 'e-NCF')
})())
chk('el e-NCF se rellena en mayúsculas y sin espacios', aplicarLectura(E31, con((x) => { x.campos.ncf = campo(' e310000000123 ') })).cambios.ncf === 'E310000000123')

console.log('la confianza decide qué se rellena')
const media = aplicarLectura(E31, con((x) => { x.campos.itbis = campo(180, 'media'); x.campos.fecha = campo('2026-12-10', 'media') }))
chk('un campo con confianza media se rellena', media.cambios.itbisTxt === '180.00' && media.cambios.fecha === '2026-12-10')
chk('...y entra a «Revísalo», en el orden del formulario', igual(media.revisar, ['fecha', 'ITBIS']))
chk('...los de confianza alta no', !media.revisar.includes('total') && !media.revisar.includes('e-NCF'))
chk('«revisar» siempre es un subconjunto de «rellenados»', media.revisar.every((e) => media.rellenados.includes(e)))
const bajaFecha = aplicarLectura(E31, con((x) => { x.campos.fecha = baja('2026-12-10') }))
chk('un campo legible pero de confianza baja NO se rellena', !tiene(bajaFecha.cambios, 'fecha') && !bajaFecha.rellenados.includes('fecha'))
chk('...sale en «sin seguridad» con su «posible»', igual(bajaFecha.sinSeguridad, [{ campo: 'fecha', posible: '2026-12-10' }]))
const invalidaItbis = aplicarLectura(E31, con((x) => { x.campos.itbis = invalido<number>() }))
chk('un campo inválido NO se rellena y sale sin «posible»', !tiene(invalidaItbis.cambios, 'itbisTxt') && igual(invalidaItbis.sinSeguridad, [{ campo: 'ITBIS', posible: null }]))
chk('un valor con confianza desconocida (ni alta ni media) no se rellena',
  !tiene(aplicarLectura(E31, con((x) => { x.campos.fecha = { valor: '2026-12-10', confianza: 'segura' as never, valido: true } })).cambios, 'fecha'))
chk('un valor válido sin el campo de confianza no se rellena',
  !tiene(aplicarLectura(E31, con((x) => { x.campos.ncf = { valor: 'E310000000123', valido: true } as never })).cambios, 'ncf'))
chk('una confianza alta con valido=false no se rellena (manda la validez)',
  !tiene(aplicarLectura(E31, con((x) => { x.campos.fecha = { valor: '2026-12-10', confianza: 'alta', valido: false } })).cambios, 'fecha'))
chk('un valor con confianza baja que el servidor mandó en `valor` se muestra como posible, no se rellena', (() => {
  const r = aplicarLectura(E31, con((x) => { x.campos.fecha = { valor: '2026-12-10', confianza: 'baja', valido: true } }))
  return !tiene(r.cambios, 'fecha') && igual(r.sinSeguridad, [{ campo: 'fecha', posible: '2026-12-10' }])
})())
chk('un campo inválido no muestra «posible» aunque el servidor lo mande', igual(
  aplicarLectura(E31, con((x) => { x.campos.fecha = { valor: null, posible: '2026-12-10', confianza: 'baja', valido: false } })).sinSeguridad,
  [{ campo: 'fecha', posible: null }]))
chk('una fecha que no es AAAA-MM-DD no se rellena', !tiene(aplicarLectura(E31, con((x) => { x.campos.fecha = campo('10/12/2026') })).cambios, 'fecha'))
chk('el motivo del servidor se conserva en «sin seguridad»',
  igual(aplicarLectura(E31, con((x) => { x.campos.fecha = invalido<string>('La fecha es futura.') })).sinSeguridad, [{ campo: 'fecha', posible: null, motivo: 'La fecha es futura.' }]))
chk('un motivo vacío o que no es texto no se conserva',
  igual(aplicarLectura(E31, con((x) => { x.campos.fecha = { ...invalido<string>(), motivo: '   ' } })).sinSeguridad, [{ campo: 'fecha', posible: null }])
  && igual(aplicarLectura(E31, con((x) => { x.campos.fecha = { ...invalido<string>(), motivo: 42 as never } })).sinSeguridad, [{ campo: 'fecha', posible: null }]))

console.log('los montos: solo si cuadran y sin otros cargos')
const conPropina = (estado: 'cuadra' | 'no_cuadra' | 'sin_subtotal' = 'cuadra') => con((x) => {
  x.campos.total = campo(1280)
  x.cuadre = { estado, subtotal: estado === 'sin_subtotal' ? null : 1000, otros_cargos: 100, diferencia: estado === 'sin_subtotal' ? null : 0 }
})
for (const estado of ['cuadra', 'no_cuadra', 'sin_subtotal'] as const) {
  const r = aplicarLectura(E31, conPropina(estado))
  chk(`con propina u otros cargos (${estado}): no se rellena ni el total ni el ITBIS`,
    r.montos === 'otros-cargos' && !tiene(r.cambios, 'totalTxt') && !tiene(r.cambios, 'itbisTxt'))
}
const propina = aplicarLectura(E31, conPropina())
chk('con otros cargos lo demás sí se rellena (e-NCF, fecha, servicio o bien)', igual(propina.rellenados, ['e-NCF', 'fecha', 'servicio o bien']))
chk('...y total e ITBIS no se reportan como «sin seguridad»: los explica el texto de los montos', igual(propina.sinSeguridad, []))
const noCuadra = aplicarLectura(E31, con((x) => { x.cuadre = { estado: 'no_cuadra', subtotal: 1000, otros_cargos: 0, diferencia: 5 } }))
chk('con montos que no cuadran no se rellena ninguno de los dos', noCuadra.montos === 'no-cuadran' && !tiene(noCuadra.cambios, 'totalTxt') && !tiene(noCuadra.cambios, 'itbisTxt'))
chk('...pero e-NCF, fecha y servicio o bien sí', igual(noCuadra.rellenados, ['e-NCF', 'fecha', 'servicio o bien']))
const sinSub = aplicarLectura(E31, con((x) => { x.cuadre = { estado: 'sin_subtotal', subtotal: null, otros_cargos: 0, diferencia: null } }))
chk('sin subtotal impreso se rellenan los usables', sinSub.montos === 'rellenados' && sinSub.cambios.totalTxt === '1180.00' && sinSub.cambios.itbisTxt === '180.00')
chk('...y TODOS los montos rellenados entran a «Revísalo» aunque tengan confianza alta', igual(sinSub.revisar, ['total', 'ITBIS']))
// El servidor distingue una cifra que se LEYÓ y no puede ser (`cifra_invalida`: un ITBIS mayor que el posible, un total en cero)
// de lo que simplemente no se leyó (`sin_subtotal`). Con la primera no se rellena ninguno de los dos montos: un ITBIS en blanco
// vale 0 en el 606 y una cifra imposible deja en duda a la otra. Con la segunda se rellena lo usable, siempre con «Revísalo».
const MOTIVO_ITBIS_ALTO = 'El ITBIS es demasiado alto para ese total (máximo 18/118 del total).'
const itbisImposible = (x: LecturaFacturaData) => {
  x.campos.itbis = invalido<number>(MOTIVO_ITBIS_ALTO)
  x.cuadre = { estado: 'cifra_invalida', subtotal: 1000, otros_cargos: 0, diferencia: null }
}
const cifraMala = aplicarLectura(E31, con(itbisImposible))
chk('ITBIS imposible (cifra_invalida): no se rellena ni el total ni el ITBIS',
  cifraMala.montos === 'cifra-invalida' && !tiene(cifraMala.cambios, 'totalTxt') && !tiene(cifraMala.cambios, 'itbisTxt'))
chk('...y el ITBIS sale en «sin seguridad» con el motivo del servidor', igual(cifraMala.sinSeguridad, [{ campo: 'ITBIS', posible: null, motivo: MOTIVO_ITBIS_ALTO }]))
chk('...pero e-NCF, fecha y servicio o bien sí se rellenan', igual(cifraMala.rellenados, ['e-NCF', 'fecha', 'servicio o bien']))
const totalMalo = aplicarLectura(E31, con((x) => {
  x.campos.total = invalido<number>('El total debe ser mayor que cero.')
  x.cuadre = { estado: 'cifra_invalida', subtotal: 1000, otros_cargos: 0, diferencia: null }
}))
chk('total imposible e ITBIS usable (cifra_invalida): el ITBIS tampoco se rellena solo',
  totalMalo.montos === 'cifra-invalida' && !tiene(totalMalo.cambios, 'totalTxt') && !tiene(totalMalo.cambios, 'itbisTxt')
  && igual(totalMalo.sinSeguridad, [{ campo: 'total', posible: null, motivo: 'El total debe ser mayor que cero.' }]))
const contradice = aplicarLectura(E31, con((x) => { x.campos.itbis = invalido<number>(MOTIVO_ITBIS_ALTO) }))
chk('un servidor que dice «cuadra» y manda un ITBIS inválido se contradice: ante la duda no se rellena ninguno',
  contradice.montos === 'cifra-invalida' && !tiene(contradice.cambios, 'totalTxt') && !tiene(contradice.cambios, 'itbisTxt'))
const contradiceTotal = aplicarLectura(E31, con((x) => { x.campos.total = invalido<number>('El total debe ser mayor que cero.') }))
chk('lo mismo si la inválida es el total: no se rellena ninguno y se dice por qué',
  contradiceTotal.montos === 'cifra-invalida' && !tiene(contradiceTotal.cambios, 'totalTxt') && !tiene(contradiceTotal.cambios, 'itbisTxt')
  && igual(contradiceTotal.sinSeguridad, [{ campo: 'total', posible: null, motivo: 'El total debe ser mayor que cero.' }]))
const detallandoMala = aplicarLectura({ tipo: 'E31', detallar: true }, con(itbisImposible))
chk('con «Detallar líneas» una cifra imposible no cambia nada: los montos son de referencia y no hay campos de total ni ITBIS que pedir',
  detallandoMala.montos === 'referencia' && igual(detallandoMala.paraEscribir, [])
  && !detallandoMala.sinSeguridad.some((s) => s.campo === 'ITBIS' || s.campo === 'total'))
const propinaYMala = aplicarLectura(E31, con((x) => {
  x.campos.total = campo(1280)
  x.campos.itbis = invalido<number>(MOTIVO_ITBIS_ALTO)
  x.cuadre = { estado: 'cifra_invalida', subtotal: 1000, otros_cargos: 100, diferencia: null }
}))
chk('con propina Y una cifra imposible se explica la cifra imposible (con su motivo), no solo la propina',
  propinaYMala.montos === 'cifra-invalida' && igual(propinaYMala.sinSeguridad, [{ campo: 'ITBIS', posible: null, motivo: MOTIVO_ITBIS_ALTO }])
  && !tiene(propinaYMala.cambios, 'totalTxt') && !tiene(propinaYMala.cambios, 'itbisTxt'))
const ningunaCifra = aplicarLectura(E31, con((x) => {
  x.campos.total = invalido<number>('El total debe ser mayor que cero.')
  x.campos.itbis = invalido<number>('Sin un total válido no se puede comprobar el ITBIS.')
  x.cuadre = { estado: 'cifra_invalida', subtotal: null, otros_cargos: 0, diferencia: null }
}))
chk('si ninguna de las dos cifras sirve, no se rellena ninguna y cada una dice su motivo',
  ningunaCifra.montos === 'no-leidos' && !tiene(ningunaCifra.cambios, 'totalTxt') && !tiene(ningunaCifra.cambios, 'itbisTxt')
  && igual(ningunaCifra.sinSeguridad.map((s) => s.campo), ['total', 'ITBIS']) && igual(ningunaCifra.paraEscribir, ['total', 'ITBIS']))
const soloTotal = aplicarLectura(E31, con((x) => {
  x.campos.itbis = { valor: null, confianza: 'baja', valido: false, motivo: 'No se pudo leer.' }
  x.cuadre = { estado: 'sin_subtotal', subtotal: 1000, otros_cargos: 0, diferencia: null }
}))
chk('ITBIS que no se leyó (sin_subtotal): se rellena el total, siempre con «Revísalo»',
  soloTotal.montos === 'rellenados' && soloTotal.cambios.totalTxt === '1180.00' && !tiene(soloTotal.cambios, 'itbisTxt') && igual(soloTotal.revisar, ['total']))
chk('...y el ITBIS sale en «sin seguridad» con su motivo', igual(soloTotal.sinSeguridad, [{ campo: 'ITBIS', posible: null, motivo: 'No se pudo leer.' }]))
const soloItbis = aplicarLectura(E31, con((x) => { x.campos.total = baja(1180) }))
chk('total con confianza baja e ITBIS usable: se rellena solo el ITBIS', soloItbis.cambios.itbisTxt === '180.00' && !tiene(soloItbis.cambios, 'totalTxt'))
chk('...y el total sale en «sin seguridad» con su posible con dos decimales', igual(soloItbis.sinSeguridad, [{ campo: 'total', posible: '1180.00' }]))
const detallando = aplicarLectura({ tipo: 'E31', detallar: true }, limpia())
chk('E31 con «Detallar líneas»: montos de referencia, sin total, ITBIS ni servicio o bien',
  detallando.montos === 'referencia' && !tiene(detallando.cambios, 'totalTxt') && !tiene(detallando.cambios, 'itbisTxt') && !tiene(detallando.cambios, 'bienServicio'))
chk('...y e-NCF y fecha sí se rellenan', detallando.cambios.ncf === 'E310000000123' && detallando.cambios.fecha === '2026-12-10')
chk('...y el servicio o bien no se pide ni se reporta (el detalle lo trae por línea)', !detallando.sinSeguridad.some((s) => s.campo === 'servicio o bien'))
const usd = aplicarLectura(E31, con((x) => {
  x.moneda = 'USD'
  x.campos.total = invalido<number>('La factura no está en pesos dominicanos.')
  x.campos.itbis = invalido<number>('La factura no está en pesos dominicanos.')
  x.avisos = ['La factura está en USD, no en pesos dominicanos: no se toman el total ni el ITBIS.']
}))
chk('en otra moneda (montos inválidos): «no-leidos» y nada de montos', usd.montos === 'no-leidos' && !tiene(usd.cambios, 'totalTxt') && !tiene(usd.cambios, 'itbisTxt'))
chk('...total e ITBIS salen en «sin seguridad» con el motivo', usd.sinSeguridad.filter((s) => s.campo === 'total' || s.campo === 'ITBIS').length === 2
  && usd.sinSeguridad.every((s) => s.motivo === 'La factura no está en pesos dominicanos.'))
chk('...y el aviso del servidor llega tal cual', igual(usd.avisos, ['La factura está en USD, no en pesos dominicanos: no se toman el total ni el ITBIS.']))
chk('un total que no se leyó ni siquiera como posible: «no-leidos»', aplicarLectura(E31, con((x) => { x.campos.total = campo<number>(null); x.campos.itbis = campo<number>(null) })).montos === 'no-leidos')
chk('un total en cero que el servidor dejó pasar no se rellena', !tiene(aplicarLectura(E31, con((x) => { x.campos.total = campo(0) })).cambios, 'totalTxt'))
chk('un ITBIS negativo que el servidor dejó pasar no se rellena', !tiene(aplicarLectura(E31, con((x) => { x.campos.itbis = campo(-1) })).cambios, 'itbisTxt'))
chk('un total que no es un número finito no se rellena', !tiene(aplicarLectura(E31, con((x) => { x.campos.total = campo(Infinity) })).cambios, 'totalTxt')
  && !tiene(aplicarLectura(E31, con((x) => { x.campos.total = { valor: '1180' as never, confianza: 'alta', valido: true } })).cambios, 'totalTxt'))
chk('el total y el ITBIS se escriben siempre con dos decimales', (() => {
  const r = aplicarLectura(E31, con((x) => { x.campos.total = campo(1180.5); x.campos.itbis = campo(180.1) }))
  return r.cambios.totalTxt === '1180.50' && r.cambios.itbisTxt === '180.10'
})())
chk('si falta el cuadre o trae un estado raro no se rellenan los montos (ante la duda, no)', (() => {
  const sin = aplicarLectura(E31, con((x) => { (x as { cuadre?: unknown }).cuadre = undefined }))
  const raro = aplicarLectura(E31, con((x) => { x.cuadre = { estado: 'tal vez' as never, subtotal: 1000, otros_cargos: 0, diferencia: 0 } }))
  return sin.montos === 'no-cuadran' && raro.montos === 'no-cuadran' && !tiene(sin.cambios, 'totalTxt') && !tiene(raro.cambios, 'totalTxt')
})())
chk('un «otros cargos» que no es un número cuenta como 0 (no se leyó)', aplicarLectura(E31, con((x) => { x.cuadre = { estado: 'cuadra', subtotal: 1000, otros_cargos: undefined as never, diferencia: 0 } })).montos === 'rellenados')

console.log('servicio o bien')
const bien = aplicarLectura(E31, con((x) => { x.campos.bien_servicio = campo<1 | 2>(1) }))
chk('Bien (1) se rellena en el modo «solo el total»', bien.cambios.bienServicio === 1 && bien.rellenados.includes('servicio o bien'))
chk('con confianza media se rellena y entra a «Revísalo»', (() => {
  const r = aplicarLectura(E31, con((x) => { x.campos.bien_servicio = campo<1 | 2>(2, 'media') }))
  return r.cambios.bienServicio === 2 && r.revisar.includes('servicio o bien')
})())
chk('con confianza baja no se rellena y sale con su posible en palabras', (() => {
  const r = aplicarLectura(E31, con((x) => { x.campos.bien_servicio = baja<1 | 2>(1) }))
  return !tiene(r.cambios, 'bienServicio') && igual(r.sinSeguridad, [{ campo: 'servicio o bien', posible: 'bien' }])
})())
chk('inválido: sin posible', igual(aplicarLectura(E31, con((x) => { x.campos.bien_servicio = invalido<1 | 2>() })).sinSeguridad, [{ campo: 'servicio o bien', posible: null }]))
chk('un valor que no es 1 ni 2 no se rellena', !tiene(aplicarLectura(E31, con((x) => { x.campos.bien_servicio = { valor: 3 as never, confianza: 'alta', valido: true } })).cambios, 'bienServicio'))
chk('en E33 no se rellena ni se reporta', (() => {
  const r = aplicarLectura({ tipo: 'E33', detallar: false }, con((x) => { x.campos.ncf = campo('E330000000123') }))
  return !tiene(r.cambios, 'bienServicio') && !r.sinSeguridad.some((s) => s.campo === 'servicio o bien')
})())
chk('rellena aunque los montos queden sin rellenar por una propina', tiene(propina.cambios, 'bienServicio'))
chk('NUNCA se toca «Tipo de Costos y Gastos»: ninguna clave fuera de las seis permitidas, en ningún escenario', [
  limpiaR, aE31, media, bajaFecha, propina, noCuadra, sinSub, soloTotal, cifraMala, totalMalo, detallando, usd, bien,
].every((r) => sinClavesExtra(r.cambios)))

console.log('lo que la lectura deja para la persona (la marca «Escríbelo tú» de cada campo)')
chk('una lectura limpia no deja nada', igual(limpiaR.paraEscribir, []))
chk('un campo con confianza baja se escribe a mano', igual(bajaFecha.paraEscribir, ['fecha']))
chk('un ITBIS que no se leyó (con el total rellenado)', igual(soloTotal.paraEscribir, ['ITBIS']))
chk('una cifra imposible: ni el total ni el ITBIS se rellenan, así que los dos', igual(cifraMala.paraEscribir, ['total', 'ITBIS']))
chk('propina u otros cargos: el total y el ITBIS', igual(propina.paraEscribir, ['total', 'ITBIS']))
chk('montos que no cuadran: el total y el ITBIS', igual(noCuadra.paraEscribir, ['total', 'ITBIS']))
chk('otra moneda: el total y el ITBIS (e-NCF, fecha y servicio o bien sí se rellenaron)', igual(usd.paraEscribir, ['total', 'ITBIS']))
chk('el orden es el del formulario', igual(aplicarLectura(E31, con((x) => {
  x.campos.ncf = invalido<string>(); x.campos.fecha = baja('2026-12-10'); x.campos.bien_servicio = campo<1 | 2>(null); x.campos.itbis = baja(180)
})).paraEscribir, ['e-NCF', 'fecha', 'ITBIS', 'servicio o bien']))
const aE31FechaBaja = aplicarLectura(E41, con((x) => { x.campos.fecha = baja('2026-12-10') }))
chk('si la lectura cambia el comprobante a E31, la fecha ya es un campo del formulario: se pide', aE31FechaBaja.cambioTipo && igual(aE31FechaBaja.paraEscribir, ['fecha']))
chk('con «Detallar líneas» el formulario no tiene total, ITBIS ni servicio o bien: no se piden', igual(detallando.paraEscribir, []))
chk('en un E41 (comprobante propio) la lectura no maneja e-NCF ni fecha: no se piden',
  igual(aplicarLectura(E41, con((x) => { x.campos.ncf = baja('E310000000123') })).paraEscribir, []))
chk('lo rellenado nunca está en la lista', [limpiaR, aE31, media, bajaFecha, propina, noCuadra, sinSub, soloTotal, cifraMala, totalMalo, detallando, usd, bien]
  .every((r) => r.paraEscribir.every((e) => !r.rellenados.includes(e))))

console.log('el RNC del proveedor')
for (const [desc, valor, esperado] of [
  ['un RNC de 9 dígitos', '131234567', '131234567'],
  ['una cédula de 11 dígitos', '00112345678', '00112345678'],
  ['con guiones y espacios (solo dígitos)', '131-23456-7 ', '131234567'],
] as const) {
  chk(`${desc}: sale solo con dígitos`, aplicarLectura(E31, con((x) => { x.campos.rnc_proveedor = campo(valor) })).rncProveedor === esperado)
}
chk('confianza media: es usable', aplicarLectura(E31, con((x) => { x.campos.rnc_proveedor = campo('131234567', 'media') })).rncProveedor === '131234567')
const rncBaja = aplicarLectura(E31, con((x) => { x.campos.rnc_proveedor = baja('131234567') }))
chk('confianza baja: no se usa, y sale en «sin seguridad» con su posible', rncBaja.rncProveedor === null
  && igual(rncBaja.sinSeguridad, [{ campo: 'RNC del proveedor', posible: '131234567' }]))
const rncPropio = aplicarLectura(E31, con((x) => { x.campos.rnc_proveedor = invalido<string>('Es el RNC de tu empresa: parece que se leyó el del comprador.') }))
chk('inválido (p. ej. el RNC de la propia empresa): no se usa y se explica el motivo', rncPropio.rncProveedor === null
  && igual(rncPropio.sinSeguridad, [{ campo: 'RNC del proveedor', posible: null, motivo: 'Es el RNC de tu empresa: parece que se leyó el del comprador.' }]))
chk('un «válido» con un largo que no es de RNC ni de cédula no se usa', aplicarLectura(E31, con((x) => { x.campos.rnc_proveedor = campo('12345') })).rncProveedor === null)
chk('sin RNC en la lectura: null', aplicarLectura(E31, con((x) => { x.campos.rnc_proveedor = campo<string>(null) })).rncProveedor === null)
chk('el RNC sin seguridad va primero en «sin seguridad» (orden del formulario)', (() => {
  const r = aplicarLectura(E31, con((x) => { x.campos.rnc_proveedor = baja('131234567'); x.campos.fecha = baja('2026-12-10') }))
  return igual(r.sinSeguridad.map((s) => s.campo), ['RNC del proveedor', 'fecha'])
})())

console.log('un formulario de comprobante propio (E41, E47): sin e-NCF ni fecha')
for (const t of ['E41', 'E47', 'E43'] as const) {
  const r = aplicarLectura({ tipo: t, detallar: false }, con((x) => { x.campos.ncf = baja('E310000000123') }))
  chk(`${t}: cambios sin ncf ni fecha`, !tiene(r.cambios, 'ncf') && !tiene(r.cambios, 'fecha') && !tiene(r.cambios, 'tipo'))
  chk(`${t}: «sin seguridad» sin e-NCF ni fecha`, !r.sinSeguridad.some((s) => s.campo === 'e-NCF' || s.campo === 'fecha'))
  chk(`${t}: los montos se muestran de referencia (el detalle va por líneas)`, r.montos === 'referencia' && !tiene(r.cambios, 'totalTxt'))
}
chk('E41 y un NCF dudoso: se avisa por qué no cambió el tipo, con el posible', igual(
  aplicarLectura(E41, con((x) => { x.campos.ncf = baja('E310000000123') })).avisos,
  ['No usé el e-NCF de la foto: lo leí con poca seguridad (E310000000123).']))
chk('E41 y un NCF de papel: se avisa con la razón del servidor', igual(
  aplicarLectura(E41, con((x) => { x.campos.ncf = invalido<string>('Es un NCF de papel; aquí se registran comprobantes electrónicos E31, E33 y E34.') })).avisos,
  ['No usé el e-NCF de la foto. Es un NCF de papel; aquí se registran comprobantes electrónicos E31, E33 y E34.']))
chk('E41 y un NCF que no se leyó: se avisa sin inventar una razón', igual(
  aplicarLectura(E41, con((x) => { x.campos.ncf = campo<string>(null) })).avisos, ['No usé el e-NCF de la foto.']))
chk('si el e-NCF sirvió no hay aviso propio', igual(aplicarLectura(E41, limpia()).avisos, []))
chk('en un formulario que sí tiene e-NCF la razón va en «sin seguridad», no en los avisos', (() => {
  const r = aplicarLectura(E31, con((x) => { x.campos.ncf = invalido<string>('Es un E32; aquí se registran E31, E33 y E34.') }))
  return igual(r.avisos, []) && igual(r.sinSeguridad, [{ campo: 'e-NCF', posible: null, motivo: 'Es un E32; aquí se registran E31, E33 y E34.' }])
})())

console.log('los avisos del servidor')
chk('llegan tal cual y en una copia (no el mismo arreglo)', (() => {
  const l = con((x) => { x.avisos = ['uno', 'dos'] })
  const r = aplicarLectura(E31, l)
  r.avisos.push('tres')
  return igual(l.avisos, ['uno', 'dos']) && igual(aplicarLectura(E31, l).avisos, ['uno', 'dos'])
})())
chk('lo que no es texto o está vacío se descarta', igual(
  aplicarLectura(E31, con((x) => { x.avisos = ['uno', '', '   ', 7 as never, null as never, 'dos'] })).avisos, ['uno', 'dos']))
chk('sin avisos o con algo que no es un arreglo: vacío', igual(aplicarLectura(E31, con((x) => { (x as { avisos?: unknown }).avisos = undefined })).avisos, [])
  && igual(aplicarLectura(E31, con((x) => { (x as { avisos?: unknown }).avisos = 'hola' })).avisos, []))

console.log('una lectura incompleta no rompe el formulario')
chk('sin `campos`: no lanza y no rellena nada', (() => {
  const r = aplicarLectura(E31, { ...limpia(), campos: undefined as never })
  return igual(r.cambios, {}) && r.rncProveedor === null && r.montos === 'no-leidos'
})())
chk('con `campos` vacío: no lanza y no rellena nada', (() => {
  const r = aplicarLectura(E31, { ...limpia(), campos: {} as never })
  return igual(r.cambios, {}) && r.rellenados.length === 0
})())

console.log('instantaneaDe: lo que devuelve «Deshacer lectura»')
const actual: CamposLectura = { tipo: 'E41', ncf: 'E310000000001', fecha: '2026-12-01', totalTxt: '10', itbisTxt: '1', bienServicio: 1 }
chk('solo las claves que la lectura tocó, con los valores de hoy', igual(instantaneaDe(actual, { ncf: 'X', totalTxt: '5' }), { ncf: 'E310000000001', totalTxt: '10' }))
chk('sin cambios: vacío', igual(instantaneaDe(actual, {}), {}))
chk('una clave con undefined no cuenta como tocada', igual(instantaneaDe(actual, { ncf: undefined, fecha: '2026-12-10' }), { fecha: '2026-12-01' }))
chk('con todos los cambios devuelve todos los campos de hoy', igual(
  instantaneaDe(actual, { tipo: 'E31', ncf: 'a', fecha: 'b', totalTxt: 'c', itbisTxt: 'd', bienServicio: 2 }), actual))
chk('mismas claves que los cambios de una lectura real', igual(Object.keys(instantaneaDe(actual, limpiaR.cambios)).sort(), Object.keys(limpiaR.cambios).sort()))
chk('con el cambio de tipo incluido, devuelve el tipo de antes', instantaneaDe(actual, aE31.cambios).tipo === 'E41')

console.log('crearGuardaLecturas: un resultado viejo no pisa a uno nuevo')
const guarda = crearGuardaLecturas()
const g1 = guarda.iniciar()
chk('la primera lectura es vigente', guarda.vigente(g1))
const g2 = guarda.iniciar()
chk('cada iniciar() da un número distinto', g1 !== g2)
chk('tras dos iniciar(): la primera ya no es vigente y la segunda sí', guarda.vigente(g1) === false && guarda.vigente(g2) === true)
guarda.cancelar()
chk('cancelar() deja sin vigente a la actual', guarda.vigente(g2) === false)
chk('...y el 0 de «ninguna» tampoco es vigente', guarda.vigente(0) === false)
const g3 = guarda.iniciar()
chk('después de cancelar, una lectura nueva vuelve a ser vigente y las viejas no', guarda.vigente(g3) && !guarda.vigente(g2) && !guarda.vigente(g1))
chk('un número que nunca se emitió no es vigente (ni 0, ni uno futuro, ni NaN)', !guarda.vigente(0) && !guarda.vigente(g3 + 1) && !guarda.vigente(Number.NaN) && !guarda.vigente(-1))
chk('cancelar() sin lectura en curso no rompe nada', (() => { const g = crearGuardaLecturas(); g.cancelar(); return g.vigente(1) === false && g.vigente(g.iniciar()) })())
chk('dos guardas no se pisan entre sí', (() => { const a = crearGuardaLecturas(); const b = crearGuardaLecturas(); const na = a.iniciar(); b.iniciar(); b.iniciar(); return a.vigente(na) })())

console.log('los textos de la pantalla')
const parcial = aplicarLectura(E31, con((x) => { x.campos.fecha = baja('2026-12-10'); x.campos.bien_servicio = campo<1 | 2>(null) }))
chk('rellenados con proveedor: «Rellené: proveedor, e-NCF, total, ITBIS.»', resumenRellenado(parcial, true) === 'Rellené: proveedor, e-NCF, total, ITBIS.')
chk('sin proveedor: «Rellené: e-NCF, total, ITBIS.»', resumenRellenado(parcial, false) === 'Rellené: e-NCF, total, ITBIS.')
chk('lo rellenado completo, en el orden del formulario', resumenRellenado(limpiaR, true) === 'Rellené: proveedor, e-NCF, fecha, total, ITBIS, servicio o bien.')
const nada = aplicarLectura(E41, con((x) => { x.campos.ncf = campo<string>(null) }))
chk('solo el proveedor: «Rellené: proveedor.»', resumenRellenado({ ...nada, rellenados: [] }, true) === 'Rellené: proveedor.')
chk('sin nada rellenado ni proveedor: null (no se muestra la línea)', resumenRellenado({ ...nada, rellenados: [] }, false) === null)
const sinSeg = aplicarLectura(E31, con((x) => { x.campos.fecha = baja('2026-12-10'); x.campos.itbis = invalido<number>() }))
chk('lineas sin seguridad: «fecha. Posible: 2026-12-10» y «ITBIS»', igual(lineasSinSeguridad(sinSeg), ['fecha. Posible: 2026-12-10', 'ITBIS']))
chk('con el motivo del servidor: «campo. motivo»', igual(lineasSinSeguridad(rncPropio),
  ['RNC del proveedor. Es el RNC de tu empresa: parece que se leyó el del comprador.']))
chk('sin nada dudoso: lista vacía', igual(lineasSinSeguridad(limpiaR), []))
chk('el motivo se pone siempre a continuación del campo', lineasSinSeguridad(aplicarLectura(E31, usd_motivo())).every((l) => l.includes('. ')))
function usd_motivo(): LecturaFacturaData { return con((x) => { x.campos.total = invalido<number>('La factura no está en pesos dominicanos.') }) }

const textoPropina = textoMontos(propina, conPropina())
chk('con propina: dice que incluye otros cargos de RD$ 100.00 y que no se rellenó', !!textoPropina
  && textoPropina.includes('incluye otros cargos de RD$ 100.00') && textoPropina.includes('no rellené el total ni el ITBIS'))
chk('...y muestra lo leído para que la persona lo compare («Total leído: RD$ 1,280.00»)', !!textoPropina && textoPropina.includes('Total leído: RD$ 1,280.00') && textoPropina.includes('ITBIS leído: RD$ 180.00'))
const e33 = aplicarLectura({ tipo: 'E33', detallar: false }, con((x) => { x.campos.ncf = campo('E330000000123') }))
const textoRef = textoMontos(e33, con((x) => { x.campos.ncf = campo('E330000000123') }))
chk('de referencia: «Total leído: RD$ 1,180.00» y el ITBIS', !!textoRef && textoRef.includes('Total leído: RD$ 1,180.00') && textoRef.includes('ITBIS leído: RD$ 180.00') && textoRef.includes('referencia'))
chk('de referencia con solo el total usable: no inventa el ITBIS', (() => {
  const l = con((x) => { x.campos.ncf = campo('E330000000123'); x.campos.itbis = invalido<number>() })
  const t = textoMontos(aplicarLectura(E31, l), l)
  return !!t && t.includes('Total leído: RD$ 1,180.00') && !t.includes('ITBIS leído')
})())
const textoNoCuadra = textoMontos(noCuadra, con((x) => { x.cuadre = { estado: 'no_cuadra', subtotal: 1000, otros_cargos: 0, diferencia: 5 } }))
chk('que no cuadran: lo dice, dice que no se rellenó y muestra lo leído', !!textoNoCuadra && textoNoCuadra.includes('no cuadran') && textoNoCuadra.includes('no rellené el total ni el ITBIS')
  && textoNoCuadra.includes('Total leído: RD$ 1,180.00'))
const textoCifra = textoMontos(cifraMala, con(itbisImposible))
chk('con una cifra imposible: lo dice, dice que no se rellenó y muestra lo leído (sin inventar el ITBIS)', !!textoCifra
  && textoCifra.includes('no puede ser correcta') && textoCifra.includes('no rellené el total ni el ITBIS')
  && textoCifra.includes('Total leído: RD$ 1,180.00') && !textoCifra.includes('ITBIS leído'), textoCifra)
chk('los miles se separan con coma y siempre hay dos decimales', (() => {
  const l = con((x) => { x.campos.ncf = campo('E330000000123'); x.campos.total = campo(1234567.5); x.campos.itbis = campo(100) })
  const t = textoMontos(aplicarLectura(E31, l), l)
  return !!t && t.includes('Total leído: RD$ 1,234,567.50') && t.includes('ITBIS leído: RD$ 100.00')
})())
chk('rellenados y no-leidos: sin texto (lo dicen «Rellené» y «sin seguridad»)', textoMontos(limpiaR, limpia()) === null && textoMontos(usd, limpia()) === null)

console.log('decidirArchivo: qué se hace con lo que la persona elige')
const MB = 1024 * 1024
for (const tipo of ['image/jpeg', 'image/png', 'image/webp']) {
  chk(`${tipo}: se reduce antes de enviar`, igual(decidirArchivo(tipo, 4 * MB), { accion: 'reducir' }))
}
chk('un PDF de 1 MB se envía tal cual', igual(decidirArchivo('application/pdf', MB), { accion: 'enviar' }))
chk('un PDF de exactamente 1 572 864 bytes se envía', igual(decidirArchivo('application/pdf', 1_572_864), { accion: 'enviar' }))
const pdfGrande = decidirArchivo('application/pdf', 1_572_865)
chk('un PDF de 1 572 865 bytes se rechaza y se sugiere una foto', pdfGrande.accion === 'rechazar' && /foto/i.test(pdfGrande.mensaje) && /1\.5 MB/.test(pdfGrande.mensaje))
for (const tipo of ['image/gif', 'image/heic', '', 'application/zip', 'text/plain', 'image/svg+xml', 'IMAGE/JPEG ']) {
  const d = decidirArchivo(tipo, 1000)
  chk(`${tipo === '' ? '(sin tipo)' : tipo}: se rechaza con el texto de los tipos que se leen`,
    d.accion === 'rechazar' && d.mensaje === 'Elige una foto (JPG, PNG o WebP) o un PDF.')
}
chk('una imagen de exactamente 30 MB aún se reduce', igual(decidirArchivo('image/jpeg', 30 * MB), { accion: 'reducir' }))
const enorme = decidirArchivo('image/jpeg', 30 * MB + 1)
chk('una imagen de más de 30 MB se rechaza', enorme.accion === 'rechazar' && /30 MB/.test(enorme.mensaje))
chk('un PDF enorme se rechaza (no se reduce)', decidirArchivo('application/pdf', 40 * MB).accion === 'rechazar')
chk('un archivo vacío se rechaza', decidirArchivo('image/png', 0).accion === 'rechazar' && decidirArchivo('application/pdf', 0).accion === 'rechazar')
{
  const vacio = decidirArchivo('image/png', 0)
  chk('un tamaño ilegible (NaN, infinito o negativo) se rechaza con el mismo texto que un archivo vacío, no con el de los 30 MB',
    vacio.accion === 'rechazar' && /vacío/.test(vacio.mensaje)
    && [Number.NaN, Number.POSITIVE_INFINITY, -5].every((b) => igual(decidirArchivo('image/png', b), vacio) && igual(decidirArchivo('application/pdf', b), vacio)))
}
chk('los tipos de la lista son los que se aceptan', igual(TIPOS_FACTURA, ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']))
chk('el tope del envío es de 1.5 MB y la imagen se reduce a 2000 px', PESO_MAX_ENVIO === 1_572_864 && LADO_MAX_FACTURA === 2000)
chk('las calidades JPEG bajan de 0.85 a 0.5', CALIDADES_JPEG[0] === 0.85 && CALIDADES_JPEG[CALIDADES_JPEG.length - 1] === 0.5)
chk('...y cada una es menor que la anterior', CALIDADES_JPEG.every((c, i) => i === 0 || c < CALIDADES_JPEG[i - 1]))

console.log('prepararFactura: el ciclo de calidades y de tamaño (con un reductor falso)')
const archivo = (tipo: string, bytes: number) => new File([new Uint8Array(bytes)], 'factura', { type: tipo })
const blobDe = (bytes: number) => new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' })
{
  const llamadas: Array<[number, number]> = []
  const r = await prepararFactura(archivo('image/jpeg', 5 * MB), async (_a, lado, calidad) => { llamadas.push([lado, calidad]); return blobDe(1000) })
  chk('si a la primera pesa poco, se queda con esa (2000 px, calidad 0.85) y no repite', r.size === 1000 && igual(llamadas, [[2000, 0.85]]))
}
{
  const llamadas: Array<[number, number]> = []
  const pesos = [PESO_MAX_ENVIO + 5, PESO_MAX_ENVIO + 1, PESO_MAX_ENVIO, 10]
  const r = await prepararFactura(archivo('image/png', 8 * MB), async (_a, lado, calidad) => {
    llamadas.push([lado, calidad])
    return blobDe(pesos[llamadas.length - 1] ?? 10)
  })
  chk('baja la calidad hasta que pesa ≤ 1.5 MB (justo el tope sirve)', r.size === PESO_MAX_ENVIO && igual(llamadas, [[2000, 0.85], [2000, 0.75], [2000, 0.65]]))
}
{
  const llamadas: Array<[number, number]> = []
  const r = await prepararFactura(archivo('image/webp', 9 * MB), async (_a, lado, calidad) => {
    llamadas.push([lado, calidad])
    return blobDe(lado === 2000 ? PESO_MAX_ENVIO + 1 : 500)
  })
  chk('si con la calidad mínima aún pesa, repite con el lado al 75 %', r.size === 500
    && igual(llamadas.slice(0, 5), CALIDADES_JPEG.map((c) => [2000, c])) && igual(llamadas[5], [1500, 0.85]) && llamadas.length === 6)
}
{
  const llamadas: Array<[number, number]> = []
  let error: unknown = null
  try {
    await prepararFactura(archivo('image/jpeg', 9 * MB), async (_a, lado, calidad) => { llamadas.push([lado, calidad]); return blobDe(PESO_MAX_ENVIO * 3) })
  } catch (e) { error = e }
  chk('si no baja ni al 75 % del 75 %, lanza un Error para la persona', error instanceof Error && /foto|PDF/i.test(error.message))
  chk('...tras probar tres tamaños (2000, 1500 y 1125 px) con todas las calidades', llamadas.length === 3 * CALIDADES_JPEG.length
    && igual([...new Set(llamadas.map(([l]) => l))], [2000, 1500, 1125]))
}
{
  let llamado = false
  const pdf = archivo('application/pdf', MB)
  const r = await prepararFactura(pdf, async () => { llamado = true; return blobDe(1) })
  chk('un PDF se devuelve tal cual, sin reducir', r === pdf && llamado === false)
}
{
  let llamado = false
  const textos: string[] = []
  for (const [tipo, bytes] of [['image/gif', 1000], ['application/pdf', 2 * MB], ['image/jpeg', 31 * MB], ['image/png', 0]] as const) {
    try { await prepararFactura(archivo(tipo, bytes), async () => { llamado = true; return blobDe(1) }) } catch (e) { textos.push(e instanceof Error ? e.message : '') }
  }
  chk('un archivo que no se acepta lanza el texto de la decisión y no llama al reductor', llamado === false && textos.length === 4 && textos.every((x) => x !== ''))
}
{
  let error: unknown = null
  try { await prepararFactura(archivo('image/jpeg', 5 * MB), async () => { throw new Error('No se pudo leer esa imagen. Elige otra foto.') }) } catch (e) { error = e }
  chk('el error del reductor llega tal cual a la persona', error instanceof Error && error.message === 'No se pudo leer esa imagen. Elige otra foto.')
}

console.log('prepararFactura con reducirFoto de verdad (lienzo falso): orden de los parámetros y calidad por defecto')
{
  const g = globalThis as unknown as Record<string, unknown>
  const antes = { mapa: g.createImageBitmap, documento: g.document }
  const lienzos: Array<{ ancho: number; alto: number; tipo: string; calidad: number }> = []
  let pesoSegunCalidad: (calidad: number) => number = () => 1000
  g.createImageBitmap = async () => ({ width: 4000, height: 3000, close() {} })
  g.document = {
    createElement: () => {
      const lienzo = {
        width: 0,
        height: 0,
        getContext: () => ({ fillStyle: '', imageSmoothingQuality: '', fillRect() {}, drawImage() {} }),
        toBlob(resolver: (b: Blob | null) => void, tipo: string, calidad: number) {
          lienzos.push({ ancho: lienzo.width, alto: lienzo.height, tipo, calidad })
          resolver(new Blob([new Uint8Array(pesoSegunCalidad(calidad))], { type: tipo }))
        },
      }
      return lienzo
    },
  }
  try {
    await reducirFoto(archivo('image/jpeg', MB))
    chk('reducirFoto sin calidad sigue igual que siempre: 800 px y JPEG al 0.85 (las fotos de producto no cambian)',
      igual(lienzos, [{ ancho: 800, alto: 600, tipo: 'image/jpeg', calidad: 0.85 }]))
    lienzos.length = 0
    await reducirFoto(archivo('image/jpeg', MB), 1000, 0.5)
    chk('reducirFoto con lado y calidad: usa los dos', igual(lienzos, [{ ancho: 1000, alto: 750, tipo: 'image/jpeg', calidad: 0.5 }]))

    lienzos.length = 0
    pesoSegunCalidad = (calidad) => (calidad > 0.7 ? PESO_MAX_ENVIO + 10 : 1234)
    const blob = await prepararFactura(archivo('image/png', 8 * MB))
    chk('prepararFactura (reductor real): 2000 px y baja la calidad 0.85 → 0.75 → 0.65 hasta que cabe',
      blob.size === 1234 && igual(lienzos.map((l) => [l.ancho, l.alto, l.calidad]), [[2000, 1500, 0.85], [2000, 1500, 0.75], [2000, 1500, 0.65]]))

    lienzos.length = 0
    pesoSegunCalidad = () => PESO_MAX_ENVIO * 2
    let error: unknown = null
    try { await prepararFactura(archivo('image/webp', 8 * MB)) } catch (e) { error = e }
    chk('prepararFactura (reductor real): si nunca cabe, prueba 2000, 1500 y 1125 px con las cinco calidades y lanza',
      error instanceof Error && igual(lienzos.map((l) => l.ancho), [...Array(5).fill(2000), ...Array(5).fill(1500), ...Array(5).fill(1125)])
      && igual(lienzos.map((l) => l.calidad), [...CALIDADES_JPEG, ...CALIDADES_JPEG, ...CALIDADES_JPEG]))
  } finally {
    for (const [nombre, valor] of [['createImageBitmap', antes.mapa], ['document', antes.documento]] as const) {
      if (valor === undefined) delete g[nombre]
      else g[nombre] = valor
    }
  }
  chk('...y el entorno de la prueba queda como estaba (sin lienzo ni createImageBitmap falsos)', typeof g.document === 'undefined' && typeof g.createImageBitmap === 'undefined')
}

console.log('elegirPorRnc: la fila con ese RNC exacto')
{
  const filas: Array<{ id: number; rnc?: string | null }> = [{ id: 1, rnc: '131234568' }, { id: 2, rnc: '1-31-23456-7' }, { id: 3, rnc: null }, { id: 4 }]
  chk('de varias filas elige la del RNC exacto aunque no sea la primera (ignora los guiones de la fila)', elegirPorRnc(filas, '131234567')?.id === 2)
  chk('un RNC con puntuación se compara por dígitos', elegirPorRnc(filas, '131-23456-7')?.id === 2)
  chk('si ninguna coincide: null', elegirPorRnc(filas, '999999999') === null)
  chk('un RNC vacío o sin dígitos no coincide con las filas sin RNC', elegirPorRnc(filas, '') === null && elegirPorRnc(filas, 'abc') === null)
  chk('sin filas: null', elegirPorRnc([], '131234567') === null)
  chk('una cédula de 11 dígitos también', elegirPorRnc([{ rnc: '001-1234567-8' }], '00112345678')?.rnc === '001-1234567-8')
  chk('la comparación es exacta, no por prefijo', elegirPorRnc([{ rnc: '131234567' }], '1312345678') === null && elegirPorRnc([{ rnc: '1312345678' }], '131234567') === null)
}

console.log('resolverProveedor: el proveedor de la lectura')
const proveedorDe = (rnc: string, nombre = 'Acme Comercial'): Proveedor => ({ id: '7', nombre, rnc, contacto: '', tel: '', balance: 0, compras: 0 })
const depsFalsas = (o: Partial<DepsProveedor> = {}) => {
  const llamadas: string[] = []
  const deps: DepsProveedor = {
    buscar: o.buscar ? (r) => { llamadas.push(`buscar ${r}`); return o.buscar!(r) } : async (r) => { llamadas.push(`buscar ${r}`); return null },
    consultar: o.consultar ? (r) => { llamadas.push(`consultar ${r}`); return o.consultar!(r) } : async (r) => { llamadas.push(`consultar ${r}`); return { razon_social: 'ACME SRL' } },
  }
  return { deps, llamadas }
}
const falla = (status?: number) => Object.assign(new Error('boom'), status === undefined ? {} : { status })
{
  const { deps, llamadas } = depsFalsas({ buscar: async (r) => proveedorDe(r) })
  const r = await resolverProveedor('131234567', deps)
  chk('el RNC está entre los propios: «propio», sin consultar a la DGII', r.tipo === 'propio' && r.proveedor.id === '7' && igual(llamadas, ['buscar 131234567']))
}
{
  const { deps, llamadas } = depsFalsas({ buscar: async (r) => proveedorDe(r) })
  const r = await resolverProveedor(' 131-23456-7 ', deps)
  chk('el RNC se normaliza a dígitos antes de buscar', r.tipo === 'propio' && igual(llamadas, ['buscar 131234567']))
}
{
  const { deps, llamadas } = depsFalsas({ consultar: async () => ({ razon_social: '  ACME COMERCIAL SRL  ' }) })
  const r = await resolverProveedor('131234567', deps)
  chk('no está y la DGII lo conoce: «dgii» con la razón social', igual(r, { tipo: 'dgii', rnc: '131234567', razonSocial: 'ACME COMERCIAL SRL' }) && igual(llamadas, ['buscar 131234567', 'consultar 131234567']))
}
const motivos = new Map<string, string>()
for (const [desc, status] of [['404', 404], ['422', 422], ['502', 502], ['503', 503], ['sin respuesta (red)', undefined]] as const) {
  const { deps } = depsFalsas({ consultar: async () => { throw falla(status) } })
  const r = await resolverProveedor('131234567', deps)
  const ok = r.tipo === 'sin-consulta' && r.rnc === '131234567' && r.motivo.length > 10 && /[a-záéíóú]/i.test(r.motivo)
  chk(`la consulta falla (${desc}): «sin-consulta» con un motivo en español`, ok)
  if (r.tipo === 'sin-consulta') motivos.set(desc, r.motivo)
}
chk('...el motivo del 404 dice que no está inscrito y el del 422 que el formato no sirve', /inscrito/i.test(motivos.get('404') ?? '') && /formato|dígitos/i.test(motivos.get('422') ?? ''))
chk('...el de un fallo del servicio o de la red invita a reintentar o a elegir a mano', /ahora|más tarde|a mano/i.test(motivos.get('502') ?? '') && /ahora|más tarde|a mano/i.test(motivos.get('sin respuesta (red)') ?? ''))
chk('...todos los motivos terminan diciendo qué hacer: elegir el proveedor a mano (el aviso los muestra tal cual)', [...motivos.values()].every((m) => /a mano\.$/.test(m)))
chk('...404, 422, fallo del servicio y fallo de red dan cuatro textos distintos, y un 502 y un 503 dan el mismo', new Set([motivos.get('404'), motivos.get('422'), motivos.get('502'), motivos.get('sin respuesta (red)')]).size === 4 && motivos.get('502') === motivos.get('503'))
{
  const { deps } = depsFalsas({ buscar: async () => { throw falla(500) } })
  const r = await resolverProveedor('131234567', deps)
  chk('si buscar entre los propios falla, cae a la consulta y no se rompe', r.tipo === 'dgii' && r.razonSocial === 'ACME SRL')
}
{
  const { deps } = depsFalsas({ buscar: async () => { throw falla(500) }, consultar: async () => { throw falla(502) } })
  const r = await resolverProveedor('131234567', deps)
  chk('si fallan las dos: «sin-consulta», sin lanzar', r.tipo === 'sin-consulta')
}
{
  const { deps } = depsFalsas({ buscar: async () => proveedorDe('999888777') })
  const r = await resolverProveedor('131234567', deps)
  chk('un proveedor propio con OTRO RNC no se acepta (no se elige a quien no es)', r.tipo === 'dgii')
}
{
  const { deps } = depsFalsas({ buscar: async () => proveedorDe('131-234-567') })
  chk('...pero un proveedor propio guardado con guiones sí es el mismo RNC', (await resolverProveedor('131234567', deps)).tipo === 'propio')
}
{
  const { deps } = depsFalsas({ consultar: async () => ({ razon_social: '   ' }) })
  const r = await resolverProveedor('131234567', deps)
  chk('la DGII responde sin razón social: «sin-consulta» y a mano', r.tipo === 'sin-consulta' && /a mano\.$/.test(r.motivo))
}
{
  const { deps } = depsFalsas({ consultar: async () => ({}) as never })
  chk('la DGII responde algo que no es lo esperado: «sin-consulta», sin lanzar', (await resolverProveedor('131234567', deps)).tipo === 'sin-consulta')
}
for (const feo of ['', '123', '1234567890', 'abc', '131 234 56']) {
  const { deps, llamadas } = depsFalsas()
  const r = await resolverProveedor(feo, deps)
  chk(`un RNC de largo inválido («${feo}»): «sin-consulta» sin tocar el servidor`, r.tipo === 'sin-consulta' && llamadas.length === 0 && /a mano\.$/.test(r.motivo))
}
chk('una cédula de 11 dígitos también se busca y se consulta', (await (async () => {
  const { deps, llamadas } = depsFalsas()
  const r = await resolverProveedor('00112345678', deps)
  return r.tipo === 'dgii' && igual(llamadas, ['buscar 00112345678', 'consultar 00112345678'])
})()))

// errores.ts avisa por consola cuando cambia un texto o cuando falla la red: se recogen para que la salida quede limpia
// y para comprobar CUÁLES avisaron.
const avisosDeConsola: string[] = []
const warnOriginal = console.warn
console.warn = (m?: unknown) => { avisosDeConsola.push(String(m)) }
console.log('errores de POST /api/gastos/leer-factura: los textos del servidor llegan sin reemplazo')
const ctxLectura = { metodo: 'POST', path: '/api/gastos/leer-factura' }
// Los ocho textos de la tabla de errores del spec (docs/specs/lectura-factura-foto.md), tal como los arma el API
// (src/Utils/Ia/LecturaFactura.php y src/Controllers/gastosController.php).
const TEXTOS_LECTURA: Array<[number, string]> = [
  [503, 'La lectura por foto no está disponible ahora. Registra la compra a mano.'],
  [403, 'Esta función no está activada para tu empresa.'],
  [400, 'Elige una foto o un PDF de la factura.'],
  [422, 'Solo se leen fotos (JPG, PNG o WebP) y PDF.'],
  [413, 'El archivo pesa demasiado (máximo 4 MB).'],
  [413, 'El archivo pesa demasiado (máximo 1 MB).'],
  [429, 'Se acabaron las lecturas por foto de este mes (100). Registra la compra a mano.'],
  [422, 'No parece una factura con comprobante fiscal.'],
  [422, 'No parece una factura con comprobante fiscal. Es una foto de un ticket de caja sin e-NCF.'],
  [422, 'No parece una factura con comprobante fiscal. La imagen está borrosa y no se ve ningún número de comprobante.'],
  [422, 'No parece una factura con comprobante fiscal. Parece una cotización: no tiene NCF ni RNC del proveedor.'],
  [502, 'No pude leer este documento. Prueba con una foto más clara o regístralo a mano.'],
]
for (const [status, texto] of TEXTOS_LECTURA) {
  const h = humanizar(texto, status, ctxLectura)
  chk(`${status}: «${texto.slice(0, 60)}${texto.length > 60 ? '…' : ''}» sale igual`, h.mensaje === texto && h.reemplazado === false, h)
  const e = errorDeRespuesta(texto, status, ctxLectura)
  chk(`${status}: el ApiError conserva el texto y su estado (${texto.slice(0, 24)}…)`, e.message === texto && e.status === status && e.reemplazado === false && e.delServidor === true)
}
{
  // El motivo lo escribe el modelo; si un día viniera en inglés, humanizar lo cambia por un texto genérico SIN perder la
  // primera frase (que sí es nuestra) ni dar a entender que algo se guardó.
  const h = humanizar('No parece una factura con comprobante fiscal. This is a receipt from a restaurant.', 422, ctxLectura)
  chk('un motivo en inglés se reemplaza, pero la primera frase del API se conserva', h.reemplazado === true && h.mensaje.startsWith('No parece una factura con comprobante fiscal.'))
  chk('...y lo que se muestra no habla de guardar ni de datos técnicos', !/guard|SQL|Exception|\.php/i.test(h.mensaje))
}
{
  const e = errorDeRespuesta('SQLSTATE[HY000]: General error en /home1/smhynzte/public_html/api/src/Controllers/gastosController.php', 500, ctxLectura)
  chk('un texto técnico del servidor en esta ruta SÍ se reemplaza (no se eximió la ruta entera)', e.reemplazado === true && !/SQLSTATE|\.php|home1/.test(e.message))
}

console.log('esEscritura: leer una factura no guarda nada')
chk('POST /api/gastos/leer-factura no es una escritura', esEscritura(ctxLectura) === false)
chk('...con query o barra final tampoco', esEscritura({ metodo: 'POST', path: '/api/gastos/leer-factura?x=1' }) === false && esEscritura({ metodo: 'POST', path: '/api/gastos/leer-factura/' }) === false)
chk('POST /api/gastos sigue siendo una escritura', esEscritura({ metodo: 'POST', path: '/api/gastos' }) === true)
chk('POST /api/gastos/12/emitir sigue siendo una escritura', esEscritura({ metodo: 'POST', path: '/api/gastos/12/emitir' }) === true)
chk('una ruta que solo se parece (/api/gastos/leer-factura-otra, /api/otra/leer-factura) sigue siendo escritura',
  esEscritura({ metodo: 'POST', path: '/api/gastos/leer-factura-otra' }) === true && esEscritura({ metodo: 'POST', path: '/api/otra/leer-factura' }) === true)
chk('...ni una ruta con algo antes de /api (el ancla ^ cuenta)', esEscritura({ metodo: 'POST', path: '/x/api/gastos/leer-factura' }) === true)
chk('DELETE sobre la ruta de lectura sigue contando como escritura (solo se exime el POST)', esEscritura({ metodo: 'DELETE', path: '/api/gastos/leer-factura' }) === true)
{
  const tiempo = networkError(new DOMException('timeout', 'TimeoutError'), ctxLectura)
  chk('un tiempo agotado leyendo NO dice «puede que sí se haya guardado»', !/guard/i.test(tiempo.message) && /tard/i.test(tiempo.message))
  chk('...y un tiempo agotado guardando una compra sí lo dice (no se tocó)', /guard/i.test(networkError(new DOMException('timeout', 'TimeoutError'), { metodo: 'POST', path: '/api/gastos' }).message))
  const cancelada = networkError(new DOMException('cancelado', 'AbortError'), ctxLectura)
  chk('cancelar es un ApiError de estado 0 (el panel lo reconoce por su propio aviso, no por el texto)', cancelada instanceof ApiError && cancelada.status === 0)
}

console.warn = warnOriginal
chk('en consola avisó solo lo que corresponde: el texto técnico reemplazado (1) y los tres fallos de red; ningún texto del API',
  igual(avisosDeConsola, ['[API] mensaje técnico reemplazado', '[API] fallo de red', '[API] fallo de red', '[API] fallo de red']), avisosDeConsola)

console.log('senalConLimite: cancelar o agotar el tiempo, lo que pase primero')
{
  const s = senalConLimite(undefined, 60_000)
  chk('sin señal de la persona: solo el límite de tiempo (sigue abierta)', s.aborted === false)
}
{
  const c = new AbortController()
  const s = senalConLimite(c.signal, 60_000)
  chk('con una señal sin disparar: abierta', s.aborted === false)
  c.abort()
  chk('al cancelar la persona, la señal se cierra y dice AbortError', s.aborted === true && (s.reason as DOMException)?.name === 'AbortError')
}
{
  const c = new AbortController()
  c.abort()
  const s = senalConLimite(c.signal, 60_000)
  chk('una señal ya cancelada entrega una señal ya cerrada', s.aborted === true && (s.reason as DOMException)?.name === 'AbortError')
}
{
  const c = new AbortController()
  const s = senalConLimite(c.signal, 15)
  chk('a los pocos ms aún está abierta', s.aborted === false)
  await new Promise((r) => setTimeout(r, 80))
  chk('al agotarse el tiempo, la señal se cierra y dice TimeoutError (el texto de «tardó demasiado»)', s.aborted === true && (s.reason as DOMException)?.name === 'TimeoutError')
  c.abort()
  chk('cancelar después de agotarse no cambia nada (sigue TimeoutError)', (s.reason as DOMException)?.name === 'TimeoutError')
}
{
  const s = senalConLimite(undefined, 15)
  await new Promise((r) => setTimeout(r, 80))
  chk('sin señal de la persona también se cierra por tiempo', s.aborted === true && (s.reason as DOMException)?.name === 'TimeoutError')
}

console.log('el multipart de la lectura: un solo campo `archivo` con nombre y tipo')
chk('nombreEnvio: nombre según el tipo (jpg, png, webp, pdf; otro = factura)',
  nombreEnvio('image/jpeg') === 'factura.jpg' && nombreEnvio('image/png') === 'factura.png' && nombreEnvio('image/webp') === 'factura.webp'
  && nombreEnvio('application/pdf') === 'factura.pdf' && nombreEnvio('') === 'factura' && nombreEnvio('text/plain') === 'factura')
{
  const foto = new Blob([new Uint8Array(1234)], { type: 'image/jpeg' })
  const f = formularioLectura(foto)
  const campo = f.get('archivo')
  chk('el único campo es `archivo`', igual([...f.keys()], ['archivo']))
  chk('...es un archivo (no un texto) con el nombre factura.jpg, su tipo y sus bytes', campo instanceof File && campo.name === 'factura.jpg' && campo.type === 'image/jpeg' && campo.size === 1234)
  const pdf = formularioLectura(new Blob([new Uint8Array(10)], { type: 'application/pdf' })).get('archivo')
  chk('un PDF viaja como factura.pdf con su tipo', pdf instanceof File && pdf.name === 'factura.pdf' && pdf.type === 'application/pdf')
  const con = formularioLectura(foto, 'mi-factura.jpg').get('archivo')
  chk('un nombre explícito se respeta', con instanceof File && con.name === 'mi-factura.jpg')
}

console.log('cableado (texto de los archivos): lo que Node no puede ejecutar')
const leer = (ruta: string): string => {
  try { return readFileSync(fileURLToPath(new URL(ruta, import.meta.url)), 'utf8').replace(/\r\n/g, '\n') } catch { return '' }
}
const gastosTs = leer('../src/api/gastos.ts')
const cuerpoLeer = gastosTs.match(/export function leerFacturaFoto\([\s\S]*?\n\}/)?.[0] ?? ''
chk('leerFacturaFoto existe y devuelve Promise<LecturaFacturaData>', /export function leerFacturaFoto\(archivo: Blob, opciones: OpcionesLectura = \{\}\): Promise<LecturaFacturaData>/.test(gastosTs))
chk('pide POST /api/gastos/leer-factura con el formulario de formularioLectura',
  /request<LecturaFacturaData>\('\/api\/gastos\/leer-factura', \{/.test(cuerpoLeer) && /method: 'POST'/.test(cuerpoLeer)
  && /body: formularioLectura\(archivo, opciones\.nombre\)/.test(cuerpoLeer))
chk('no pone Content-Type (el navegador agrega el boundary del multipart)', !/Content-Type/i.test(cuerpoLeer))
chk('la señal combina la de la persona con un límite de tiempo (si no, cancelar quitaría el timeout de request)',
  /signal: senalConLimite\(opciones\.signal, TIEMPO_LECTURA_MS\)/.test(cuerpoLeer))
chk('el límite (75 s) es mayor que el presupuesto del API (45 s de lectura, 60 s de PHP): su respuesta llega antes', /const TIEMPO_LECTURA_MS = 75_000/.test(gastosTs))
chk('no usa postJson (mandaría JSON y el servidor no vería el archivo)', !/postJson<LecturaFacturaData>/.test(gastosTs))
chk('gastos.ts importa request de ./http y el formulario y la señal de lib', /import \{[^}]*\brequest\b[^}]*\} from '\.\/http'/.test(gastosTs)
  && /formularioLectura/.test(gastosTs.split('export function leerFacturaFoto')[0]) && /senalConLimite/.test(gastosTs.split('export function leerFacturaFoto')[0]))
chk('api/index.ts exporta leerFacturaFoto desde ./gastos', /\n\s+leerFacturaFoto,\n[\s\S]*?\} from '\.\/gastos'/.test(leer('../src/api/index.ts')))
const hook = leer('../src/features/expenses/useLecturaFactura.ts')
chk('useLecturaFactura lee la bandera de la misma consulta de branding (staleTime infinito, sin refetch al volver)',
  /export function useLecturaFactura\(\): boolean/.test(hook) && /useApiQuery\(\['branding'\], getBranding, \{\s*staleTime: Infinity,\s*refetchOnWindowFocus: false,?\s*\}\)/.test(hook)
  && /return lecturaFacturaActiva\(data\)/.test(hook))

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
