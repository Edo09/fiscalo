// Lectura de una factura por foto (spec api-gratex docs/specs/lectura-factura-foto.md, entrega B): lo que pasa con el formulario
// de la compra cuando llega una lectura, y lo que el aviso le cuenta a la persona.
//
//   · `aplicar` vuelca la lectura al formulario (solo lo que `aplicarLectura` permite), guarda cómo estaba cada campo tocado y
//     busca al proveedor por el RNC leído. Nunca crea un proveedor sola.
//   · `deshacer` devuelve el tipo y los campos tocados (y el proveedor, si la lectura lo eligió) a como estaban.
//   · Lo que llega tarde (el proveedor, un alta) solo cuenta si la lectura sigue siendo la vigente: otra foto, «Deshacer» o
//     cerrar el aviso la invalidan, y la persona que eligió a otro proveedor mientras tanto no lo pierde.
//   · `contenidoDelAviso` y `marcaDeCampo` son los textos y las marcas («leído de la foto», «Revísalo»): salen de aquí, no de
//     los componentes.
//
// Sin React ni red: el formulario entra como una «superficie» (leer los valores de hoy y ponerlos) y las consultas de
// proveedores por parámetro, así que `scripts/test-lectura-factura-pantalla.ts` lo prueba en node.
//
// El núcleo (`crearAplicador`) sirve a los dos formularios. Lo común es suyo: el orden de lo que pasa, la foto, el proveedor (buscarlo,
// elegirlo, agregarlo), lo que llega tarde y el aviso. Lo que cambia de un formulario a otro lo pone un PERFIL (`PerfilAplicador`):
// qué se calcula de la lectura, qué se vuelca y cómo se deshace. Sin perfil es el de la compra, el de siempre; «Registrar gasto» trae
// el suyo (`aplicadorDeLecturaGasto.ts`).
import type { GastoTipo } from '@/api/schemas/gasto'
import type { LecturaFacturaData } from '@/api/types'
import type { Proveedor } from '@/types/domain'
import {
  aplicarLectura, instantaneaDe, lineasSinSeguridad, resumenRellenado, textoMontos,
  type CambiosLectura, type CamposLectura, type ResultadoLectura,
} from './lecturaFactura.ts'
import { soloDigitos, type ProveedorLeido } from './proveedorDeLectura.ts'

/** Los valores de hoy del formulario que una lectura mira o toca. */
export interface EstadoFormulario {
  tipo: GastoTipo
  detallar: boolean
  ncf: string
  fecha: string
  totalTxt: string
  itbisTxt: string
  bienServicio: 1 | 2
  proveedor: Proveedor | null
}

/**
 * Cómo se pone cada dato en el formulario: los mismos `set…` que usa la persona al escribir (el tipo, por el mismo camino que el
 * selector). Ninguno es «Tipo de Costos y Gastos»: esa decisión fiscal nunca la toma una lectura.
 */
export interface PonerEnFormulario {
  tipo(valor: GastoTipo): void
  ncf(valor: string): void
  fecha(valor: string): void
  totalTxt(valor: string): void
  itbisTxt(valor: string): void
  bienServicio(valor: 1 | 2): void
  proveedor(valor: Proveedor | null): void
  /** Borra los errores en línea que dejó un intento de registrar: los campos acaban de cambiar. */
  limpiarErrores(): void
}

export interface SuperficieFormulario {
  estado: EstadoFormulario
  poner: PonerEnFormulario
}

/** Lo mínimo que el núcleo necesita de cualquier formulario: el proveedor de hoy, ponerlo y borrar los errores en línea. */
export interface SuperficieBase {
  estado: { proveedor: Proveedor | null }
  poner: { proveedor(valor: Proveedor | null): void; limpiarErrores(): void }
}

/**
 * Lo que cambia de un formulario a otro. `D` es la lectura, `R` su resultado (que trae el RNC leído), `V` los valores del formulario
 * al leer (para la marca «Escríbelo tú») y `S` la superficie del formulario.
 */
