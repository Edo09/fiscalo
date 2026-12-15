// Lo de la pestaña "Avisos y bloqueo" de Cobros de tenants que no es React: las etiquetas de cada nivel de pago y de cada excepción, el borrador
// del formulario de los ajustes generales (qué se manda y cuándo se puede guardar), la confirmación de encender el bloqueo y el borrador de la
// excepción de una empresa.
// scripts/test-cobros-tenants.ts lo carga con `node` tal cual: imports de valor solo por ruta relativa con .ts; lo de '@/…' va solo como
// `import type`, que Node borra.
import type {
  EmpresaPolitica, ExcepcionPolitica, ExcepcionPoliticaInput, NivelPago, PoliticaGeneral, PoliticaGeneralInput,
} from '@/api'
import { diasTexto, fechaCorta as fechaConAnio } from './format.ts'

// --- Lo que dice el servidor (api-gratex: CobroPolitica) -----------------------------------------------------------------------------

/** Días antes del vencimiento en que empieza el banner, días de gracia del bloqueo, caracteres de un texto propio y de un motivo: los topes del servidor. */
export const DIAS_ANTES_MIN = 1
export const DIAS_ANTES_MAX = 30
export const GRACIA_MIN = 0
export const GRACIA_MAX = 60
export const MAX_TEXTO_AVISO = 500
export const MAX_TEXTO_BLOQUEO = 500
export const MAX_MOTIVO_EXCEPCION = 150

/**
 * El texto del aviso mientras soporte no ponga uno propio (CobroPolitica::TEXTO_AVISO). El servidor solo manda este texto cuando no
 * hay uno propio (en `texto_aviso_efectivo`), así que la pantalla lo lleva escrito para mostrarlo de ayuda; scripts/test-cobros-tenants.ts
 * lo compara con la respuesta real (politica.json) para que no se separen.
 */
export const TEXTO_AVISO_POR_DEFECTO = 'Tu suscripción {cuando}. {bloqueo}'

/**
 * El texto del bloqueo mientras soporte no ponga uno propio (CobroPolitica::TEXTO_BLOQUEO): lo que lee quien ya no puede emitir. Igual que el del aviso, el
 * servidor solo lo manda ya escrito en `texto_bloqueo_efectivo`, y scripts/test-cobros-tenants.ts lo compara con la respuesta real (politica.json).
 */
export const TEXTO_BLOQUEO_POR_DEFECTO =
  'La emisión de comprobantes electrónicos está suspendida porque tu suscripción venció el {vence}. Se reactiva cuando se registre el pago; contacta a soporte.'

/** Los marcadores que el servidor sustituye en el texto del aviso (CobroPolitica::rellenar), con lo que pone cada uno. */
export const MARCADORES_AVISO: readonly { marcador: string; significa: string }[] = [
  { marcador: '{cuando}', significa: 'cuándo vence: «vence hoy», «vence mañana», «vence el 15 de diciembre (en 3 días)» o «venció el 10 de diciembre (hace 4 días)»' },
  { marcador: '{vence}', significa: 'la fecha de vencimiento, como «15 de diciembre»' },
  { marcador: '{bloqueo}', significa: 'la frase «Desde el 20 de diciembre no podrás emitir comprobantes electrónicos si sigue pendiente.»; solo sale si el bloqueo está habilitado para la empresa' },
  { marcador: '{bloqueo_desde}', significa: 'la fecha desde la que no podría emitir, como «20 de diciembre»; vacío si el bloqueo no está habilitado para la empresa' },
  { marcador: '{gracia}', significa: 'los días de gracia que se le dan después del vencimiento' },
]

// --- Niveles de pago --------------------------------------------------------------------------------------------------------------------

const ETIQUETA_NIVEL: Record<NivelPago, string> = { al_dia: 'Al día', por_vencer: 'Por vencer', vencido: 'Vencido', bloqueada: 'Bloqueada' }

/** El nivel de pago de una empresa tal como lo lee soporte. */
export function etiquetaNivel(n: NivelPago): string {
  return ETIQUETA_NIVEL[n]
}

export type TonoNivel = 'success' | 'info' | 'warning' | 'danger'

const TONO_NIVEL: Record<NivelPago, TonoNivel> = { al_dia: 'success', por_vencer: 'info', vencido: 'warning', bloqueada: 'danger' }

