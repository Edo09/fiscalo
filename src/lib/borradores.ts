// Borradores locales: documentos a medio hacer que la persona guarda en ESTE equipo (el localStorage del navegador) y no en
// el servidor. Este módulo es el núcleo puro: el vocabulario, la forma de lo que se guarda por tipo de documento, los
// lectores que no se fían de lo guardado, el almacén (llega por parámetro y nunca lanza) y las reglas de fecha y de salida.
// Sin React ni `window` y solo imports de tipos: `node scripts/test-borradores.ts` lo carga sin compilar.
//
// OJO con el nombre: en el código viejo "borrador" es otra cosa, el relleno de una conversión (FacturaPrefill, la variable
// `borrador` de SimpleInvoiceFormView). Eso no se toca; aquí todo lo nuevo se llama BorradorGuardado, Contenido…, etc.
import type { CodigoModificacion, IndicadorFacturacion, TipoEcf } from '../api/schemas/factura.ts'
import type { Cliente } from '../types/domain.ts'
import type { AjustesFacturaForm } from '../features/invoices/ajustesFactura.ts'
import type { NumeroLista } from './listasPrecio.ts'

// ── Vocabulario ──────────────────────────────────────────────────────────────

/** Los documentos que admiten borrador; cada uno es un cubo aparte del almacén (clave `fiscalo.borradores.v1:<sesion>:<tipo>`). */
export const BORRADOR_KINDS = [
  'factura_ecf', 'factura_simple', 'cotizacion_gratex', 'cotizacion_estandar', 'cotizacion_ferreteria', 'conduce',
] as const
export type BorradorKind = (typeof BORRADOR_KINDS)[number]
export type KindCotizacion = 'cotizacion_gratex' | 'cotizacion_estandar' | 'cotizacion_ferreteria'

const KIND_DE_FORMATO: Record<'gratex' | 'estandar' | 'ferreteria', KindCotizacion> = {
  gratex: 'cotizacion_gratex', estandar: 'cotizacion_estandar', ferreteria: 'cotizacion_ferreteria',
}

/** El tipo de borrador de una cotización según el formato de cotización de la empresa. */
export function kindDeCotizacion(formato: 'gratex' | 'estandar' | 'ferreteria'): KindCotizacion {
  return KIND_DE_FORMATO[formato]
}

/** Cuántos borradores caben por clave (tipo de documento de una persona en una empresa). */
export const MAX_BORRADORES = 20
/** Lo más que puede pesar UN borrador: los bytes UTF-8 de su JSON (la ñ pesa dos). */
export const MAX_BYTES = 262144
export const PREFIJO_CLAVE = 'fiscalo.borradores.v1:'

/** Lo que se necesita de un `Storage` (un `localStorage` encaja tal cual; los tests pasan uno falso). */
export interface Almacen {
  getItem(k: string): string | null
  setItem(k: string, v: string): void
  removeItem(k: string): void
}

/** Por qué no se pudo guardar. */
export type MotivoFallo = 'grande' | 'limite' | 'lleno' | 'bloqueado'
export const TEXTO_MOTIVO: Record<MotivoFallo, string> = {
  grande: 'Este borrador es demasiado grande para guardarse en este equipo. Quita líneas o texto e inténtalo de nuevo.',
  limite: `Ya hay ${MAX_BORRADORES} borradores de este tipo en este equipo. Elimina alguno desde el listado e inténtalo de nuevo.`,
  lleno: 'No hay espacio en el navegador para guardar el borrador. Elimina borradores viejos o libera espacio.',
  bloqueado: 'Este navegador no permite guardar borradores (almacenamiento bloqueado o modo privado).',
}

// ── Lo que muestra y lo que guarda un borrador ───────────────────────────────

/** Lo que enseña una fila de la lista; `etiqueta` es, p. ej., el tipo de comprobante (E32). */
export interface Resumen {
  cliente: string | null
  total: number | null
  etiqueta: string | null
}

/** Un borrador tal como se guarda y se lista. `guardadoEn` son ms de época; `dia` es el 'YYYY-MM-DD' local del guardado. */
export interface BorradorGuardado<C> extends Resumen {
  id: string
  guardadoEn: number
  dia: string
  contenido: C
}

