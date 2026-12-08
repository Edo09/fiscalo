// Los borradores locales vistos desde React: el almacén del navegador, el aviso de que algo cambió, la lista de un tipo de
// documento y el control que cada formulario en blanco usa para guardar, eliminar y soltar su borrador.
//
// Las decisiones (límites, fechas, qué se puede leer, etiquetas) viven en lib/borradores y se prueban con node; aquí solo
// se conectan a React, a la sesión y al toast. OJO con el nombre: en el código viejo "borrador" es el relleno de una
// conversión (FacturaPrefill); esto es otra cosa.
import { useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import {
  PREFIJO_CLAVE, TEXTO_MOTIVO, claveSesion, eliminarBorrador, guardarBorrador, listarBorradores,
  type Almacen, type BorradorGuardado, type BorradorKind, type ContenidoDe, type Resumen,
} from '@/lib/borradores'
import { hoyLocal } from '@/lib/date'
import { useSession } from '@/stores/auth'

// ── El almacén y el aviso de cambios ─────────────────────────────────────────

/**
 * El `localStorage` del navegador, o null si ni dejan tocarlo (modo privado, cookies bloqueadas: ahí `window.localStorage`
 * lanza). Se pide en cada operación y no se guarda: el acceso puede empezar o dejar de lanzar mientras la pestaña vive.
 */
export function almacenLocal(): Almacen | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

// Un contador y quienes lo escuchan. `useSyncExternalStore` lee el contador (un número: siempre el mismo mientras nada
// cambie); cuando sube, las listas montadas vuelven a leer sus borradores del almacén.
const oyentes = new Set<() => void>()
let version = 0
const leerVersion = (): number => version

/** Avisa a las listas montadas que los borradores cambiaron: esta pestaña acaba de guardar o eliminar uno. */
export function notificar(): void {
  version += 1
  oyentes.forEach((avisar) => avisar())
}

/** Otra pestaña escribió en el almacén: si tocó un borrador (o lo vació todo: `key` null), se relee. */
function alCambiarOtraPestana(e: StorageEvent): void {
  if (e.key === null || e.key.startsWith(PREFIJO_CLAVE)) notificar()
}

/**
 * El único `storage` de la ventana, puesto cuando llega el primer oyente y quitado cuando se va el último: importar este
 * módulo no hace nada por sí solo.
 */
function suscribir(avisar: () => void): () => void {
  if (oyentes.size === 0) window.addEventListener('storage', alCambiarOtraPestana)
  oyentes.add(avisar)
  return () => {
    oyentes.delete(avisar)
    if (oyentes.size === 0) window.removeEventListener('storage', alCambiarOtraPestana)
  }
}

/**
 * Los borradores de la persona para este tipo de documento, el más reciente primero. Se relee al montar, cuando alguien de
 * esta pestaña guarda o elimina uno (`notificar`) y cuando otra pestaña toca el almacén. Sin sesión: [].
 */
export function useBorradoresDe<K extends BorradorKind>(kind: K): BorradorGuardado<ContenidoDe<K>>[] {
  const sesion = claveSesion(useSession().user)
  const cambios = useSyncExternalStore(suscribir, leerVersion)
  // `cambios` no se lee dentro: lo que cambia es el almacén y React no lo ve, así que el contador solo invalida la lectura.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- cambios solo invalida el useMemo
  return useMemo(() => listarBorradores(almacenLocal(), sesion, kind), [sesion, kind, cambios])
}

// ── El control de un formulario ──────────────────────────────────────────────

/** Un borrador abierto en su formulario: lo que `BorradorAbrir` le entrega (el contenido ya saneado por los lectores). */
export interface BorradorAbierto<C> {
  id: string
  guardadoEn: number
  /** El día local del guardado ('YYYY-MM-DD'): con él el formulario sabe si su fecha era la de por defecto (fechaAlReabrir). */
  dia: string
  contenido: C
}

export interface BorradorControl {
  /** El borrador al que está atado el formulario (abierto desde uno, o guardado desde aquí); null si no hay ninguno. */
  guardado: { id: string; guardadoEn: number } | null
  /**
   * Lo escrito difiere de lo último guardado, o de lo que el formulario mostró al abrir un borrador. Un formulario que nunca
   * tuvo borrador (ni abierto desde uno ni guardado desde aquí) siempre es true: cada formulario decide, con su propia
   * comprobación de "hay algo escrito", si eso cuenta. Tras `alCrearDocumento()` conserva el valor que tenía, así que puede
   * ser false sin borrador atado: el formulario debe llamar igualmente a `salida.liberar()`.
   */
  sucio: boolean
  /** Guarda lo que hay en pantalla, o lo actualiza si ya hay un borrador atado (nunca una segunda copia). true = quedó guardado. */
  guardar: () => boolean
  /** Elimina el borrador atado. true también cuando no hay ninguno; false = no se pudo (ya se avisó). */
  eliminar: () => boolean
  /** Para llamarlo justo después de que la creación del documento respondió bien: quita SOLO el borrador atado. No lanza ni avisa. */
  alCrearDocumento: () => void
}

type Adjunto = NonNullable<BorradorControl['guardado']>

/**
 * El control de borrador de un formulario EN BLANCO (una conversión o la edición de un documento no lo usan). `abierto` es
 * el borrador desde el que se abrió, o null; el formulario lo toma una sola vez, al montarse.
 *
 * El borrador atado vive en una ref y se refleja en el estado solo para pintar: `guardar` y `alCrearDocumento` lo leen de
 * la ref, nunca de una clausura, porque se llaman desde callbacks asíncronos (la respuesta de un create) y desde el aviso
 * de salida, y un segundo clic en el mismo instante tiene que actualizar el borrador y no crear otro.
 */
export function useBorrador<K extends BorradorKind>(o: {
  kind: K
  contenido: ContenidoDe<K>
  resumen: Resumen
  abierto: BorradorAbierto<ContenidoDe<K>> | null
}): BorradorControl {
  const { kind, contenido, resumen, abierto } = o
  const sesion = claveSesion(useSession().user)
  const firma = JSON.stringify(contenido)

  const inicial: Adjunto | null = abierto === null ? null : { id: abierto.id, guardadoEn: abierto.guardadoEn }
  const adjunto = useRef(inicial)
  const [guardado, setGuardado] = useState(inicial)
  // La firma de lo que está guardado. Un formulario que no es un borrador no tiene (null: siempre sucio); uno abierto desde
  // un borrador parte de la de su PRIMER render, así que está limpio hasta que lo tocan aunque lo reconstruido difiera de
  // lo guardado en detalles que no se ven.
  const [firmaGuardada, setFirmaGuardada] = useState<string | null>(abierto === null ? null : firma)

  const atar = (b: Adjunto | null) => {
    adjunto.current = b
    setGuardado(b)
  }

  const guardar = (): boolean => {
    const r = guardarBorrador(almacenLocal(), sesion, kind, {
      id: adjunto.current?.id ?? null,
      contenido,
      resumen,
      ahora: Date.now(),
      hoy: hoyLocal(),
    })
    if (!r.ok) {
      toast.error(TEXTO_MOTIVO[r.motivo])
      return false
    }
    // Del borrador guardado solo se lee el id y la hora: su `contenido` es el valor sin sanear de quien llama.
    atar({ id: r.borrador.id, guardadoEn: r.borrador.guardadoEn })
    setFirmaGuardada(firma)
    notificar()
    toast.success('Borrador guardado en este equipo.')
    return true
  }

  const eliminar = (): boolean => {
    const actual = adjunto.current
    if (actual === null) return true
    if (!eliminarBorrador(almacenLocal(), sesion, kind, actual.id)) {
      toast.error('No se pudo eliminar el borrador.')
      return false
    }
    atar(null)
    setFirmaGuardada(null)
    notificar()
    toast.success('Borrador eliminado.')
    return true
  }

  const alCrearDocumento = (): void => {
    const actual = adjunto.current
    if (actual === null) return
    // Un documento ya creado no puede salir mal por un borrador: pase lo que pase aquí, no se propaga.
    try {
      eliminarBorrador(almacenLocal(), sesion, kind, actual.id)
      atar(null)
      notificar()
    } catch {
      // Sin aviso: el documento existe; si el borrador quedó, se elimina desde el listado.
    }
  }

  return { guardado, sucio: firma !== firmaGuardada, guardar, eliminar, alCrearDocumento }
}