/**
 * El tono de la etiqueta de cada nivel en la pestaña de soporte: verde al día, azul por vencer, ámbar vencido y rojo bloqueada. Es la escala de
 * soporte para ver de un vistazo quién está peor: el banner de la empresa (avisoPago) va siempre en rojo, sea cual sea el nivel.
 */
export function tonoNivel(n: NivelPago): TonoNivel {
  return TONO_NIVEL[n]
}

/** Lo que se agrega bajo el nivel: cuándo vence o cuántos días lleva vencida. null si no hay nada que decir (al día, o sin el dato de los días). */
export function detalleNivel(e: Pick<EmpresaPolitica, 'nivel' | 'dias_para_vencer' | 'dias_atraso'>): string | null {
  if (e.nivel === 'por_vencer') {
    if (e.dias_para_vencer === null) return null
    if (e.dias_para_vencer === 0) return 'vence hoy'
    return e.dias_para_vencer === 1 ? 'vence mañana' : `vence en ${diasTexto(e.dias_para_vencer)}`
  }
  if ((e.nivel === 'vencido' || e.nivel === 'bloqueada') && e.dias_atraso > 0) return `hace ${diasTexto(e.dias_atraso)}`
  return null
}

/**
 * '2026-12-15' -> '15 dic'; null -> '—'; lo que no es una fecha, tal cual. Con la fecha de hoy (`hoy`), el año solo sale si es de otro año:
 * el vencimiento de hace más de un año no se confunde con el de este.
 */
export function fechaCorta(iso: string | null, hoy?: string): string {
  if (iso === null) return '—'
  const conAnio = fechaConAnio(iso)
  if (conAnio === iso) return iso
  return hoy === undefined || hoy.startsWith(`${iso.slice(0, 4)}-`) ? conAnio.replace(/ \d{4}$/, '') : conAnio
}

// --- Lo que se bloquearía y la confirmación de encender el bloqueo -----------------------------------------------------------------------

/** Las empresas que, con los ajustes que se están mirando, hoy no pueden emitir. En el orden del servidor. */
export function empresasQueSeBloquean(empresas: readonly EmpresaPolitica[]): EmpresaPolitica[] {
  return empresas.filter((e) => e.bloqueada)
}

/**
 * La columna "Se bloquearía": desde cuándo dejaría de poder emitir SI el bloqueo estuviera encendido para ella. El candado solo existe en producción
 * (`ecf`): una empresa en pruebas o en certificación nunca se bloquea ("No aplica", aunque el servidor traiga una fecha para ella). Sin cobro abierto no
 * hay fecha.
 */
export function textoSeBloquearia(e: Pick<EmpresaPolitica, 'ambiente' | 'bloquearia_desde'>, hoy?: string): string {
  return e.ambiente === 'ecf' ? fechaCorta(e.bloquearia_desde, hoy) : 'No aplica'
}

type AjusteBloqueo = Pick<PoliticaGeneral, 'bloqueo_activo' | 'bloqueo_dias_gracia'>

/**
 * ¿Hay que pedir confirmación antes de guardar el bloqueo? Sí al encenderlo y sí al acortar los días de gracia con el bloqueo ya encendido: en los dos
 * casos hay empresas que pasan a no poder emitir en cuanto se guarde. Apagarlo, alargar los días o dejarlo como está no bloquea a nadie nuevo.
 */
export function requiereConfirmarBloqueo(guardado: AjusteBloqueo, form: AjusteBloqueo): boolean {
  return form.bloqueo_activo && (!guardado.bloqueo_activo || form.bloqueo_dias_gracia < guardado.bloqueo_dias_gracia)
}

/** La pregunta de la confirmación, con el nombre de las empresas que quedarían sin poder emitir ahora mismo ("A", "A y B", "A, B y C"). */
export function textoConfirmarBloqueo(nombres: readonly string[]): string {
  const pregunta = '¿Activar el bloqueo de la emisión?'
  if (nombres.length === 0) return `Nadie quedaría bloqueado hoy. ${pregunta}`
  const lista = nombres.length === 1 ? nombres[0] : `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`
  return `Con esto quedarían sin poder emitir ahora mismo: ${lista}. ${pregunta}`
}

