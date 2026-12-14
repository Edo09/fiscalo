// Las rutas de la API de Cobros, para los DOS ámbitos que sirve el mismo módulo (api-gratex docs/modules/cobros.md):
//   /api/cobros          cada empresa cobra a SUS clientes.
//   /api/cobros-tenants  la plataforma cobra a sus tenants (las empresas que usan Fiscalpoint); solo cuentas de soporte.
// Mismas rutas bajo otro primer segmento, más el buscador de tenants. Es lo único que cambia entre los dos servicios,
// y vive aquí, sin dependencias, para probarlo con Node (scripts/test-cobros-tenants.ts) contra la tabla de rutas del servidor.
//
// Imports de valor por ruta relativa con .ts: Node carga este archivo tal cual.
import { qs } from './qs.ts'

export const BASE_COBROS = '/api/cobros'
export const BASE_COBROS_TENANTS = '/api/cobros-tenants'

/** El aviso de vencimiento que ve CUALQUIER empresa en su banner (GET). No cuelga de ninguna de las dos bases: no es de cobros. */
export const RUTA_AVISO_PAGO = '/api/aviso-pago'

/**
 * La simulación del bloqueo general: GET .../politica?bloqueo_activo=1&dias_gracia=5 dice a quién se bloquearía si se guardara así, sin guardar nada.
 * Lo que no se pone se queda como está guardado.
 */
export interface SimulacionBloqueo {
  bloqueo_activo?: boolean
  dias_gracia?: number
}

/** La simulación como consulta: el servidor lee el bloqueo como 1 o 0 (no como true/false). El 0 también viaja; lo que no se simula, no. */
export function consultaDeSimulacion(simulacion?: SimulacionBloqueo): { bloqueo_activo?: 0 | 1; dias_gracia?: number } {
  const consulta: { bloqueo_activo?: 0 | 1; dias_gracia?: number } = {}
  if (simulacion?.bloqueo_activo !== undefined) consulta.bloqueo_activo = simulacion.bloqueo_activo ? 1 : 0
  if (simulacion?.dias_gracia !== undefined) consulta.dias_gracia = simulacion.dias_gracia
  return consulta
}

/** Las rutas de un ámbito. `base` es '/api/cobros' o '/api/cobros-tenants'. */
export function rutasCobros(base: string) {
  return {
    lista: (params: Record<string, string | number | undefined> = {}) => `${base}${qs(params)}`,
    resumen: (dias?: number) => `${base}/resumen${qs({ dias })}`,
    recordatorios: (params: { dias?: number; cada?: number } = {}) => `${base}/recordatorios${qs({ ...params })}`,
    /** Solo existe en la plataforma: el directorio de tenants (GET .../clientes?query=&limite=&excluidos=1). */
    buscar: (query?: string, limite?: number, conExcluidos?: boolean) => `${base}/clientes${qs({ query, limite, excluidos: conExcluidos ? 1 : undefined })}`,
    /** Solo en la plataforma: quitar a un tenant de la lista de clientes, o devolverlo (PUT). */
    excluido: (clientId: number) => `${base}/clientes/${clientId}/excluido`,
    /** Solo en la plataforma: marcar que una empresa de un grupo paga la mensualidad, o que no (PUT). */
    paga: (clientId: number) => `${base}/clientes/${clientId}/paga`,
    /**
     * Solo en la plataforma: los ajustes del aviso y del bloqueo y el estado de cada empresa (GET, con la simulación del bloqueo si se pide: ver
     * consultaDeSimulacion), o guardar lo general (PUT).
     */
    politica: (simulacion: { bloqueo_activo?: 0 | 1; dias_gracia?: number } = {}) => `${base}/politica${qs({ ...simulacion })}`,
    /** Solo en la plataforma: la excepción de una empresa a lo general del aviso (PUT). */
    politicaEmpresa: (clientId: number) => `${base}/clientes/${clientId}/politica`,
    cliente: (clientId: number) => `${base}/clientes/${clientId}`,
    config: (clientId: number) => `${base}/clientes/${clientId}/config`,
    cobro: (id: number) => `${base}/${id}`,
    pagos: (cobroId: number) => `${base}/${cobroId}/pagos`,
    cancelar: (id: number) => `${base}/${id}/cancelar`,
    reabrir: (id: number) => `${base}/${id}/reabrir`,
    recordatorio: (cobroId: number) => `${base}/${cobroId}/recordatorios`,
    anularPago: (pagoId: number) => `${base}/pagos/${pagoId}/anular`,
  }
}

export type RutasCobros = ReturnType<typeof rutasCobros>