export interface PerfilAplicador<D, R extends { rncProveedor: string | null }, V, S extends SuperficieBase> {
  /**
   * Decide qué hacer con la lectura, guarda cómo estaba lo que va a tocar y lo vuelca. Devuelve el resultado, los valores de antes y
   * cómo deshacerlo: `deshacer` devuelve lo que el perfil tocó SIN el proveedor (el núcleo lo restaura después) y recibe la
   * superficie de ESE momento, no la de `aplicar`: los `set…` de un formulario se rehacen en cada render.
   */
  aplicar(lectura: D, superficie: S): { resultado: R; valoresAlLeer: V; deshacer(superficie: S): void }
  /** Justo después de que el núcleo pone en el formulario un proveedor leído (al encontrarlo entre los propios y al agregarlo). */
  alElegirProveedor?(superficie: S): void
  /** Donde el núcleo olvida lo de la lectura: al deshacer, al cerrar el aviso y al salir de la página. */
  olvidar?(): void
}

export interface DepsAplicador {
  /** Quién es el proveedor de ese RNC (propio, solo de la DGII o ninguno consultable). Nunca lanza. */
  resolverProveedor(rnc: string): Promise<ProveedorLeido>
  /** Crea el proveedor y lo devuelve ya con la forma del formulario. Lanza con un texto para la persona si falla. */
  crearProveedor(nombre: string, rnc: string): Promise<Proveedor>
  crearUrl(archivo: Blob): string
  revocarUrl(url: string): void
}

/** Lo que el aviso muestra de la lectura vigente. Sin argumentos es la de la compra. */
export interface LecturaAplicada<D = LecturaFacturaData, R = ResultadoLectura, V = CamposLectura> {
  data: D
  resultado: R
  /** Los campos del formulario como estaban cuando llegó la lectura: la marca «Escríbelo tú» sale mientras el campo siga así. */
  valoresAlLeer: V
  /** `blob:` de la foto que se mandó, para «Ver foto». Vive en el navegador hasta que se cierra el aviso o se sale. */
  fotoUrl: string
  /** Lo que se averiguó del RNC leído. Null mientras se busca y si no había un RNC usable. */
  proveedor: ProveedorLeido | null
  buscando: boolean
  /** La lectura eligió al proveedor en el formulario (uno propio, y la persona no había elegido otro mientras tanto). */
  proveedorElegido: boolean
  agregando: boolean
  errorAgregar: string | null
}

export interface Aplicador<D = LecturaFacturaData> {
  aplicar(lectura: D, archivo: Blob): void
  deshacer(): void
  /** Cierra el aviso y deja lo rellenado. Ya no se puede deshacer. */
  descartar(): void
  /** Al salir de la página: libera la foto y descarta lo pendiente, sin avisar a una pantalla que ya no está. */
  liberar(): void
  agregarProveedor(): Promise<void>
}

export const TEXTO_FALLO_AGREGAR = 'No se pudo agregar el proveedor. Inténtalo de nuevo o créalo en Proveedores.'
const MOTIVO_BUSQUEDA_ROTA = 'No se pudo consultar la DGII ahora. Elige el proveedor a mano.'

/** Pone en el formulario lo que `cambios` trae (solo eso). Un texto vacío también cuenta: es lo que «Deshacer» devuelve. */
export function volcarCambios(cambios: CambiosLectura, poner: PonerEnFormulario): void {
  if (cambios.tipo !== undefined) poner.tipo(cambios.tipo)
  if (cambios.ncf !== undefined) poner.ncf(cambios.ncf)
  if (cambios.fecha !== undefined) poner.fecha(cambios.fecha)
  if (cambios.totalTxt !== undefined) poner.totalTxt(cambios.totalTxt)
  if (cambios.itbisTxt !== undefined) poner.itbisTxt(cambios.itbisTxt)
  if (cambios.bienServicio !== undefined) poner.bienServicio(cambios.bienServicio)
}

const camposDe = (e: EstadoFormulario): CamposLectura => ({
  tipo: e.tipo, ncf: e.ncf, fecha: e.fecha, totalTxt: e.totalTxt, itbisTxt: e.itbisTxt, bienServicio: e.bienServicio,
})

const textoDeError = (error: unknown, respaldo: string): string => {
  const mensaje = error instanceof Error ? error.message.trim() : ''
  return mensaje === '' ? respaldo : mensaje
}

/**
 * El perfil de la compra, el de siempre: `aplicarLectura` decide qué cambia, `volcarCambios` lo pone y la instantánea de lo que se
 * toca devuelve el formulario a como estaba. Lleva su `antes` en una variable de cierre: un aplicador por formulario.
 */
