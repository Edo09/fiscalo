// Lectura de un ticket o recibo por foto al registrar un gasto (spec api-gratex docs/specs/lectura-factura-gastos.md, entrega B): lo
// que pasa con el formulario del gasto cuando llega una lectura, y lo que el aviso le cuenta a la persona.
//
// Es el PERFIL del gasto sobre el núcleo de `aplicadorDeLectura.ts` (que no cambia para la compra): el núcleo se ocupa de la foto, del
// proveedor (buscarlo, elegirlo, agregarlo), de lo que llega tarde y del orden de las cosas; este archivo decide qué se escribe, cómo
// se deshace y qué marcas y textos salen.
//
//   · Al aplicar escribe UNA línea (`aplicarLecturaGasto`, la función pura de `lecturaGasto.ts`) y recuerda cómo estaban las líneas.
//   · Un proveedor propio se elige y se enciende «Información del proveedor» (sin eso no viaja en el alta); «Deshacer lectura»
//     devuelve las líneas, esa casilla y el proveedor a como estaban, y deja las líneas que la persona agregó después de leer.
//   · La MEMORIA de lo que escribió la lectura (`ultimaEscrita`) deja que una segunda foto sustituya a la primera mientras la persona
//     no haya tocado la línea. Cerrar el aviso, deshacer o salir de la página la terminan: desde ahí las líneas son de la persona.
//   · La memoria del PROVEEDOR que eligió una lectura (`proveedorDeLectura`) sirve para advertir: una segunda foto que no lo confirma
//     (un ticket sin RNC) no se lo quita a la persona, pero el aviso dice que viene de la foto anterior. Termina donde la otra.
//
// Sin React ni red: el formulario entra como una «superficie» y las consultas de proveedores por parámetro, así que
// `scripts/test-lectura-gasto-pantalla.ts` lo prueba en node.
import type { LecturaGastoData } from '@/api/types'
import type { Proveedor } from '@/types/domain'
import {
  advertenciaProveedor, bloqueProveedor, crearAplicador, textoCupo,
  type Aplicador, type DepsAplicador, type LecturaAplicada, type MarcaCampo, type PerfilAplicador, type ProveedorEnAviso,
} from './aplicadorDeLectura.ts'
import { soloDigitos } from './proveedorDeLectura.ts'
import {
  aplicarLecturaGasto, lineasAlDeshacer, lineasSinSeguridadGasto, resumenRellenadoGasto, textoLineasRespetadas, textoMontosGasto,
  type LineaGasto, type LineaLeida, type ResultadoLecturaGasto,
} from './lecturaGasto.ts'

/** Los valores de hoy del formulario que una lectura mira o toca. */
export interface EstadoFormularioGasto {
  lineas: LineaGasto[]
  /** La casilla «Información del proveedor»: sin ella el proveedor no viaja en el alta. */
  conProveedor: boolean
  proveedor: Proveedor | null
}

/** Cómo se pone cada dato en el formulario: los mismos `set…` que usa la persona al escribir. */
export interface PonerEnFormularioGasto {
  /** Deja la línea leída como la única línea del formulario (con su id y sin producto) y devuelve ese id: «Deshacer lectura» la reconoce por él. */
  escribirLinea(linea: LineaLeida): number
  /** Pone estas líneas como las del formulario. */
  restaurarLineas(lineas: LineaGasto[]): void
  conProveedor(valor: boolean): void
  proveedor(valor: Proveedor | null): void
  /** Borra los errores en línea que dejó un intento de registrar: los campos acaban de cambiar. */
  limpiarErrores(): void
}

export interface SuperficieFormularioGasto {
  estado: EstadoFormularioGasto
  poner: PonerEnFormularioGasto
}

/** La primera línea del formulario como estaba al leer: la marca «Escríbelo tú» sale mientras la celda siga así. */
export interface ValoresGasto {
  description: string
  amount: number
  bien_servicio: 1 | 2
  /** El formulario ya mostraba al proveedor que eligió una lectura anterior y la persona no lo había cambiado. Solo está si es así. */
  proveedorDeAntes?: Proveedor
}

/** Las celdas de la primera línea que una lectura marca. */
type CeldaGasto = 'description' | 'amount' | 'bien_servicio'

export type LecturaAplicadaGasto = LecturaAplicada<LecturaGastoData, ResultadoLecturaGasto, ValoresGasto>