/**
 * La prórroga con la que arranca el formulario de una excepción: la guardada si todavía no pasó (la de hoy cuenta); una ya vencida arranca en blanco.
 * El servidor rechaza una prórroga anterior a hoy, así que reenviarla junto a otro cambio (el motivo, por ejemplo) daría un error que el usuario no
 * entiende; en blanco, guardar ese otro cambio sigue funcionando y la prórroga vencida deja de estar guardada.
 */
export function prorrogaInicial(e: Pick<ExcepcionPolitica, 'prorroga_hasta'> | null, hoy: string): string | null {
  const prorroga = e?.prorroga_hasta ?? null
  return prorroga !== null && prorroga >= hoy ? prorroga : null
}

// --- La excepción de una empresa --------------------------------------------------------------------------------------------------------

/** Las tres respuestas a "Avisar": `valor` es el del <select> y `avisar` lo que se manda (null = lo general). */
export const OPCIONES_AVISAR = [
  { valor: 'general', avisar: null, etiqueta: 'Lo general' },
  { valor: 'si', avisar: true, etiqueta: 'Sí avisar' },
  { valor: 'no', avisar: false, etiqueta: 'No avisar' },
] as const

export type ValorAvisar = (typeof OPCIONES_AVISAR)[number]['valor']

export function etiquetaAvisar(v: boolean | null): string {
  return (OPCIONES_AVISAR.find((o) => o.avisar === v) ?? OPCIONES_AVISAR[0]).etiqueta
}

export function valorDeAvisar(avisar: boolean | null): ValorAvisar {
  return (OPCIONES_AVISAR.find((o) => o.avisar === avisar) ?? OPCIONES_AVISAR[0]).valor
}

/** Del valor del <select> a lo que se manda; uno desconocido es lo general. */
export function avisarDeValor(valor: string): boolean | null {
  return OPCIONES_AVISAR.find((o) => o.valor === valor)?.avisar ?? null
}

/** Las tres respuestas a "Bloquear": `valor` es el del <select> y `bloquear` lo que se manda (null = lo general). */
export const OPCIONES_BLOQUEAR = [
  { valor: 'general', bloquear: null, etiqueta: 'Lo general' },
  { valor: 'siempre', bloquear: true, etiqueta: 'Siempre' },
  { valor: 'nunca', bloquear: false, etiqueta: 'Nunca' },
] as const

export type ValorBloquear = (typeof OPCIONES_BLOQUEAR)[number]['valor']

export function etiquetaBloquear(v: boolean | null): string {
  return (OPCIONES_BLOQUEAR.find((o) => o.bloquear === v) ?? OPCIONES_BLOQUEAR[0]).etiqueta
}

export function valorDeBloquear(bloquear: boolean | null): ValorBloquear {
  return (OPCIONES_BLOQUEAR.find((o) => o.bloquear === bloquear) ?? OPCIONES_BLOQUEAR[0]).valor
}

/** Del valor del <select> a lo que se manda; uno desconocido es lo general. */
export function bloquearDeValor(valor: string): boolean | null {
  return OPCIONES_BLOQUEAR.find((o) => o.valor === valor)?.bloquear ?? null
}

/**
 * Lo que cambia una excepción, para la columna de la tabla ("No avisar · Siempre bloquear · 10 días de gracia · Prórroga hasta 23 dic"): "Ninguna" sin
 * excepción; una que solo trae una nota deja todo en lo general. Con la fecha de hoy, el año de la prórroga sale si es de otro año.
 */
export function resumenExcepcion(e: ExcepcionPolitica | null, hoy?: string): string {
  if (e === null) return 'Ninguna'
  const partes: string[] = []
  if (e.avisar !== null) partes.push(etiquetaAvisar(e.avisar))
  if (e.bloquear !== null) partes.push(e.bloquear ? 'Siempre bloquear' : 'Nunca bloquear')
  if (e.dias_gracia !== null) partes.push(`${diasTexto(e.dias_gracia)} de gracia`)
  if (e.prorroga_hasta !== null) partes.push(`Prórroga hasta ${fechaCorta(e.prorroga_hasta, hoy)}`)
  return partes.length > 0 ? partes.join(' · ') : 'Lo general'
}

/**
 * "Quitar excepción": la API reemplaza la excepción entera y, con las cinco claves en null, borra la fila. Las cinco viajan siempre: una ausente es un
 * 422 (así una pantalla que no conoce una clave no borra en silencio lo que otra puso en ella).
 */
