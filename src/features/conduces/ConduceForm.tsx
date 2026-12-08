import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Icon, Btn } from '@/components/ui'
import {
  ApiError, createConduce, updateConduce, deleteConduce, previewConduce, getConducePdf, getBranding, getEmisor,
} from '@/api'
import type { ConduceInput } from '@/api'
import { BorradorBanner } from '@/features/borradores/BorradorBanner'
import { useBorrador, type BorradorAbierto } from '@/features/borradores/useBorradores'
import { NewClientModal } from '@/features/clients/NewClientModal'
import { ProductoCombobox } from '@/features/products/ProductoCombobox'
import { UnidadMedidaSelect } from '@/components/UnidadMedidaSelect'
import {
  MSG_UNIDAD, admiteDecimales, problemaCantidad, unidadValida, useUnidadesMedida,
} from '@/components/unidadesMedida'
import { BloqueCliente } from '@/features/cotizaciones/formatos/ferreteria/BloqueCliente'
import { DescripcionLinea } from '@/features/cotizaciones/formatos/ferreteria/DescripcionLinea'
import { formatearRnc, lineaDesdeProducto, lineaLibre } from '@/features/cotizaciones/formatos/ferreteria/lineas'
import { cambiosLineas, fotoLineas, idNuevo, idParaFilaEnBlanco } from '@/features/cotizaciones/formatos/ferreteria/cambios'
import { AccionesEdicion } from '@/features/cotizaciones/formatos/ferreteria/AccionesEdicion'
import { TEXTOS_CONDUCE, imprimirGuardado } from '@/features/cotizaciones/formatos/ferreteria/imprimirGuardado'
import { MAX_DESCRIPCION, type LineaFerreteriaForm } from '@/features/cotizaciones/formatos/ferreteria/schema'
import { presentDocument } from '@/lib/file'
import { ahoraLocal } from '@/lib/date'
import type { ContenidoConduce } from '@/lib/borradores'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import { useAvisoSalida } from '@/hooks/useAvisoSalida'
import type { Nav } from '@/config/navigation'
import type { Cliente, Producto } from '@/types/domain'
import {
  MSG_CLIENTE_BORRADO, conduceFormSchema, confirmacionEliminar, cuerpoConduce, destinoSeguirEnConduce, lineaVacia,
  mapearErroresConduce, sinErroresConduce, type ConduceGuardado, type ErroresConduce,
} from './schema'
import { ConduceGuardadoModal } from './ConduceGuardadoModal'
import '@/styles/factura-doc.css'

/* FISCALO — Conduce de mercancía de Ferretería (spec conduces 5.5).

   El papel que va con la mercancía y que el cliente firma: el de la cotización
   de Ferretería sin precios. Cada línea (del catálogo o libre) lleva cantidad,
   unidad y descripción; el precio, el ITBIS y bien/servicio viajan por dentro
   para Facturar desde el conduce, y nunca se muestran ni se imprimen.

   Este componente es solo el formulario: ConduceEditor lo monta cuando ya sabe
   qué documento es (nuevo desde una cotización, nuevo en blanco sin cotización,
   o uno guardado) y quién es el cliente, con todo en `inicial`. App le pone una
   key por documento, así que `inicial` no cambia mientras está montado.

   Guardar (crear o editar) no navega ni avisa con un toast: abre un modal que
   pregunta si volver a la lista (ConduceGuardadoModal; decisión del 2026-10-08).
   Eliminar sí avisa con un toast y vuelve a la lista.

   Un conduce EN BLANCO (sin cotización y sin guardar) se puede dejar como
   borrador en este equipo (features/borradores): botón "Guardar borrador", la
   tercera opción del aviso de salida y, al abrir uno, la franja sobre el papel.
   `borradorGuardado` lo trae ConduceEditor y alimenta solo el estado inicial.
   Uno que sale de una cotización y uno guardado siguen como siempre. */

