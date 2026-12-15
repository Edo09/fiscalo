// Lectura de una factura por foto (spec api-gratex docs/specs/lectura-factura-foto.md, entrega B).
//
// El servidor lee la foto y da los HECHOS de cada dato: su valor, la confianza que declara el modelo (alta, media o baja),
// si pasó las reglas del servidor (RNC, e-NCF, fecha, montos) y si los montos cuadran entre sí. Qué de eso se vuelca al
// formulario de compra es política del front y vive aquí, como función pura: un dato dudoso, o que contaminaría el 606,
// NO se rellena; queda en blanco con una pista («Posible: …» o el motivo que dio el servidor).
//   · Un campo se rellena si es válido y su confianza es alta o media (con media sale «Revísalo»).
//   · El e-NCF y la fecha solo existen en el formulario de un comprobante recibido (E31, E33, E34): en un E41 o E47 el
//     número lo asigna la empresa.
//   · Un e-NCF usable de un recibido cambia el tipo del formulario (la compra abre en E41) y los montos se evalúan ya con
//     el tipo nuevo.
//   · Total e ITBIS solo en el modo «solo el total» de un E31, y solo si la factura no trae otros cargos (propina legal,
//     ISC…), las cifras cuadran y ninguna es imposible (un ITBIS mayor que el posible): el formulario no separa esos cargos y
//     entrarían en la base del 606, y un ITBIS en blanco vale 0.
//   · Lo que la lectura miró y dejó en blanco (o como estaba) lleva la marca «Escríbelo tú» en su campo (`paraEscribir`).
//   · «Tipo de Costos y Gastos» (campo 3 del 606) NUNCA: es una decisión fiscal de la persona.
//
// Lógica pura, sin React ni red: `scripts/test-lectura-factura.ts` la prueba en node. Por eso los imports de valor van por
// ruta relativa con `.ts` y los tipos con `import type` (como `montoTotal.ts`).
import type { GastoTipo } from '@/api/schemas/gasto'
import type { CampoLeido, LecturaFacturaData } from '@/api/types'
import { modoDeMonto } from './montoTotal.ts'

/** Sin la bandera de `GET /api/branding` en `true` no hay botón: cualquier otra cosa (ausente, null, texto) es apagada. */
export function lecturaFacturaActiva(b: { lectura_factura_foto?: boolean } | null | undefined): boolean {
  return b?.lectura_factura_foto === true
}

/** Lo que de hoy decide qué se rellena: el tipo del formulario y si se están detallando las líneas. */
export interface EstadoLectura {
  tipo: GastoTipo
  detallar: boolean
}

/** Los únicos campos del formulario que una lectura puede tocar. Nunca el «Tipo de Costos y Gastos». */
export interface CambiosLectura {
  tipo?: GastoTipo
  ncf?: string
  fecha?: string
  /** Con dos decimales, como se escribe en el campo. */
  totalTxt?: string
  itbisTxt?: string
  bienServicio?: 1 | 2
}
export type CamposLectura = Required<CambiosLectura>

/** Por qué los montos se rellenaron o no. `cifra-invalida`: una cifra se leyó y no puede ser (ver `aplicarLectura`). */
export type MotivoMontos = 'rellenados' | 'referencia' | 'no-cuadran' | 'cifra-invalida' | 'otros-cargos' | 'no-leidos'

/** Un dato que la persona tiene que escribir: lo que se alcanzó a leer (`posible`) o por qué el servidor no lo aceptó. */
export interface CampoSinSeguridad {
  campo: string
  posible: string | null
  motivo?: string
}

export interface ResultadoLectura {
  cambios: CambiosLectura
  /** Etiquetas en el orden del formulario: 'e-NCF', 'fecha', 'total', 'ITBIS', 'servicio o bien'. */
  rellenados: string[]
  /** Los rellenados que llevan «Revísalo». */
  revisar: string[]
  sinSeguridad: CampoSinSeguridad[]
  /**
   * Los campos del formulario que la lectura miró y no rellenó, en el orden del formulario: la persona los escribe y cada uno
   * lleva la marca «Escríbelo tú» mientras siga como estaba. Sin esto, un ITBIS en blanco (que en el 606 vale 0) o una fecha que
   * quedó en la de hoy parecerían leídos.
   */
  paraEscribir: string[]
  montos: MotivoMontos
  cambioTipo: boolean
  /** Solo dígitos (9 de RNC u 11 de cédula) y solo si el dato es usable. */
  rncProveedor: string | null
  /** Los del servidor, y la razón de no haber usado el e-NCF cuando el formulario no tiene ese campo. */
  avisos: string[]
}

