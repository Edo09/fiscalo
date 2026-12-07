import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Icon, Btn, Money, Modal, Switch, Spinner } from '@/components/ui'
import {
  ApiError, createCotizacion, updateCotizacion, deleteCotizacion, previewCotizacion,
  getCotizacion, getClient, getBranding, getEmisor, listProducts, mapClientRow, mapProductRow,
} from '@/api'
import type { CotizacionItemInput } from '@/api'
import { BorradorBanner } from '@/features/borradores/BorradorBanner'
import { useBorrador, type BorradorAbierto } from '@/features/borradores/useBorradores'
import { ClientCombobox } from '@/features/clients/ClientCombobox'
import { NewClientModal } from '@/features/clients/NewClientModal'
import { problemaCantidad } from '@/components/unidadesMedida'
import { r2, redondear } from '@/features/invoices/montosLinea'
import { presentDocument } from '@/lib/file'
import { ahoraLocal } from '@/lib/date'
import type { ContenidoCotizacion, ContenidoGratex } from '@/lib/borradores'
import { aNumero } from '@/lib/format'
import { eleccionDePrecio, precioParaMostrar } from '@/lib/listasPrecio'
import { ElegirPrecio } from '@/features/products/ElegirPrecio'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import { useAvisoSalida } from '@/hooks/useAvisoSalida'
import { useSession } from '@/stores/auth'
import type { Nav } from '@/config/navigation'
import type { Cliente, Producto } from '@/types/domain'
import '@/styles/factura-doc.css'

/* FISCALO — Crear/editar una cotización, con el mismo editor "en papel" que la
   factura. Antes era un modal de 640 px con una tabla; el usuario pedía la
   misma interfaz que al facturar, y de paso el documento se ve como lo que es.

   Lo que NO se copió de la factura es lo que una cotización no guarda: unidad
   de medida, descuento e ITBIS por línea no existen en `cotizacion_items`
   (solo description, amount y quantity). Poner esas columnas habría sido pintar
   campos que el backend tira a la basura al guardar. */

interface Linea {
  id: number
  description: string
  quantity: number
  amount: number
}

const LINEA_VACIA = (): Linea => ({ id: Date.now() + Math.random(), description: '', quantity: 1, amount: 0 })
/** Una fila a la que no se le escribió nada (la que agrega «Descripción»): no cuenta como contenido de un borrador. */
const lineaEnBlanco = (l: Linea) => l.description.trim() === '' && l.amount === 0

// La cotización se convierte en e-CF: la cantidad admite los mismos 2 decimales
// que CantidadItem, para que convertirla no la cambie. No lleva unidad, así que
// no hay regla de fracciones (esa la aplica la factura al convertir).
const cantidadMal = (l: Linea) => problemaCantidad(l.quantity, { catalogo: [], maxDecimales: 2 })
// Mismo redondeo que el backend (PHP 8.3) y lo que guarda cotizacion_items.
const cantDe = (l: Linea) => redondear(l.quantity, 2)
const precioDe = (l: Linea) => redondear(l.amount, 4)
const importeDe = (l: Linea) => r2(cantDe(l) * precioDe(l))

