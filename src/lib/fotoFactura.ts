// Foto o PDF de la factura de un proveedor, antes de mandarla a leer (spec api-gratex docs/specs/lectura-factura-foto.md).
//
// Las imágenes se reducen en el navegador a lo sumo LADO_MAX_FACTURA px por lado y JPEG, bajando la calidad hasta que pesan
// PESO_MAX_ENVIO o menos: así entran en el límite de subida del hosting (a veces 2 MB), la lectura es más rápida y se van
// los datos EXIF del teléfono (GPS). Un PDF se manda tal cual; si pesa más de lo que se puede enviar, se explica y se
// sugiere una foto. Reutiliza `reducirFoto` (la de los productos), que ya sabe leer la orientación y pintar el fondo blanco.
//
// La decisión (`decidirArchivo`) es pura y la prueba `scripts/test-lectura-factura.ts` en node; el ciclo de
// `prepararFactura` también, con un reductor falso. Por eso los imports de valor van por ruta relativa con `.ts`.
import { reducirFoto } from './fotoProducto.ts'
import type { LecturaGastoData } from '@/api/types'

/** Lo que se envía pesa 1.5 MB o menos: debajo del límite de subida más común del hosting (2 MB) y de lo que acepta el servidor. */
export const PESO_MAX_ENVIO = 1_572_864
/** Lado mayor de la imagen enviada; una factura de teléfono sigue siendo legible a 2000 px. */
export const LADO_MAX_FACTURA = 2000
/** De mejor a peor calidad: se usa la primera con la que la imagen cabe en PESO_MAX_ENVIO. */
export const CALIDADES_JPEG = [0.85, 0.75, 0.65, 0.55, 0.5]
/** Lo que se acepta elegir: lo que el servidor lee por su contenido (sin HEIC, GIF ni SVG). */
export const TIPOS_FACTURA = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']

/** Una foto más pesada que esto ni se intenta reducir (igual que las fotos de producto). */
const PESO_MAX_ORIGINAL = 30 * 1024 * 1024
/** Cuánto se achica el lado cuando ni con la calidad mínima cabe, y cuántas veces se intenta. */
const FACTOR_LADO = 0.75
const REDUCCIONES_DE_LADO = 2

const TEXTO_TIPOS = 'Elige una foto (JPG, PNG o WebP) o un PDF.'

export type DecisionArchivo = { accion: 'reducir' | 'enviar' } | { accion: 'rechazar'; mensaje: string }

/** Qué hacer con lo elegido, según su tipo y su peso: reducirlo (imagen), enviarlo tal cual (PDF) o explicar por qué no. */
export function decidirArchivo(tipo: string, bytes: number): DecisionArchivo {
  if (!TIPOS_FACTURA.includes(tipo)) return { accion: 'rechazar', mensaje: TEXTO_TIPOS }
  if (!Number.isFinite(bytes) || bytes <= 0) return { accion: 'rechazar', mensaje: 'El archivo está vacío o no se pudo leer. Elige otro.' }
  if (tipo === 'application/pdf') {
    return bytes <= PESO_MAX_ENVIO
      ? { accion: 'enviar' }
      : { accion: 'rechazar', mensaje: 'El PDF pesa más de 1.5 MB. Sube una foto de la factura, o un PDF más liviano.' }
  }
  return bytes <= PESO_MAX_ORIGINAL
    ? { accion: 'reducir' }
    : { accion: 'rechazar', mensaje: 'La foto pesa demasiado (más de 30 MB). Elige otra.' }
}

/** Nombre del archivo en el formulario, según su tipo. El API reconoce el tipo por el contenido: el nombre solo identifica el envío. */
export function nombreEnvio(tipo: string): string {
  switch (tipo) {
    case 'image/jpeg': return 'factura.jpg'
    case 'image/png': return 'factura.png'
    case 'image/webp': return 'factura.webp'
    case 'application/pdf': return 'factura.pdf'
    default: return 'factura'
  }
}

/**
 * El cuerpo multipart de POST /api/gastos/leer-factura: el campo `archivo` y, solo para «Registrar gasto», el texto `perfil`
 * («gasto»); sin él es el de siempre, un solo campo, y el API lee con las reglas de la compra. Va sin Content-Type propio, para
 * que el navegador agregue el boundary; con uno explícito el API no vería el archivo.
 */
export function formularioLectura(archivo: Blob, nombre?: string, perfil?: 'gasto'): FormData {
  const form = new FormData()
  form.append('archivo', archivo, nombre ?? nombreEnvio(archivo.type))
  if (perfil !== undefined) form.append('perfil', perfil)
  return form
}

/** Lo que se le dice a la persona cuando la lectura de un gasto no se puede usar y no hay un texto mejor. */
export const TEXTO_FALLO_LECTURA_GASTO = 'No se pudo leer la factura. Registra el gasto a mano.'

/**
 * Comprueba que lo que contestó el API es una lectura de gasto. Una API anterior ignora el campo `perfil` y lee con las reglas de
 * la compra (con NCF, fecha y tipo de comprobante, y sin concepto): rellenar «Registrar gasto» con eso sería mezclar dos lecturas,
 * así que se descarta con el texto de fallo de gastos.
 */
export function comoLecturaGasto(datos: unknown): LecturaGastoData {
  if (typeof datos === 'object' && datos !== null && (datos as { perfil?: unknown }).perfil === 'gasto') return datos as LecturaGastoData
  throw new Error(TEXTO_FALLO_LECTURA_GASTO)
}

/** Reduce una imagen a un lado y una calidad dados (en el navegador es `reducirFoto`). */
export type Reductor = (archivo: File, ladoMax: number, calidad: number) => Promise<Blob>

/**
 * Lo que se envía a leer: la imagen reducida (calidad decreciente y, si hace falta, el lado al 75 %, hasta dos veces) o el
 * PDF tal cual. Lanza un Error con un texto para la persona si no se puede preparar. `reducir` solo se cambia en las pruebas.
 */
export async function prepararFactura(archivo: File, reducir: Reductor = reducirFoto): Promise<Blob> {
  const decision = decidirArchivo(archivo.type, archivo.size)
  if (decision.accion === 'rechazar') throw new Error(decision.mensaje)
  if (decision.accion === 'enviar') return archivo
  let lado = LADO_MAX_FACTURA
  for (let reduccion = 0; reduccion <= REDUCCIONES_DE_LADO; reduccion++) {
    for (const calidad of CALIDADES_JPEG) {
      const blob = await reducir(archivo, lado, calidad)
      if (blob.size <= PESO_MAX_ENVIO) return blob
    }
    lado = Math.round(lado * FACTOR_LADO)
  }
  throw new Error('No se pudo reducir esa foto a un tamaño que se pueda enviar. Prueba con otra foto o con un PDF.')
}
