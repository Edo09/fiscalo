// Lectura de un ticket o recibo por foto al registrar un gasto (spec api-gratex docs/specs/lectura-factura-gastos.md, entrega B):
// la función pura `aplicarLecturaGasto` (qué se rellena del formulario de un gasto menor y qué se le deja a la persona) y los textos
// que salen de ella, probada en node sin React ni red.
//
// Reglas que fija (con las decisiones tomadas tras la revisión del constructor):
//   · un dato es USABLE si es válido, del tipo esperado y de confianza alta o media (media → «Revísalo»);
//   · montos: sin `total` usable no se rellenan; con `cifra_invalida`, `no_cuadra` u otros cargos tampoco, y el texto dice qué se
//     leyó; en cualquier otro caso importe = total e ITBIS = 0 (un E43 no lleva ITBIS), aunque el papel lo imprima;
//   · una sola línea, que reemplaza las del formulario solo si están todas vacías o son lo que escribió la lectura anterior;
//   · nunca el e-NCF, la fecha ni el «Tipo de Costos y Gastos».
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-lectura-gasto.ts
import { deepStrictEqual } from 'node:assert'
import type { CampoLeido, Confianza, LecturaGastoData } from '../src/api/types.ts'
import {
  aplicarLecturaGasto, lecturaGastoActiva, lineasAlDeshacer, lineasSinSeguridadGasto, resumenRellenadoGasto, textoLineasRespetadas, textoMontosGasto,
  type EstadoLecturaGasto, type LineaGasto,
} from '../src/features/expenses/lecturaGasto.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean, obtenido?: unknown) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}${ok || obtenido === undefined ? '' : ` → ${JSON.stringify(obtenido)}`}`)
}
/** Igualdad estricta de objetos (un `undefined` de más cuenta como diferencia). */
const igual = (a: unknown, b: unknown): boolean => {
  try { deepStrictEqual(a, b); return true } catch { return false }
}
/** Congela un objeto y todo lo que cuelga de él: si la función lo tocara, lanzaría (los módulos de node van en modo estricto). */
const congelar = <T>(x: T): T => {
  if (typeof x === 'object' && x !== null) {
    Object.values(x).forEach(congelar)
    Object.freeze(x)
  }
  return x
}

// ---- Fixtures -------------------------------------------------------------------------------------------------------
const campo = <T>(valor: T | null, confianza: Confianza = 'alta'): CampoLeido<T> => ({ valor, confianza, valido: valor !== null })
const baja = <T>(posible: T): CampoLeido<T> => ({ valor: null, posible, confianza: 'baja', valido: true })
const invalido = <T>(motivo: string): CampoLeido<T> => ({ valor: null, confianza: 'baja', valido: false, motivo })
const limpia = (): LecturaGastoData => ({
  perfil: 'gasto', moneda: 'DOP', nombre_proveedor: 'Ferretería Ejemplo SRL', concepto: 'Materiales de ferretería', itbis_impreso: true,
  campos: { rnc_proveedor: campo('131234567'), total: campo(4879.3), itbis: campo(744.3), bien_servicio: campo<1 | 2>(1, 'media') },
  cuadre: { estado: 'cuadra', subtotal: 4135, otros_cargos: 0, diferencia: 0 }, avisos: [], uso: { limite: 100, restantes: 87 },
})
const vacia = (id = 1): LineaGasto => ({ id, prodId: '', sku: '', description: '', amount: 0, quantity: 1, itbis_amount: 0, unidad_medida: 43, bien_servicio: 2 })
/** Aplica la lectura base, con `cambiar` encima, a un formulario dado. Devuelve también la lectura, para los textos. */
const aplicar = (cambiar: (l: LecturaGastoData) => void = () => {}, lineas: LineaGasto[] = [vacia()], ultimaEscrita: EstadoLecturaGasto['ultimaEscrita'] = null) => {
  const l = limpia()
  cambiar(l)
  const estado: EstadoLecturaGasto = congelar({ lineas, ultimaEscrita })
  return { r: aplicarLecturaGasto(estado, congelar(l)), l }
}
const IMPORTE_ESCRITO = { description: 'Materiales de ferretería', amount: 4879.3, quantity: 1, itbis_amount: 0, unidad_medida: 43, bien_servicio: 1 } as const

