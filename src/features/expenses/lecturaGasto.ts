// Lectura de un ticket o recibo por foto al registrar un gasto (spec api-gratex docs/specs/lectura-factura-gastos.md, entrega B).
//
// Hermana de `lecturaFactura.ts` (la compra, que no cambia): el servidor da los HECHOS de cada dato (valor, confianza, validez y
// cuadre) y qué se vuelca al formulario de un gasto menor es política del front, como función pura.
//   · Un dato es USABLE si es válido, del tipo esperado y de confianza alta o media (con media sale «Revísalo»).
//   · Montos: sin `total` usable no se rellenan. Con `cifra_invalida`, `no_cuadra` u otros cargos (propina legal, ISC…) tampoco, y
//     el texto dice qué se leyó. En cualquier otro caso el importe es el total (2 decimales) y el ITBIS es 0: el e-CF de un gasto
//     menor (E43) no lleva ITBIS (su XSD solo tiene MontoExento y MontoTotal), así que el ITBIS impreso NO se separa y se avisa.
//   · Una sola línea (concepto, importe, cantidad 1, «Unidad», bien o servicio). Reemplaza las del formulario solo si están todas
//     vacías o son exactamente lo que escribió la lectura anterior; si la persona ya escribió algo, no las toca y lo avisa.
//   · NUNCA el e-NCF (lo asigna el sistema), la fecha (la pone el servidor al registrar) ni el «Tipo de Costos y Gastos».
//   · Lo que la lectura miró y no rellenó lleva la marca «Escríbelo tú» (`paraEscribir`).
//
// Lógica pura, sin React ni red: `scripts/test-lectura-gasto.ts` la prueba en node. Por eso los imports de valor van por ruta
// relativa con `.ts` y los tipos con `import type` (como `lecturaFactura.ts`).
import type { LecturaGastoData } from '@/api/types'
import {
  dos, esBienServicio, esItbis, esNumero, esTexto, esTotal, evaluar, lineasSinSeguridad, rd, sinSeg,
  type CampoSinSeguridad,
} from './lecturaFactura.ts'

/** Sin la bandera `lectura_factura_gasto` de `GET /api/branding` en `true` no hay botón: cualquier otra cosa (ausente, null, texto) es apagada. */
export function lecturaGastoActiva(b: { lectura_factura_gasto?: boolean } | null | undefined): boolean {
  return b?.lectura_factura_gasto === true
}

/** Una línea del formulario de «Registrar gasto» (estructuralmente, la `Linea` de `GastoFormView`). */
export interface LineaGasto {
  id: number
  prodId: string
  sku: string
  description: string
  amount: number
  quantity: number
  itbis_amount: number
  unidad_medida: number
  bien_servicio: 1 | 2
}

/** Lo que la lectura escribe en una línea: los seis campos que decide, sin el id ni el producto. */
export type LineaLeida = Omit<LineaGasto, 'id' | 'prodId' | 'sku'>

export interface EstadoLecturaGasto {
  lineas: LineaGasto[]
  /** Lo que escribió la última lectura mientras la persona no lo haya tocado; null si no hay o ya es de la persona. */
  ultimaEscrita: LineaLeida | null
}

/** Por qué el importe se rellenó o no. `cifra-invalida`: una cifra se leyó y no puede ser (un ITBIS mayor que el posible…). */
export type MotivoMontosGasto = 'rellenados' | 'no-cuadran' | 'cifra-invalida' | 'otros-cargos' | 'no-leidos'

export interface ResultadoLecturaGasto {
  /** La única línea que escribe la lectura, o null si no escribe ninguna (ver `lineasRespetadas`). */
  linea: LineaLeida | null
  /** La lectura tenía algo que escribir pero la persona ya escribió en las líneas: no se tocaron. */
  lineasRespetadas: boolean
  /** Etiquetas en el orden del formulario: 'concepto', 'importe', 'servicio o bien'. */
  rellenados: string[]
  /** Los rellenados que llevan «Revísalo». */
  revisar: string[]
  /** Datos que la persona tiene que escribir, con lo que se alcanzó a leer (`posible`) o el motivo del servidor. */
  sinSeguridad: CampoSinSeguridad[]
  /** Los campos que la lectura miró y no rellenó, en el orden del formulario: cada uno lleva «Escríbelo tú» mientras siga como estaba. */
  paraEscribir: string[]
  montos: MotivoMontosGasto
  /** Solo dígitos (9 de RNC u 11 de cédula) y solo si el dato es usable. */
  rncProveedor: string | null
  /** Los del servidor (por ejemplo, una factura en moneda extranjera). */
  avisos: string[]
}

/** Sin producto, sin descripción, sin importe y sin ITBIS: nada que la persona haya escrito. */
const estaVacia = (l: LineaGasto): boolean => l.prodId === '' && l.description.trim() === '' && l.amount === 0 && l.itbis_amount === 0

