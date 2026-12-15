// Lectura de una factura por foto (spec api-gratex docs/specs/lectura-factura-foto.md, entrega B): el orden de lo que pasa
// desde que la persona elige el archivo hasta que hay una lectura o un error.
//
//   reposo → preparando (se reduce la foto) → leyendo (el servidor) → reposo, con la lectura o con un texto de error.
//
//   · Un clic activo a la vez: elegir otro archivo mientras se prepara o se lee no hace nada.
//   · «Cancelar» vuelve a reposo sin error. Lo que la lectura cancelada devuelva después, bien o mal, se descarta: nunca llena
//     el formulario ni muestra un error que la persona ya no espera.
//   · Los textos de error se muestran tal cual: los de preparar el archivo y los del servidor ya vienen en español llano.
//
// Sin React ni red: las dos piezas (preparar el archivo y leerlo) entran por parámetro y el estado sale por callbacks, así que
// `scripts/test-lectura-factura-pantalla.ts` lo prueba en node con piezas falsas.
//
// Sirve a los dos formularios: el de la compra (lo de arriba, `LecturaFacturaData`) y «Registrar gasto» (`crearLector<LecturaGastoData>`
// con su propio `textoFallo`, que dice «el gasto» donde el de la compra dice «la compra»). El orden de lo que pasa es el mismo.
import type { LecturaFacturaData } from '@/api/types'

export type EstadoLector = 'reposo' | 'preparando' | 'leyendo'

/** Cuando el error no trae un texto que decirle a la persona (no debería pasar: el servidor y la preparación traen el suyo). */
export const TEXTO_FALLO_LECTURA = 'No se pudo leer la factura. Registra la compra a mano.'

export interface DepsLector<D = LecturaFacturaData> {
  /** Deja el archivo listo para mandar (foto reducida o PDF tal cual). Lanza con un texto para la persona si no se puede. */
  preparar(archivo: File): Promise<Blob>
  /** Manda lo preparado al servidor. `signal` se cancela con «Cancelar». */
  leer(archivo: Blob, signal: AbortSignal): Promise<D>
  alCambiar(estado: EstadoLector): void
  /** La lectura y el archivo que se mandó a leer (el que «Ver foto» muestra). */
  alLeer(lectura: D, archivo: Blob): void
  /** Un texto de error, o null al empezar una lectura nueva (borra el de la anterior). */
  alFallar(texto: string | null): void
  /** Lo que se muestra cuando el error no trae un texto. Por defecto `TEXTO_FALLO_LECTURA` (el de la compra). */
  textoFallo?: string
}

export interface Lector {
  readonly estado: EstadoLector
  leer(archivo: File): Promise<void>
  cancelar(): void
}

const textoDe = (error: unknown, respaldo: string): string => {
  const mensaje = error instanceof Error ? error.message.trim() : ''
  return mensaje === '' ? respaldo : mensaje
}

export function crearLector<D = LecturaFacturaData>(deps: DepsLector<D>): Lector {
  let estado: EstadoLector = 'reposo'
  /** Número de la lectura en curso. Cancelar o empezar otra lo cambia: la anterior queda sin vigencia. */
  let vuelta = 0
  let control: AbortController | null = null

  const poner = (nuevo: EstadoLector): void => {
    estado = nuevo
    deps.alCambiar(nuevo)
  }

  return {
    get estado() {
      return estado
    },

    async leer(archivo) {
      if (estado !== 'reposo') return
      vuelta += 1
      const mia = vuelta
      const vigente = (): boolean => mia === vuelta
      const propio = new AbortController()
      control = propio
      deps.alFallar(null)
      poner('preparando')

      let preparado: Blob
      let lectura: D
      try {
        preparado = await deps.preparar(archivo)
        if (!vigente()) return
        poner('leyendo')
        lectura = await deps.leer(preparado, propio.signal)
      } catch (error) {
        if (!vigente()) return
        control = null
        poner('reposo')
        deps.alFallar(textoDe(error, deps.textoFallo ?? TEXTO_FALLO_LECTURA))
        return
      }
      if (!vigente()) return
      control = null
      poner('reposo')
      deps.alLeer(lectura, preparado)
    },

    cancelar() {
      if (estado === 'reposo') return
      vuelta += 1
      control?.abort()
      control = null
      poner('reposo')
    },
  }
}