// =====================================================================================================================
console.log('F1. una lectura limpia: una línea con el concepto, el total completo como importe y el ITBIS en 0')
{
  const { r, l } = aplicar()
  chk('la línea escrita', igual(r.linea, IMPORTE_ESCRITO), r.linea)
  chk('...y las líneas del formulario no se respetan (no había nada escrito)', r.lineasRespetadas === false)
  chk('rellenados, en el orden del formulario: concepto, importe, servicio o bien', igual(r.rellenados, ['concepto', 'importe', 'servicio o bien']), r.rellenados)
  chk('«Revísalo» solo en lo de confianza media (el tipo)', igual(r.revisar, ['servicio o bien']), r.revisar)
  chk('nada para escribir a mano, nada sin seguridad, sin avisos', igual(r.paraEscribir, []) && igual(r.sinSeguridad, []) && igual(r.avisos, []))
  chk('los montos se rellenaron', r.montos === 'rellenados')
  chk('el RNC del proveedor sale en dígitos', r.rncProveedor === '131234567', r.rncProveedor)
  const aviso = textoMontosGasto(r, l)
  chk('con ITBIS impreso, el texto de los montos lo dice y avisa que se puso el total completo', aviso !== null && aviso.includes('RD$ 744.30') && aviso.includes('puse el total completo como importe'), aviso)
  chk('...con la frase exacta del diseño', aviso === 'El papel trae ITBIS (RD$ 744.30). Un gasto menor va sin ITBIS: puse el total completo como importe.', aviso)
  chk('el resumen con proveedor', resumenRellenadoGasto(r, true) === 'Rellené: proveedor, concepto, importe, servicio o bien.', resumenRellenadoGasto(r, true))
  chk('...y sin proveedor', resumenRellenadoGasto(r, false) === 'Rellené: concepto, importe, servicio o bien.', resumenRellenadoGasto(r, false))
  chk('nada de lo que no se toca: la línea tiene solo los seis campos del formulario (ni e-NCF, ni fecha, ni tipo de costos y gastos)',
    igual(Object.keys(r.linea ?? {}).sort(), ['amount', 'bien_servicio', 'description', 'itbis_amount', 'quantity', 'unidad_medida']))
  chk('...y el resultado no trae cambios de e-NCF, fecha ni tipo', !('cambios' in r) && !('ncf' in r) && !('fecha' in r))
  const sinItbis = aplicar((x) => { x.campos.itbis = campo(0) })
  chk('un ITBIS impreso de RD$ 0.00 no es ITBIS que avisar (el importe es el total y no hay nada que decir)', textoMontosGasto(sinItbis.r, sinItbis.l) === null, textoMontosGasto(sinItbis.r, sinItbis.l))
  const itbisDudoso = aplicar((x) => { x.campos.itbis = baja(744.3) })
  chk('un ITBIS que no es usable (confianza baja) tampoco se anuncia, pero el importe sigue siendo el total',
    textoMontosGasto(itbisDudoso.r, itbisDudoso.l) === null && itbisDudoso.r.linea?.amount === 4879.3 && itbisDudoso.r.linea.itbis_amount === 0)
}

console.log('F2. un ticket que no imprime ITBIS (peaje, parqueo)')
{
  const { r, l } = aplicar((x) => {
    x.itbis_impreso = false
    x.concepto = 'Peaje'
    x.campos = { rnc_proveedor: invalido('No se pudo leer.'), total: campo(350), itbis: invalido('No se pudo leer.'), bien_servicio: campo<1 | 2>(2) }
    x.cuadre = { estado: 'cuadra', subtotal: 350, otros_cargos: 0, diferencia: 0 }
  })
  chk('el importe es el total y el ITBIS 0', igual(r.linea, { description: 'Peaje', amount: 350, quantity: 1, itbis_amount: 0, unidad_medida: 43, bien_servicio: 2 }), r.linea)
  chk('nada que revisar (todo es de confianza alta)', igual(r.revisar, []), r.revisar)
  chk('el RNC que no se leyó queda sin seguridad', r.sinSeguridad.length === 1 && r.sinSeguridad[0].campo === 'RNC del proveedor' && r.rncProveedor === null, r.sinSeguridad)
  chk('...y un ITBIS «no leído» de un ticket que no lo imprime NO es una cifra imposible ni una falta', r.montos === 'rellenados' && textoMontosGasto(r, l) === null, [r.montos, textoMontosGasto(r, l)])
  chk('...ni aparece en lo que la persona tiene que escribir', igual(r.paraEscribir, []), r.paraEscribir)
  chk('el resumen no nombra al proveedor si no hay', resumenRellenadoGasto(r, false) === 'Rellené: concepto, importe, servicio o bien.')
}

