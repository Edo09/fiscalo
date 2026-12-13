// El proveedor de una factura leída por foto (spec api-gratex docs/specs/lectura-factura-foto.md): con el RNC que se leyó se
// busca entre los proveedores propios y, si no está, se consulta a la DGII. La lectura nunca crea un proveedor sola (una
// lectura equivocada ensuciaría el directorio): si no está entre los propios, la persona decide si lo agrega.
//
// Lógica pura sin imports de `@/`: las dos consultas entran por parámetro, así que `scripts/test-lectura-factura.ts` la
// prueba en node con consultas falsas y la app le pasa `listProveedores` y `consultarRnc`.
import type { Proveedor } from '@/types/domain'

export type ProveedorLeido =
  | { tipo: 'propio'; proveedor: Proveedor }
  | { tipo: 'dgii'; rnc: string; razonSocial: string }
  | { tipo: 'sin-consulta'; rnc: string; motivo: string }

export interface DepsProveedor {
  /** El proveedor propio con ese RNC (solo dígitos), o null. */
  buscar(rnc: string): Promise<Proveedor | null>
  /** La consulta a la DGII. Lanza si no existe (404), no tiene 9 u 11 dígitos (422) o el servicio no respondió (502). */
  consultar(rnc: string): Promise<{ razon_social: string }>
}

export const soloDigitos = (s: string): string => s.replace(/\D/g, '')

/**
 * De lo que devolvió la búsqueda por texto, la fila cuyo RNC (solo dígitos) es exactamente `rnc`. La búsqueda es por coincidencia
 * parcial y puede traer otras filas antes: la de otro RNC nunca se elige, y un RNC vacío no coincide con nada.
 */
export function elegirPorRnc<T extends { rnc?: string | null }>(filas: readonly T[], rnc: string): T | null {
  const digitos = soloDigitos(rnc)
  if (digitos === '') return null
  return filas.find((f) => soloDigitos(f.rnc ?? '') === digitos) ?? null
}

/**
 * Un motivo en español llano de por qué no se pudo consultar, según el estado HTTP del error (sin estado: la red falló). Cada uno es
 * una frase completa que termina diciendo qué hacer: el aviso de la lectura lo muestra tal cual.
 */
function motivoDeConsulta(error: unknown): string {
  const estado = typeof error === 'object' && error !== null && 'status' in error ? Number((error as { status: unknown }).status) : Number.NaN
  if (estado === 404) return 'Ese RNC no aparece inscrito en la DGII. Elige el proveedor a mano.'
  if (estado === 422) return 'El RNC leído no tiene un formato válido. Elige el proveedor a mano.'
  if (estado >= 500) return 'La consulta a la DGII no respondió. Inténtalo más tarde o elige el proveedor a mano.'
  return 'No se pudo consultar la DGII ahora. Elige el proveedor a mano.'
}

/**
 * Quién es el proveedor de ese RNC: uno propio, uno que solo conoce la DGII o ninguno consultable. Nunca lanza: lo que falle
 * se vuelve un motivo, y la persona siempre puede elegir al proveedor a mano.
 */
export async function resolverProveedor(rnc: string, deps: DepsProveedor): Promise<ProveedorLeido> {
  const digitos = soloDigitos(typeof rnc === 'string' ? rnc : '')
  if (!/^(\d{9}|\d{11})$/.test(digitos)) {
    return { tipo: 'sin-consulta', rnc: digitos, motivo: 'El RNC leído no tiene 9 dígitos (RNC) ni 11 (cédula). Elige el proveedor a mano.' }
  }
  try {
    const propio = await deps.buscar(digitos)
    // Solo se acepta al proveedor con ese mismo RNC: elegir a otro mandaría al 606 un RNC que no es.
    if (propio && soloDigitos(propio.rnc ?? '') === digitos) return { tipo: 'propio', proveedor: propio }
  } catch {
    // La búsqueda entre los propios falló: se sigue con la DGII, que puede dar al menos la razón social.
  }
  try {
    const consulta = await deps.consultar(digitos)
    const razonSocial = typeof consulta?.razon_social === 'string' ? consulta.razon_social.trim() : ''
    if (razonSocial !== '') return { tipo: 'dgii', rnc: digitos, razonSocial }
    return { tipo: 'sin-consulta', rnc: digitos, motivo: 'La DGII no devolvió el nombre de ese RNC. Elige el proveedor a mano.' }
  } catch (error) {
    return { tipo: 'sin-consulta', rnc: digitos, motivo: motivoDeConsulta(error) }
  }
}
