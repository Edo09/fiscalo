// Lectura de una factura por foto (spec api-gratex docs/specs/lectura-factura-foto.md, entrega B): une el aplicador de la
// lectura (aplicadorDeLectura.ts) con React y con las consultas de proveedores de la app.
//
// El formulario le pasa, en cada render, sus valores de hoy y sus `set…`; el aplicador los lee en el momento de usarlos (la
// lectura llega mucho después de pintar), por eso la «superficie» viaja en una ref que se actualiza tras cada render.
import { useEffect, useRef, useState } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { consultarRnc, createProveedor, listProveedores, mapProveedorRow } from '@/api'
import type { Proveedor } from '@/types/domain'
import {
  crearAplicador, type DepsAplicador, type LecturaAplicada, type SuperficieFormulario,
} from './aplicadorDeLectura'
import { elegirPorRnc, resolverProveedor } from './proveedorDeLectura'

/** El proveedor propio con ese RNC (solo dígitos), o null. Mismo criterio que el aviso de RNC repetido de Proveedores. */
async function buscarPropio(rnc: string): Promise<Proveedor | null> {
  const res = await listProveedores({ query: rnc, pageSize: 5 })
  const fila = elegirPorRnc(res.items, rnc)
  return fila ? mapProveedorRow(fila) : null
}

/** Las consultas reales: los proveedores propios, la DGII, el alta de un proveedor y la foto local (`blob:`). */
export function depsReales(queryClient: QueryClient): DepsAplicador {
  return {
    resolverProveedor: (rnc) => resolverProveedor(rnc, { buscar: buscarPropio, consultar: consultarRnc }),
    // Igual que crear un proveedor desde el selector: refresca la lista, avisa y devuelve el proveedor ya con la forma del formulario.
    crearProveedor: async (nombre, rnc) => {
      const res = await createProveedor({ nombre, rnc, activo: true })
      void queryClient.invalidateQueries({ queryKey: ['proveedores'] })
      toast.success(`Proveedor "${nombre}" creado.`)
      return { id: String(res.id), nombre, rnc, contacto: '', tel: '', balance: 0, compras: 0, activo: true }
    },
    crearUrl: (archivo) => URL.createObjectURL(archivo),
    revocarUrl: (url) => URL.revokeObjectURL(url),
  }
}

export function useLecturaEnFormulario(superficie: SuperficieFormulario) {
  const queryClient = useQueryClient()
  const [leida, setLeida] = useState<LecturaAplicada | null>(null)

  // El aplicador se crea una sola vez y lee la superficie vigente de aquí (igual que las refs de useHistoryNav).
  const vigente = useRef(superficie)
  useEffect(() => {
    vigente.current = superficie
  })
  const [aplicador] = useState(() => crearAplicador(depsReales(queryClient), setLeida, () => vigente.current))

  // Al salir de la página se libera la foto (`blob:`) y se descarta lo pendiente.
  useEffect(() => () => aplicador.liberar(), [aplicador])

  return {
    leida,
    aplicar: aplicador.aplicar,
    deshacer: aplicador.deshacer,
    descartar: aplicador.descartar,
    agregarProveedor: aplicador.agregarProveedor,
  }
}