/** Los tipos de un comprobante recibido: su formulario pide el e-NCF y la fecha (los propios los asigna la empresa). */
const RECIBIDOS = ['E31', 'E33', 'E34'] as const
type TipoRecibido = (typeof RECIBIDOS)[number]
const esRecibido = (t: string): boolean => (RECIBIDOS as readonly string[]).includes(t)

// Lo que el servidor ya validó se vuelve a comprobar aquí: una lectura mal formada nunca llega al formulario.
export const esTexto = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const esFecha = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
export const esNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
export const esTotal = (v: unknown): v is number => esNumero(v) && v > 0
export const esItbis = (v: unknown): v is number => esNumero(v) && v >= 0
export const esBienServicio = (v: unknown): v is 1 | 2 => v === 1 || v === 2

export type Evaluado<T> =
  | { ok: true; valor: T; revisar: boolean }
  | { ok: false; posible: string | null; motivo?: string }

/**
 * Usable = válido, con el tipo de valor esperado y confianza alta o media (media pide «Revísalo»). Cualquier otra confianza,
 * incluida una desconocida, no lo es. Lo que no es usable conserva su pista: lo legible con confianza baja como `posible`
 * (el servidor lo manda así; si algún día mandara el valor mismo con esa confianza, también se muestra solo como posible)
 * y el motivo por el que el servidor no lo aceptó.
 */
export function evaluar<T>(c: CampoLeido<T> | null | undefined, valeComo: (v: unknown) => v is T, mostrar: (v: T) => string): Evaluado<T> {
  const confianza = c?.confianza
  if (c && c.valido === true && valeComo(c.valor) && (confianza === 'alta' || confianza === 'media')) {
    return { ok: true, valor: c.valor, revisar: confianza === 'media' }
  }
  let posible: string | null = null
  if (c && c.valido === true) {
    const candidato: unknown = valeComo(c.posible) ? c.posible : c.valor
    if (valeComo(candidato)) posible = mostrar(candidato)
  }
  const motivo = typeof c?.motivo === 'string' && c.motivo.trim() !== '' ? c.motivo.trim() : undefined
  return motivo === undefined ? { ok: false, posible } : { ok: false, posible, motivo }
}

/** E31, E33 o E34 más diez dígitos: el único e-NCF que el formulario de compras sabe registrar. */
function tipoDeNcf(ncf: string): TipoRecibido | null {
  const m = /^E(31|33|34)\d{10}$/.exec(ncf.trim().toUpperCase())
  return m ? (`E${m[1]}` as TipoRecibido) : null
}

export const dos = (n: number): string => n.toFixed(2)
/** RD$ 1,180.00 (miles con coma y dos decimales, a mano: `Intl` cambia de un navegador a otro). */
export const rd = (n: number): string => `RD$ ${dos(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`

/** La línea de «sin seguridad» de un dato. Si resultara usable (quien llama ya lo descartó), no lleva pista. */
export const sinSeg = (campo: string, e: Evaluado<unknown>): CampoSinSeguridad => {
  if (e.ok) return { campo, posible: null }
  return e.motivo === undefined ? { campo, posible: e.posible } : { campo, posible: e.posible, motivo: e.motivo }
}

function avisoNcf(e: { posible: string | null; motivo?: string }): string {
  if (e.posible !== null) return `No usé el e-NCF de la foto: lo leí con poca seguridad (${e.posible}).`
  return e.motivo === undefined ? 'No usé el e-NCF de la foto.' : `No usé el e-NCF de la foto. ${e.motivo}`
}

/**
 * Qué cambia en el formulario con una lectura, y qué se le deja a la persona. No toca nada: devuelve los cambios y los
 * textos para que el panel los muestre, y `instantaneaDe` guarda cómo estaba todo para «Deshacer lectura».
 */
