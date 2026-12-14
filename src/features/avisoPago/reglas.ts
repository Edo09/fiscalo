// Reglas del banner de la mensualidad (api-gratex GET /api/aviso-pago). Sin React: se prueba con scripts/test-aviso-pago.ts.
//
// scripts/test-aviso-pago.ts carga este archivo con `node` tal cual: lo de '@/…' va solo como `import type`.
import type { AvisoPago, NivelPago } from '@/api'

/** La clave de sessionStorage donde se recuerda el último aviso que la persona cerró. */
export const CLAVE_CERRADO = 'fiscalo.avisoPago.cerrado'

/** El tono visual de cada nivel. `danger` (la emisión ya está bloqueada) es de la Entrega 2: hoy el servidor no manda `bloqueada`. */
export function tonoDe(nivel: NivelPago): 'info' | 'warning' | 'danger' {
  switch (nivel) {
    case 'bloqueada': return 'danger'
    case 'vencido': return 'warning'
    default: return 'info'
  }
}

/** Solo el aviso previo se puede cerrar: uno vencido o un bloqueo se quedan hasta que se pague. */
export function puedeCerrarse(nivel: NivelPago): boolean {
  return nivel === 'por_vencer'
}

/**
 * Qué aviso es: el nivel y el vencimiento. Si cambia cualquiera de los dos es OTRO aviso y vuelve a salir aunque se haya cerrado
 * el anterior; el texto o los días no cuentan (el mismo aviso redactado otra vez sigue cerrado).
 */
export function claveAviso(a: Pick<AvisoPago, 'nivel' | 'vence'>): string {
  return `${a.nivel}|${a.vence ?? ''}`
}

/** Una huella corta (FNV-1a de 32 bits, en 8 hexadecimales) de un texto. No es criptografía: solo distingue sesiones entre sí. */
export function huella(texto: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/**
 * Lo que se guarda al cerrar un aviso: el aviso Y la sesión. sessionStorage vive lo que la pestaña, y en una misma pestaña puede
 * cambiar de empresa o de usuario (un contador, soporte): sin la sesión, cerrar el aviso de una empresa lo escondería en la
 * siguiente con el mismo nivel y el mismo vencimiento. Va una huella del token (el de cada inicio de sesión es distinto), nunca el token.
 */
export function claveDeCierre(token: string | null, a: Pick<AvisoPago, 'nivel' | 'vence'>): string {
  return `${huella(token ?? '')}|${claveAviso(a)}`
}

/** Lo último que se cerró en esta pestaña, o null si nada (o si el almacén no se puede leer: modo privado, bloqueado). */
export function leerCerrado(almacen: Pick<Storage, 'getItem'>): string | null {
  try {
    return almacen.getItem(CLAVE_CERRADO)
  } catch {
    return null
  }
}

/** Recuerda lo que se cerró (uno solo: lo último). Si el almacén falla (lleno, bloqueado) no hace nada: el aviso volverá a salir y ya. */
export function guardarCerrado(almacen: Pick<Storage, 'setItem'>, clave: string): void {
  try {
    almacen.setItem(CLAVE_CERRADO, clave)
  } catch {
    /* sin almacenamiento: el aviso cerrado vuelve a salir al recargar */
  }
}