function perfilCompra(): PerfilAplicador<LecturaFacturaData, ResultadoLectura, CamposLectura, SuperficieFormulario> {
  let antes: CambiosLectura = {}
  return {
    aplicar(lectura, { estado, poner }) {
      const resultado = aplicarLectura({ tipo: estado.tipo, detallar: estado.detallar }, lectura)
      // Cómo estaba el formulario ANTES de volcar nada: sirve a «Deshacer» y a la marca «Escríbelo tú».
      const alLeer = camposDe(estado)
      antes = instantaneaDe(alLeer, resultado.cambios)
      volcarCambios(resultado.cambios, poner)
      return { resultado, valoresAlLeer: alLeer, deshacer: (ahora) => volcarCambios(antes, ahora.poner) }
    },
    olvidar() {
      antes = {}
    },
  }
}

/** El de la compra: con tres argumentos es el aplicador de siempre. */
export function crearAplicador(
  deps: DepsAplicador,
  alCambiar: (lectura: LecturaAplicada | null) => void,
  superficie: () => SuperficieFormulario,
): Aplicador
/** Con un perfil propio (el de «Registrar gasto»): el núcleo es el mismo y solo cambia lo que el perfil decide, vuelca y deshace. */
export function crearAplicador<D, R extends { rncProveedor: string | null }, V, S extends SuperficieBase>(
  deps: DepsAplicador,
  alCambiar: (lectura: LecturaAplicada<D, R, V> | null) => void,
  superficie: () => S,
  perfil: PerfilAplicador<D, R, V, S>,
): Aplicador<D>
export function crearAplicador<D, R extends { rncProveedor: string | null }, V, S extends SuperficieBase>(
  deps: DepsAplicador,
  alCambiar: (lectura: LecturaAplicada<D, R, V> | null) => void,
  superficie: () => S,
  perfil?: PerfilAplicador<D, R, V, S>,
): Aplicador<D> {
  // Sin perfil es el de la compra (la primera firma lo garantiza: D, R, V y S son los de la compra).
  const p = perfil ?? (perfilCompra() as unknown as PerfilAplicador<D, R, V, S>)
  let actual: LecturaAplicada<D, R, V> | null = null
  /** Número de la lectura vigente: lo que se pidió con otro número ya no cuenta. */
  let vuelta = 0
  /** Cómo deshace el perfil lo que volcó la lectura vigente (sin el proveedor, que es del núcleo). */
  let deshacerPerfil: ((superficie: S) => void) | null = null
  let proveedorAntes: Proveedor | null = null
  /** La lectura cambió el proveedor del formulario: solo entonces «Deshacer» lo devuelve. */
  let proveedorTocado = false
  let foto: string | null = null

  const publicar = (nueva: LecturaAplicada<D, R, V> | null): void => {
    actual = nueva
    alCambiar(nueva)
  }
  const soltarFoto = (): void => {
    if (foto !== null) deps.revocarUrl(foto)
    foto = null
  }
  const olvidar = (): void => {
    deshacerPerfil = null
    proveedorAntes = null
    proveedorTocado = false
    p.olvidar?.()
  }

  async function buscarProveedor(mia: number, rnc: string, idAlAplicar: string | null): Promise<void> {
    let encontrado: ProveedorLeido
    try {
      encontrado = await deps.resolverProveedor(rnc)
    } catch {
      encontrado = { tipo: 'sin-consulta', rnc, motivo: MOTIVO_BUSQUEDA_ROTA }
    }
    if (mia !== vuelta || actual === null) return
    let elegido = false
    if (encontrado.tipo === 'propio') {
      // Si la persona eligió a otro proveedor mientras se buscaba, no se le cambia.
      const ahora = superficie()
      if ((ahora.estado.proveedor?.id ?? null) === idAlAplicar) {
        ahora.poner.proveedor(encontrado.proveedor)
        proveedorTocado = true
        elegido = true
        p.alElegirProveedor?.(ahora)
      }
    }
    publicar({ ...actual, proveedor: encontrado, buscando: false, proveedorElegido: elegido })
  }

  return {
    aplicar(lectura, archivo) {
      const sup = superficie()
      soltarFoto()
      vuelta += 1
      const mia = vuelta
      proveedorAntes = sup.estado.proveedor
      proveedorTocado = false
      // El perfil decide, guarda cómo estaba lo que toca y lo vuelca; después, lo común.
      const hecho = p.aplicar(lectura, sup)
      deshacerPerfil = hecho.deshacer
      sup.poner.limpiarErrores()
      foto = deps.crearUrl(archivo)
      const rnc = hecho.resultado.rncProveedor
      publicar({
        data: lectura, resultado: hecho.resultado, valoresAlLeer: hecho.valoresAlLeer, fotoUrl: foto, proveedor: null,
        buscando: rnc !== null, proveedorElegido: false, agregando: false, errorAgregar: null,
      })
      if (rnc !== null) void buscarProveedor(mia, rnc, sup.estado.proveedor?.id ?? null)
    },

    deshacer() {
      if (actual === null) return
      const sup = superficie()
      vuelta += 1
      // Primero lo del perfil, después el proveedor (como siempre).
      deshacerPerfil?.(sup)
      if (proveedorTocado) sup.poner.proveedor(proveedorAntes)
      soltarFoto()
      olvidar()
      publicar(null)
    },

    descartar() {
      if (actual === null) return
      vuelta += 1
      soltarFoto()
      olvidar()
      publicar(null)
    },

    liberar() {
      vuelta += 1
      actual = null
      soltarFoto()
      olvidar()
    },

    async agregarProveedor() {
      const lectura = actual
      if (lectura === null || lectura.agregando || lectura.proveedor?.tipo !== 'dgii') return
      const mia = vuelta
      const { rnc, razonSocial } = lectura.proveedor
      publicar({ ...lectura, agregando: true, errorAgregar: null })
      let nuevo: Proveedor
      try {
        nuevo = await deps.crearProveedor(razonSocial, rnc)
      } catch (error) {
        if (mia !== vuelta || actual === null) return
        publicar({ ...actual, agregando: false, errorAgregar: textoDeError(error, TEXTO_FALLO_AGREGAR) })
        return
      }
      if (mia !== vuelta || actual === null) return
      const ahora = superficie()
      ahora.poner.proveedor(nuevo)
      proveedorTocado = true
      p.alElegirProveedor?.(ahora)
      publicar({
        ...actual, proveedor: { tipo: 'propio', proveedor: nuevo }, proveedorElegido: true, agregando: false, errorAgregar: null,
      })
    },
  }
}

