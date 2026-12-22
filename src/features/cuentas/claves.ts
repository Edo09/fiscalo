// Las claves de TanStack Query de Cuentas: una raíz por lado ('cuentas-cobrar' y 'cuentas-pagar'), que además decide la
// frescura (config/cache.ts). La fecha de arranque es una sola para los dos lados.
import type { QueryClient } from '@tanstack/react-query'
import type { ListarCuentasParams, ListarPagosParams, TerceroCuenta, TipoCuenta } from '@/api'

export function crearCuentasKeys(tipo: TipoCuenta) {
  const raiz = `cuentas-${tipo}` as const
  return {
    /** Todo lo de un lado (para invalidar). */
    todo: [raiz] as const,
    lista: (p: ListarCuentasParams) => [raiz, 'lista', p] as const,
    resumen: () => [raiz, 'resumen'] as const,
    detalle: (id: number) => [raiz, 'detalle', id] as const,
    estadoCuenta: (t: TerceroCuenta) => [raiz, 'estado-cuenta', t] as const,
    arranque: () => [raiz, 'arranque'] as const,
    pagos: (p: ListarPagosParams) => [raiz, 'pagos', p] as const,
  }
}

/**
 * Lo que hay que volver a pedir tras una acción: todo lo del lado. Del otro solo su fecha de arranque (con el primer abono
 * o saldo deja de poder corregirse), salvo que se haya cambiado la fecha: entonces se rehacen las cuentas de los dos.
 */
export function invalidarCuentas(qc: QueryClient, tipo: TipoCuenta, cambioArranque = false): void {
  const otro = crearCuentasKeys(tipo === 'cobrar' ? 'pagar' : 'cobrar')
  void qc.invalidateQueries({ queryKey: crearCuentasKeys(tipo).todo })
  void qc.invalidateQueries({ queryKey: cambioArranque ? otro.todo : otro.arranque() })
}
