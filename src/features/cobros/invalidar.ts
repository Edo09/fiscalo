// Qué se vuelve a pedir cuando termina una acción de Cobros (un pago, una anulación, un cobro, los ajustes del aviso, una excepción…).
// Sin React ni '@/…' de valor: scripts/test-aviso-pago.ts lo carga con node tal cual.
import { CLAVE_AVISO_PAGO } from '../avisoPago/clave.ts'
import type { AmbitoCobros } from './ambito.ts'

/** Lo único que se usa del cliente de TanStack Query: así una prueba le pasa uno falso. */
export interface Invalidador {
  invalidateQueries(filtro: { queryKey: readonly unknown[] }): unknown
}

/**
 * Todo lo del ámbito: un pago cambia a la vez la lista, el dashboard, el panel del cliente, los recordatorios y el siguiente cobro generado, y
 * es más barato volver a pedirlos que acertar cuáles. Y, en la plataforma, también el aviso de pago de la empresa de la SESIÓN (el banner de
 * arriba): soporte que está dentro de una empresa y marca su pago veía el banner hasta recargar la página, porque el aviso solo se pide cada
 * 5 minutos. La API no guarda nada en caché (Cache-Control: no-store): lo que llega es lo de ahora. Los demás usuarios de esa empresa lo
 * ven desaparecer en su siguiente consulta.
 */
export function invalidarTrasAccion(qc: Invalidador, ambito: Pick<AmbitoCobros, 'keys' | 'cambiaElAvisoDePago'>): void {
  void qc.invalidateQueries({ queryKey: ambito.keys.todo })
  if (ambito.cambiaElAvisoDePago) void qc.invalidateQueries({ queryKey: CLAVE_AVISO_PAGO })
}