console.log('F2b. «Revísalo» sigue la confianza del total, y sin subtotal no se agrega')
{
  const media = aplicar((x) => { x.campos.total = campo(4879.3, 'media') })
  chk('un total de confianza media pide revisar el importe', igual(media.r.revisar, ['importe', 'servicio o bien']), media.r.revisar)
  const sinSubtotal = aplicar((x) => { x.cuadre = { estado: 'sin_subtotal', subtotal: null, otros_cargos: 0, diferencia: null } })
  chk('sin subtotal (no hay con qué comparar) se rellena igual y NO se agrega «Revísalo» al importe', sinSubtotal.r.montos === 'rellenados' && sinSubtotal.r.linea?.amount === 4879.3 && !sinSubtotal.r.revisar.includes('importe'), sinSubtotal.r.revisar)
}

console.log('F3. otros cargos (propina legal, ISC): el formulario no los separa y no se rellena el importe')
{
  const { r, l } = aplicar((x) => {
    x.campos.total = campo(1280); x.campos.itbis = campo(180)
    x.cuadre = { estado: 'cuadra', subtotal: 1000, otros_cargos: 100, diferencia: 0 }
  })
  chk('el motivo es «otros-cargos»', r.montos === 'otros-cargos', r.montos)
  chk('la línea se escribe con el concepto y el importe en 0', r.linea !== null && r.linea.description === 'Materiales de ferretería' && r.linea.amount === 0, r.linea)
  chk('el importe queda para escribir y no figura como rellenado', r.paraEscribir.includes('importe') && !r.rellenados.includes('importe'), [r.paraEscribir, r.rellenados])
  const t = textoMontosGasto(r, l)
  chk('el texto empieza «Este documento incluye otros cargos de RD$ 100.00» y termina con el total leído', t !== null && t.startsWith('Este documento incluye otros cargos de RD$ 100.00') && t.endsWith('Total leído: RD$ 1,280.00.'), t)
  chk('...y dice «no rellené el importe: escríbelo tú» (no «los montos»)', t !== null && t.includes('no rellené el importe: escríbelo tú') && !t.includes('escríbelos'), t)
}

console.log('F4. cifras que no cuadran o imposibles')
{
  const noCuadra = aplicar((x) => { x.cuadre = { estado: 'no_cuadra', subtotal: 4000, otros_cargos: 0, diferencia: 135 } })
  chk('«no_cuadra» → «no-cuadran», importe en 0 y para escribir', noCuadra.r.montos === 'no-cuadran' && noCuadra.r.linea?.amount === 0 && noCuadra.r.paraEscribir.includes('importe'), noCuadra.r)
  const t1 = textoMontosGasto(noCuadra.r, noCuadra.l)
  chk('...el texto nombra el total leído y dice «escríbelo tú»', t1 !== null && t1.includes('RD$ 4,879.30') && t1.includes('no rellené el importe: escríbelo tú') && t1.startsWith('Las cifras del documento no cuadran entre sí'), t1)
  const imposible = aplicar((x) => { x.cuadre = { estado: 'cifra_invalida', subtotal: null, otros_cargos: 0, diferencia: null } })
  chk('«cifra_invalida» → «cifra-invalida», importe en 0 y para escribir', imposible.r.montos === 'cifra-invalida' && imposible.r.linea?.amount === 0 && imposible.r.paraEscribir.includes('importe'), imposible.r)
  const t2 = textoMontosGasto(imposible.r, imposible.l)
  chk('...el texto nombra el total leído', t2 !== null && t2.includes('RD$ 4,879.30') && t2.startsWith('Una de las cifras del documento no puede ser correcta'), t2)
  const contradiccion = aplicar((x) => { x.campos.itbis = invalido('El ITBIS no puede ser mayor que el posible.') })
  chk('un servidor que dice «cuadra» y manda un ITBIS inválido (con ITBIS impreso) se contradice: no se rellena el importe', contradiccion.r.montos === 'cifra-invalida' && contradiccion.r.linea?.amount === 0, contradiccion.r.montos)
}