export function CotizacionFormView({ nav, cotizacionId = null, borradorGuardado = null }: {
  nav: Nav
  /** null => nueva; un id => se carga y se edita. */
  cotizacionId?: number | null
  /**
   * El borrador guardado en este equipo (features/borradores) desde el que se abrió una cotización NUEVA; null = en blanco.
   * Llega con el contenido de cualquier formato (ver CotizacionFormatoUI.Form): aquí solo vale el de Gratex.
   */
  borradorGuardado?: BorradorAbierto<ContenidoCotizacion> | null
}) {
  const queryClient = useQueryClient()
  const { user } = useSession()
  const editing = cotizacionId != null

  // Lo guardado en el borrador de origen, si es de este formato (null en una cotización en blanco o al editar). Solo alimenta
  // los valores iniciales de abajo, que tienen que quedar completos en el PRIMER render: useBorrador toma de ese render la
  // firma de «lo guardado», y un borrador sin tocar sale limpio (sin aviso al salir) solo si el formulario ya nace tal como estaba.
  const abierto: BorradorAbierto<ContenidoGratex> | null =
    borradorGuardado != null && borradorGuardado.contenido.formato === 'gratex'
      ? { ...borradorGuardado, contenido: borradorGuardado.contenido }
      : null

  const [cliente, setCliente] = useState<Cliente | null>(() => abierto?.contenido.cliente ?? null)
  // Las líneas de un borrador traen ids 1..n (al leerlo, ver lib/borradores.ts); las que se agreguen después usan Date.now().
  const [lineas, setLineas] = useState<Linea[]>(() => abierto?.contenido.lineas ?? [])
  const [enviarCorreo, setEnviarCorreo] = useState(() => abierto?.contenido.enviarCorreo ?? false)
  const [codigo, setCodigo] = useState<string>('')
  const [nuevoCliente, setNuevoCliente] = useState(false)
  const [prodPicker, setProdPicker] = useState(false)
  const [prodQuery, setProdQuery] = useState('')
  /** Producto con varias listas de precio que espera a que se elija una. */
  const [porElegir, setPorElegir] = useState<Producto | null>(null)
  const [errorForm, setErrorForm] = useState<string | null>(null)
  const [errorCliente, setErrorCliente] = useState<string | null>(null)
  /** Cantidad inválida por línea (id → texto), tras intentar guardar. */
  const [errCant, setErrCant] = useState<Record<number, string>>({})
  /** Lo escrito en el buscador de clientes sin elegir un resultado (ver ClientCombobox). */
  const [busquedaCliente, setBusquedaCliente] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [borrando, setBorrando] = useState(false)

  // --- Emisor: el membrete del papel, igual que en la factura ---
  const { data: emisor } = useApiQuery(['emisor'], getEmisor)
  const { data: branding } = useApiQuery(['branding'], getBranding)
  const emisorNombre = emisor?.nombre_comercial || emisor?.razon_social || ''
  const contactoEmisor = [emisor?.telefono, emisor?.correo].filter(Boolean).join(' · ')

  // --- Carga al editar ---
  const cargada = useRef(false)
  const detalle = useApiQuery(
    ['cotizaciones', 'detail', cotizacionId],
    () => (cotizacionId != null ? getCotizacion(cotizacionId) : Promise.resolve(null)),
  )
  useEffect(() => {
    const row = detalle.data
    if (cargada.current || !row) return
    cargada.current = true
    setCodigo(row.code || `#${row.id}`)
    setLineas(
      // Texto DECIMAL ("1.500") desde la migración 025. Ya no se sube a 1: una
      // cotización de 0.5 se abría como 1 y se guardaba así.
      (row.items ?? []).map((it, i) => ({
        id: i + 1,
        description: it.description ?? '',
        quantity: aNumero(it.quantity ?? 1),
        amount: aNumero(it.amount),
      })),
    )
  }, [detalle.data])

  // El row de la cotización solo trae client_id + nombre; se busca el registro
  // completo para que la ficha muestre sus condiciones reales, no un placeholder.
  const clienteId = detalle.data?.client_id ?? null
  const clienteCargado = useRef(false)
  const clienteDetalle = useApiQuery(
    ['clients', 'detail', clienteId],
    () => (clienteId ? getClient(clienteId) : Promise.resolve(null)),
  )
  useEffect(() => {
    if (clienteCargado.current || !clienteDetalle.data) return
    clienteCargado.current = true
    setCliente(mapClientRow(clienteDetalle.data))
  }, [clienteDetalle.data])

  // --- Cliente ---
  // Su lista de precio por defecto: los productos que la ofrecen se agregan a ese precio sin preguntar.
  const listaCliente = cliente?.listaPrecio ?? null
  /**
   * Elegir el cliente a mano (buscador o cliente nuevo). Su lista de precio rige los productos que se
   * agreguen después; las líneas que ya están conservan su precio y solo se avisa. Cargar una
   * cotización guardada no pasa por aquí: ahí no se avisa.
   */
  const seleccionarCliente = (c: Cliente | null) => {
    setCliente(c)
    setErrorCliente(null)
    if (c?.listaPrecio && lineas.some((l) => l.amount > 0)) {
      toast.info(`Este cliente compra al Precio ${c.listaPrecio}. Los productos que ya agregaste conservan su precio unitario.`)
    }
  }

  // --- Catálogo ---
  const productos = useApiQuery(['products', 'list'], () => listProducts({ pageSize: 100 }))
  const catalogo = useMemo(() => (productos.data?.items ?? []).map(mapProductRow), [productos.data])
  const catalogoFiltrado = catalogo.filter((p) =>
    `${p.nombre} ${p.sku} ${p.cat}`.toLowerCase().includes(prodQuery.trim().toLowerCase()),
  )

  // --- Líneas ---
  const addProducto = (p: Producto, precio: number = p.precio) => {
    setLineas((ls) => [...ls, { id: Date.now(), description: p.nombre, quantity: 1, amount: precio }])
    setProdPicker(false)
    setProdQuery('')
    setPorElegir(null)
    setErrorForm(null)
  }
  // Con la lista del cliente, el producto que la ofrece se agrega a ese precio sin preguntar. Si no, con
  // varias listas de precio no se agrega hasta elegir una; con una sola (o ninguna) se agrega ya.
  const elegirProducto = (p: Producto) => {
    const e = eleccionDePrecio(p, listaCliente)
    if (e.tipo === 'directo') addProducto(p, e.precio)
    else setPorElegir(p)
  }
  const addLineaLibre = () => { setLineas((ls) => [...ls, LINEA_VACIA()]); setErrorForm(null) }
  const quitarErrCant = (id: number) =>
    setErrCant((e) => {
      if (!(id in e)) return e
      const n = { ...e }
      delete n[id]
      return n
    })
  const delLinea = (id: number) => { setLineas((ls) => ls.filter((l) => l.id !== id)); quitarErrCant(id) }
  const updLinea = (id: number, patch: Partial<Linea>) => {
    setLineas((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)))
    setErrorForm(null)
    quitarErrCant(id)
  }

  // Suma de importes redondeados por línea, como los guarda el backend.
  const total = useMemo(() => r2(lineas.reduce((a, l) => a + importeDe(l), 0)), [lineas])

  // --- Salir sin guardar y borrador local ---
  // Una cotización nueva avisa al salir en cuanto tiene un cliente o una línea con descripción, y sin guardar (esta pantalla
  // nunca avisó antes); editar una guardada sigue como siempre, sin aviso.
  const hayAlgoEscrito = cliente != null || lineas.some((l) => l.description.trim() !== '')
  // El borrador local de esta cotización (features/borradores): solo se guarda si la persona lo pide, y crearla lo quita (ver
  // guardar). Solo una cotización NUEVA lo ofrece; al editar también se llama al hook (no hay hooks condicionales) pero nada
  // lo ata ni lo guarda. Se guarda lo escrito sin las filas en blanco que agrega «Descripción»: una fila vacía nunca hace
  // sucio a un borrador.
  const borr = useBorrador({
    kind: 'cotizacion_gratex',
    contenido: { formato: 'gratex', cliente, enviarCorreo, lineas: lineas.filter((l) => !lineaEnBlanco(l)) },
    resumen: { cliente: cliente?.nombre ?? null, total, etiqueta: null },
    abierto,
  })
  const salida = useAvisoSalida(
    !editing && hayAlgoEscrito && borr.sucio,
    'Esta cotización no se ha guardado: no tiene código y no aparecerá en el listado. Si sales ahora, se pierde.',
    // Mientras se guarda o se borra no se pregunta: la navegación espera.
    guardando || borrando,
    // Con algo escrito, el diálogo de salida ofrece dejarlo como borrador (no mientras se guarda).
    !editing && hayAlgoEscrito && !guardando ? borr.guardar : null,
  )
  const tituloGuardar = !hayAlgoEscrito
    ? 'Escribe un cliente o una línea para guardar el borrador.'
    : !borr.sucio ? 'El borrador está al día.' : undefined

  /** Valida y arma el cuerpo que espera el API. null => hay un error en pantalla. */
  const construir = () => {
    setErrorCliente(null)
    setErrorForm(null)
    if (!cliente) {
      // Con texto en el buscador, el usuario ve "su" cliente puesto: se le dice
      // que falta elegirlo, no que no hay cliente.
      setErrorCliente(busquedaCliente
        ? `«${busquedaCliente}» no está elegido: elígelo de la lista o créalo con el botón +.`
        : 'Elige un cliente de la lista o créalo con el botón +.')
      return null
    }
    const validas = lineas.filter((l) => l.description.trim() !== '' && l.amount > 0)
    // Antes la cantidad se redondeaba a entero en silencio (1.5 viajaba como 2)
    // mientras el total usaba 1.5. Ahora se guarda la escrita, o se dice qué falla.
    const malas: Record<number, string> = {}
    for (const l of validas) {
      const m = cantidadMal(l)
      if (m) malas[l.id] = m
    }
    const nMalas = Object.keys(malas).length
    setErrCant(malas)
    if (nMalas > 0) {
      setErrorForm(nMalas === 1 ? 'Revisa la cantidad de la línea marcada en rojo.' : 'Revisa la cantidad de las líneas marcadas en rojo.')
      return null
    }
    const items = validas.map<CotizacionItemInput>((l) => ({
      description: l.description.trim(),
      amount: precioDe(l),
      quantity: cantDe(l),
      // El backend guarda el subtotal que recibe: el mismo redondeo que la pantalla.
      subtotal: importeDe(l),
    }))
    if (items.length === 0) {
      setErrorForm('Agrega al menos una línea con descripción e importe.')
      return null
    }
    // El total que se guarda es el de las líneas que se guardan.
    return { client_id: Number(cliente.id), items, total: r2(validas.reduce((a, l) => a + importeDe(l), 0)) }
  }

  // Acción única: un doble clic crearía la misma cotización dos veces.
  const guardar = useAccionUnica(async () => {
    const base = construir()
    if (!base) return
    setGuardando(true)
    try {
      const payload = {
        ...base,
        date: ahoraLocal(),
        user_id: user?.id,
        sent_email: enviarCorreo,
      }
      if (editing && cotizacionId != null) {
        await updateCotizacion({ id: cotizacionId, ...payload })
        toast.success(`Cotización ${codigo} actualizada.`)
      } else {
        const res = await createCotizacion(payload)
        // La cotización ya existe: su borrador (si la persona lo guardó) ya no hace falta. Una creación que falla salta al
        // catch de abajo y lo conserva.
        borr.alCrearDocumento()
        toast.success(`Cotización ${res.code} creada.`)
      }
      if (enviarCorreo) toast.info('Se solicitó el envío por correo al cliente.')
      void queryClient.invalidateQueries({ queryKey: ['cotizaciones'] })
      // Ya está guardada: sin esto el aviso de salida detendría la navegación que sigue.
      salida.liberar()
      nav('cotizaciones', null, { replace: true })
    } catch (e) {
      setErrorForm(e instanceof ApiError ? e.message : 'No se pudo guardar la cotización.')
      setGuardando(false)
    }
  })

  const vistaPrevia = async () => {
    const base = construir()
    if (!base) return
    setPreviewing(true)
    const tid = toast.loading('Generando vista previa…')
    try {
      // Al editar, el `id` hace que el servidor use el formato de ESTA cotización: una de
      // Gratex en una empresa que ya cotiza con otro formato se previsualiza con su papel.
      // Sin él, el servidor usa el formato de la empresa y responde 409 "desactualizada",
      // y recargar la página no lo quita.
      presentDocument(await previewCotizacion(cotizacionId != null ? { ...base, id: cotizacionId } : base))
      toast.success('Vista previa generada.', { id: tid })
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo generar la vista previa.', { id: tid })
    } finally {
      setPreviewing(false)
    }
  }

  const borrar = async () => {
    if (cotizacionId == null) return
    setBorrando(true)
    try {
      await deleteCotizacion(cotizacionId)
      void queryClient.invalidateQueries({ queryKey: ['cotizaciones'] })
      toast.success(`Cotización ${codigo} eliminada.`)
      salida.liberar()
      nav('cotizaciones', null, { replace: true })
    } catch (e) {
      setErrorForm(e instanceof ApiError ? e.message : 'No se pudo eliminar la cotización.')
      setBorrando(false)
    }
  }

  const cargandoDetalle = editing && detalle.loading

  return (
    <div className="page fx-desk factura-new">
      <div className="row between" style={{ marginBottom: 14 }}>
        <Btn variant="secondary" size="sm" icon="arrow-left" onClick={() => nav('cotizaciones')}>Cotizaciones</Btn>
        {editing && confirmDel ? (
          <span className="row gap-sm" style={{ alignItems: 'center' }}>
            <span className="text-sm muted">¿Eliminar esta cotización?</span>
            <Btn variant="ghost" size="sm" onClick={() => setConfirmDel(false)}>No</Btn>
            <Btn variant="primary" size="sm" style={{ background: 'var(--danger)' }} onClick={() => void borrar()} disabled={borrando}>
              {borrando ? 'Eliminando…' : 'Sí, eliminar'}
            </Btn>
          </span>
        ) : editing ? (
          <Btn variant="ghost" size="sm" icon="trash-2" style={{ color: 'var(--danger)' }} onClick={() => setConfirmDel(true)}>
            Eliminar
          </Btn>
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
            {emisor?.rnc && <div className="fx-emisor-line">RNC {emisor.rnc}</div>}
          </div>

          <div className="fx-meta">
            <span className="fx-eyebrow">Propuesta comercial</span>
            <div className="fx-tipo-fijo">Cotización</div>
            <span className={'fx-numero' + (codigo ? '' : ' fx-numero-pend')}>
              {codigo || 'El código lo asigna el sistema al guardar'}
            </span>
            <span className="fx-aviso fx-aviso--suave">
              No es un comprobante fiscal: no lleva e-NCF ni se envía a la DGII
            </span>
          </div>
        </header>

        <div className="fx-rule" />

        <div className="fx-doc-datos">
          {/* --- Cliente --- */}
          <section className="fx-a-quien">
            <span className="fx-eyebrow">Cotizar a <span className="req">*</span></span>
            <div className="fx-cliente-row">
              <div className="fx-cliente">
                <ClientCombobox
                  value={cliente}
                  onChange={seleccionarCliente}
                  onBusquedaChange={(t) => { setBusquedaCliente(t); setErrorCliente(null) }}
                  invalido={errorCliente != null}
                />
              </div>
              <button
                type="button"
                className="fx-cliente-add"
                onClick={() => setNuevoCliente(true)}
                title="Nuevo cliente"
                aria-label="Crear un cliente nuevo"
              >
                <Icon name="plus" size={16} />
              </button>
            </div>
            {errorCliente && <span className="fx-err"><Icon name="alert-circle" size={12} />{errorCliente}</span>}
            {listaCliente && (
              <span className="text-xs muted-3" style={{ display: 'block', marginTop: 4 }}>
                Lista de precio del cliente: Precio {listaCliente}
              </span>
            )}
          </section>

          {/* --- Condiciones --- */}
          <section className="fx-cond">
            <span className="fx-cond-item">
              <Switch on={enviarCorreo} onChange={setEnviarCorreo} />
              <span className="text-sm">
                Enviar por correo al guardar
                <span className="text-xs muted-3" style={{ display: 'block' }}>
                  {cliente?.email
                    ? `Se envía a ${cliente.email}`
                    : 'El cliente seleccionado no tiene correo registrado'}
                </span>
              </span>
            </span>
          </section>
        </div>

        {/* --- Líneas --- */}
        <section className="fx-items" style={{ marginTop: 24 }}>
          <div className="fx-grid-ecf fx-grid-cot fx-items-head">
            <span />
            <span>Descripción</span>
            <span style={{ textAlign: 'right' }}>Cant.</span>
            <span style={{ textAlign: 'right' }}>Precio</span>
            <span style={{ textAlign: 'right' }}>Importe</span>
          </div>

          {cargandoDetalle ? (
            <div className="state" style={{ padding: 26 }}><Spinner /></div>
          ) : (
            lineas.map((l, i) => (
              <div className="fx-grid-ecf fx-grid-cot fx-row" key={l.id}>
                <button
                  type="button"
                  className="fx-gutter"
                  onClick={() => delLinea(l.id)}
                  aria-label={`Quitar línea ${i + 1}`}
                  title="Quitar línea"
                >
                  <Icon name="x" size={14} />
                </button>

                <div className="fx-desc">
                  <input
                    className="fx-field"
                    value={l.description}
                    placeholder="Concepto (ej. Sticker Vinyl 2x2)"
                    onChange={(e) => updLinea(l.id, { description: e.target.value })}
                    aria-label={`Descripción de la línea ${i + 1}`}
                  />
                </div>

                <div className="fx-cell" data-label="Cant.">
                  {/* Admite decimales (0.5, 1.25): vaciar el campo o escribir "0"
                      para llegar a 0.5 ya no lo devuelve a 1. Se valida al guardar. */}
                  <input
                    className={'fx-field fx-num' + (errCant[l.id] ? ' fx-field--err' : '')}
                    type="number" inputMode="decimal" min={0} step="any"
                    value={l.quantity}
                    onChange={(e) => updLinea(l.id, { quantity: +e.target.value || 0 })}
                    aria-label={`Cantidad de la línea ${i + 1}`}
                    aria-invalid={errCant[l.id] ? true : undefined}
                  />
                  {errCant[l.id] && <span className="fx-err">{errCant[l.id]}</span>}
                </div>

                <div className="fx-cell" data-label="Precio">
                  <input
                    className="fx-field fx-num"
                    type="number" inputMode="decimal" min="0" step="0.01"
                    value={l.amount}
                    onChange={(e) => updLinea(l.id, { amount: +e.target.value || 0 })}
                    aria-label={`Precio de la línea ${i + 1}`}
                  />
                </div>

                <div className="fx-importe" data-label="Importe">
                  <Money value={importeDe(l)} cur={false} />
                </div>
              </div>
            ))
          )}

          {!cargandoDetalle && lineas.length === 0 && (
            <div className="state" style={{ padding: 26 }}>
              <span className="text-sm" style={{ color: errorForm ? 'var(--danger)' : 'var(--text-2)' }}>
                {errorForm ?? 'Sin líneas. Agrega un producto del catálogo o una descripción libre.'}
              </span>
            </div>
          )}

          <div className="fx-add-row">
            <button type="button" className="fx-add" onClick={() => setProdPicker(true)}>
              <Icon name="package" size={14} />Producto
            </button>
            <button type="button" className="fx-add" onClick={addLineaLibre}>
              <Icon name="plus" size={14} />Descripción
            </button>
          </div>

          {errorForm && lineas.length > 0 && (
            <span className="fx-err" style={{ marginTop: 10 }}>
              <Icon name="alert-circle" size={12} />{errorForm}
            </span>
          )}
        </section>

        {/* --- Totales --- */}
        <section className="fx-cierre">
          <div />
          <div className="fx-totales-box">
            <div className="fx-total-final">
              <span>Total</span><span><Money value={total} cur={false} /></span>
            </div>
          </div>
        </section>

        <footer className="fx-nota">
          El código lo asigna el sistema al guardar · las condiciones de pago salen impresas en el PDF ·
          convertir la cotización en factura no la modifica
        </footer>
      </article>

      {/* --- Acciones (fuera del papel) --- */}
      <div className="fx-bar fx-bar--ancha">
        <div className="fx-bar-total">
          <span className="text-sm muted">{lineas.length} {lineas.length === 1 ? 'línea' : 'líneas'}</span>
          <b><Money value={total} cur={false} /></b>
        </div>
        <div className="row gap-sm">
          <Btn variant="ghost" onClick={() => nav('cotizaciones')}>Cancelar</Btn>
          <Btn variant="secondary" icon="eye" onClick={() => void vistaPrevia()} disabled={previewing}>
            {previewing ? 'Generando…' : 'Vista previa'}
          </Btn>
          {/* Solo en una cotización nueva: editar una guardada no se deja como borrador. La clase bd-guardar es la que deja
              partir en líneas esta barra cuando el botón la ensancha (ver styles/borradores.css). */}
          {!editing && (
            <Btn
              variant="secondary" icon="save" className="bd-guardar" onClick={() => void borr.guardar()}
              disabled={!hayAlgoEscrito || !borr.sucio || guardando} title={tituloGuardar}
            >
              Guardar borrador
            </Btn>
          )}
          <Btn variant="primary" icon="save" onClick={() => void guardar()} disabled={guardando}>
            {guardando ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear cotización'}
          </Btn>
        </div>
      </div>

      {nuevoCliente && (
        <NewClientModal
          // Lo que ya escribió en el buscador no se vuelve a teclear.
          nombreInicial={cliente ? '' : busquedaCliente}
          onClose={() => setNuevoCliente(false)}
          onCreated={(c) => { seleccionarCliente(c); setNuevoCliente(false) }}
        />
      )}

      {prodPicker && (
        <Modal title="Agregar producto o servicio" icon="package" onClose={() => { setProdPicker(false); setPorElegir(null) }}>
          {!porElegir && (
            <div className="search-input mb-md" style={{ width: '100%' }}>
              <Icon name="search" />
              <input
                placeholder="Buscar por nombre, SKU o categoría…"
                value={prodQuery}
                onChange={(e) => setProdQuery(e.target.value)}
                autoFocus
              />
            </div>
          )}
          {porElegir ? (
            <ElegirPrecio producto={porElegir} onElegir={(precio) => addProducto(porElegir, precio)} onVolver={() => setPorElegir(null)} />
          ) : productos.loading ? (
            <div className="state" style={{ padding: 28 }}><Spinner /></div>
          ) : productos.error ? (
            <div className="state" style={{ padding: 28 }}>
              <span className="text-sm" style={{ color: 'var(--danger)' }}>{productos.error}</span>
            </div>
          ) : catalogoFiltrado.length === 0 ? (
            <div className="state" style={{ padding: 28 }}>
              <span className="text-sm muted">
                {catalogo.length === 0 ? 'No hay productos en el catálogo.' : 'Sin resultados.'}
              </span>
            </div>
          ) : (
            <div className="col" style={{ maxHeight: 340, overflowY: 'auto', margin: '0 -8px' }}>
              {catalogoFiltrado.map((p) => {
                // Lo que se agregaría con un toque: el precio de la lista del cliente o, si no, el de siempre.
                const fila = precioParaMostrar(p, listaCliente)
                return (
                  <div key={p.id} className="menu-item" style={{ padding: '9px 8px' }} onClick={() => elegirProducto(p)}>
                    <span className="kpi-ic" style={{ background: 'var(--neutral-soft)', color: 'var(--text-2)', width: 32, height: 32 }}>
                      <Icon name={p.tipo === 'Servicio' ? 'wrench' : 'box'} size={15} />
                    </span>
                    <div style={{ flex: 1 }}>
                      <div className="fw6 text-sm">{p.nombre}</div>
                      <div className="text-xs muted mono">{p.sku || '—'} · {p.cat}</div>
                    </div>
                    <span className="col" style={{ alignItems: 'flex-end', gap: 3 }}>
                      <span className="fw6 text-sm"><Money value={fila.precio} cur={false} /></span>
                      {fila.etiqueta && <span className="text-xs muted">{fila.etiqueta}</span>}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