export const EXCEPCION_VACIA: ExcepcionPoliticaInput = { avisar: null, bloquear: null, dias_gracia: null, prorroga_hasta: null, motivo: null }

/** Los días de gracia: un entero de 0 a 60 (los espacios de los lados no cuentan); null si no lo es. */
export function graciaDe(dias: string): number | null {
  const t = dias.trim()
  if (!/^\d{1,2}$/.test(t)) return null
  const n = Number(t)
  return n >= GRACIA_MIN && n <= GRACIA_MAX ? n : null
}

/** Los mismos textos que da el servidor (CobroPolitica::MSG_BLOQUEO_GRACIA y MSG_PRORROGA), para decirlo antes de enviar. */
export const MSG_GRACIA = `Los días de gracia tienen que ser un número entero entre ${GRACIA_MIN} y ${GRACIA_MAX}.`
export const MSG_PRORROGA = 'La prórroga tiene que ser una fecha válida (año-mes-día) de hoy en adelante.'

/** ¿Es una fecha AAAA-MM-DD que existe? (el 30 de febrero no). */
function fechaIsoValida(texto: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto)
  if (m === null) return false
  const anio = Number(m[1])
  const mes = Number(m[2])
  const dia = Number(m[3])
  const f = new Date(Date.UTC(anio, mes - 1, dia))
  return f.getUTCFullYear() === anio && f.getUTCMonth() === mes - 1 && f.getUTCDate() === dia
}

/** Lo que se está escribiendo en el formulario de la excepción: los días de gracia y la prórroga como texto (en blanco son "lo general" y "ninguna"). */
export interface BorradorExcepcion {
  avisar: boolean | null
  bloquear: boolean | null
  gracia: string
  prorroga: string
  motivo: string
}

/** El formulario de una empresa al abrirlo: lo que tiene guardado (nada, si no tiene excepción), con la prórroga solo si todavía vale. */
export function borradorDeExcepcion(e: ExcepcionPolitica | null, hoy: string): BorradorExcepcion {
  const gracia = e?.dias_gracia ?? null
  return {
    avisar: e?.avisar ?? null,
    bloquear: e?.bloquear ?? null,
    gracia: gracia === null ? '' : String(gracia),
    prorroga: prorrogaInicial(e, hoy) ?? '',
    motivo: e?.motivo ?? '',
  }
}

/** Lo que se manda al guardar la excepción: las cinco claves; sin espacios de los lados, y null lo que queda en blanco. */
export function excepcionDeBorrador(b: BorradorExcepcion): ExcepcionPoliticaInput {
  const prorroga = b.prorroga.trim()
  const motivo = b.motivo.trim()
  return {
    avisar: b.avisar,
    bloquear: b.bloquear,
    dias_gracia: graciaDe(b.gracia),
    prorroga_hasta: prorroga === '' ? null : prorroga,
    motivo: motivo === '' ? null : motivo,
  }
}

export interface EstadoExcepcion {
  /** Lo que se mandaría al guardar: las cinco claves. */
  excepcion: ExcepcionPoliticaInput
  /** El error de los días de gracia propios, o null si están bien o en blanco. */
  errorGracia: string | null
  /** El error de la prórroga, o null si es una fecha de hoy en adelante o está en blanco. */
  errorProrroga: string | null
  /** ¿Es lo que ya está guardado? (sin excepción es "todo en lo general y sin motivo"). */
  sinCambios: boolean
  puedeGuardar: boolean
}

/**
 * Qué se mandaría y si se puede guardar: hay algún cambio, los días de gracia (si los hay) valen de 0 a 60 y la prórroga (si la hay) es una fecha real de
 * hoy en adelante. "Sin cambios" compara lo que se mandaría con lo que se mandaría si no se tocara nada: una prórroga guardada que ya venció no cuenta
 * (el formulario la dejó en blanco), y al guardar otro cambio deja de estar guardada.
 */