/** Lo que el editor sabe del conduce al abrirlo. */
export interface InicialConduce {
  /** null = conduce nuevo (de `cotizacionId`, o en blanco si ese también es null). */
  conduceId: number | null
  /**
   * Cotización de origen al crear: el POST la manda si hay una. null al crear =
   * un conduce sin cotización (el cuerpo no lleva `cotizacion_id`); al editar
   * siempre null (el PUT la ignora).
   */
  cotizacionId: number | null
  /** CON-000001, o '' si todavía no se guardó. */
  codigo: string
  /** Código de la cotización de origen para el encabezado; null = sin cotización (nació sin ella, o se eliminó). */
  cotizacionCodigo: string | null
  /** 'YYYY-MM-DD' del campo de fecha. */
  fecha: string
  /** Día guardado ('' al crear). Si no se cambia, el PUT no manda fecha y se conserva la hora. */
  fechaGuardada: string
  lineas: LineaFerreteriaForm[]
  cliente: Cliente | null
  /** false = ficha provisional (no se pudo leer el cliente completo: falta su RNC). */
  clienteCompleto: boolean
  /** El cliente del documento ya no existe: el formulario abre sin cliente y lo dice. */
  clienteBorrado: boolean
  /** Cargos y descuento de la cotización que no pasan al conduce (solo al crear con cotización); null = no tenía, o no hay cotización. */
  avisoCargos: string | null
}

/**
 * El conduce tal como se abrió (o se guardó por última vez). Contra él se marca,
 * campo por campo, lo que se tocó (como en la factura simple); si el usuario
 * devuelve un campo a como estaba, deja de contar.
 */
interface FotoConduce {
  clienteId: string | null
  fecha: string
  /** Solo las líneas con contenido (ver fotoLineas). */
  lineas: LineaFerreteriaForm[]
}

const fotoDe = (clienteId: string | null, fecha: string, lineas: LineaFerreteriaForm[]): FotoConduce =>
  ({ clienteId, fecha, lineas: fotoLineas(lineas, lineaVacia) })