/**
 * El aplicador de un formulario de gasto. La memoria de lo escrito (`ultimaEscrita`) y la de «Información del proveedor» viven aquí:
 * un aplicador por formulario.
 */
export function crearAplicadorGasto(
  deps: DepsAplicador,
  alCambiar: (lectura: LecturaAplicadaGasto | null) => void,
  superficie: () => SuperficieFormularioGasto,
): Aplicador<LecturaGastoData> {
  /** Lo que escribió la última lectura mientras la persona no lo haya tocado; null si no hay o ya es de la persona. */
  let ultimaEscrita: LineaLeida | null = null
  /** La lectura vigente encendió «Información del proveedor» (estaba apagada): solo entonces «Deshacer» la apaga. */
  let conProveedorTocado = false
  /** El proveedor que puso la última lectura que lo eligió (o agregó), mientras no termine la memoria. Solo sirve para advertir. */
  let proveedorDeLectura: Proveedor | null = null
  /** El núcleo publica la lectura cada vez que cambia: de ahí se sabe qué proveedor puso (sin tocar el núcleo, que es de los dos formularios). */
  const publicar = (lectura: LecturaAplicadaGasto | null): void => {
    if (lectura !== null && lectura.proveedorElegido && lectura.proveedor?.tipo === 'propio') proveedorDeLectura = lectura.proveedor.proveedor
    alCambiar(lectura)
  }

  const perfil: PerfilAplicador<LecturaGastoData, ResultadoLecturaGasto, ValoresGasto, SuperficieFormularioGasto> = {
    aplicar(lectura, { estado, poner }) {
      const lineasAntes = estado.lineas
      const conProveedorAntes = estado.conProveedor
      const resultado = aplicarLecturaGasto({ lineas: lineasAntes, ultimaEscrita }, lectura)
      const primera = lineasAntes[0]
      // ¿Sigue en el formulario el proveedor que eligió una lectura anterior (la persona no lo cambió)? Solo entonces cuenta.
      const previo = proveedorDeLectura !== null && estado.proveedor?.id === proveedorDeLectura.id ? proveedorDeLectura : null
      if (previo === null) proveedorDeLectura = null // la persona lo cambió o lo quitó: desde ahí el proveedor es suyo
      const valoresAlLeer: ValoresGasto = {
        description: primera?.description ?? '', amount: primera?.amount ?? 0, bien_servicio: primera?.bien_servicio ?? 2,
        ...(previo === null ? {} : { proveedorDeAntes: previo }),
      }
      conProveedorTocado = false
      const escrita = resultado.linea
      const idEscrita = escrita === null ? null : poner.escribirLinea(escrita)
      if (escrita !== null) ultimaEscrita = escrita
      return {
        resultado,
        valoresAlLeer,
        // Con las superficies de AHORA (los `set…` de React se rehacen en cada render). El proveedor lo devuelve el núcleo después.
        deshacer: (ahora) => {
          if (idEscrita !== null) ahora.poner.restaurarLineas(lineasAlDeshacer(lineasAntes, ahora.estado.lineas, idEscrita))
          if (conProveedorTocado) ahora.poner.conProveedor(conProveedorAntes)
        },
      }
    },
    alElegirProveedor({ estado, poner }) {
      if (estado.conProveedor) return
      poner.conProveedor(true)
      conProveedorTocado = true
    },
    // Deshacer, cerrar el aviso y salir de la página: lo que escribió la lectura ya es de la persona.
    olvidar() {
      ultimaEscrita = null
      conProveedorTocado = false
      proveedorDeLectura = null
    },
  }
  return crearAplicador(deps, publicar, superficie, perfil)
}

// ---- Lo que ve la persona -------------------------------------------------------------------------------------------

export interface ContenidoAvisoGasto {
  titulo: string
  resumen: string | null
  encabezadoSinSeguridad: string
  sinSeguridad: string[]
  /** Por qué el importe no se rellenó (y qué se leyó), o el aviso del ITBIS impreso. */
  montos: string | null
  /** Las líneas del formulario eran de la persona y no se tocaron: lo leído queda como referencia. */
  lineas: string | null
  avisos: string[]
  proveedor: ProveedorEnAviso | null
  /** El formulario muestra a un proveedor con otro RNC que el papel y la lectura no encontró al del papel entre los propios. */
  proveedorDistinto: string | null
  nombreEnPapel: string | null
  quedan: string | null
  fotoUrl: string
}

