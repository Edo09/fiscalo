// Lo de la pestaña "Avisos" de Cobros de tenants que no es React: las etiquetas de cada nivel de pago y de cada excepción, el borrador del
// formulario de los ajustes generales (qué se manda y cuándo se puede guardar) y el de la excepción de una empresa.
// scripts/test-cobros-tenants.ts lo carga con `node` tal cual: imports de valor solo por ruta relativa con .ts; lo de '@/…' va solo como
// `import type`, que Node borra.
import type {
  EmpresaPolitica, ExcepcionPolitica, ExcepcionPoliticaInput, NivelPago, PoliticaGeneral, PoliticaGeneralInput,
} from '@/api'
import { diasTexto, fechaCorta as fechaConAnio } from './format.ts'

// --- Lo que dice el servidor (api-gratex: CobroPolitica) -----------------------------------------------------------------------------

/** Días antes del vencimiento en que empieza el banner, caracteres de un texto propio y de un motivo: los topes del servidor. */
export const DIAS_ANTES_MIN = 1
export const DIAS_ANTES_MAX = 30
export const MAX_TEXTO_AVISO = 500
export const MAX_MOTIVO_EXCEPCION = 150

/**
 * El texto del aviso mientras soporte no ponga uno propio (CobroPolitica::TEXTO_AVISO). El servidor solo manda este texto cuando no
 * hay uno propio (en `texto_aviso_efectivo`), así que la pantalla lo lleva escrito para mostrarlo de ayuda; scripts/test-cobros-tenants.ts
 * lo compara con la respuesta real (politica.json) para que no se separen.
 */
export const TEXTO_AVISO_POR_DEFECTO = 'Tu mensualidad {cuando}. {bloqueo}'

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

/** Lo que cambia una excepción, para la columna de la tabla: "Ninguna" sin excepción; una que solo trae una nota deja todo en lo general. */
export function resumenExcepcion(e: ExcepcionPolitica | null): string {
  if (e === null) return 'Ninguna'
  const partes: string[] = []
  if (e.avisar !== null) partes.push(etiquetaAvisar(e.avisar))
  return partes.length > 0 ? partes.join(' · ') : 'Lo general'
}

/** "Quitar excepción": la API reemplaza la excepción entera y, con todo en null, borra la fila. */
export const EXCEPCION_VACIA: ExcepcionPoliticaInput = { avisar: null, motivo: null }

/** Lo que se manda al guardar la excepción: el motivo sin espacios de los lados, y null si queda en blanco. */
export function excepcionDeBorrador(avisar: boolean | null, motivo: string): ExcepcionPoliticaInput {
  const m = motivo.trim()
  return { avisar, motivo: m === '' ? null : m }
}

/** ¿Lo que hay en el formulario es lo que ya está guardado? (sin excepción es "lo general" y sin motivo). Con eso, Guardar queda apagado. */
export function sinCambiosExcepcion(actual: ExcepcionPolitica | null, avisar: boolean | null, motivo: string): boolean {
  return (actual?.avisar ?? null) === avisar && (actual?.motivo ?? '') === motivo.trim()
}

// --- Los ajustes generales del aviso -----------------------------------------------------------------------------------------------------

/** Lo que se está escribiendo en el formulario: los días y el texto como texto; el texto en blanco es el por defecto. */
export interface BorradorAviso {
  activo: boolean
  dias: string
  texto: string
}

export function borradorDeGeneral(g: PoliticaGeneral): BorradorAviso {
  return { activo: g.aviso_activo, dias: String(g.aviso_dias_antes), texto: g.aviso_texto ?? '' }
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
  /** El error de los días, o null si están bien. */
  errorDias: string | null
  puedeGuardar: boolean
}

/**
 * Qué se mandaría y si se puede guardar: hay algún cambio y los días son válidos. Un texto en blanco es "usa el por defecto" (null); si ya
 * lo usaba, no es un cambio.
 */
export function estadoDelBorrador(g: PoliticaGeneral, b: BorradorAviso): EstadoBorrador {
  const cambios: PoliticaGeneralInput = {}
  if (b.activo !== g.aviso_activo) cambios.aviso_activo = b.activo
  const dias = diasAntesDe(b.dias)
  if (dias !== null && dias !== g.aviso_dias_antes) cambios.aviso_dias_antes = dias
  const texto = b.texto.trim()
  if (texto !== (g.aviso_texto ?? '')) cambios.aviso_texto = texto === '' ? null : texto
  const errorDias = dias === null ? MSG_DIAS_ANTES : null
  return { cambios, errorDias, puedeGuardar: errorDias === null && Object.keys(cambios).length > 0 }
}