console.log('F5. total no usable: no se rellenan los montos, y el concepto, el tipo y el proveedor siguen sus reglas')
{
  const malo = aplicar((x) => { x.campos.total = invalido('No se pudo leer.') })
  chk('un total inválido → «no-leidos», con el concepto escrito y el importe en 0', malo.r.montos === 'no-leidos' && malo.r.linea?.description === 'Materiales de ferretería' && malo.r.linea.amount === 0, malo.r)
  chk('...el total queda sin seguridad con su motivo y el importe para escribir', lineasSinSeguridadGasto(malo.r).includes('total. No se pudo leer.') && malo.r.paraEscribir.includes('importe'), lineasSinSeguridadGasto(malo.r))
  chk('...y no hay texto de montos (lo dicen las líneas de «sin seguridad»)', textoMontosGasto(malo.r, malo.l) === null)
  const dudoso = aplicar((x) => { x.campos.total = baja(4879.3) })
  chk('un total de confianza baja se queda en «posible»: no se usa', dudoso.r.montos === 'no-leidos' && dudoso.r.linea?.amount === 0, dudoso.r)
  chk('...y la pista se muestra: «total. Posible: 4879.30»', igual(lineasSinSeguridadGasto(dudoso.r), ['total. Posible: 4879.30']), lineasSinSeguridadGasto(dudoso.r))
  chk('...pero el tipo y el concepto, que sí eran usables, se escriben', dudoso.r.rellenados.includes('concepto') && dudoso.r.rellenados.includes('servicio o bien') && dudoso.r.linea?.bien_servicio === 1)
  const cero = aplicar((x) => { x.campos.total = campo(0) })
  chk('un total en cero no es usable', cero.r.montos === 'no-leidos' && cero.r.linea?.amount === 0, cero.r.montos)
  const texto = aplicar((x) => { (x.campos.total as { valor: unknown }).valor = '4879.30' })
  chk('un total que llega como texto tampoco', texto.r.montos === 'no-leidos' && texto.r.linea?.amount === 0, texto.r.montos)
  const sinTotalYConImposible = aplicar((x) => { x.campos.total = baja(4879.3); x.cuadre = { estado: 'cifra_invalida', subtotal: null, otros_cargos: 0, diferencia: null } })
  chk('sin total usable manda la regla 1, aunque el servidor diga «cifra_invalida»', sinTotalYConImposible.r.montos === 'no-leidos', sinTotalYConImposible.r.montos)
}

