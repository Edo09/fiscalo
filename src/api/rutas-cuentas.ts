// Las rutas de Cuentas por cobrar y por pagar (api-gratex docs/modules/cuentas.md): las mismas bajo
// /api/cuentas-cobrar y /api/cuentas-pagar. Sin dependencias del navegador, para probarlas con Node.
//
// Imports de valor por ruta relativa con .ts: Node carga este archivo tal cual.
import { qs } from './qs.ts'
import type { TipoCuenta } from './schemas/cuentas.ts'

export function rutasCuentas(tipo: TipoCuenta) {
  const base = `/api/cuentas-${tipo}`
  return {
    lista: (params: Record<string, string | number | undefined> = {}) => `${base}${qs(params)}`,
    resumen: () => `${base}/resumen`,
    estadoCuenta: (tercero: { client_id?: number; rnc?: string; nombre?: string }) => `${base}/estado-cuenta${qs({ ...tercero })}`,
    detalle: (id: number) => `${base}/${id}`,
    abonos: (id: number) => `${base}/${id}/abonos`,
    anularAbono: (abonoId: number) => `${base}/abonos/${abonoId}/anular`,
    saldos: () => `${base}/saldos`,
    anularSaldo: (id: number) => `${base}/${id}/anular`,
    arranque: () => `${base}/arranque`,
    /** Solo existe en por pagar. */
    pagos: (params: Record<string, string | number | undefined> = {}) => `${base}/pagos${qs(params)}`,
  }
}