/**
 * Una segunda foto (o la tercera…) no eligió a ningún proveedor y el formulario sigue mostrando al que eligió una lectura anterior,
 * que la persona no cambió: sin decirlo, el gasto se registraría con el proveedor de otro papel. Si la lectura trae un RNC distinto
 * ya lo advierte `advertenciaProveedor`; esta cubre lo que esa no puede comparar (un ticket sin RNC) y calla mientras se busca, si
 * la lectura lo confirma (lo elige de nuevo) o si su RNC es el del proveedor. Se calcula con el proveedor de ahora.
 */
export function advertenciaProveedorAnterior(l: LecturaAplicadaGasto, actual: Proveedor | null): string | null {
  const previo = l.valoresAlLeer.proveedorDeAntes
  if (previo === undefined || actual === null || actual.id !== previo.id) return null
  if (l.buscando || l.proveedorElegido) return null
  const rnc = l.resultado.rncProveedor
  if (rnc !== null && rnc === soloDigitos(actual.rnc)) return null
  const conRnc = actual.rnc.trim() === '' ? '' : `, RNC ${actual.rnc}`
  return `El proveedor elegido («${actual.nombre}»${conRnc}) viene de una foto anterior y esta no lo confirma. Revisa que sea el de este comprobante.`
}

export function contenidoDelAvisoGasto(l: LecturaAplicadaGasto, proveedorActual: Proveedor | null = null): ContenidoAvisoGasto {
  const r = l.resultado
  const nombre = typeof l.data?.nombre_proveedor === 'string' ? l.data.nombre_proveedor.trim() : ''
  return {
    titulo: 'Leí el comprobante. Revisa cada dato contra el papel antes de registrar.',
    resumen: resumenRellenadoGasto(r, l.proveedorElegido),
    encabezadoSinSeguridad: 'Sin seguridad (escríbelo tú):',
    sinSeguridad: lineasSinSeguridadGasto(r),
    montos: textoMontosGasto(r, l.data),
    lineas: textoLineasRespetadas(r, l.data),
    avisos: r.avisos,
    proveedor: bloqueProveedor(l),
    proveedorDistinto: advertenciaProveedor(l, proveedorActual) ?? advertenciaProveedorAnterior(l, proveedorActual),
    nombreEnPapel: nombre === '' ? null : `En el papel dice: «${nombre}»`,
    quedan: textoCupo(l.data?.uso?.restantes),
    fotoUrl: l.fotoUrl,
  }
}

/** Los campos del formulario del gasto que una lectura marca: tres celdas de la primera línea y el proveedor. */
export type CampoGasto = 'concepto' | 'importe' | 'servicio o bien' | 'proveedor'

/** De qué celda de la línea habla cada etiqueta. Sin `Record`: una etiqueta ajena (`constructor`…) no debe encontrar nada. */
function celdaDe(campo: string): CeldaGasto | null {
  switch (campo) {
    case 'concepto': return 'description'
    case 'importe': return 'amount'
    case 'servicio o bien': return 'bien_servicio'
    default: return null
  }
}

/**
 * La marca de un campo del formulario mientras el aviso está a la vista, con las mismas reglas y textos que la de la compra
 * (`TEXTO_MARCA`): «Revísalo» si la lectura lo escribió con confianza media, «leído de la foto» si lo escribió con confianza alta,
 * «Escríbelo tú» si la lectura lo miró y lo dejó para la persona y sigue como estaba al leer, nada en cualquier otro caso.
 * `actual` es lo que la celda tiene hoy (el id del proveedor, para el proveedor): en cuanto la persona lo cambia, la marca se va.
 */
export function marcaDeCampoGasto(l: LecturaAplicadaGasto | null, campo: CampoGasto, actual: unknown): MarcaCampo | null {
  if (l === null) return null
  if (campo === 'proveedor') {
    const p = l.proveedor
    return l.proveedorElegido && p?.tipo === 'propio' && actual === p.proveedor.id ? 'leido' : null
  }
  const celda = celdaDe(campo)
  if (celda === null) return null
  const r = l.resultado
  if (r.rellenados.includes(campo)) {
    if (r.linea?.[celda] !== actual) return null
    return r.revisar.includes(campo) ? 'revisar' : 'leido'
  }
  return r.paraEscribir.includes(campo) && l.valoresAlLeer[celda] === actual ? 'escribir' : null
}