console.log('F6. las líneas que la persona ya escribió no se tocan')
{
  const escrita: LineaGasto = { ...vacia(), description: 'Gasolina', amount: 500 }
  const { r, l } = aplicar(() => {}, [escrita])
  chk('con una línea escrita por la persona: no se escribe nada y se avisa que se respetaron', r.linea === null && r.lineasRespetadas === true, r)
  chk('...sin rellenados, sin revisar y sin nada «para escribir» (el formulario es de la persona)', igual(r.rellenados, []) && igual(r.revisar, []) && igual(r.paraEscribir, []))
  const t = textoLineasRespetadas(r, l)
  chk('el texto dice «no las toqué» y muestra el concepto y el total leídos como referencia', t !== null && t.includes('no las toqué') && t.includes('Materiales de ferretería') && t.includes('RD$ 4,879.30'), t)
  chk('...y los textos de los montos callan (no se puso nada)', textoMontosGasto(r, l) === null)
  chk('el proveedor sigue su regla aparte: el RNC leído sale igual', r.rncProveedor === '131234567')

  const igualALaLectura = aplicar(() => {}, [{ ...vacia(), ...IMPORTE_ESCRITO }], { ...IMPORTE_ESCRITO })
  chk('si la única línea es exactamente lo que escribió la lectura anterior, la nueva la sustituye', igualALaLectura.r.lineasRespetadas === false && igualALaLectura.r.linea !== null)
  const cambiada = aplicar(() => {}, [{ ...vacia(), ...IMPORTE_ESCRITO, amount: 4000 }], { ...IMPORTE_ESCRITO })
  chk('...pero si la persona cambió el importe de esa línea, se respeta', cambiada.r.lineasRespetadas === true && cambiada.r.linea === null)
  const conProducto = aplicar(() => {}, [{ ...vacia(), ...IMPORTE_ESCRITO, prodId: '12' }], { ...IMPORTE_ESCRITO })
  chk('...y si la línea ya trae un producto, también', conProducto.r.lineasRespetadas === true && conProducto.r.linea === null)
  const dosLineas = aplicar(() => {}, [{ ...vacia(1), ...IMPORTE_ESCRITO }, vacia(2)], { ...IMPORTE_ESCRITO })
  chk('...y si ahora son dos líneas (la persona agregó una), tampoco es lo que escribió la lectura', dosLineas.r.lineasRespetadas === true)
  const dosVacias = aplicar(() => {}, [vacia(1), vacia(2)])
  chk('dos líneas vacías se sustituyen por una', dosVacias.r.lineasRespetadas === false && dosVacias.r.linea !== null)
  const vaciaYLlena = aplicar(() => {}, [vacia(1), { ...vacia(2), amount: 50 }])
  chk('una vacía y otra con un importe: se respetan', vaciaYLlena.r.lineasRespetadas === true)
  const soloDescripcion = aplicar(() => {}, [{ ...vacia(), description: '  Algo ' }])
  chk('una línea con solo la descripción también cuenta como escrita', soloDescripcion.r.lineasRespetadas === true)
  const soloItbis = aplicar(() => {}, [{ ...vacia(), itbis_amount: 18 }])
  chk('...y con solo un ITBIS', soloItbis.r.lineasRespetadas === true)
  const sinNada = aplicar((x) => { x.concepto = null; x.campos.total = invalido('No se pudo leer.'); x.campos.bien_servicio = invalido('No se pudo leer.') }, [escrita])
  chk('si la lectura no tiene nada que escribir, no hay nada que respetar: no se dice que se respetaron las líneas', sinNada.r.linea === null && sinNada.r.lineasRespetadas === false, sinNada.r)
  chk('...y como el formulario es de la persona tampoco se le marca nada «para escribir» (con el formulario vacío sí, ver F7)', igual(sinNada.r.paraEscribir, []), sinNada.r.paraEscribir)
  chk('...y el texto de líneas respetadas calla', textoLineasRespetadas(sinNada.r, sinNada.l) === null)
  chk('el texto de líneas respetadas es nulo cuando se escribió la línea', textoLineasRespetadas(aplicar().r, limpia()) === null)
  const sinReferencia = aplicar((x) => { x.concepto = null; x.campos.total = invalido('x') }, [escrita])
  chk('si lo que se alcanzó a leer es solo el tipo, no es nada que escribir ni que respetar', sinReferencia.r.linea === null && sinReferencia.r.lineasRespetadas === false)
}

console.log('F7. sin concepto o sin nada usable')
{
  const sinConcepto = aplicar((x) => { x.concepto = null })
  chk('sin concepto y con total: la línea sale sin descripción y el concepto queda para escribir', sinConcepto.r.linea?.description === '' && sinConcepto.r.linea.amount === 4879.3 && sinConcepto.r.paraEscribir.includes('concepto'), sinConcepto.r)
  chk('...y no figura como rellenado', !sinConcepto.r.rellenados.includes('concepto'))
  const enBlanco = aplicar((x) => { x.concepto = '   ' })
  chk('un concepto en blanco es como no tenerlo', enBlanco.r.linea?.description === '' && enBlanco.r.paraEscribir.includes('concepto'))
  const raro = aplicar((x) => { (x as { concepto: unknown }).concepto = 42 })
  chk('un concepto que no es texto, también', raro.r.linea?.description === '' && raro.r.paraEscribir.includes('concepto'))
  const conEspacios = aplicar((x) => { x.concepto = '  Peaje Autopista del Este  ' })
  chk('el concepto sale sin espacios sobrantes', conEspacios.r.linea?.description === 'Peaje Autopista del Este', conEspacios.r.linea)
  const nada = aplicar((x) => { x.concepto = null; x.campos.total = invalido('No se pudo leer.'); x.campos.bien_servicio = invalido('No se pudo leer.') })
  chk('nada usable (concepto, total ni tipo): no se escribe línea y todo queda para escribir',
    nada.r.linea === null && nada.r.lineasRespetadas === false && igual(nada.r.paraEscribir, ['concepto', 'importe', 'servicio o bien']), nada.r)
  chk('...y no hay resumen de lo rellenado', resumenRellenadoGasto(nada.r, false) === null)
  const sinTipo = aplicar((x) => { x.campos.bien_servicio = invalido('No se pudo leer.') }, [{ ...vacia(), bien_servicio: 1 }])
  chk('con el tipo no usable la línea conserva el de la primera línea del formulario', sinTipo.r.linea?.bien_servicio === 1 && sinTipo.r.paraEscribir.includes('servicio o bien'), sinTipo.r)
  const deFabrica = aplicar((x) => { x.campos.bien_servicio = invalido('No se pudo leer.') })
  chk('...y de fábrica es servicio', deFabrica.r.linea?.bien_servicio === 2)
  const tipoBajo = aplicar((x) => { x.campos.bien_servicio = baja<1 | 2>(1) })
  chk('un tipo de confianza baja no se usa, y la pista sale como «posible»', tipoBajo.r.linea?.bien_servicio === 2 && lineasSinSeguridadGasto(tipoBajo.r).includes('servicio o bien. Posible: bien'), lineasSinSeguridadGasto(tipoBajo.r))
  const soloTipo = aplicar((x) => { x.concepto = null; x.campos.total = invalido('No se pudo leer.') })
  chk('con solo el tipo usable no se escribe una línea (el tipo solo no justifica una)', soloTipo.r.linea === null && soloTipo.r.lineasRespetadas === false && soloTipo.r.paraEscribir.includes('servicio o bien'), soloTipo.r)
}

