// Datos de Cuentas con TanStack Query: consultas (con su caché) y mutaciones. Toda mutación vuelve a pedir lo del lado
// (claves.ts): un abono cambia a la vez la lista, los totales, el detalle y el estado de cuenta.
import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  apiCuentas, type AbonoInput, type ApiCuentas, type ListarCuentasParams, type ListarPagosParams, type SaldoInput, type TerceroCuenta,
  type TipoCuenta,
} from '@/api'
import { useApiQuery } from '@/hooks/useApiQuery'
import { crearCuentasKeys, invalidarCuentas } from './claves'

export function useListaCuentas(tipo: TipoCuenta, params: ListarCuentasParams, habilitada: boolean) {
  return useApiQuery(crearCuentasKeys(tipo).lista(params), () => apiCuentas(tipo).listar(params), { keepPrevious: true, enabled: habilitada })
}

/** Los pagos a proveedores: bajo lo de por pagar, así que abonar y anular los refrescan. */
export function useListaPagos(params: ListarPagosParams, habilitada: boolean) {
  return useApiQuery(crearCuentasKeys('pagar').pagos(params), () => apiCuentas('pagar').listarPagos(params), { keepPrevious: true, enabled: habilitada })
}

export function useResumenCuentas(tipo: TipoCuenta, habilitada: boolean) {
  return useApiQuery(crearCuentasKeys(tipo).resumen(), () => apiCuentas(tipo).resumen(), { enabled: habilitada })
}

export function useArranque(tipo: TipoCuenta) {
  return useApiQuery(crearCuentasKeys(tipo).arranque(), () => apiCuentas(tipo).arranque())
}

export function useDetalleCuenta(tipo: TipoCuenta, id: number) {
  return useApiQuery(crearCuentasKeys(tipo).detalle(id), () => apiCuentas(tipo).detalle(id))
}

export function useEstadoCuenta(tipo: TipoCuenta, tercero: TerceroCuenta) {
  return useApiQuery(crearCuentasKeys(tipo).estadoCuenta(tercero), () => apiCuentas(tipo).estadoCuenta(tercero))
}

/**
 * La cuenta para el formulario de abono: `loading` sigue en true hasta que llega un dato FRESCO de esta apertura, porque
 * el monto por defecto sale del saldo al montarse (como useDetalleParaFormulario en Cobros).
 */
export function useDetalleParaAbono(tipo: TipoCuenta, id: number) {
  const q = useDetalleCuenta(tipo, id)
  const [fresco, setFresco] = useState(false)
  useEffect(() => {
    if (q.data && !q.fetching) setFresco(true)
  }, [q.data, q.fetching])
  return { ...q, loading: q.loading || (q.data !== null && !fresco) }
}

// --- Mutaciones -------------------------------------------------------------

function useMutacion<V, R>(tipo: TipoCuenta, fn: (api: ApiCuentas, v: V) => Promise<R>, cambioArranque = false) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: V) => fn(apiCuentas(tipo), v),
    // onSettled y no onSuccess: un rechazo (saldo que ya cambió, otra persona se adelantó) o un tiempo agotado también
    // dejan la pantalla con datos viejos.
    onSettled: () => { invalidarCuentas(qc, tipo, cambioArranque) },
  })
}

export const useRegistrarAbono = (tipo: TipoCuenta) =>
  useMutacion(tipo, (api, v: { cuentaId: number; abono: AbonoInput }) => api.registrarAbono(v.cuentaId, v.abono))

export const useAnularAbono = (tipo: TipoCuenta) =>
  useMutacion(tipo, (api, v: { abonoId: number; motivo?: string }) => api.anularAbono(v.abonoId, v.motivo))

export const useCrearSaldo = (tipo: TipoCuenta) => useMutacion(tipo, (api, input: SaldoInput) => api.crearSaldo(input))

export const useAnularSaldo = (tipo: TipoCuenta) =>
  useMutacion(tipo, (api, v: { cuentaId: number; motivo?: string }) => api.anularSaldo(v.cuentaId, v.motivo))

export const useGuardarArranque = (tipo: TipoCuenta) => useMutacion(tipo, (api, fecha: string) => api.guardarArranque(fecha), true)
