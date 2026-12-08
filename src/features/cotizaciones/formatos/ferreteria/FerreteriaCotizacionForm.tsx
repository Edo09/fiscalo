import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Icon, Btn, Money, Spinner } from '@/components/ui'
import {
  ApiError, createCotizacion, updateCotizacion, deleteCotizacion, previewCotizacion,
  getCotizacion, getCotizacionPdf, getClient, getBranding, getEmisor, mapClientRow,
} from '@/api'
import type { CotizacionRow, IndicadorFacturacion } from '@/api'
import { BorradorBanner } from '@/features/borradores/BorradorBanner'
import { useBorrador, type BorradorAbierto } from '@/features/borradores/useBorradores'
import { NewClientModal } from '@/features/clients/NewClientModal'
import { ProductoCombobox } from '@/features/products/ProductoCombobox'
import { UnidadMedidaSelect } from '@/components/UnidadMedidaSelect'
import {
  MSG_UNIDAD, admiteDecimales, problemaCantidad, unidadValida, useUnidadesMedida,
} from '@/components/unidadesMedida'
import { presentDocument } from '@/lib/file'
import { ahoraLocal, hoyLocal } from '@/lib/date'
import { fechaAlReabrir, type ContenidoCotizacion, type ContenidoFerreteria } from '@/lib/borradores'
import { aNumero } from '@/lib/format'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import { useAvisoSalida } from '@/hooks/useAvisoSalida'
import type { Nav } from '@/config/navigation'
import type { Cliente, Producto } from '@/types/domain'
import { totalesFerreteria, type AjustesFerreteriaForm } from './totales'
import {
  MAX_DESCRIPCION, cuerpoFerreteria, ferreteriaFormSchema, lineaEnBlanco, mapearErrores, sinErrores,
  type ErroresFerreteria, type LineaFerreteriaForm,
} from './schema'
import { BloqueCliente } from './BloqueCliente'
import { CampoDescuento } from './CampoDescuento'
import { DescripcionLinea } from './DescripcionLinea'
import { clienteDeFila, formatearRnc, lineaDesdeProducto, lineaLibre, lineasDeFila } from './lineas'
import { cambiosLineas, fotoLineas, idNuevo, idParaFilaEnBlanco } from './cambios'
import { AccionesEdicion } from './AccionesEdicion'
import { TEXTOS_COTIZACION, imprimirGuardado } from './imprimirGuardado'
import { AccionesCotizacion } from '../../AccionesCotizacion'
import { usePermisosCotizacion } from '../../permisosCotizacion'
import '@/styles/factura-doc.css'

/* FISCALO — Cotización con el formato de Ferretería (spec 8.1).

   El mismo papel que la factura, con lo que pide la hoja de Excel de la
   tienda ("COTIZACION MERCANCIAS"): cantidad, descripción, valor unitario y
   valor total; Sub-total, ITBIS y TOTAL; y debajo los cargos y abonos que la
   hoja deja en blanco hasta que hacen falta.

   A diferencia de la de Gratex, cada línea es un artículo del catálogo (o una
   línea libre) con su unidad y su ITBIS, y el precio va SIN ITBIS: el impuesto
   se suma encima, como en la hoja. Así la cotización se convierte en factura
   con las líneas ligadas a sus productos y la venta descuenta inventario.

   Los totales de la pantalla salen de totalesFerreteria(), las mismas cuentas
   que hace el servidor al guardar (que ignora cualquier total que se le mande).

   El descuento tiene su propia fila bajo el Sub-total (CampoDescuento): se resta
   ANTES del ITBIS y de la retención, y solo se ofrece si el backend lo guarda
   (branding.cotizacion_descuento). Los cargos y abonos siguen debajo del ITBIS.
   No hay envío por correo: para este formato todavía no existe. */

/** Opciones del indicador de facturación DGII (tasa de ITBIS de la línea). */
const IND_FACT_OPCIONES: { value: IndicadorFacturacion; label: string }[] = [
  { value: 1, label: '18%' },
  { value: 2, label: '16%' },
  { value: 3, label: 'Tasa 0%' },
  { value: 4, label: 'Exento' },
]

const SIN_AJUSTES: AjustesFerreteriaForm = {
  cargosBancarios: 0, manejoBancario: 0, manoObra: 0, abono: 0, retencion: false, descuento: 0,
}

/** Descuento, cargos y abonos guardados: montos DECIMAL como texto; una clave ausente es 0. */
function ajustesDeFila(row: CotizacionRow): AjustesFerreteriaForm {
  const a = row.ajustes ?? {}
  return {
    cargosBancarios: aNumero(a.cargos_bancarios),
    manejoBancario: aNumero(a.manejo_bancario),
    manoObra: aNumero(a.mano_obra),
    abono: aNumero(a.abono),
    // Se guarda el MONTO de la retención; la casilla solo dice si la hay. Al
    // guardar, el backend la vuelve a calcular sobre el Sub-total de ese momento.
    retencion: aNumero(a.retencion_isr) > 0,
    descuento: aNumero(a.descuento),
  }
}

/**
 * La cotización tal como se cargó. Contra ella se marca, campo por campo, lo
 * que se tocó (como en la factura simple); si el usuario devuelve un campo a
 * como estaba, deja de contar.
 */
interface FotoCotizacion {
  clienteId: string | null
  fecha: string
  ajustes: AjustesFerreteriaForm
  /** Solo las líneas con contenido (ver fotoLineas). */
  lineas: LineaFerreteriaForm[]
}

const CLAVES_AJUSTES = Object.keys(SIN_AJUSTES) as (keyof AjustesFerreteriaForm)[]