export function aplicarLectura(estado: EstadoLectura, lectura: LecturaFacturaData): ResultadoLectura {
  const campos: Partial<LecturaFacturaData['campos']> = lectura?.campos ?? {}
  const rnc = evaluar(campos.rnc_proveedor, esTexto, (t) => t)
  const ncfLeido = evaluar(campos.ncf, esTexto, (t) => t)
  const fecha = evaluar(campos.fecha, esFecha, (t) => t)
  const total = evaluar(campos.total, esTotal, dos)
  const itbis = evaluar(campos.itbis, esItbis, dos)
  const servicioOBien = evaluar(campos.bien_servicio, esBienServicio, (v) => (v === 1 ? 'bien' : 'servicio'))

  // Un e-NCF «válido» que no sea E31, E33 o E34 no se usa, ni para el tipo ni para el campo.
  const tipoLeido = ncfLeido.ok ? tipoDeNcf(ncfLeido.valor) : null
  const ncf: Evaluado<string> = ncfLeido.ok && tipoLeido === null ? { ok: false, posible: null } : ncfLeido

  const tipoFinal: GastoTipo = tipoLeido ?? estado.tipo
  const cambioTipo = tipoFinal !== estado.tipo
  const modo = modoDeMonto(tipoFinal, estado.detallar)

  const cambios: CambiosLectura = {}
  const rellenados: string[] = []
  const revisar: string[] = []
  const sinSeguridad: CampoSinSeguridad[] = []
  const avisos: string[] = Array.isArray(lectura?.avisos) ? lectura.avisos.filter(esTexto) : []
  const rellenar = (etiqueta: string, pedirRevision: boolean): void => {
    rellenados.push(etiqueta)
    if (pedirRevision) revisar.push(etiqueta)
  }

  if (cambioTipo) cambios.tipo = tipoFinal

  const digitos = rnc.ok ? rnc.valor.replace(/\D/g, '') : ''
  const rncProveedor = /^(\d{9}|\d{11})$/.test(digitos) ? digitos : null
  if (rncProveedor === null) sinSeguridad.push(sinSeg('RNC del proveedor', rnc))

  if (esRecibido(tipoFinal)) {
    if (ncf.ok) {
      cambios.ncf = ncf.valor.trim().toUpperCase()
      rellenar('e-NCF', ncf.revisar)
    } else {
      sinSeguridad.push(sinSeg('e-NCF', ncf))
    }
    if (fecha.ok) {
      cambios.fecha = fecha.valor
      rellenar('fecha', fecha.revisar)
    } else {
      sinSeguridad.push(sinSeg('fecha', fecha))
    }
  } else if (!ncf.ok) {
    // El formulario de un comprobante propio no tiene campo de e-NCF: sin esto la persona no sabría por qué el tipo no cambió.
    avisos.push(avisoNcf(ncf))
  }

  // Montos. Primero se mira si hay algo que usar; después, el modo del formulario; después, si es seguro rellenarlos.
  const otrosCargos = esNumero(lectura?.cuadre?.otros_cargos) ? lectura.cuadre.otros_cargos : 0
  const estadoCuadre = lectura?.cuadre?.estado
  // Una cifra que se LEYÓ y no puede ser (el servidor lo dice con `cifra_invalida`: un ITBIS mayor que el posible, un total en
  // cero) deja en duda a la otra, y un ITBIS en blanco vale 0 en el 606: no se rellena ninguna. Un servidor que dice «cuadra» y
  // manda una cifra inválida se contradice: lo mismo. Lo que simplemente no se leyó (`sin_subtotal`) no entra aquí.
  const cifraImposible = estadoCuadre === 'cifra_invalida'
    || (estadoCuadre === 'cuadra' && (campos.total?.valido === false || campos.itbis?.valido === false))
  let montos: MotivoMontos
  if (!total.ok && !itbis.ok) montos = 'no-leidos'
  else if (modo === 'lineas') montos = 'referencia'
  else if (cifraImposible) montos = 'cifra-invalida'
  else if (otrosCargos > 0) montos = 'otros-cargos'
  else if (estadoCuadre !== 'cuadra' && estadoCuadre !== 'sin_subtotal') montos = 'no-cuadran'
  else montos = 'rellenados'

  if (modo === 'solo-total') {
    if (montos === 'rellenados') {
      // Sin subtotal impreso no hay con qué comprobarlos: se rellenan, pero siempre con «Revísalo».
      const sinComprobar = estadoCuadre === 'sin_subtotal'
      if (total.ok) {
        cambios.totalTxt = dos(total.valor)
        rellenar('total', total.revisar || sinComprobar)
      } else {
        sinSeguridad.push(sinSeg('total', total))
      }
      if (itbis.ok) {
        cambios.itbisTxt = dos(itbis.valor)
        rellenar('ITBIS', itbis.revisar || sinComprobar)
      } else {
        sinSeguridad.push(sinSeg('ITBIS', itbis))
      }
    } else if (montos === 'no-leidos') {
      sinSeguridad.push(sinSeg('total', total), sinSeg('ITBIS', itbis))
    } else if (montos === 'cifra-invalida') {
      // La cifra que no sirve dice por qué (su motivo); la que sí se leyó bien la nombra `textoMontos`, sin rellenarla.
      if (!total.ok) sinSeguridad.push(sinSeg('total', total))
      if (!itbis.ok) sinSeguridad.push(sinSeg('ITBIS', itbis))
    }
    // Con otros cargos o cifras que no cuadran no se rellena ninguno y tampoco se marca como «sin seguridad»: lo explica
    // `textoMontos`.
    if (servicioOBien.ok) {
      cambios.bienServicio = servicioOBien.valor
      rellenar('servicio o bien', servicioOBien.revisar)
    } else {
      sinSeguridad.push(sinSeg('servicio o bien', servicioOBien))
    }
  }

  // Todo campo del formulario que la lectura miró y no rellenó (en el orden del formulario): la marca «Escríbelo tú».
  const paraEscribir: string[] = []
  if (esRecibido(tipoFinal)) {
    if (cambios.ncf === undefined) paraEscribir.push('e-NCF')
    if (cambios.fecha === undefined) paraEscribir.push('fecha')
  }
  if (modo === 'solo-total') {
    if (cambios.totalTxt === undefined) paraEscribir.push('total')
    if (cambios.itbisTxt === undefined) paraEscribir.push('ITBIS')
    if (cambios.bienServicio === undefined) paraEscribir.push('servicio o bien')
  }

  return { cambios, rellenados, revisar, sinSeguridad, paraEscribir, montos, cambioTipo, rncProveedor, avisos }
}