export function ConduceForm({ nav, inicial, borradorGuardado = null }: {
  nav: Nav
  inicial: InicialConduce
  /**
   * El borrador guardado en este equipo (features/borradores) desde el que se abrió un conduce EN BLANCO; null = en blanco
   * sin borrador, desde una cotización o guardado. Solo alimenta el nombre libre de abajo: el resto de lo suyo ya viene en
   * `inicial` (ConduceEditor), y todo tiene que quedar completo en el PRIMER render, porque useBorrador toma de ese render la
   * firma de «lo guardado»: un borrador sin tocar sale limpio (sin aviso al salir) solo si el formulario ya nace tal como estaba.
   */
  borradorGuardado?: BorradorAbierto<ContenidoConduce> | null
}) {
  const queryClient = useQueryClient()
  const { conduceId, cotizacionId, codigo } = inicial
  const editando = conduceId != null
  // Solo un conduce nuevo que sale de una cotización vuelve a Cotizaciones; uno
  // guardado o uno en blanco (sin cotización) vuelven a Conduces.
  const desdeCotizacion = !editando && cotizacionId != null

  const [cliente, setCliente] = useState<Cliente | null>(inicial.cliente)
  /** false mientras el cliente es la ficha provisional (sin su RNC). */
  const [clienteCompleto, setClienteCompleto] = useState(inicial.clienteCompleto)
  /** El cliente guardado se borró; se apaga al elegir otro. */
  const [clienteBorrado, setClienteBorrado] = useState(inicial.clienteBorrado)
  /** Nombre escrito a mano (NombreClienteLibre) que todavía no se guardó como cliente. */
  const [clienteLibre, setClienteLibre] = useState(() => borradorGuardado?.contenido.clienteLibre ?? '')
  /** Lo escrito en el buscador de clientes sin elegir un resultado. */
  const [busquedaCliente, setBusquedaCliente] = useState('')
  const [nuevoCliente, setNuevoCliente] = useState(false)
  const [fecha, setFecha] = useState(inicial.fecha)
  const [lineas, setLineas] = useState<LineaFerreteriaForm[]>(inicial.lineas)
  const [errores, setErrores] = useState<ErroresConduce>(sinErroresConduce)
  const [guardando, setGuardando] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [borrando, setBorrando] = useState(false)
  /** Lo que se acaba de guardar, mientras el modal pregunta si volver a la lista; null = no hay modal. */
  const [guardado, setGuardado] = useState<ConduceGuardado | null>(null)
  /**
   * Ya se creó: este formulario no puede crear otro conduce. Con el modal abierto
   * el botón está desactivado, pero un segundo "Crear conduce" (por teclado, por
   * un clic que ya venía en camino) gastaría otro número.
   */
  const yaCreado = useRef(false)
  /**
   * Foto del documento tal como se abrió (ver FotoConduce). Al editar y guardar
   * pasa a ser la de lo guardado: el formulario sigue en pantalla ya sin cambios.
   */
  const [original, setOriginal] = useState(() => fotoDe(inicial.cliente?.id ?? null, inicial.fecha, inicial.lineas))
  /**
   * Día guardado ('' al crear). Si la fecha del formulario sigue siendo ese, el
   * PUT no la manda y el backend conserva la hora. Al editar y guardar pasa a ser
   * el día que se mandó.
   */
  const [diaGuardado, setDiaGuardado] = useState(inicial.fechaGuardada)

  // --- Emisor: el membrete del papel, igual que en la cotización ---
  const { data: emisor } = useApiQuery(['emisor'], getEmisor)
  const { data: branding } = useApiQuery(['branding'], getBranding)
  const emisorNombre = emisor?.nombre_comercial || emisor?.razon_social || ''
  const contactoEmisor = [emisor?.telefono, emisor?.correo].filter(Boolean).join(' · ')
  // Qué unidades admiten fracciones (metro, kilo) y cuáles se cuentan enteras.
  const unidades = useUnidadesMedida()

  /** Las líneas que se guardan: las filas vacías se descartan sin avisar (ver lineaVacia). */
  const enUso = lineas.filter((l) => !lineaVacia(l))
  // Nuevo o guardado, se avisa al salir solo si se tocó algo: un conduce nuevo
  // abre con lo de su cotización (se recupera con volver a pulsar Conduce) o en
  // blanco, y sin tocar nada no hay qué perder.
  const cambios = cambiosLineas(original.lineas, lineas, lineaVacia)
  const clienteCambiado = (cliente?.id ?? null) !== original.clienteId || clienteLibre.trim() !== ''
  const fechaCambiada = fecha !== original.fecha
  const hayCambios = clienteCambiado || fechaCambiada || cambios.hayCambios
  // Las marcas, solo en uno guardado (como la factura simple): en uno nuevo todo
  // es nuevo, y marcarlo no diría nada.
  const marca = (cond: boolean) => (editando && cond ? ' fx-mod' : '')

  // --- Borrador local ---
  // El borrador local de este conduce (features/borradores): solo se guarda si la persona lo pide, y crear el conduce lo quita
  // (ver guardar). Solo un conduce EN BLANCO lo ofrece (sin cotización y sin guardar); uno que sale de una cotización y uno
  // guardado también llaman al hook (no hay hooks condicionales), pero nada los ata ni los guarda. Se guardan las líneas con
  // contenido (enUso): una fila vacía nunca hace sucio a un borrador.
  const puedeBorrador = conduceId == null && cotizacionId == null
  const hayAlgo = cliente != null || clienteLibre.trim() !== '' || enUso.length > 0
  const borr = useBorrador({
    kind: 'conduce',
    contenido: { cliente, clienteLibre, fecha, lineas: enUso },
    resumen: { cliente: cliente?.nombre ?? (clienteLibre.trim() || null), total: null, etiqueta: null },
    abierto: borradorGuardado,
  })
  const salida = useAvisoSalida(
    // En blanco pregunta con algo tocado Y sin guardar: un borrador recién guardado, o abierto y sin tocar, sale sin avisar. Un
    // cambio de fecha solo sigue preguntando, sin la tercera opción (esa pide algo escrito). Uno de una cotización o guardado: como siempre.
    puedeBorrador ? hayCambios && borr.sucio : hayCambios,
    editando
      ? `Los cambios del conduce ${codigo} no se han guardado. Si sales ahora, se pierden.`
      : 'Este conduce no se ha guardado: no tiene número y no aparecerá en el listado. Si sales ahora, se pierden tus cambios.',
    // Mientras se guarda o se borra no se pregunta: la navegación espera.
    guardando || borrando,
    // Con algo escrito, el diálogo de salida ofrece dejarlo como borrador (no mientras se guarda).
    puedeBorrador && hayAlgo && !guardando ? borr.guardar : null,
  )
  const tituloGuardar = !hayAlgo
    ? 'Escribe un cliente o una línea para guardar el borrador.'
    : !borr.sucio ? 'El borrador está al día.' : undefined
  // Uno nuevo desde una cotización sale de Cotizaciones; uno guardado o uno en
  // blanco, de Conduces: Cancelar vuelve allí.
  const volver = () => nav(desdeCotizacion ? 'cotizaciones' : 'conduces')

  // --- Cliente ---
  const quitarErrCliente = () => setErrores((e) => (e.cliente ? { ...e, cliente: undefined } : e))
  const seleccionarCliente = (c: Cliente | null) => {
    setCliente(c)
    setClienteCompleto(true)
    setClienteBorrado(false)
    // El nombre libre ya no aplica: o se eligió un cliente, o se va a buscar otro.
    setClienteLibre('')
    quitarErrCliente()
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
  /** Línea libre: precio interno 0, 18%, Unidad y bien (lineaLibre). */
  const addLineaLibre = () => {
    // idNuevo: nunca el id de una línea guardada, o la nueva pasaría por esa, editada.
    setLineas((ls) => [...ls, lineaLibre(idNuevo(ls, original.lineas))])
    quitarErrForm()
  }
  /**
   * Artículo del catálogo: su nombre y su unidad a la vista; su precio SIN
   * ITBIS, su tasa y si es bien o servicio, por dentro. Si la última fila sigue
   * vacía se reemplaza, para no dejar huecos.
   */
  const addProducto = (p: Producto) => {
    setLineas((ls) => {
      const ultima = ls[ls.length - 1]
      return ultima && lineaVacia(ultima)
        ? [...ls.slice(0, -1), lineaDesdeProducto(p, idParaFilaEnBlanco(ultima, ls, original.lineas))]
        : [...ls, lineaDesdeProducto(p, idNuevo(ls, original.lineas))]
    })
    quitarErrForm()
  }

  /**
   * Valida con conduceFormSchema y arma el cuerpo del API. Pinta los errores
   * junto a cada campo y resume cuántos hay. null = hay algo que corregir.
   */
  const validar = (): ConduceInput | null => {
    const res = conduceFormSchema({
      problemaCantidad: (c, u) => problemaCantidad(c, { unidadId: u, catalogo: unidades, maxDecimales: 2 }),
      problemaUnidad: (u) => (unidadValida(u, unidades) ? null : MSG_UNIDAD),
    }).safeParse({
      cliente,
      clienteEscrito: { buscador: cliente ? '' : busquedaCliente, libre: cliente ? '' : clienteLibre.trim() },
      fecha,
      lineas: enUso,
    })
    if (!res.success) {
      setErrores(mapearErroresConduce(res.error, enUso))
      const n = res.error.issues.length
      toast.error(n === 1 ? 'Revisa 1 campo del conduce.' : `Revisa ${n} campos del conduce.`)
      return null
    }
    if (!cliente) return null
    setErrores(sinErroresConduce())
    // Nuevo: el día elegido con la hora de ahora. Editando, la fecha solo
    // viaja si se cambió el día; si no, el backend conserva la fecha y la hora.
    const date = editando && fecha === diaGuardado ? undefined : `${fecha} ${ahoraLocal().slice(11)}`
    return cuerpoConduce({ clienteId: Number(cliente.id), lineas: enUso, cotizacionId: editando ? null : cotizacionId, date })
  }

  /**
   * Acción única: un doble clic crearía el mismo conduce dos veces (y gastaría
   * dos números). Guardar e imprimir comparten el candado porque imprimir
   * también guarda.
   *
   * @param imprimir true = mandar a imprimir (hoja carta) el conduce ya
   *   guardado, nunca lo que hay en pantalla.
   */
  const guardar = useAccionUnica(async (imprimir: boolean) => {
    // Con el modal abierto, o ya creado, no hay nada más que guardar.
    if (guardado != null || yaCreado.current) return
    const cuerpo = validar()
    if (!cuerpo) return
    // Lo que se está guardando. Si se sigue escribiendo mientras el servidor
    // responde, eso queda como cambio sin guardar.
    const foto = fotoDe(cliente?.id ?? null, fecha, lineas)
    const diaEnviado = fecha
    setGuardando(true)
    let resultado: ConduceGuardado
    try {
      if (conduceId != null) {
        await updateConduce({ ...cuerpo, id: conduceId })
        resultado = { accion: 'actualizado', id: conduceId, codigo }
      } else {
        const res = await createConduce(cuerpo)
        yaCreado.current = true
        // El conduce ya existe: su borrador (si la persona lo guardó) ya no hace falta. Una creación que falla salta al catch
        // de abajo y lo conserva. Este formulario no navega al crear (abre el modal), así que la franja desaparece enseguida.
        borr.alCrearDocumento()
        resultado = { accion: 'creado', id: res.id, codigo: res.code }
      }
    } catch (e) {
      // Los 422 del servidor dicen qué línea falla: se muestran tal cual. Sin modal.
      toast.error(e instanceof ApiError ? e.message : 'No se pudo guardar el conduce.')
      setGuardando(false)
      return
    }
    void queryClient.invalidateQueries({ queryKey: ['conduces'] })
    // Lo guardado pasa a ser el punto de partida: ni la barra de abajo ni el aviso
    // de salida cuentan como pendiente lo que ya se guardó (y sí lo que se escriba
    // después, al editar y seguir en el conduce).
    setOriginal(foto)
    setDiaGuardado(diaEnviado)
    // Recién creado, las dos respuestas del modal salen de este formulario: no
    // queda nada que avisar. (Antes de que el nuevo estado llegue a salida.)
    if (resultado.accion === 'creado') salida.liberar()
    setGuardado(resultado)
    setGuardando(false)
    // El modal sale enseguida y la impresión va detrás: si falla, el conduce ya
    // quedó y se imprime desde aquí (Seguir en el conduce) o desde el listado.
    if (imprimir) {
      void imprimirGuardado(
        { pdf: () => getConducePdf(resultado.id), textos: TEXTOS_CONDUCE },
        TEXTOS_CONDUCE.guardadoSinImprimir,
      )
    }
  })

  // --- Después de guardar (ConduceGuardadoModal) ---
  const volverALaLista = () => {
    salida.liberar()
    nav('conduces', null, { replace: true })
  }
  /** También lo que hace cerrar el modal: nunca saca al usuario de la pantalla. */
  const seguirEnElConduce = () => {
    const destino = guardado ? destinoSeguirEnConduce(guardado) : 'quedarse'
    if (destino === 'quedarse') {
      setGuardado(null)
      return
    }
    // Recién creado: esta entrada del historial pasa a ser la del conduce guardado.
    nav(destino.view, destino.payload, { replace: true })
  }

  const vistaPrevia = async () => {
    const cuerpo = validar()
    if (!cuerpo) return
    setPreviewing(true)
    const tid = toast.loading('Generando vista previa…')
    try {
      // Editando viaja el id: el PDF sale con el número y la cotización de ese conduce.
      presentDocument(await previewConduce(conduceId != null ? { ...cuerpo, id: conduceId } : cuerpo))
      toast.success('Vista previa generada.', { id: tid })
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo generar la vista previa.', { id: tid })
    } finally {
      setPreviewing(false)
    }
  }

  // Eliminar desactiva el conduce (activo = 0): no se borra nada y el número no vuelve a salir.
  const borrar = useAccionUnica(async () => {
    if (conduceId == null) return
    setBorrando(true)
    try {
      await deleteConduce(conduceId)
      void queryClient.invalidateQueries({ queryKey: ['conduces'] })
      toast.success(`Conduce ${codigo} eliminado.`)
      salida.liberar()
      nav('conduces', null, { replace: true })
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo eliminar el conduce.')
      setBorrando(false)
    }
  })

  return (
    <div className="page fx-desk">
      <div className="row between" style={{ marginBottom: 14, alignItems: 'flex-start' }}>
        <Btn variant="secondary" size="sm" icon="arrow-left" onClick={volver}>
          {desdeCotizacion ? 'Cotizaciones' : 'Conduces'}
        </Btn>
        {editando && confirmDel ? (
          <span className="row gap-sm" style={{ alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <span className="text-sm muted">{confirmacionEliminar(codigo)}</span>
            <Btn variant="ghost" size="sm" onClick={() => setConfirmDel(false)}>No</Btn>
            <Btn variant="danger" size="sm" onClick={() => void borrar()} disabled={borrando}>
              {borrando ? 'Eliminando…' : 'Sí, eliminar'}
            </Btn>
          </span>
        ) : editando ? (
          <Btn variant="ghost" size="sm" icon="trash-2" style={{ color: 'var(--danger)' }} onClick={() => setConfirmDel(true)}>
            Eliminar
          </Btn>
        ) : inicial.avisoCargos ? (
          // Los cargos no se copian: se dice al abrir, donde la factura dice los suyos.
          <span className="row gap-sm text-xs" style={{ color: 'var(--warning)', maxWidth: 560, textAlign: 'right' }}>
            <Icon name="alert-triangle" size={13} />
            {inicial.avisoCargos}
          </span>
        ) : null}
      </div>

      {/* Borrador guardado en este equipo: dice cuándo se guardó y deja eliminarlo. Eliminado, ya no hay nada que perder. */}
      <BorradorBanner
        borr={borr}
        onEliminado={() => { salida.liberar(); nav('conduces', null, { replace: true }) }}
      />

      <article className="fx-sheet">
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
            <span className="fx-eyebrow">Entrega de mercancía</span>
            <div className="fx-tipo-fijo">Conduce de mercancía</div>
            <span className={'fx-numero' + (codigo ? '' : ' fx-numero-pend')}>
              {codigo || 'Se asigna al guardar'}
            </span>
            <span className="fx-aviso fx-aviso--suave">
              {inicial.cotizacionCodigo ? `Desde la cotización ${inicial.cotizacionCodigo}` : 'Sin cotización'}
            </span>
            <label className="fx-eyebrow" htmlFor="fx-con-fecha">Fecha</label>
            <input
              id="fx-con-fecha"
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

        {/* --- Cliente: el mismo bloque que la cotización --- */}
        <BloqueCliente
          cliente={cliente}
          clienteCompleto={clienteCompleto}
          clienteLibre={clienteLibre}
          // El cliente borrado se dice en el mismo sitio que un error del campo, hasta elegir otro.
          error={errores.cliente ?? (clienteBorrado ? MSG_CLIENTE_BORRADO : undefined)}
          avisoSinDoc="Este cliente no tiene RNC ni cédula: el conduce sale sin ese dato."
          onSeleccionar={seleccionarCliente}
          onBusquedaChange={(texto) => { setBusquedaCliente(texto); quitarErrCliente() }}
          onLibreChange={(v) => { setClienteLibre(v); quitarErrCliente() }}
          onNuevoCliente={() => setNuevoCliente(true)}
          anchoCompleto
        />

        {/* --- Líneas: cantidad, unidad y descripción; los montos no se ven --- */}
        <section className="fx-items" style={{ marginTop: 24 }}>
          <div className="fx-grid-ecf fx-grid-conduce fx-items-head">
            <span />
            <span style={{ textAlign: 'right' }}>Cant.</span>
            <span>Unidad</span>
            <span>Descripción</span>
          </div>

          {lineas.map((l, i) => {
            const le = errores.lineas[l.id]
            // Paso y teclado según la unidad: metros o kilos admiten
            // fracciones; unidades o cajas se cuentan enteras.
            const enteras = !admiteDecimales(l.unidadMedida, unidades)
            return (
              // Agregada en esta edición: barra ámbar. Con error, manda la roja.
              <div
                className={'fx-grid-ecf fx-grid-conduce fx-row'
                  + (le ? ' fx-row-incompleta' : editando && cambios.esNueva(l) ? ' fx-row-nueva' : '')}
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
                    placeholder="Lo que se entrega (ej. Fundas de cemento gris)"
                    aria-label={`Descripción de la línea ${i + 1}`}
                    aria-invalid={le?.descripcion ? true : undefined}
                  />
                  {le?.descripcion && <span className="fx-err"><Icon name="alert-circle" size={12} />{le.descripcion}</span>}
                  <div className="fx-linea-pie">
                    {/* Ligada al catálogo = al facturar el conduce descuenta inventario. */}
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
              </div>
            )
          })}

          {lineas.length === 0 && (
            <div className="state" style={{ padding: 26 }}>
              <span className="text-sm" style={{ color: errores.form ? 'var(--danger)' : 'var(--text-2)' }}>
                {errores.form ?? 'Sin líneas. Busca un artículo del catálogo o agrega una línea libre.'}
              </span>
            </div>
          )}

          <div className="fx-add-row">
            <div className="fx-buscar-prod">
              <ProductoCombobox ocultarMonto onSelect={addProducto} placeholder="Agregar del catálogo: nombre, SKU o categoría…" />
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

        <footer className="fx-nota">
          El conduce no muestra precios: cada línea guarda el suyo para facturar · el número lo asigna el sistema
          al guardar y no se vuelve a usar
        </footer>
      </article>

      {/* --- Acciones (fuera del papel) --- */}
      <div className="fx-bar">
        <div className="fx-bar-total">
          {hayCambios ? (
            <span className="fx-cambios">Cambios sin guardar</span>
          ) : (
            <span className="text-sm muted">
              {enUso.length === 0 ? 'Sin líneas todavía' : `${enUso.length} ${enUso.length === 1 ? 'línea' : 'líneas'}`}
            </span>
          )}
        </div>
        <div className="row gap-sm fx-acciones">
          {/* El flujo de la factura simple: guardado y sin tocar, Ver e Imprimir
              lo guardado; nuevo o con cambios, Vista previa y Guardar e imprimir. */}
          <AccionesEdicion
            guardado={conduceId != null && !hayCambios
              ? { pdf: () => getConducePdf(conduceId), textos: TEXTOS_CONDUCE }
              : null}
            editando={editando}
            onCancelar={volver}
            vistaPrevia={{ onClick: () => void vistaPrevia(), busy: previewing }}
            onGuardar={(imprimir) => void guardar(imprimir)}
            guardando={guardando}
            // Con el modal abierto (o ya creado) no hay nada más que guardar.
            bloqueado={borrando || guardado != null}
            // Solo un conduce en blanco se deja como borrador. Con el modal de «creado» abierto tampoco: un segundo documento
            // duplicaría el conduce recién creado (el borrador ya se quitó y el formulario sigue montado detrás).
            borrador={puedeBorrador ? {
              onGuardar: () => void borr.guardar(),
              disabled: !hayAlgo || !borr.sucio || guardando || guardado != null,
              titulo: tituloGuardar,
            } : undefined}
          />
        </div>
      </div>

      {/* Fuera del papel: dentro, .fx-sheet recortaría el modal (ver BloqueCliente). */}
      {nuevoCliente && (
        <NewClientModal
          // Lo que ya escribió (como nombre libre o en el buscador) no se vuelve a teclear.
          nombreInicial={clienteLibre.trim() || busquedaCliente}
          onClose={() => setNuevoCliente(false)}
          onCreated={seleccionarCliente}
        />
      )}

      {/* También fuera del papel, por lo mismo. */}
      {guardado && <ConduceGuardadoModal guardado={guardado} onVolver={volverALaLista} onSeguir={seguirEnElConduce} />}
    </div>
  )
}