console.log('F8. la bandera de capacidad')
{
  chk('{ lectura_factura_gasto: true } → activa', lecturaGastoActiva({ lectura_factura_gasto: true }) === true)
  chk('{} → apagada (una API anterior no manda la bandera)', lecturaGastoActiva({}) === false)
  chk('un texto «true» → apagada', lecturaGastoActiva({ lectura_factura_gasto: 'true' as unknown as boolean }) === false)
  chk('solo la bandera de la compra → apagada (la del gasto es otra)', lecturaGastoActiva({ lectura_factura_foto: true } as { lectura_factura_gasto?: boolean }) === false)
  chk('null y undefined → apagada', lecturaGastoActiva(null) === false && lecturaGastoActiva(undefined) === false)
  chk('false → apagada', lecturaGastoActiva({ lectura_factura_gasto: false }) === false)
}

console.log('F9. una lectura mal formada no lanza y no rellena nada')
{
  const estado: EstadoLecturaGasto = { lineas: [vacia()], ultimaEscrita: null }
  const sinCampos = aplicarLecturaGasto(estado, { perfil: 'gasto' } as unknown as LecturaGastoData)
  chk('sin `campos` ni `cuadre`: no lanza y no hay línea', sinCampos.linea === null && sinCampos.lineasRespetadas === false && sinCampos.montos === 'no-leidos', sinCampos)
  const nula = aplicarLecturaGasto(estado, null as unknown as LecturaGastoData)
  chk('una lectura nula: lo mismo', nula.linea === null && nula.montos === 'no-leidos')
  const indefinida = aplicarLecturaGasto(estado, undefined as unknown as LecturaGastoData)
  chk('...y una indefinida', indefinida.linea === null)
  const mal = limpia()
  ;(mal.campos.total as { valor: unknown }).valor = 'mucho'
  const conTextoComoTotal = aplicarLecturaGasto(estado, mal)
  chk('un total que no es número no se usa (el concepto sí)', conTextoComoTotal.montos === 'no-leidos' && conTextoComoTotal.linea?.amount === 0 && conTextoComoTotal.linea.description === 'Materiales de ferretería')
  const sinCuadre = limpia()
  ;(sinCuadre as { cuadre: unknown }).cuadre = null
  const r2 = aplicarLecturaGasto(estado, sinCuadre as LecturaGastoData)
  chk('sin cuadre no se puede asegurar nada: no se rellena el importe', r2.montos === 'no-cuadran' && r2.linea?.amount === 0, r2.montos)
  const avisos = limpia()
  ;(avisos as { avisos: unknown }).avisos = ['La factura está en dólares.', '', 42, '   ', 'Otro aviso']
  chk('los avisos del servidor pasan, solo los que son texto', igual(aplicarLecturaGasto(estado, avisos as LecturaGastoData).avisos, ['La factura está en dólares.', 'Otro aviso']))
  const noLista = limpia()
  ;(noLista as { avisos: unknown }).avisos = 'no es una lista'
  chk('unos avisos que no son una lista se ignoran', igual(aplicarLecturaGasto(estado, noLista as LecturaGastoData).avisos, []))
  const sinLineas = aplicarLecturaGasto({ lineas: [], ultimaEscrita: null }, limpia())
  chk('un formulario sin líneas (no debería pasar) se trata como vacío', sinLineas.linea !== null && sinLineas.lineasRespetadas === false)
}