/** ¿Es la única línea del formulario exactamente lo que escribió la lectura anterior (los mismos seis campos y sin producto)? */
const esLaEscrita = (lineas: readonly LineaGasto[], escrita: LineaLeida | null): boolean => {
  if (escrita === null || lineas.length !== 1) return false
  const l = lineas[0]
  return l.prodId === '' && l.description === escrita.description && l.amount === escrita.amount && l.quantity === escrita.quantity
    && l.itbis_amount === escrita.itbis_amount && l.unidad_medida === escrita.unidad_medida && l.bien_servicio === escrita.bien_servicio
}

/**
 * Las líneas que deja «Deshacer lectura»: las de antes de leer, sin la que escribió la lectura (se reconoce por su id) y CON las que
 * la persona agregó después. Si no agregó ninguna son exactamente las de antes (el mismo arreglo). Las de antes eran todas vacías (un
 * formulario recién abierto) o la línea de una lectura anterior: las vacías no vuelven cuando la persona ya tiene líneas, porque una
 * línea vacía no es nada que devolver. Lo que la persona editó en la línea de la lectura se va con ella: sigue siendo la de la lectura.
 */
export function lineasAlDeshacer(antes: LineaGasto[], ahora: readonly LineaGasto[], idEscrita: number): LineaGasto[] {
  const suyas = ahora.filter((l) => l.id !== idEscrita)
  if (suyas.length === 0) return antes
  return antes.every(estaVacia) ? suyas : [...antes, ...suyas]
}

/**
 * Qué cambia en el formulario con una lectura, y qué se le deja a la persona. No toca nada: devuelve la línea y los textos para
 * que el panel los muestre, y quien llama guarda cómo estaba todo para «Deshacer lectura».
 */
export function aplicarLecturaGasto(estado: EstadoLecturaGasto, lectura: LecturaGastoData): ResultadoLecturaGasto {
  const campos: Partial<LecturaGastoData['campos']> = lectura?.campos ?? {}
  const rnc = evaluar(campos.rnc_proveedor, esTexto, (t) => t)
  const total = evaluar(campos.total, esTotal, dos)
  const tipo = evaluar(campos.bien_servicio, esBienServicio, (v) => (v === 1 ? 'bien' : 'servicio'))
  const concepto = typeof lectura?.concepto === 'string' ? lectura.concepto.trim() : ''
  const avisos: string[] = Array.isArray(lectura?.avisos) ? lectura.avisos.filter(esTexto) : []

  const digitos = rnc.ok ? rnc.valor.replace(/\D/g, '') : ''
  const rncProveedor = /^(\d{9}|\d{11})$/.test(digitos) ? digitos : null
  const sinSeguridadRnc: CampoSinSeguridad[] = rncProveedor === null ? [sinSeg('RNC del proveedor', rnc)] : []

  // Montos. Un ITBIS «no leído» en un ticket que no lo imprime no es una cifra imposible; con ITBIS impreso, un servidor que dice
  // «cuadra» y manda una cifra inválida se contradice y no se le cree.
  const otrosCargos = esNumero(lectura?.cuadre?.otros_cargos) ? lectura.cuadre.otros_cargos : 0
  const estadoCuadre = lectura?.cuadre?.estado
  const itbisImpreso = lectura?.itbis_impreso !== false
  const cifraImposible = estadoCuadre === 'cifra_invalida'
    || (estadoCuadre === 'cuadra' && (campos.total?.valido === false || (itbisImpreso && campos.itbis?.valido === false)))
  let montos: MotivoMontosGasto
  if (!total.ok) montos = 'no-leidos'
  else if (cifraImposible) montos = 'cifra-invalida'
  else if (otrosCargos > 0) montos = 'otros-cargos'
  else if (estadoCuadre !== 'cuadra' && estadoCuadre !== 'sin_subtotal') montos = 'no-cuadran'
  else montos = 'rellenados'
  // Con 'rellenados' el total es usable; sin subtotal impreso no hay con qué comprobarlo, pero marcarlo en todo ticket sería ruido.
  const importe = total.ok && montos === 'rellenados' ? Number(dos(total.valor)) : null

  // Lo que no se usa y la persona tiene que escribir, con su pista.
  const pistas: CampoSinSeguridad[] = [...sinSeguridadRnc]
  if (montos === 'no-leidos') pistas.push(sinSeg('total', total))
  if (!tipo.ok) pistas.push(sinSeg('servicio o bien', tipo))

  const hayConcepto = concepto !== ''
  const hayQueEscribir = hayConcepto || importe !== null
  const reemplazable = estado.lineas.every(estaVacia) || esLaEscrita(estado.lineas, estado.ultimaEscrita)
  const comun = { montos, rncProveedor, avisos }

  if (!hayQueEscribir) {
    // Nada usable (ni el tipo solo justifica una línea). Si el formulario está vacío, todo queda para escribir; si la persona ya
    // escribió algo, el formulario es suyo y no se le marca nada.
    return {
      linea: null, lineasRespetadas: false, rellenados: [], revisar: [], sinSeguridad: pistas,
      paraEscribir: reemplazable ? ['concepto', 'importe', 'servicio o bien'] : [], ...comun,
    }
  }
  if (!reemplazable) {
    // La persona ya escribió en las líneas: no se tocan. Del formulario solo cuenta el proveedor, que se aplica aparte.
    return { linea: null, lineasRespetadas: true, rellenados: [], revisar: [], sinSeguridad: sinSeguridadRnc, paraEscribir: [], ...comun }
  }

  const primera = estado.lineas[0]?.bien_servicio
  const linea: LineaLeida = {
    description: concepto,
    amount: importe ?? 0,
    quantity: 1,
    itbis_amount: 0,
    unidad_medida: 43,
    // Con el tipo no usable se conserva el de la primera línea del formulario (de fábrica, servicio).
    bien_servicio: tipo.ok ? tipo.valor : esBienServicio(primera) ? primera : 2,
  }
  const rellenados: string[] = []
  const revisar: string[] = []
  const paraEscribir: string[] = []
  if (hayConcepto) rellenados.push('concepto')
  else paraEscribir.push('concepto')
  if (importe !== null) {
    rellenados.push('importe')
    if (total.ok && total.revisar) revisar.push('importe')
  } else {
    paraEscribir.push('importe')
  }
  if (tipo.ok) {
    rellenados.push('servicio o bien')
    if (tipo.revisar) revisar.push('servicio o bien')
  } else {
    paraEscribir.push('servicio o bien')
  }
  return { linea, lineasRespetadas: false, rellenados, revisar, sinSeguridad: pistas, paraEscribir, ...comun }
}