/** Lo que pide guardar: `id` null es un borrador nuevo; quien llama pasa `Date.now()` y `hoyLocal()` (esto no lee el reloj). */
export interface EntradaBorrador<C> {
  id: string | null
  contenido: C
  resumen: Resumen
  ahora: number
  hoy: string
}

export type ResultadoGuardar<C> = { ok: true; borrador: BorradorGuardado<C> } | { ok: false; motivo: MotivoFallo }

// ── El contenido de cada tipo: lo que el formulario necesita para volver a armarse ───────────────────────────────
// Las líneas son estructuralmente idénticas a la `Linea` de su formulario (InvoiceFormView, SimpleInvoiceFormView,
// CotizacionFormView) y a `LineaFerreteriaForm` (formatos/ferreteria/schema.ts): si una cambia y la otra no, el error de
// tipos sale donde el formulario arma su contenido. El cliente se guarda entero.

export interface LineaEcf {
  id: number
  prodId: string
  nombre: string
  descripcion: string
  cant: number
  precio: number
  desc: number
  indFact: IndicadorFacturacion
  unidadMedida: number
  tipoItem: 'Bien' | 'Servicio'
  /** Retención de ISR en % (E31, línea de servicio); 0 = sin retención. */
  isr: number
}

export interface LineaSimple {
  id: number
  prodId: string
  descripcion: string
  cantidad: number
  precio: number
  desc: number
  unidadMedida: number | null
}

export interface LineaGratex {
  id: number
  description: string
  quantity: number
  amount: number
}

export interface LineaFerreteria {
  id: number
  prodId: string
  descripcion: string
  cantidad: number
  precio: number
  indFact: IndicadorFacturacion
  unidadMedida: number
  tipoItem: 'Bien' | 'Servicio'
}

export interface ContenidoEcf {
  cliente: Cliente | null
  tipo: TipoEcf
  referencia: { codigo: CodigoModificacion | ''; razon: string; originalENcf: string }
  metodo: string
  precioConItbis: boolean
  obs: string
  lineas: LineaEcf[]
}

export interface ContenidoSimple {
  cliente: Cliente | null
  clienteLibre: string
  metodo: string
  fecha: string
  lineas: LineaSimple[]
  /**
   * Cargos y abonos (solo una empresa con la hoja de Ferretería los captura). Opcional y sin la llave cuando no hay: un borrador
   * guardado antes de que existieran sigue siendo válido y se lee igual.
   */
  ajustes?: AjustesFacturaForm
}

export interface ContenidoGratex {
  formato: 'gratex'
  cliente: Cliente | null
  enviarCorreo: boolean
  lineas: LineaGratex[]
}

export interface ContenidoEstandar {
  formato: 'estandar'
  cliente: Cliente | null
  clienteLibre: string
  fecha: string
  descuento: number
  notas: string
  enviarCorreo: boolean
  lineas: LineaFerreteria[]
}

export interface ContenidoFerreteria {
  formato: 'ferreteria'
  cliente: Cliente | null
  clienteLibre: string
  fecha: string
  ajustes: { cargosBancarios: number; manejoBancario: number; manoObra: number; abono: number; retencion: boolean; descuento: number }
  lineas: LineaFerreteria[]
}

export interface ContenidoConduce {
  cliente: Cliente | null
  clienteLibre: string
  fecha: string
  lineas: LineaFerreteria[]
}

export type ContenidoCotizacion = ContenidoGratex | ContenidoEstandar | ContenidoFerreteria

interface ContenidoPorKind {
  factura_ecf: ContenidoEcf
  factura_simple: ContenidoSimple
  cotizacion_gratex: ContenidoGratex
  cotizacion_estandar: ContenidoEstandar
  cotizacion_ferreteria: ContenidoFerreteria
  conduce: ContenidoConduce
}
/** El contenido que le toca a cada tipo de borrador. */
export type ContenidoDe<K extends BorradorKind> = ContenidoPorKind[K]

// ── Lectores: lo guardado no es de fiar (lo escribió otra versión, otra pestaña o la mano de alguien) ─────────────────