// ---- Lo que ve la persona -------------------------------------------------------------------------------------------

export interface ProveedorEnAviso {
  tipo: 'buscando' | 'dgii' | 'sin-consulta' | 'propio-no-elegido'
  linea: string
  /** Se ofrece «Agregar a mis proveedores». */
  puedeAgregar: boolean
}

export interface ContenidoAviso {
  titulo: string
  resumen: string | null
  cambioTipo: string | null
  encabezadoSinSeguridad: string
  sinSeguridad: string[]
  montos: string | null
  avisos: string[]
  proveedor: ProveedorEnAviso | null
  /** El formulario muestra a un proveedor con otro RNC que la factura y la lectura no encontró al de la factura entre los propios. */
  proveedorDistinto: string | null
  nombreEnFactura: string | null
  quedan: string | null
  fotoUrl: string
}

export function bloqueProveedor<R extends { rncProveedor: string | null }>(l: LecturaAplicada<unknown, R, unknown>): ProveedorEnAviso | null {
  const rnc = l.resultado.rncProveedor
  if (l.buscando && rnc !== null) return { tipo: 'buscando', linea: `Buscando el proveedor (RNC ${rnc})…`, puedeAgregar: false }
  const p = l.proveedor
  if (p === null) return null
  switch (p.tipo) {
    case 'propio':
      return l.proveedorElegido
        ? null
        : {
          tipo: 'propio-no-elegido',
          linea: `El RNC ${rnc ?? p.proveedor.rnc} es de tu proveedor «${p.proveedor.nombre}». Dejé el que elegiste.`,
          puedeAgregar: false,
        }
    case 'dgii':
      return { tipo: 'dgii', linea: `RNC ${p.rnc} · ${p.razonSocial} (DGII). No está en tus proveedores.`, puedeAgregar: true }
    case 'sin-consulta':
      return { tipo: 'sin-consulta', linea: `RNC ${p.rnc}: ${p.motivo}`, puedeAgregar: false }
  }
}

/**
 * Si el formulario sigue mostrando a un proveedor con otro RNC que la factura (una segunda foto, o uno elegido antes) y la
 * lectura no encontró al de la factura entre los propios, se dice: de otro modo se registraría la compra a nombre de otro.
 * Se calcula con el proveedor de ahora, no con el de cuando se leyó: si la persona lo corrige, la advertencia desaparece.
 * Sin RNC leído, sin proveedor, o con un proveedor sin RNC guardado, no hay con qué comparar y no se advierte.
 */