/** «Rellené: proveedor, e-NCF, total.» `proveedor`: la persona ya tiene elegido el proveedor de la lectura. Null si no hay nada. */
export function resumenRellenado(r: ResultadoLectura, proveedor: boolean): string | null {
  const partes = proveedor ? ['proveedor', ...r.rellenados] : r.rellenados
  return partes.length === 0 ? null : `Rellené: ${partes.join(', ')}.`
}

/** Una por dato que la persona tiene que escribir: «fecha. Posible: 2026-12-10», «ITBIS. La fecha es futura.» o «ITBIS». */
export function lineasSinSeguridad(r: Pick<ResultadoLectura, 'sinSeguridad'>): string[] {
  return r.sinSeguridad.map((s) => {
    if (s.posible !== null) return `${s.campo}. Posible: ${s.posible}`
    return s.motivo === undefined ? s.campo : `${s.campo}. ${s.motivo}`
  })
}

/** Lo leído de total e ITBIS (solo lo usable), para que la persona lo compare con el papel. */
function montosLeidos(l: LecturaFacturaData): string {
  const partes: string[] = []
  const total = evaluar(l?.campos?.total, esTotal, dos)
  const itbis = evaluar(l?.campos?.itbis, esItbis, dos)
  if (total.ok) partes.push(`Total leído: ${rd(total.valor)}`)
  if (itbis.ok) partes.push(`ITBIS leído: ${rd(itbis.valor)}`)
  return partes.join(' · ')
}

/** Por qué total e ITBIS no se rellenaron (y qué se leyó). Null si se rellenaron o si «sin seguridad» ya lo dice todo. */
export function textoMontos(r: ResultadoLectura, l: LecturaFacturaData): string | null {
  const leidos = montosLeidos(l)
  if (leidos === '') return null
  switch (r.montos) {
    case 'referencia':
      return `${leidos}. Es solo de referencia: este comprobante se registra con su detalle de líneas.`
    case 'otros-cargos': {
      const otros = esNumero(l?.cuadre?.otros_cargos) ? l.cuadre.otros_cargos : 0
      return `Esta factura incluye otros cargos de ${rd(otros)} (propina legal, ISC u otros) que este formulario no separa, `
        + `así que no rellené el total ni el ITBIS: escríbelos tú. ${leidos}.`
    }
    case 'no-cuadran':
      return `Las cifras de la factura no cuadran entre sí, así que no rellené el total ni el ITBIS: escríbelos tú. ${leidos}.`
    case 'cifra-invalida':
      return `Una de las cifras de la factura no puede ser correcta, así que no rellené el total ni el ITBIS: escríbelos tú. ${leidos}.`
    default:
      return null
  }
}

/** Los valores de hoy de SOLO los campos que `cambios` toca: lo que «Deshacer lectura» devuelve. */
export function instantaneaDe(actual: CamposLectura, cambios: CambiosLectura): CambiosLectura {
  const salida: Record<string, unknown> = {}
  for (const k of Object.keys(cambios) as (keyof CambiosLectura)[]) {
    if (cambios[k] !== undefined) salida[k] = actual[k]
  }
  return salida as CambiosLectura
}

/**
 * Cada `iniciar()` invalida a las lecturas anteriores y `cancelar()` a la actual: un resultado que llega tarde (la persona
 * canceló, o subió otra foto) solo se aplica si `vigente(n)`.
 */
export function crearGuardaLecturas(): { iniciar(): number; vigente(n: number): boolean; cancelar(): void } {
  let emitida = 0
  let actual = 0
  return {
    iniciar() {
      emitida += 1
      actual = emitida
      return actual
    },
    vigente(n) {
      return n > 0 && n === actual
    },
    cancelar() {
      actual = 0
    },
  }
}