/** 409: el formato del tenant ya no es este (pantalla vieja). Nada de lo que se haga aquí se puede guardar. */
const esDesactualizada = (e: unknown): e is ApiError => e instanceof ApiError && e.status === 409

/** Un monto del grupo "Cargos y abonos": etiqueta a la izquierda y el campo donde va la cifra. */
function CampoAjuste({
  id, label, value, error, cambiado, onValue,
}: {
  id: string
  label: string
  value: number
  error?: string
  /** Difiere de lo guardado: se marca como los demás campos tocados. */
  cambiado?: boolean
  onValue: (v: number) => void
}) {
  return (
    <>
      <div className="fx-total-linea">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          className={'fx-field fx-num fx-ajuste-monto' + (cambiado ? ' fx-mod' : '') + (error ? ' fx-field--err' : '')}
          type="number" min={0} step="0.01" inputMode="decimal"
          value={value}
          onChange={(e) => onValue(+e.target.value || 0)}
          aria-invalid={error ? true : undefined}
        />
      </div>
      {error && <span className="fx-err fx-ajuste-err"><Icon name="alert-circle" size={12} />{error}</span>}
    </>
  )
}

export function FerreteriaCotizacionForm({ nav, cotizacionId, borradorGuardado = null }: {
  nav: Nav
  cotizacionId: number | null
  /**
   * El borrador guardado en este equipo (features/borradores) desde el que se abrió una cotización NUEVA; null = en blanco.
   * Llega con el contenido de cualquier formato (ver CotizacionFormatoUI.Form): aquí solo vale el de Ferretería.
   */
  borradorGuardado?: BorradorAbierto<ContenidoCotizacion> | null
}) {
  const queryClient = useQueryClient()
  const editando = cotizacionId != null

  // Lo guardado en el borrador de origen, si es de este formato (null en una cotización en blanco o al editar). Solo alimenta
  // los valores iniciales de abajo, que tienen que quedar completos en el PRIMER render: useBorrador toma de ese render la
  // firma de «lo guardado», y un borrador sin tocar sale limpio (sin aviso al salir) solo si el formulario ya nace tal como estaba.
  const abierto: BorradorAbierto<ContenidoFerreteria> | null =
    borradorGuardado != null && borradorGuardado.contenido.formato === 'ferreteria'
      ? { ...borradorGuardado, contenido: borradorGuardado.contenido }
      : null

  const [cliente, setCliente] = useState<Cliente | null>(() => abierto?.contenido.cliente ?? null)
  /** false mientras el cliente es la ficha provisional de la fila (todavía sin su RNC). */
  const [clienteCompleto, setClienteCompleto] = useState(true)
  /** Nombre escrito a mano (NombreClienteLibre) que todavía no se guardó como cliente. */
  const [clienteLibre, setClienteLibre] = useState(() => abierto?.contenido.clienteLibre ?? '')
  /** Lo escrito en el buscador de clientes sin elegir un resultado (ver ClientCombobox). */
  const [busquedaCliente, setBusquedaCliente] = useState('')
  const [nuevoCliente, setNuevoCliente] = useState(false)
  // Un borrador reabre con la fecha de hoy si la que tenía era la del día en que se guardó (la que el formulario trae por
  // defecto); una fecha escrita a propósito se queda (ver fechaAlReabrir).
  const [fecha, setFecha] = useState(() =>
    abierto ? fechaAlReabrir(abierto.contenido.fecha, abierto.dia, hoyLocal()) : hoyLocal(),
  )
  /** Día con que se cargó ('YYYY-MM-DD'). Si no se cambia, el PUT no manda fecha y se conserva la hora. */
  const [fechaGuardada, setFechaGuardada] = useState('')
  // Las líneas de un borrador traen ids 1..n (al leerlo, ver lib/borradores.ts); las que se agreguen después siguen desde el
  // mayor (ver idNuevo).
  const [lineas, setLineas] = useState<LineaFerreteriaForm[]>(() => abierto?.contenido.lineas ?? [])
  const [ajustes, setAjustes] = useState<AjustesFerreteriaForm>(() => abierto?.contenido.ajustes ?? SIN_AJUSTES)
  // Un borrador con algo en «Cargos y abonos» (o con un descuento) lo reabre abierto: así estaba al guardarlo.
  const [ajustesAbiertos, setAjustesAbiertos] = useState(() => {
    const a = abierto?.contenido.ajustes
    return a != null
      && (a.cargosBancarios !== 0 || a.manejoBancario !== 0 || a.manoObra !== 0 || a.abono !== 0 || a.retencion || a.descuento !== 0)
  })
  const [codigo, setCodigo] = useState('')
  const [errores, setErrores] = useState<ErroresFerreteria>(sinErrores)
  const [guardando, setGuardando] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [borrando, setBorrando] = useState(false)
  /** Texto del 409. Con él la pantalla ya no guarda: solo ofrece recargar. */
  const [desactualizada, setDesactualizada] = useState<string | null>(null)
  /** Al editar: ya se volcó la fila en el formulario. */
  const [listo, setListo] = useState(!editando)
  /** Foto del documento tal como se cargó (ver FotoCotizacion); null = nueva o sin cargar. */
  const [original, setOriginal] = useState<FotoCotizacion | null>(null)

  // --- Emisor: el membrete del papel, igual que en la factura ---
  const { data: emisor } = useApiQuery(['emisor'], getEmisor)
  const { data: branding } = useApiQuery(['branding'], getBranding)
  const emisorNombre = emisor?.nombre_comercial || emisor?.razon_social || ''
  const contactoEmisor = [emisor?.telefono, emisor?.correo].filter(Boolean).join(' · ')
  // Qué unidades admiten fracciones (metro, kilo) y cuáles se cuentan enteras.
  const unidades = useUnidadesMedida()
  // PDF, Conduce y Facturar de la cotización guardada (las mismas del listado).
  const permisos = usePermisosCotizacion()

  // --- Carga al editar ---
  // Misma clave que CotizacionEditor: la fila ya está en la caché.
  const detalle = useApiQuery(
    ['cotizaciones', 'detail', cotizacionId],
    () => (cotizacionId != null ? getCotizacion(cotizacionId) : Promise.resolve(null)),
  )
  const cargada = useRef(false)
  useEffect(() => {
    const row = detalle.data
    if (cargada.current || !row) return
    cargada.current = true
    const ls = lineasDeFila(row)
    const aj = ajustesDeFila(row)
    const dia = String(row.date ?? '').slice(0, 10)
    const cli = clienteDeFila(row)
    setCodigo(row.code || `#${row.id}`)
    setLineas(ls)
    setAjustes(aj)
    setFecha(dia || hoyLocal())
    setFechaGuardada(dia)
    setCliente(cli)
    setClienteCompleto(cli == null)
    setOriginal({ clienteId: cli?.id ?? null, fecha: dia || hoyLocal(), ajustes: aj, lineas: fotoLineas(ls, lineaEnBlanco) })
    setListo(true)
  }, [detalle.data])

  // La fila solo trae id y nombre del cliente: se busca la ficha completa para
  // mostrar su RNC (va impreso en el PDF). Si el usuario ya eligió otro, se respeta.
  const clienteId = detalle.data?.client_id ?? null
  const clienteDetalle = useApiQuery(
    ['clients', 'detail', clienteId],
    () => (clienteId ? getClient(clienteId) : Promise.resolve(null)),
  )
  useEffect(() => {
    const row = clienteDetalle.data
    if (!row || clienteCompleto) return
    setCliente((c) => (c && c.id === String(row.id) ? mapClientRow(row) : c))
    setClienteCompleto(true)
  }, [clienteDetalle.data, clienteCompleto])

  // --- Totales: las mismas cuentas que el servidor (spec 6.2) ---
  const t = useMemo(
    () => totalesFerreteria(lineas.map((l) => ({ cantidad: l.cantidad, precio: l.precio, indFact: l.indFact })), ajustes),
    [lineas, ajustes],
  )
  /** Las líneas que se guardan: las filas vacías se descartan sin avisar (ver lineaEnBlanco). */
  const enUso = lineas.filter((l) => !lineaEnBlanco(l))
  // Un negativo también cuenta: el grupo no se puede cerrar con el error dentro.
  // El descuento no cuenta aquí: tiene su propia fila bajo el Sub-total, fuera del grupo.
  const hayAjustes = ajustes.cargosBancarios !== 0 || ajustes.manejoBancario !== 0 || ajustes.manoObra !== 0
    || ajustes.abono !== 0 || ajustes.retencion
  // Abierto si el usuario lo abrió o si ya tiene algo: con valores no se puede
  // esconder, porque cambian el TOTAL.
  const ajustesVisibles = ajustesAbiertos || hayAjustes
  // La fila "Descuento" solo sale si el backend sabe guardarla (branding), o si
  // la cotización ya trae uno: el backend viejo rechazaría un concepto que no
  // conoce, y ofrecer la fila para que el guardado falle sería peor que no ofrecerla.
  const descuentoVisible = branding?.cotizacion_descuento === true || ajustes.descuento !== 0

  // --- Qué se tocó respecto a la cotización cargada (como la factura simple) ---
  // Una nueva no tiene foto: nada sale marcado y hayCambios es false.
  const cambios = cambiosLineas(original?.lineas ?? null, lineas, lineaEnBlanco)
  const clienteCambiado = original != null && ((cliente?.id ?? null) !== original.clienteId || clienteLibre.trim() !== '')
  const fechaCambiada = original != null && fecha !== original.fecha
  const ajusteCambiado = (k: keyof AjustesFerreteriaForm) => original != null && ajustes[k] !== original.ajustes[k]
  const hayCambios = clienteCambiado || fechaCambiada || CLAVES_AJUSTES.some(ajusteCambiado) || cambios.hayCambios
  const marca = (cond: boolean) => (cond ? ' fx-mod' : '')

  // --- Salir sin guardar y borrador local ---
  // Una nueva avisa en cuanto tiene algo escrito y sin guardar; una existente, cuando se tocó algo.
  const hayAlgoEscrito = cliente != null || clienteLibre.trim() !== '' || enUso.length > 0 || hayAjustes
    || ajustes.descuento !== 0
  // El borrador local de esta cotización (features/borradores): solo se guarda si la persona lo pide, y crearla lo quita (ver
  // guardar). Solo una cotización NUEVA lo ofrece; al editar también se llama al hook (no hay hooks condicionales) pero nada
  // lo ata ni lo guarda. Se guardan las líneas con contenido (enUso): una fila vacía nunca hace sucio a un borrador.
  const borr = useBorrador({
    kind: 'cotizacion_ferreteria',
    contenido: { formato: 'ferreteria', cliente, clienteLibre, fecha, ajustes, lineas: enUso },
    resumen: { cliente: cliente?.nombre ?? (clienteLibre.trim() || null), total: t.total, etiqueta: null },
    abierto,
  })
  const salida = useAvisoSalida(
    // Nueva: pregunta con algo escrito Y sin guardar; un borrador recién guardado, o abierto y sin tocar, sale sin avisar.
    editando ? hayCambios : hayAlgoEscrito && borr.sucio,
    editando
      ? `Los cambios de la cotización ${codigo} no se han guardado. Si sales ahora, se pierden.`
      : 'Esta cotización no se ha guardado: no tiene número y no aparecerá en el listado. Si sales ahora, se pierde.',
    // Mientras se guarda o se borra no se pregunta: la navegación espera.
    guardando || borrando,
    // Con algo escrito, el diálogo de salida ofrece dejarlo como borrador (no mientras se guarda, ni con el formato desactualizado).
    !editando && hayAlgoEscrito && !guardando && !desactualizada ? borr.guardar : null,
  )
  const tituloGuardar = !hayAlgoEscrito
    ? 'Escribe un cliente o una línea para guardar el borrador.'
    : !borr.sucio ? 'El borrador está al día.' : undefined

  // --- Cliente ---
  const quitarErrCliente = () => setErrores((e) => (e.cliente ? { ...e, cliente: undefined } : e))
  const seleccionarCliente = (c: Cliente | null) => {
    setCliente(c)
    setClienteCompleto(true)
    // El nombre libre ya no aplica: o se eligió un cliente, o se va a buscar otro.
    setClienteLibre('')
    quitarErrCliente()
    // Su lista de precio rige los productos que se agreguen después; las líneas que ya están
    // conservan su precio y solo se avisa. Cargar una cotización guardada no pasa por aquí.
    if (c?.listaPrecio && lineas.some((l) => l.precio > 0)) {
      toast.info(`Este cliente compra al Precio ${c.listaPrecio}. Los productos que ya agregaste conservan su precio unitario.`)
    }
  }

  // --- Líneas ---
  const quitarErrLinea = (id: number) =>
    setErrores((e) => {
      if (!(id in e.lineas)) return e
      const ls = { ...e.lineas }
      delete ls[id]
      return { ...e, lineas: ls }
    })
  const quitarErrForm = () => setErrores((e) => (e.form ? { ...e, form: undefined } : e))
  const updLinea = (id: number, cambio: Partial<LineaFerreteriaForm>) => {
    setLineas((ls) => ls.map((l) => (l.id === id ? { ...l, ...cambio } : l)))
    quitarErrLinea(id)
  }
  const delLinea = (id: number) => {
    setLineas((ls) => ls.filter((l) => l.id !== id))
    quitarErrLinea(id)
  }
  const addLineaLibre = () => {
    // idNuevo: nunca el id de una línea guardada, o la nueva pasaría por esa, editada.
    setLineas((ls) => [...ls, lineaLibre(idNuevo(ls, original?.lineas ?? null))])
    quitarErrForm()
  }
  /**
   * Artículo del catálogo (lineaDesdeProducto: su nombre, su precio SIN ITBIS,
   * su unidad, su tasa y si es bien o servicio). Si la última fila sigue vacía
   * se reemplaza, para no dejar huecos. `precio` es el de la lista que se eligió
   * en el buscador (un producto con varias listas pregunta antes, salvo que el
   * cliente tenga la suya); sin él, el del producto.
   */
  const addProducto = (p: Producto, precio?: number) => {
    setLineas((ls) => {
      const ultima = ls[ls.length - 1]
      return ultima && lineaEnBlanco(ultima)
        ? [...ls.slice(0, -1), lineaDesdeProducto(p, idParaFilaEnBlanco(ultima, ls, original?.lineas ?? null), precio)]
        : [...ls, lineaDesdeProducto(p, idNuevo(ls, original?.lineas ?? null), precio)]
    })
    quitarErrForm()
  }

  // --- Cargos y abonos ---
  const updAjuste = <K extends keyof AjustesFerreteriaForm>(k: K, v: AjustesFerreteriaForm[K]) => {
    setAjustes((a) => ({ ...a, [k]: v }))
    // El abono se juzga contra el TOTAL: cualquier ajuste puede resolverlo.
    setErrores((e) => (Object.keys(e.ajustes).length > 0 ? { ...e, ajustes: {} } : e))
  }

  /**
   * Valida con ferreteriaFormSchema y arma el cuerpo del API. Pinta los errores
   * junto a cada campo y resume cuántos hay. null = hay algo que corregir.
   */
  const validar = () => {
    const res = ferreteriaFormSchema({
      problemaCantidad: (c, u) => problemaCantidad(c, { unidadId: u, catalogo: unidades, maxDecimales: 2 }),
      problemaUnidad: (u) => (unidadValida(u, unidades) ? null : MSG_UNIDAD),
    }).safeParse({
      cliente,
      clienteEscrito: { buscador: cliente ? '' : busquedaCliente, libre: cliente ? '' : clienteLibre.trim() },
      fecha,
      lineas: enUso,
      ajustes,
    })
    if (!res.success) {
      setErrores(mapearErrores(res.error, enUso))
      const n = res.error.issues.length
      toast.error(n === 1 ? 'Revisa 1 campo de la cotización.' : `Revisa ${n} campos de la cotización.`)
      return null
    }
    if (!cliente) return null
    setErrores(sinErrores())
    // Nueva: el día elegido con la hora de ahora. Editando, la fecha solo
    // viaja si se cambió el día; si no, el backend conserva la fecha y la hora.
    const date = editando && fecha === fechaGuardada ? undefined : `${fecha} ${ahoraLocal().slice(11)}`
    return cuerpoFerreteria({ clienteId: Number(cliente.id), lineas: enUso, ajustes, date })
  }

  // El guardado sigue aunque la pantalla se cierre a mitad (p. ej. la sesión
  // venció): en ese caso no debe navegar ni imprimir desde una vista que ya no está.
  const montado = useRef(false)
  useEffect(() => {
    montado.current = true
    return () => { montado.current = false }
  }, [])

  /**
   * Acción única: un doble clic crearía la misma cotización dos veces (y
   * gastaría dos números). Guardar e imprimir comparten el candado porque
   * imprimir también guarda.
   *
   * Como en la factura simple: guarda, vuelve al listado y, si se pidió,
   * imprime la cotización ya guardada (nunca lo que hay en pantalla).
   *
   * @param imprimir true = mandar a imprimir (hoja carta) al terminar.
   */
  const guardar = useAccionUnica(async (imprimir: boolean) => {
    if (desactualizada) return
    const cuerpo = validar()
    if (!cuerpo) return
    setGuardando(true)
    let id: number | undefined
    try {
      if (cotizacionId != null) {
        await updateCotizacion({ id: cotizacionId, ...cuerpo })
        id = cotizacionId
        toast.success(`Cotización ${codigo} actualizada.`)
      } else {
        const res = await createCotizacion(cuerpo)
        // La cotización ya existe: su borrador (si la persona lo guardó) ya no hace falta. Una creación que falla salta al
        // catch de abajo y lo conserva.
        borr.alCrearDocumento()
        id = res?.id
        toast.success(`Cotización ${res.code} creada.`)
      }
      void queryClient.invalidateQueries({ queryKey: ['cotizaciones'] })
      if (!montado.current) return
      salida.liberar()
      nav('cotizaciones', null, { replace: true })
    } catch (e) {
      // Los 422 del servidor dicen qué línea o qué monto falla: se muestran tal cual.
      if (esDesactualizada(e)) setDesactualizada(e.message)
      else toast.error(e instanceof ApiError ? e.message : 'No se pudo guardar la cotización.')
      setGuardando(false)
      return
    }
    if (!imprimir) return

    // Ya guardada: si la impresión falla, la cotización queda y se imprime
    // desde el listado, que es donde ya está el usuario.
    if (id == null) {
      // Sin el id no hay de dónde pedir el PDF; la cotización sí quedó.
      console.warn('[cotización] la respuesta del guardado no trae el id; no se imprime')
      toast.error(TEXTOS_COTIZACION.guardadoSinImprimir)
      return
    }
    const guardada = id
    await imprimirGuardado(
      { pdf: () => getCotizacionPdf(guardada), textos: TEXTOS_COTIZACION },
      TEXTOS_COTIZACION.guardadoSinImprimir,
    )
  })

  const vistaPrevia = async () => {
    if (desactualizada) return
    const cuerpo = validar()
    if (!cuerpo) return
    setPreviewing(true)
    const tid = toast.loading('Generando vista previa…')
    try {
      // Editando viaja el id: el PDF sale con el formato y el número de esa cotización.
      presentDocument(await previewCotizacion(cotizacionId != null ? { ...cuerpo, id: cotizacionId } : cuerpo))
      toast.success('Vista previa generada.', { id: tid })
    } catch (e) {
      if (esDesactualizada(e)) {
        toast.dismiss(tid)
        setDesactualizada(e.message)
      } else {
        toast.error(e instanceof ApiError ? e.message : 'No se pudo generar la vista previa.', { id: tid })
      }
    } finally {
      setPreviewing(false)
    }
  }

  const borrar = useAccionUnica(async () => {
    if (cotizacionId == null) return
    setBorrando(true)
    try {
      await deleteCotizacion(cotizacionId)
      void queryClient.invalidateQueries({ queryKey: ['cotizaciones'] })
      // Sus conduces siguen, pero sin cotización de origen (la FK queda en
      // null): el listado de conduces tiene que pasar a decir "eliminada".
      void queryClient.invalidateQueries({ queryKey: ['conduces'] })
      toast.success(`Cotización ${codigo} eliminada.`)
      salida.liberar()
      nav('cotizaciones', null, { replace: true })
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo eliminar la cotización.')
      setBorrando(false)
    }
  })

  // Lo escrito no se puede guardar en esta pantalla (el formato cambió): el
  // usuario ya decidió recargar, así que no se le vuelve a preguntar.
  const recargar = () => {
    salida.liberar()
    window.location.reload()
  }

  /** Guardar (y dejar como borrador) no está disponible mientras se elimina la cotización o todavía no se cargó. */
  const bloqueado = borrando || !listo

  return (
    <div className="page fx-desk">
      <div className="row between" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
        <Btn variant="secondary" size="sm" icon="arrow-left" onClick={() => nav('cotizaciones')}>Cotizaciones</Btn>
        {editando && confirmDel ? (
          <span className="row gap-sm" style={{ alignItems: 'center' }}>
            <span className="text-sm muted">¿Eliminar esta cotización?</span>
            <Btn variant="ghost" size="sm" onClick={() => setConfirmDel(false)}>No</Btn>
            <Btn variant="danger" size="sm" onClick={() => void borrar()} disabled={borrando}>
              {borrando ? 'Eliminando…' : 'Sí, eliminar'}
            </Btn>
          </span>
        ) : editando ? (
          // marginLeft auto: si baja sola a otra línea, sigue a la derecha.
          <span className="row gap-sm" style={{ flexWrap: 'wrap', justifyContent: 'flex-end', marginLeft: 'auto' }}>
            {/* Salen de la cotización GUARDADA: con cambios en pantalla, el PDF,
                el conduce o la factura no serían lo que el usuario está viendo. */}
            {listo && detalle.data && (
              <AccionesCotizacion
                cotizacion={detalle.data}
                nav={nav}
                permisos={permisos}
                bloqueo={
                  guardando ? 'Guardando la cotización…'
                    : hayCambios ? 'Guarda los cambios primero: el PDF, el conduce y la factura salen de la cotización guardada.'
                      : null
                }
              />
            )}
            <Btn variant="ghost" size="sm" icon="trash-2" style={{ color: 'var(--danger)' }} onClick={() => setConfirmDel(true)}>
              Eliminar
            </Btn>
          </span>
        ) : null}
      </div>

      {/* Borrador guardado en este equipo: dice cuándo se guardó y deja eliminarlo. Eliminado, ya no hay nada que perder. */}
      <BorradorBanner
        borr={borr}
        onEliminado={() => { salida.liberar(); nav('cotizaciones', null, { replace: true }) }}
      />

      <article className="fx-sheet fx-sheet--ancha">
        {/* --- Emisor + identificación del documento --- */}
        <header className="fx-head">
          <div>
            {branding?.logo_data_uri && <img className="fx-logo" src={branding.logo_data_uri} alt="" />}
            <div className="fx-emisor-name">{emisorNombre || 'Tu empresa'}</div>
            {emisor?.direccion && <div className="fx-emisor-line">{emisor.direccion}</div>}
            {contactoEmisor && <div className="fx-emisor-line">{contactoEmisor}</div>}
            {emisor?.rnc && <div className="fx-emisor-line">RNC {formatearRnc(emisor.rnc)}</div>}
          </div>

          <div className="fx-meta">
            <span className="fx-eyebrow">Propuesta comercial</span>
            <div className="fx-tipo-fijo">Cotización mercancías</div>
            <span className={'fx-numero' + (codigo ? '' : ' fx-numero-pend')}>
              {codigo || 'Se asigna al guardar'}
            </span>
            <label className="fx-eyebrow" htmlFor="fx-cot-fecha">Fecha</label>
            <input
              id="fx-cot-fecha"
              className={'fx-field' + marca(fechaCambiada) + (errores.fecha ? ' fx-field--err' : '')}
              type="date"
              value={fecha}
              onChange={(e) => {
                setFecha(e.target.value)
                if (errores.fecha) setErrores((er) => ({ ...er, fecha: undefined }))
              }}
              style={{ textAlign: 'right', width: 'auto' }}
              aria-invalid={errores.fecha ? true : undefined}
            />
            {errores.fecha && <span className="fx-err"><Icon name="alert-circle" size={12} />{errores.fecha}</span>}
          </div>
        </header>

        <div className="fx-rule" />

        {/* --- Cliente: el mismo rótulo que la hoja impresa --- */}
        {/* El modal de cliente nuevo va al final, fuera de la hoja (ver BloqueCliente). */}
        <BloqueCliente
          cliente={cliente}
          clienteCompleto={clienteCompleto}
          clienteLibre={clienteLibre}
          error={errores.cliente}
          avisoSinDoc="Este cliente no tiene RNC ni cédula: la cotización sale sin ese dato."
          onSeleccionar={seleccionarCliente}
          onBusquedaChange={(texto) => { setBusquedaCliente(texto); quitarErrCliente() }}
          onLibreChange={(v) => { setClienteLibre(v); quitarErrCliente() }}
          onNuevoCliente={() => setNuevoCliente(true)}
          mostrarListaPrecio
        />

        {/* --- Líneas: las columnas de la hoja, más unidad e ITBIS --- */}
        <section className="fx-items" style={{ marginTop: 24 }}>
          <div className="fx-grid-ecf fx-grid-cot-fer fx-items-head">
            <span />
            <span style={{ textAlign: 'right' }}>Cant.</span>
            <span>Unidad</span>
            <span>Descripción</span>
            <span style={{ textAlign: 'right' }}>Precio</span>
            <span>ITBIS</span>
            <span style={{ textAlign: 'right' }}>Valor total</span>
          </div>

          {!listo ? (
            <div className="state" style={{ padding: 26 }}><Spinner /></div>
          ) : (
            lineas.map((l, i) => {
              const le = errores.lineas[l.id]
              const m = t.lineas[i]
              // Paso y teclado según la unidad: metros o kilos admiten
              // fracciones; unidades o cajas se cuentan enteras.
              const enteras = !admiteDecimales(l.unidadMedida, unidades)
              return (
                // Agregada en esta edición: barra ámbar. Con error, manda la roja.
                <div
                  className={'fx-grid-ecf fx-grid-cot-fer fx-row'
                    + (le ? ' fx-row-incompleta' : cambios.esNueva(l) ? ' fx-row-nueva' : '')}
                  key={l.id}
                >
                  <button
                    type="button"
                    className="fx-gutter"
                    onClick={() => delLinea(l.id)}
                    aria-label={`Quitar línea ${i + 1}`}
                    title="Quitar línea"
                  >
                    <Icon name="x" size={14} />
                  </button>

                  <div className="fx-cell" data-label="Cant.">
                    <input
                      className={'fx-field fx-num' + marca(cambios.campoCambiado(l, 'cantidad')) + (le?.cantidad ? ' fx-field--err' : '')}
                      type="number" min={0}
                      step={enteras ? 1 : 'any'}
                      inputMode={enteras ? 'numeric' : 'decimal'}
                      value={l.cantidad}
                      onChange={(e) => updLinea(l.id, { cantidad: +e.target.value || 0 })}
                      aria-label={`Cantidad de la línea ${i + 1}`}
                      aria-invalid={le?.cantidad ? true : undefined}
                    />
                    {le?.cantidad && <span className="fx-err">{le.cantidad}</span>}
                  </div>

                  <div className="fx-cell" data-label="Unidad">
                    <UnidadMedidaSelect
                      className={'fx-tasa' + marca(cambios.campoCambiado(l, 'unidadMedida')) + (le?.unidadMedida ? ' fx-tasa--err' : '')}
                      value={l.unidadMedida}
                      onChange={(v) => updLinea(l.id, { unidadMedida: v })}
                    />
                    {le?.unidadMedida && <span className="fx-err">{le.unidadMedida}</span>}
                  </div>

                  <div className="fx-desc">
                    <DescripcionLinea
                      className={'fx-field fx-desc' + marca(cambios.campoCambiado(l, 'descripcion')) + (le?.descripcion ? ' fx-field--err' : '')}
                      value={l.descripcion}
                      onValue={(v) => updLinea(l.id, { descripcion: v })}
                      placeholder="Artículo o trabajo (ej. Fundas de cemento gris)"
                      aria-label={`Descripción de la línea ${i + 1}`}
                      aria-invalid={le?.descripcion ? true : undefined}
                    />
                    {le?.descripcion && <span className="fx-err"><Icon name="alert-circle" size={12} />{le.descripcion}</span>}
                    <div className="fx-linea-pie">
                      {/* Ligada al catálogo = al facturarla descuenta inventario. */}
                      {l.prodId ? (
                        <span className="fx-contador">Del catálogo · {l.tipoItem}</span>
                      ) : (
                        <>
                          <span className="fx-contador">Línea libre ·</span>
                          <button
                            type="button"
                            className={'fx-detalle-toggle fx-detalle-toggle--sec' + marca(cambios.campoCambiado(l, 'tipoItem'))}
                            onClick={() => updLinea(l.id, { tipoItem: l.tipoItem === 'Bien' ? 'Servicio' : 'Bien' })}
                            title="Cambiar entre bien y servicio (cuenta al facturarla)"
                          >
                            {l.tipoItem}
                          </button>
                        </>
                      )}
                      {l.descripcion.trim().length > MAX_DESCRIPCION - 100 && (
                        <span className={'fx-contador' + (l.descripcion.trim().length > MAX_DESCRIPCION ? ' fx-contador--tope' : '')}>
                          {l.descripcion.trim().length}/{MAX_DESCRIPCION}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="fx-cell" data-label="Precio">
                    <input
                      className={'fx-field fx-num' + marca(cambios.campoCambiado(l, 'precio')) + (le?.precio ? ' fx-field--err' : '')}
                      type="number" min={0} step="any" inputMode="decimal"
                      value={l.precio}
                      onChange={(e) => updLinea(l.id, { precio: +e.target.value || 0 })}
                      aria-label={`Precio sin ITBIS de la línea ${i + 1}`}
                      aria-invalid={le?.precio ? true : undefined}
                    />
                    {le?.precio && <span className="fx-err">{le.precio}</span>}
                  </div>

                  {/* El rótulo (data-label) va en el contenedor: su ::before no se pinta dentro
                      de un <select> (ver scripts/test-formularios-movil.ts). */}
                  <div className="fx-cell" data-label="ITBIS">
                    <select
                      className={'fx-tasa' + marca(cambios.campoCambiado(l, 'indFact'))}
                      value={l.indFact}
                      onChange={(e) => updLinea(l.id, { indFact: Number(e.target.value) as IndicadorFacturacion })}
                      aria-label={`ITBIS de la línea ${i + 1}`}
                    >
                      {IND_FACT_OPCIONES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </div>

                  {/* Valor total = cantidad × precio, sin ITBIS (la columna D de la hoja). */}
                  <span className="fx-importe fx-cell" data-label="Valor total">
                    <Money value={m?.base ?? 0} cur={false} />
                    <span className="fx-contador" style={{ display: 'block' }}>ITBIS <Money value={m?.itbis ?? 0} cur={false} /></span>
                  </span>
                </div>
              )
            })
          )}

          {listo && lineas.length === 0 && (
            <div className="state" style={{ padding: 26 }}>
              <span className="text-sm" style={{ color: errores.form ? 'var(--danger)' : 'var(--text-2)' }}>
                {errores.form ?? 'Sin líneas. Busca un artículo del catálogo o agrega una línea libre.'}
              </span>
            </div>
          )}

          <div className="fx-add-row">
            <div className="fx-buscar-prod">
              <ProductoCombobox
                onSelect={addProducto}
                mostrarPrecio
                listaCliente={cliente?.listaPrecio ?? null}
                placeholder="Agregar del catálogo: nombre, SKU o categoría…"
              />
            </div>
            <button type="button" className="fx-add" onClick={addLineaLibre}>
              <Icon name="plus" size={14} />Línea libre
            </button>
          </div>

          {errores.form && lineas.length > 0 && (
            <span className="fx-err" style={{ marginTop: 10 }}>
              <Icon name="alert-circle" size={12} />{errores.form}
            </span>
          )}
        </section>

        {/* --- Totales, en el orden de la hoja --- */}
        <section className="fx-cierre">
          <div />
          <div className="fx-totales-box fx-totales-box--fer">
            <div className="fx-total-linea">
              <span>Sub-total</span><span><Money value={t.subtotal} cur={false} /></span>
            </div>
            {/* Descuento: se resta del Sub-total ANTES del ITBIS, que se calcula
                sobre lo que queda (igual que la retención). Fuera de "Cargos y
                abonos", que se suman o se restan después. */}
            {descuentoVisible && (
              <CampoDescuento
                subtotal={t.subtotal} value={ajustes.descuento}
                error={errores.ajustes.descuento} cambiado={ajusteCambiado('descuento')}
                onValue={(v) => updAjuste('descuento', v)}
              />
            )}
            <div className="fx-total-linea">
              <span>{t.etiquetaItbis}</span><span><Money value={t.itbis} cur={false} /></span>
            </div>

            {/* Cargos y abonos: la hoja los deja en blanco y el PDF solo imprime
                los que tienen valor. Cargos y mano de obra se suman al TOTAL sin
                ITBIS; retención y abono solo bajan lo que queda por pagar. */}
            <div className="fx-ajustes">
              {ajustesVisibles ? (
                <>
                  <div className="fx-ajustes-head">
                    <span className="fx-eyebrow">Cargos y abonos</span>
                    {!hayAjustes && (
                      <button type="button" className="fx-detalle-toggle" onClick={() => setAjustesAbiertos(false)} aria-expanded>
                        − Ocultar
                      </button>
                    )}
                  </div>
                  <CampoAjuste
                    id="fx-aj-cargos" label="Cargos bancarios" value={ajustes.cargosBancarios}
                    error={errores.ajustes.cargosBancarios} cambiado={ajusteCambiado('cargosBancarios')} onValue={(v) => updAjuste('cargosBancarios', v)}
                  />
                  <CampoAjuste
                    id="fx-aj-manejo" label="Manejos de operaciones bancarias" value={ajustes.manejoBancario}
                    error={errores.ajustes.manejoBancario} cambiado={ajusteCambiado('manejoBancario')} onValue={(v) => updAjuste('manejoBancario', v)}
                  />
                  <CampoAjuste
                    id="fx-aj-mano" label="Costo mano de obra" value={ajustes.manoObra}
                    error={errores.ajustes.manoObra} cambiado={ajusteCambiado('manoObra')} onValue={(v) => updAjuste('manoObra', v)}
                  />
                  <label className={'fx-ajuste-check' + marca(ajusteCambiado('retencion'))}>
                    <input
                      type="checkbox"
                      checked={ajustes.retencion}
                      onChange={(e) => updAjuste('retencion', e.target.checked)}
                    />
                    Retención Renta 5%
                  </label>
                  <CampoAjuste
                    id="fx-aj-abono" label="Abono realizado" value={ajustes.abono}
                    error={errores.ajustes.abono} cambiado={ajusteCambiado('abono')} onValue={(v) => updAjuste('abono', v)}
                  />
                </>
              ) : (
                <button
                  type="button"
                  className="fx-detalle-toggle fx-ajustes-abrir"
                  onClick={() => setAjustesAbiertos(true)}
                  aria-expanded={false}
                >
                  + Cargos y abonos
                </button>
              )}
            </div>

            <div className="fx-total-final">
              <span>Total RD$</span><span><Money value={t.total} cur={false} /></span>
            </div>
            {t.retencion > 0 && (
              <div className="fx-total-linea">
                <span>Retención Renta por Tercero 5%</span><span>−<Money value={t.retencion} cur={false} /></span>
              </div>
            )}
            {t.abono > 0 && (
              <div className="fx-total-linea">
                <span>Abono realizado</span><span>−<Money value={t.abono} cur={false} /></span>
              </div>
            )}
            {/* Solo con retención o abono, igual que en el PDF: sin ellos sería el TOTAL repetido. */}
            {t.mostrarRestante && (
              <div className="fx-total-linea fx-total-linea--restante">
                <span>Restante (Adeudado)</span><span><Money value={t.restante} cur={false} /></span>
              </div>
            )}
          </div>
        </section>

        <footer className="fx-nota">
          Los precios no incluyen ITBIS: se suma encima · el número lo asigna el sistema al guardar ·
          convertir la cotización en factura no la modifica
        </footer>
      </article>

      {/* --- Acciones (fuera del papel) --- */}
      <div className="fx-bar fx-bar--ancha">
        <div className="fx-bar-total">
          {editando && hayCambios ? (
            <span className="fx-cambios">Cambios sin guardar</span>
          ) : (
            <span className="text-sm muted">
              {enUso.length === 0 ? 'Sin líneas todavía' : `${enUso.length} ${enUso.length === 1 ? 'línea' : 'líneas'}`}
            </span>
          )}
          <b><Money value={t.total} cur={false} /></b>
        </div>
        <div className="row gap-sm fx-acciones">
          {desactualizada ? (
            // 409: el formato de la empresa cambió y esta pantalla ya no sirve
            // para guardar. Se dice en la barra, que siempre está a la vista.
            <>
              <span className="fx-motivo fx-motivo--alerta" role="alert">{desactualizada}</span>
              <Btn variant="primary" icon="refresh-cw" onClick={recargar}>Recargar</Btn>
            </>
          ) : (
            // El flujo de la factura simple: guardada y sin tocar, Ver e Imprimir
            // lo guardado; nueva o con cambios, Vista previa y Guardar e imprimir.
            <AccionesEdicion
              guardado={cotizacionId != null && !hayCambios
                ? { pdf: () => getCotizacionPdf(cotizacionId), textos: TEXTOS_COTIZACION }
                : null}
              editando={editando}
              onCancelar={() => nav('cotizaciones')}
              vistaPrevia={{ onClick: () => void vistaPrevia(), busy: previewing, disabled: !listo }}
              onGuardar={(imprimir) => void guardar(imprimir)}
              guardando={guardando}
              bloqueado={bloqueado}
              // Solo una cotización nueva se deja como borrador: editar una guardada no.
              borrador={editando ? undefined : {
                onGuardar: () => void borr.guardar(),
                disabled: !hayAlgoEscrito || !borr.sucio || guardando || bloqueado,
                titulo: tituloGuardar,
              }}
            />
          )}
        </div>
      </div>

      {nuevoCliente && (
        <NewClientModal
          // Lo que ya escribió (como nombre libre o en el buscador) no se vuelve a teclear.
          nombreInicial={clienteLibre.trim() || busquedaCliente}
          onClose={() => setNuevoCliente(false)}
          onCreated={seleccionarCliente}
        />
      )}
    </div>
  )
}
