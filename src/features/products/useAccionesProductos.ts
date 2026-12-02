// Las escrituras de la lista de Productos y servicios: activar o desactivar, cambiar la categoría y eliminar, de uno o de
// varios a la vez. Cada una avisa con un toast (con «Deshacer» cuando se puede) y refresca la lista.
//
// Los guardias son `useRef`, no estado: `disabled={ocupado}` se pinta DESPUÉS del primer clic, así que un segundo clic en
// el mismo instante todavía pasaría (la misma lección del modal de producto).
import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError, bulkDeleteProducts, bulkUpdateProducts, deleteProduct } from '@/api'
import type { LoteCambios } from '@/api'
import { resumenLote } from '@/lib/productosLista'

/** Un aviso con botón se queda más tiempo: hay que alcanzar a leerlo y decidir. */
const MS_CON_BOTON = 8000

interface BotonAviso { label: string; onClick: () => void }

/** Lo hecho y lo que no, sin esconder nada: éxito, aviso (parte sí, parte no) o error (nada se pudo). */
function avisarLote(res: ReturnType<typeof resumenLote>, boton?: BotonAviso) {
  const razones = [...new Set(res.fallidos.map((f) => f.error).filter(Boolean))].join(' · ')
  const opciones = { description: razones || undefined, action: boton, duration: boton ? MS_CON_BOTON : undefined }
  if (res.hechos === 0) toast.error(res.texto, opciones)
  else if (res.fallidos.length > 0) toast.warning(res.texto, opciones)
  else toast.success(res.texto, opciones)
}

export interface AccionesProductos {
  /** Ids con un cambio de Activo en camino y el estado que se les está poniendo: el interruptor lo muestra sin esperar. */
  pendientes: ReadonlyMap<number, boolean>
  /** Hay una escritura de la barra en curso: sus botones se apagan. */
  ocupado: boolean
  cambiarActivo: (id: number, activo: boolean) => Promise<void>
  eliminarUno: (id: number) => Promise<void>
  /** Las del lote devuelven false si no corrieron porque otra de la barra seguía en curso. */
  activarLote: (ids: number[]) => Promise<boolean>
  desactivarLote: (ids: number[]) => Promise<boolean>
  categoriaLote: (ids: number[], categoryId: number | null) => Promise<boolean>
  eliminarLote: (ids: number[]) => Promise<boolean>
}

/** `alEscribir` corre tras CUALQUIER escritura que llegó al servidor: ahí la pantalla suelta la selección. */
export function useAccionesProductos(alEscribir: () => void): AccionesProductos {
  const queryClient = useQueryClient()
  const refrescar = () => queryClient.invalidateQueries({ queryKey: ['products'] })

  // Un interruptor: un cambio por producto a la vez.
  const enVuelo = useRef(new Set<number>())
  const [pendientes, setPendientes] = useState<ReadonlyMap<number, boolean>>(new Map())
  const marcar = (id: number, activo: boolean | null) => setPendientes((m) => {
    const n = new Map(m)
    if (activo === null) n.delete(id)
    else n.set(id, activo)
    return n
  })

  const cambiarActivo = async (id: number, activo: boolean, deshaciendo = false): Promise<void> => {
    if (enVuelo.current.has(id)) return
    enVuelo.current.add(id)
    marcar(id, activo)
    try {
      const r = await bulkUpdateProducts([id], { activo: activo ? 1 : 0 })
      if (r.fallidos.length > 0) {
        toast.error(r.fallidos[0].error)
        return
      }
      alEscribir()
      if (deshaciendo) toast.success('Se deshizo el cambio.')
      else {
        toast.success(activo ? 'Producto activado.' : 'Producto desactivado.', {
          duration: MS_CON_BOTON,
          action: { label: 'Deshacer', onClick: () => void cambiarActivo(id, !activo, true) },
        })
      }
      // El interruptor sigue mostrando lo nuevo hasta que la lista ya lo trae (si no, rebotaría al valor viejo un instante).
      await refrescar()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo cambiar el estado del producto.')
    } finally {
      enVuelo.current.delete(id)
      marcar(id, null)
    }
  }

  const eliminarUno = async (id: number): Promise<void> => {
    try {
      await deleteProduct(id)
      alEscribir()
      void refrescar()
      toast.success('Producto eliminado.')
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo eliminar el producto.')
    }
  }

  // La barra: una escritura a la vez.
  const enBarra = useRef(false)
  const [ocupado, setOcupado] = useState(false)
  const exclusiva = async (correr: () => Promise<void>): Promise<boolean> => {
    if (enBarra.current) return false
    enBarra.current = true
    setOcupado(true)
    try {
      await correr()
    } finally {
      enBarra.current = false
      setOcupado(false)
    }
    return true
  }

  const cambiarLote = (ids: number[], cambios: LoteCambios, accion: 'activar' | 'desactivar' | 'categoria', deshaciendo = false) =>
    exclusiva(async () => {
      try {
        const r = await bulkUpdateProducts(ids, cambios)
        const res = resumenLote(r, accion)
        alEscribir()
        void refrescar()
        // Activar y desactivar se deshacen sobre lo que sí cambió; deshacer no ofrece deshacer lo deshecho.
        const inverso = accion === 'activar' ? 'desactivar' : accion === 'desactivar' ? 'activar' : null
        avisarLote(res, inverso && !deshaciendo && res.hechos > 0
          ? { label: 'Deshacer', onClick: () => void cambiarLote(r.ok, { activo: inverso === 'activar' ? 1 : 0 }, inverso, true) }
          : undefined)
      } catch (e) {
        toast.error(e instanceof ApiError ? e.message : 'No se pudo completar el cambio. Inténtalo de nuevo.')
      }
    })

  const eliminarLote = (ids: number[]) =>
    exclusiva(async () => {
      try {
        const r = await bulkDeleteProducts(ids)
        const res = resumenLote(r, 'eliminar')
        alEscribir()
        void refrescar()
        // Lo que no se puede eliminar (tiene movimientos, está en una factura…) se puede dejar de ofrecer: desactivarlo.
        const rechazados = r.fallidos.map((f) => f.id)
        avisarLote(res, rechazados.length > 0
          ? { label: 'Desactivar esos', onClick: () => void cambiarLote(rechazados, { activo: 0 }, 'desactivar') }
          : undefined)
      } catch (e) {
        toast.error(e instanceof ApiError ? e.message : 'No se pudo eliminar. Inténtalo de nuevo.')
      }
    })

  return {
    pendientes,
    ocupado,
    cambiarActivo,
    eliminarUno,
    activarLote: (ids) => cambiarLote(ids, { activo: 1 }, 'activar'),
    desactivarLote: (ids) => cambiarLote(ids, { activo: 0 }, 'desactivar'),
    categoriaLote: (ids, categoryId) => cambiarLote(ids, { category_id: categoryId }, 'categoria'),
    eliminarLote,
  }
}