export function advertenciaProveedor<R extends { rncProveedor: string | null }>(l: LecturaAplicada<unknown, R, unknown>, actual: Proveedor | null): string | null {
  const rnc = l.resultado.rncProveedor
  const tipo = l.proveedor?.tipo
  if (rnc === null || actual === null || (tipo !== 'dgii' && tipo !== 'sin-consulta')) return null
  const suyo = soloDigitos(actual.rnc)
  if (suyo === '' || suyo === soloDigitos(rnc)) return null
  return `El proveedor elegido («${actual.nombre}», RNC ${actual.rnc}) no es el de la factura (RNC ${rnc}).`
}

/** «Te quedan N lecturas este mes» solo cuando quedan pocas (10 o menos); cualquier otra cosa no se menciona. */
export function textoCupo(restantes: unknown): string | null {
  if (typeof restantes !== 'number' || !Number.isInteger(restantes) || restantes < 0 || restantes > 10) return null
  if (restantes === 0) return 'Esta fue tu última lectura de este mes.'
  return restantes === 1 ? 'Te queda 1 lectura este mes.' : `Te quedan ${restantes} lecturas este mes.`
}

export function contenidoDelAviso(l: LecturaAplicada, proveedorActual: Proveedor | null = null): ContenidoAviso {
  const r = l.resultado
  // `cambios.tipo` solo existe cuando la lectura cambia el tipo del formulario.
  const tipoNuevo = r.cambios.tipo
  const nombre = typeof l.data?.nombre_proveedor === 'string' ? l.data.nombre_proveedor.trim() : ''
  return {
    titulo: 'Leí la factura. Revisa cada dato contra el papel antes de registrar.',
    resumen: resumenRellenado(r, l.proveedorElegido),
    cambioTipo: tipoNuevo === undefined ? null : `Cambié el comprobante a ${tipoNuevo} porque el e-NCF leído es ${tipoNuevo}.`,
    encabezadoSinSeguridad: 'Sin seguridad (escríbelo tú):',
    sinSeguridad: lineasSinSeguridad(r),
    montos: textoMontos(r, l.data),
    avisos: r.avisos,
    proveedor: bloqueProveedor(l),
    proveedorDistinto: advertenciaProveedor(l, proveedorActual),
    nombreEnFactura: nombre === '' ? null : `En la factura dice: «${nombre}»`,
    quedan: textoCupo(l.data?.uso?.restantes),
    fotoUrl: l.fotoUrl,
  }
}

export type MarcaCampo = 'leido' | 'revisar' | 'escribir'

/** Lo que dice cada marca junto a la etiqueta del campo. */
export const TEXTO_MARCA: Record<MarcaCampo, string> = { revisar: 'Revísalo', leido: 'leído de la foto', escribir: 'Escríbelo tú' }

/** De qué campo de `cambios` habla cada etiqueta de `rellenados`. */
function claveDeEtiqueta(campo: string): keyof CambiosLectura | null {
  switch (campo) {
    case 'e-NCF': return 'ncf'
    case 'fecha': return 'fecha'
    case 'total': return 'totalTxt'
    case 'ITBIS': return 'itbisTxt'
    case 'servicio o bien': return 'bienServicio'
    default: return null
  }
}

/**
 * La marca de un campo del formulario mientras el aviso está a la vista: «Revísalo» si la lectura lo rellenó con confianza media
 * o sin con qué comprobarlo, «leído de la foto» si lo rellenó con confianza alta, «Escríbelo tú» si la lectura lo miró y lo dejó
 * para la persona y sigue como estaba al leer, nada en cualquier otro caso. `actual` es lo que el campo tiene hoy (el id del
 * proveedor, para el proveedor): en cuanto la persona lo cambia, deja de ser lo que dejó la lectura y la marca se va.
 */
export function marcaDeCampo(l: LecturaAplicada | null, campo: string, actual: unknown): MarcaCampo | null {
  if (l === null) return null
  if (campo === 'proveedor') {
    const p = l.proveedor
    return l.proveedorElegido && p?.tipo === 'propio' && actual === p.proveedor.id ? 'leido' : null
  }
  const clave = claveDeEtiqueta(campo)
  if (clave === null) return null
  const leido = l.resultado.cambios[clave]
  if (leido !== undefined) {
    if (leido !== actual) return null
    return l.resultado.revisar.includes(campo) ? 'revisar' : 'leido'
  }
  return l.resultado.paraEscribir.includes(campo) && l.valoresAlLeer[clave] === actual ? 'escribir' : null
}