console.log('F10. el proveedor: solo un RNC usable de 9 o 11 dígitos')
{
  const rnc = (valor: string, confianza: Confianza = 'alta') => aplicar((x) => { x.campos.rnc_proveedor = campo(valor, confianza) }).r
  chk('con guiones y espacios se reduce a los dígitos', rnc('1-31-23456-7').rncProveedor === '131234567' && rnc(' 131 234 567 ').rncProveedor === '131234567')
  chk('una cédula de 11 dígitos sirve', rnc('001-1234567-8').rncProveedor === '00112345678')
  chk('otra cantidad de dígitos no sirve y queda sin seguridad', rnc('12345').rncProveedor === null && rnc('12345').sinSeguridad[0]?.campo === 'RNC del proveedor')
  chk('de confianza media sirve', rnc('131234567', 'media').rncProveedor === '131234567')
  const b = aplicar((x) => { x.campos.rnc_proveedor = baja('131234567') }).r
  chk('de confianza baja no sirve y la pista sale como «posible»', b.rncProveedor === null && igual(lineasSinSeguridadGasto(b), ['RNC del proveedor. Posible: 131234567']), lineasSinSeguridadGasto(b))
}

console.log('F11. «Deshacer lectura» devuelve las líneas de antes y conserva las que la persona agregó después de leer')
{
  const escrita = (id = 101): LineaGasto => ({ ...vacia(id), description: 'Materiales de ferretería', amount: 4879.3, bien_servicio: 1 })
  const mia = (id = 102): LineaGasto => ({ ...vacia(id), description: 'Parqueo', amount: 200 })
  const ids = (ls: LineaGasto[]): string => ls.map((l) => l.id).join()
  const antes = [vacia(1)]

  chk('si la persona no agregó nada, son exactamente las de antes (el mismo arreglo)', lineasAlDeshacer(antes, [escrita()], 101) === antes)
  chk('...también si el formulario quedó sin líneas', lineasAlDeshacer(antes, [], 101) === antes)

  const suya = mia()
  const una = lineasAlDeshacer(antes, [escrita(), suya], 101)
  chk('una línea que la persona agregó después se queda (la misma, no una copia) y la que escribió la lectura se va', una.length === 1 && una[0] === suya, una)
  chk('...sin la línea vacía de antes: una línea vacía no es nada que devolver cuando la persona ya tiene líneas', !una.some((l) => l.id === 1), una)

  chk('varias líneas de la persona se quedan, en su orden', ids(lineasAlDeshacer(antes, [escrita(), mia(102), mia(103)], 101)) === '102,103')

  const editada = lineasAlDeshacer(antes, [{ ...escrita(), amount: 99 }, mia()], 101)
  chk('si la persona editó la línea de la lectura, sigue siendo la de la lectura y se va con ella (como en compras)', ids(editada) === '102', editada)

  chk('si la persona borró la línea de la lectura y dejó la suya, queda la suya', ids(lineasAlDeshacer(antes, [mia()], 101)) === '102')

  const previa: LineaGasto[] = [{ ...vacia(7), description: 'Peaje', amount: 350 }]
  const trasSegunda = lineasAlDeshacer(previa, [escrita(), mia()], 101)
  chk('si las de antes eran la línea de una lectura anterior, vuelve esa y se suman las de la persona (la de antes primero)',
    ids(trasSegunda) === '7,102' && trasSegunda[0] === previa[0], trasSegunda)
  chk('...y sin nada de la persona, esa línea anterior sola es el mismo arreglo de antes', lineasAlDeshacer(previa, [escrita()], 101) === previa)

  chk('varias líneas vacías de antes tampoco vuelven cuando la persona ya tiene una', ids(lineasAlDeshacer([vacia(1), vacia(2)], [escrita(), mia()], 101)) === '102')
  chk('una línea vacía que la persona agregó y no llenó queda como una línea vacía (no desaparece ni se duplica)', ids(lineasAlDeshacer(antes, [escrita(), vacia(102)], 101)) === '102')

  let lanzo = false
  try { lineasAlDeshacer(congelar([vacia(1)]), congelar([escrita(), mia()]), 101) } catch { lanzo = true }
  chk('no toca lo que recibe (con arreglos congelados no lanza)', !lanzo)
}

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