/** «Rellené: proveedor, concepto, importe.» `proveedor`: la persona ya tiene elegido el proveedor de la lectura. Null si no hay nada. */
export function resumenRellenadoGasto(r: ResultadoLecturaGasto, proveedor: boolean): string | null {
  const partes = proveedor ? ['proveedor', ...r.rellenados] : r.rellenados
  return partes.length === 0 ? null : `Rellené: ${partes.join(', ')}.`
}

/** Una por dato que la persona tiene que escribir: «total. Posible: 350.00», «servicio o bien. No se pudo leer.» o «RNC del proveedor». */
export function lineasSinSeguridadGasto(r: ResultadoLecturaGasto): string[] {
  return lineasSinSeguridad(r)
}

/** El total leído (solo si es usable), para que la persona lo compare con el papel. Vacío si no hay. */
function totalLeido(l: LecturaGastoData): string {
  const total = evaluar(l?.campos?.total, esTotal, dos)
  return total.ok ? `Total leído: ${rd(total.valor)}` : ''
}

/**
 * Por qué el importe no se rellenó (y qué se leyó), o el aviso del ITBIS impreso cuando sí se rellenó. Null si no hay nada que
 * decir: no se rellenó porque no se leyó (lo dicen las líneas de «sin seguridad») o las líneas del formulario se respetaron
 * (lo dice `textoLineasRespetadas`).
 */
export function textoMontosGasto(r: ResultadoLecturaGasto, l: LecturaGastoData): string | null {
  if (r.lineasRespetadas) return null
  switch (r.montos) {
    case 'rellenados': {
      // Un gasto menor (E43) no lleva ITBIS: el importe es el total completo. Si el papel trae uno, la persona tiene que saberlo.
      const itbis = evaluar(l?.campos?.itbis, esItbis, dos)
      return itbis.ok && itbis.valor > 0
        ? `El papel trae ITBIS (${rd(itbis.valor)}). Un gasto menor va sin ITBIS: puse el total completo como importe.`
        : null
    }
    case 'otros-cargos': {
      const leido = totalLeido(l)
      if (leido === '') return null
      const otros = esNumero(l?.cuadre?.otros_cargos) ? l.cuadre.otros_cargos : 0
      return `Este documento incluye otros cargos de ${rd(otros)} (propina legal, ISC u otros) que este formulario no separa, `
        + `así que no rellené el importe: escríbelo tú. ${leido}.`
    }
    case 'no-cuadran': {
      const leido = totalLeido(l)
      return leido === '' ? null : `Las cifras del documento no cuadran entre sí, así que no rellené el importe: escríbelo tú. ${leido}.`
    }
    case 'cifra-invalida': {
      const leido = totalLeido(l)
      return leido === '' ? null : `Una de las cifras del documento no puede ser correcta, así que no rellené el importe: escríbelo tú. ${leido}.`
    }
    default:
      return null
  }
}

/** Cuando la persona ya había escrito en las líneas: no se tocaron, y lo leído se muestra como referencia. Null si se escribió la línea. */
export function textoLineasRespetadas(r: ResultadoLecturaGasto, l: LecturaGastoData): string | null {
  if (!r.lineasRespetadas) return null
  const partes: string[] = []
  const concepto = typeof l?.concepto === 'string' ? l.concepto.trim() : ''
  if (concepto !== '') partes.push(`Concepto leído: «${concepto}»`)
  const leido = totalLeido(l)
  if (leido !== '') partes.push(leido)
  const base = 'Ya hay algo escrito en las líneas del gasto, así que no las toqué.'
  return partes.length === 0 ? base : `${base} ${partes.join(' · ')}.`
}