type Objeto = Record<string, unknown>
const esObjeto = (v: unknown): v is Objeto => typeof v === 'object' && v !== null && !Array.isArray(v)
/** Un texto; lo que no es texto es ''. */
const texto = (v: unknown): string => (typeof v === 'string' ? v : '')
/** Un número finito; lo que no lo es (texto, NaN, Infinity: `1e999` se lee como Infinity) es el defecto del campo. */
const numeroFinito = (v: unknown, porDefecto: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : porDefecto)
const entre = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n))
const noNegativo = (v: unknown): number => {
  const n = numeroFinito(v, 0)
  return n >= 0 ? n : 0
}
const enteroPositivo = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null)

/** ¿Es `v` un 'YYYY-MM-DD' que existe en el calendario? ('2026-02-30' no.) Sin `Date`: no depende de la zona horaria. */
function fechaReal(v: unknown): v is string {
  if (typeof v !== 'string') return false
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
  if (m === null) return false
  const anio = Number(m[1])
  const mes = Number(m[2])
  const dia = Number(m[3])
  if (mes < 1 || mes > 12 || dia < 1) return false
  const bisiesto = (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0
  const diasDelMes = mes === 2 ? (bisiesto ? 29 : 28) : [4, 6, 9, 11].includes(mes) ? 30 : 31
  return dia <= diasDelMes
}
const fechaLeida = (v: unknown): string => (fechaReal(v) ? v : '')

const listaDePrecio = (v: unknown): NumeroLista | null => (v === 1 || v === 2 || v === 3 || v === 4 ? v : null)
const indicador = (v: unknown): IndicadorFacturacion => (v === 1 || v === 2 || v === 3 || v === 4 ? v : 1)
const tipoItem = (v: unknown): 'Bien' | 'Servicio' => (v === 'Servicio' ? 'Servicio' : 'Bien')
/** La unidad DGII de una línea de factura o de Ferretería: un entero mayor que 0; si no, 43 (Unidad). */
const unidadDeLinea = (v: unknown): number => enteroPositivo(v) ?? 43

/**
 * El cliente guardado entero, o null. Hace falta un `id` (texto no vacío o entero positivo, que se guarda como texto) y un
 * `nombre` no vacío; si falta alguno no hay cliente, pero el borrador se sigue leyendo (sin cliente). El resto toma su defecto.
 */
function leerCliente(v: unknown): Cliente | null {
  if (!esObjeto(v)) return null
  const id = typeof v.id === 'string' ? v.id : typeof v.id === 'number' && Number.isInteger(v.id) && v.id > 0 ? String(v.id) : ''
  const nombre = texto(v.nombre)
  if (id === '' || nombre === '') return null
  const cliente: Cliente = {
    id,
    nombre,
    contacto: texto(v.contacto),
    tipo: texto(v.tipo),
    doc: texto(v.doc),
    email: texto(v.email),
    tel: texto(v.tel),
    ciudad: texto(v.ciudad),
    balance: numeroFinito(v.balance, 0),
    facturas: numeroFinito(v.facturas, 0),
    estado: texto(v.estado),
    desde: texto(v.desde),
    descuento: entre(numeroFinito(v.descuento, 0), 0, 100),
    permiteCredito: v.permiteCredito === true,
    listaPrecio: listaDePrecio(v.listaPrecio),
  }
  // `empresa` es opcional: sin texto, la clave no existe (no queda como undefined).
  if (typeof v.empresa === 'string') cliente.empresa = v.empresa
  return cliente
}

type LectorLinea<L> = (o: Objeto, i: number) => L

/** Las líneas: un arreglo cuyos elementos son todos objetos (si no, null y se descarta el borrador); sus ids pasan a ser 1..n. */
function leerLineas<L>(v: unknown, leerLinea: LectorLinea<L>): L[] | null {
  if (!Array.isArray(v)) return null
  const lineas: L[] = []
  for (let i = 0; i < v.length; i++) {
    const o: unknown = v[i]
    if (!esObjeto(o)) return null
    lineas.push(leerLinea(o, i))
  }
  return lineas
}

const leerLineaEcf: LectorLinea<LineaEcf> = (o, i) => ({
  id: i + 1,
  prodId: texto(o.prodId),
  nombre: texto(o.nombre),
  descripcion: texto(o.descripcion),
  cant: numeroFinito(o.cant, 1),
  precio: numeroFinito(o.precio, 0),
  desc: entre(numeroFinito(o.desc, 0), 0, 100),
  indFact: indicador(o.indFact),
  unidadMedida: unidadDeLinea(o.unidadMedida),
  tipoItem: tipoItem(o.tipoItem),
  // Un borrador de antes de existir la retención no trae el campo: sin retención.
  isr: entre(numeroFinito(o.isr, 0), 0, 100),
})

const leerLineaSimple: LectorLinea<LineaSimple> = (o, i) => ({
  id: i + 1,
  prodId: texto(o.prodId),
  descripcion: texto(o.descripcion),
  cantidad: numeroFinito(o.cantidad, 1),
  precio: numeroFinito(o.precio, 0),
  desc: entre(numeroFinito(o.desc, 0), 0, 100),
  unidadMedida: enteroPositivo(o.unidadMedida),
})

const leerLineaGratex: LectorLinea<LineaGratex> = (o, i) => ({
  id: i + 1,
  description: texto(o.description),
  quantity: numeroFinito(o.quantity, 1),
  amount: numeroFinito(o.amount, 0),
})

const leerLineaFerreteria: LectorLinea<LineaFerreteria> = (o, i) => ({
  id: i + 1,
  prodId: texto(o.prodId),
  descripcion: texto(o.descripcion),
  cantidad: numeroFinito(o.cantidad, 1),
  precio: numeroFinito(o.precio, 0),
  indFact: indicador(o.indFact),
  unidadMedida: unidadDeLinea(o.unidadMedida),
  tipoItem: tipoItem(o.tipoItem),
})

/** Lo que comparten los seis contenidos: el cliente y las líneas (null si las líneas no sirven: no hay borrador). */
function leerBase<L>(o: Objeto, leerLinea: LectorLinea<L>): { cliente: Cliente | null; lineas: L[] } | null {
  const lineas = leerLineas(o.lineas, leerLinea)
  return lineas === null ? null : { cliente: leerCliente(o.cliente), lineas }
}

// Los tipos que el formulario en blanco emite (E41, E43 y E47 no): un borrador con otro tipo no se puede reabrir.
const TIPOS_ECF: readonly TipoEcf[] = ['31', '32', '33', '34', '44', '45', '46']
const CODIGOS_MODIFICACION: readonly CodigoModificacion[] = ['1', '2', '3', '4', '5']

const LECTORES: { [K in BorradorKind]: (o: Objeto) => ContenidoDe<K> | null } = {
  factura_ecf: (o) => {
    const base = leerBase(o, leerLineaEcf)
    const tipo = TIPOS_ECF.find((t) => t === o.tipo)
    if (base === null || tipo === undefined) return null
    const ref: Objeto = esObjeto(o.referencia) ? o.referencia : {}
    return {
      cliente: base.cliente,
      tipo,
      referencia: {
        codigo: CODIGOS_MODIFICACION.find((c) => c === ref.codigo) ?? '',
        razon: texto(ref.razon),
        originalENcf: texto(ref.originalENcf),
      },
      metodo: texto(o.metodo),
      precioConItbis: o.precioConItbis === true,
      obs: texto(o.obs),
      lineas: base.lineas,
    }
  },
  factura_simple: (o) => {
    const base = leerBase(o, leerLineaSimple)
    if (base === null) return null
    const contenido: ContenidoSimple = {
      cliente: base.cliente, clienteLibre: texto(o.clienteLibre), metodo: texto(o.metodo), fecha: fechaLeida(o.fecha), lineas: base.lineas,
    }
    // La llave `ajustes` solo existe si el borrador la traía y es un objeto: así uno viejo se lee exactamente igual que antes.
    if (esObjeto(o.ajustes)) {
      const aj = o.ajustes
      contenido.ajustes = {
        cargosBancarios: noNegativo(aj.cargosBancarios),
        manejoBancario: noNegativo(aj.manejoBancario),
        manoObra: noNegativo(aj.manoObra),
        abono: noNegativo(aj.abono),
        retencion: aj.retencion === true,
      }
    }
    return contenido
  },
  cotizacion_gratex: (o) => {
    const base = leerBase(o, leerLineaGratex)
    if (o.formato !== 'gratex' || base === null) return null
    return { formato: 'gratex', cliente: base.cliente, enviarCorreo: o.enviarCorreo === true, lineas: base.lineas }
  },
  cotizacion_estandar: (o) => {
    const base = leerBase(o, leerLineaFerreteria)
    if (o.formato !== 'estandar' || base === null) return null
    return {
      formato: 'estandar',
      cliente: base.cliente,
      clienteLibre: texto(o.clienteLibre),
      fecha: fechaLeida(o.fecha),
      descuento: noNegativo(o.descuento),
      notas: texto(o.notas),
      enviarCorreo: o.enviarCorreo === true,
      lineas: base.lineas,
    }
  },
  cotizacion_ferreteria: (o) => {
    const base = leerBase(o, leerLineaFerreteria)
    if (o.formato !== 'ferreteria' || base === null) return null
    const aj: Objeto = esObjeto(o.ajustes) ? o.ajustes : {}
    return {
      formato: 'ferreteria',
      cliente: base.cliente,
      clienteLibre: texto(o.clienteLibre),
      fecha: fechaLeida(o.fecha),
      ajustes: {
        cargosBancarios: noNegativo(aj.cargosBancarios),
        manejoBancario: noNegativo(aj.manejoBancario),
        manoObra: noNegativo(aj.manoObra),
        abono: noNegativo(aj.abono),
        retencion: aj.retencion === true,
        descuento: noNegativo(aj.descuento),
      },
      lineas: base.lineas,
    }
  },
  conduce: (o) => {
    const base = leerBase(o, leerLineaFerreteria)
    if (base === null) return null
    return { cliente: base.cliente, clienteLibre: texto(o.clienteLibre), fecha: fechaLeida(o.fecha), lineas: base.lineas }
  },
}

/**
 * El contenido de un borrador del tipo `kind`, saneado, o null si no sirve: no es un objeto, sus líneas no son un arreglo de
 * objetos, el formato de una cotización no es el de su tipo o el tipo de e-CF no es uno de los que se emiten. Siempre un
 * objeto nuevo: nunca devuelve el que recibe.
 */
export function leerContenido<K extends BorradorKind>(kind: K, raw: unknown): ContenidoDe<K> | null {
  return esObjeto(raw) ? LECTORES[kind](raw) : null
}

// ── Almacén ──────────────────────────────────────────────────────────────────
// Toda función recibe `almacen` y `sesion`; si falta cualquiera de los dos es como no tener almacén. Ninguna lanza: el
// almacén puede estar bloqueado, lleno, corrupto o ausente y el formulario sigue funcionando.

type UsuarioSesion = { id: number; email?: string | null; empresa?: { id: number } | null }

/** Quién es la sesión para las claves: el correo recortado y en minúsculas, si no `u<id>`, más `@<empresa>` si tiene empresa. */
export function claveSesion(u: UsuarioSesion | null | undefined): string | null {
  if (!u) return null
  const correo = typeof u.email === 'string' ? u.email.trim().toLowerCase() : ''
  const base = correo !== '' ? correo : `u${u.id}`
  return u.empresa ? `${base}@${u.empresa.id}` : base
}

export function claveAlmacen(sesion: string, kind: BorradorKind): string {
  return `${PREFIJO_CLAVE}${sesion}:${kind}`
}

/** Los elementos de un cubo si su sobre es `{"v":1,"items":[…]}`; si no (no es JSON, otra versión, otra forma), ninguno. */
function itemsDelSobre(raw: string | null): unknown[] {
  if (raw === null) return []
  let sobre: unknown
  try {
    sobre = JSON.parse(raw)
  } catch {
    return []
  }
  return esObjeto(sobre) && sobre.v === 1 && Array.isArray(sobre.items) ? sobre.items : []
}

/** Un elemento del cubo, o null si le falta el id, la hora o un contenido que se pueda leer. El contenido sale saneado. */
function leerItem<K extends BorradorKind>(kind: K, it: unknown): BorradorGuardado<ContenidoDe<K>> | null {
  if (!esObjeto(it)) return null
  const { id, guardadoEn } = it
  if (typeof id !== 'string' || id === '') return null
  if (typeof guardadoEn !== 'number' || !Number.isFinite(guardadoEn)) return null
  const contenido = leerContenido(kind, it.contenido)
  if (contenido === null) return null
  return {
    id,
    guardadoEn,
    dia: fechaLeida(it.dia),
    cliente: typeof it.cliente === 'string' ? it.cliente : null,
    total: typeof it.total === 'number' && Number.isFinite(it.total) ? it.total : null,
    etiqueta: typeof it.etiqueta === 'string' ? it.etiqueta : null,
    contenido,
  }
}

/**
 * Los borradores legibles de un cubo, en el orden en que están guardados. Un cubo corrupto o ausente es []; pero si el
 * almacén ni se deja leer es null, que NO es lo mismo: nadie debe escribir encima de lo que no pudo leer.
 */
function leerCubo<K extends BorradorKind>(almacen: Almacen, clave: string, kind: K): BorradorGuardado<ContenidoDe<K>>[] | null {
  let raw: string | null
  try {
    raw = almacen.getItem(clave)
  } catch {
    return null
  }
  const borradores: BorradorGuardado<ContenidoDe<K>>[] = []
  for (const it of itemsDelSobre(raw)) {
    const b = leerItem(kind, it)
    if (b !== null) borradores.push(b)
  }
  return borradores
}

/** Los borradores de la persona para este tipo, el más reciente primero. Sin almacén, sin sesión o con el almacén roto: []. */
export function listarBorradores<K extends BorradorKind>(
  almacen: Almacen | null, sesion: string | null, kind: K,
): BorradorGuardado<ContenidoDe<K>>[] {
  if (!almacen || !sesion) return []
  const borradores = leerCubo(almacen, claveAlmacen(sesion, kind), kind) ?? []
  return borradores.sort((a, b) => b.guardadoEn - a.guardadoEn)
}

export function leerBorrador<K extends BorradorKind>(
  almacen: Almacen | null, sesion: string | null, kind: K, id: string,
): BorradorGuardado<ContenidoDe<K>> | null {
  return listarBorradores(almacen, sesion, kind).find((b) => b.id === id) ?? null
}

const nuevoId = (ahora: number): string => `${ahora.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
const bytesUtf8 = (s: string): number => new TextEncoder().encode(s).length

/** Cuota llena (el nombre del error cambia según el navegador) = lleno; cualquier otra cosa que lance setItem = bloqueado. */
function motivoDeEscritura(err: unknown): MotivoFallo {
  const nombre = typeof err === 'object' && err !== null ? (err as { name?: unknown }).name : undefined
  return nombre === 'QuotaExceededError' || nombre === 'NS_ERROR_DOM_QUOTA_REACHED' ? 'lleno' : 'bloqueado'
}

/**
 * Guarda un borrador, nuevo (`id` null o vacío; un id que no está en el cubo también cuenta como nuevo y se respeta) o en su
 * sitio (`id` de uno que ya está). Las comprobaciones van en este orden: sin almacén o sesión → bloqueado; más de MAX_BYTES, o
 * un contenido que JSON no puede serializar (circular, BigInt, toJSON que lanza) → grande; uno nuevo con el cubo en
 * MAX_BORRADORES → limite; setItem que lanza → lleno (cuota) o bloqueado. Si el almacén ni se deja leer también es bloqueado
 * y no se escribe (no se sabe qué había). Reescribe el cubo solo con lo legible: lo ilegible se purga. Nunca lanza.
 */
export function guardarBorrador<K extends BorradorKind>(
  almacen: Almacen | null, sesion: string | null, kind: K, e: EntradaBorrador<ContenidoDe<K>>,
): ResultadoGuardar<ContenidoDe<K>> {
  if (!almacen || !sesion) return { ok: false, motivo: 'bloqueado' }
  const borrador: BorradorGuardado<ContenidoDe<K>> = {
    id: e.id || nuevoId(e.ahora),
    guardadoEn: e.ahora,
    dia: e.hoy,
    cliente: e.resumen.cliente,
    total: e.resumen.total,
    etiqueta: e.resumen.etiqueta,
    contenido: e.contenido,
  }
  let json: string
  try {
    json = JSON.stringify(borrador)
  } catch {
    // Referencia circular, BigInt, un toJSON que lanza o un texto tan enorme que JSON da "Invalid string length": no se puede guardar.
    return { ok: false, motivo: 'grande' }
  }
  if (bytesUtf8(json) > MAX_BYTES) return { ok: false, motivo: 'grande' }

  const clave = claveAlmacen(sesion, kind)
  const previos = leerCubo(almacen, clave, kind)
  if (previos === null) return { ok: false, motivo: 'bloqueado' }
  if (previos.length >= MAX_BORRADORES && !previos.some((b) => b.id === borrador.id)) return { ok: false, motivo: 'limite' }

  const items = [borrador, ...previos.filter((b) => b.id !== borrador.id)]
  try {
    almacen.setItem(clave, JSON.stringify({ v: 1, items }))
  } catch (err) {
    return { ok: false, motivo: motivoDeEscritura(err) }
  }
  return { ok: true, borrador }
}

/**
 * Quita un borrador; al quedar vacío el cubo se quita la clave. Eliminar el que no está no es un fallo (true, sin escribir).
 * Da false solo cuando no se pudo dejar hecho: la lectura o la escritura lanzó. Nunca lanza.
 */
export function eliminarBorrador(almacen: Almacen | null, sesion: string | null, kind: BorradorKind, id: string): boolean {
  if (!almacen || !sesion) return true
  const clave = claveAlmacen(sesion, kind)
  const previos = leerCubo(almacen, clave, kind)
  if (previos === null) return false
  const quedan = previos.filter((b) => b.id !== id)
  if (quedan.length === previos.length) return true
  try {
    if (quedan.length === 0) almacen.removeItem(clave)
    else almacen.setItem(clave, JSON.stringify({ v: 1, items: quedan }))
  } catch {
    return false
  }
  return true
}

// ── Reglas ───────────────────────────────────────────────────────────────────

/**
 * La fecha que lleva un borrador al reabrirlo. Si la fecha era la del día en que se guardó, era la que el formulario trae
 * por defecto y se reabre como hoy; si la persona escribió otra a propósito, se queda. Una fecha o un día que no existen
 * (vacíos, basura, 2026-13-45) dan hoy: jamás una fecha pasada por un dato roto.
 */
export function fechaAlReabrir(fecha: string, dia: string, hoy: string): string {
  return !fechaReal(fecha) || !fechaReal(dia) || fecha === dia ? hoy : fecha
}

/**
 * El aviso de salida del formulario e-CF. Una conversión (`!enBlanco`) conserva la regla de siempre: solo con la regla de
 * existencias (`estricto`), avisa con líneas y espera mientras emite. En blanco: con la regla avisa si hay líneas y se tocó
 * algo, y espera mientras emite; sin la regla avisa igual pero nunca durante una emisión, y no espera.
 */
export function avisoSalidaEcf(a: {
  enBlanco: boolean; estricto: boolean; hayLineas: boolean; sucio: boolean; emitiendo: boolean
}): { activo: boolean; ocupado: boolean } {
  if (!a.enBlanco) return { activo: a.estricto && a.hayLineas, ocupado: a.estricto && a.emitiendo }
  if (a.estricto) return { activo: a.hayLineas && a.sucio, ocupado: a.emitiendo }
  return { activo: a.hayLineas && a.sucio && !a.emitiendo, ocupado: false }
}

/** Las filas de borradores van solo en la primera página y sin filtro ni búsqueda: no son parte de lo que se pagina. */
export function mostrarBorradores(a: { pagina: number; hayFiltro: boolean }): boolean {
  return a.pagina === 1 && !a.hayFiltro
}

const dosCifras = (n: number): string => String(n).padStart(2, '0')

/**
 * La hora de guardado, en hora local: '3:45 p. m.'. Solo con los getters de Date (nada de Intl ni toLocale*): la salida es
 * idéntica en cualquier Node o navegador, con espacios normales. NaN (o fuera de rango) da ''.
 */
export function horaGuardado(ms: number): string {
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const h = d.getHours()
  return `${h % 12 || 12}:${dosCifras(d.getMinutes())} ${h < 12 ? 'a. m.' : 'p. m.'}`
}

/**
 * El día y la hora de guardado para la franja del borrador, en hora local: '07/12/2026 3:45 p. m.'. Con la misma regla de
 * `horaGuardado` (solo getters de Date, espacios normales); NaN (o fuera de rango) da ''. Las filas de los listados no la
 * usan: llevan el día con el formato de sus filas reales y, debajo, la `horaGuardado`.
 */
export function etiquetaGuardado(ms: number): string {
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const fecha = `${dosCifras(d.getDate())}/${dosCifras(d.getMonth() + 1)}/${String(d.getFullYear()).padStart(4, '0')}`
  return `${fecha} ${horaGuardado(ms)}`
}