export function estadoDeExcepcion(actual: ExcepcionPolitica | null, b: BorradorExcepcion, hoy: string): EstadoExcepcion {
  const excepcion = excepcionDeBorrador(b)
  const gracia = b.gracia.trim()
  const prorroga = b.prorroga.trim()
  const errorGracia = gracia !== '' && graciaDe(gracia) === null ? MSG_GRACIA : null
  const errorProrroga = prorroga !== '' && !(fechaIsoValida(prorroga) && prorroga >= hoy) ? MSG_PRORROGA : null
  // Las dos salen de excepcionDeBorrador: las mismas claves en el mismo orden.
  const sinCambios = JSON.stringify(excepcion) === JSON.stringify(excepcionDeBorrador(borradorDeExcepcion(actual, hoy)))
  return { excepcion, errorGracia, errorProrroga, sinCambios, puedeGuardar: !sinCambios && errorGracia === null && errorProrroga === null }
}

// --- Los ajustes generales del aviso y del bloqueo ---------------------------------------------------------------------------------------

/**
 * Lo que se está escribiendo en el formulario de los ajustes: los días y los textos como texto; un texto en blanco es el por defecto. El aviso va primero
 * y el bloqueo después, como en la pantalla y en lo que se manda.
 */
export interface BorradorAjustes {
  activo: boolean
  dias: string
  texto: string
  bloqueoActivo: boolean
  gracia: string
  textoBloqueo: string
}

export function borradorDeGeneral(g: PoliticaGeneral): BorradorAjustes {
  return {
    activo: g.aviso_activo,
    dias: String(g.aviso_dias_antes),
    texto: g.aviso_texto ?? '',
    bloqueoActivo: g.bloqueo_activo,
    gracia: String(g.bloqueo_dias_gracia),
    textoBloqueo: g.bloqueo_texto ?? '',
  }
}

/** Los días antes del vencimiento: un entero de 1 a 30 (los espacios de los lados no cuentan); null si no lo es. */
export function diasAntesDe(dias: string): number | null {
  const t = dias.trim()
  if (!/^\d{1,2}$/.test(t)) return null
  const n = Number(t)
  return n >= DIAS_ANTES_MIN && n <= DIAS_ANTES_MAX ? n : null
}

/** El mismo texto que da el servidor (CobroPolitica::MSG_AVISO_DIAS), para decirlo antes de enviar. */
export const MSG_DIAS_ANTES = `Los días antes del vencimiento tienen que ser un número entero entre ${DIAS_ANTES_MIN} y ${DIAS_ANTES_MAX}.`

export interface EstadoBorrador {
  /** Solo lo que cambió respecto a lo guardado: el PUT del servidor no toca las claves que no llegan. */
  cambios: PoliticaGeneralInput
  /** El error de los días antes del vencimiento, o null si están bien. */
  errorDias: string | null
  /** El error de los días de gracia, o null si están bien. */
  errorGracia: string | null
  puedeGuardar: boolean
}

/**
 * Qué se mandaría y si se puede guardar: hay algún cambio y los días (antes del vencimiento y de gracia) son válidos. Un texto en blanco es "usa el por
 * defecto" (null); si ya lo usaba, no es un cambio. El 0 es una gracia válida.
 */
export function estadoDelBorrador(g: PoliticaGeneral, b: BorradorAjustes): EstadoBorrador {
  const cambios: PoliticaGeneralInput = {}
  if (b.activo !== g.aviso_activo) cambios.aviso_activo = b.activo
  const dias = diasAntesDe(b.dias)
  if (dias !== null && dias !== g.aviso_dias_antes) cambios.aviso_dias_antes = dias
  const texto = b.texto.trim()
  if (texto !== (g.aviso_texto ?? '')) cambios.aviso_texto = texto === '' ? null : texto
  if (b.bloqueoActivo !== g.bloqueo_activo) cambios.bloqueo_activo = b.bloqueoActivo
  const gracia = graciaDe(b.gracia)
  if (gracia !== null && gracia !== g.bloqueo_dias_gracia) cambios.bloqueo_dias_gracia = gracia
  const textoBloqueo = b.textoBloqueo.trim()
  if (textoBloqueo !== (g.bloqueo_texto ?? '')) cambios.bloqueo_texto = textoBloqueo === '' ? null : textoBloqueo
  const errorDias = dias === null ? MSG_DIAS_ANTES : null
  const errorGracia = gracia === null ? MSG_GRACIA : null
  return { cambios, errorDias, errorGracia, puedeGuardar: errorDias === null && errorGracia === null && Object.keys(cambios).length > 0 }
}
