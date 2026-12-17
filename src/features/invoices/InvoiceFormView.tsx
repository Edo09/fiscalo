import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Icon, Btn, Badge, Money, Modal, Spinner, Switch } from '@/components/ui'
import {
  ApiError, DEFAULT_USER_ID, createFactura, previewFactura, getStats, getClient,
  getBranding, getEmisor, listProducts, mapClientRow, mapProductRow, formatApiDate, dgiiLabel, updateClient,
} from '@/api'
import type {
  CreateFacturaInput, FacturaItemInput, IndicadorFacturacion, InformacionReferencia, TipoEcf, StatsSecuencia,
} from '@/api'
import { BorradorBanner } from '@/features/borradores/BorradorBanner'
import { useBorrador, type BorradorAbierto } from '@/features/borradores/useBorradores'
import { ClientCombobox } from '@/features/clients/ClientCombobox'
import { NewClientModal } from '@/features/clients/NewClientModal'
import { MSG_SIN_PRECIO } from '@/features/conduces/conversion'
import { AvisoExistencia } from '@/features/inventory/AvisoExistencia'
import {
  datosStockInsuficiente, ecfRevisaExistencia, existenciaDe, existenciaTrasRechazo, faltantesLocalesEcf,
  type ExistenciaConocida, type FaltanteStock,
} from '@/features/inventory/existencia'
import { exigeProducto, MSG_LINEA_ESCRITA_ECF, MSG_VACIO_PRODUCTOS } from '@/features/inventory/lineasProducto'
import { useAgregarExistencia } from '@/features/inventory/useAgregarExistencia'
import { useInventarioEstricto } from '@/features/inventory/useInventarioEstricto'
import { ProductFormModal } from '@/features/products/ProductFormModal'
import { ElegirPrecio } from '@/features/products/ElegirPrecio'
import { UnidadMedidaSelect } from '@/components/UnidadMedidaSelect'
import {
  MSG_UNIDAD, admiteDecimales, problemaCantidad, unidadValida, useUnidadesMedida,
} from '@/components/unidadesMedida'
import { avisoSalidaEcf, type ContenidoEcf } from '@/lib/borradores'
import { presentDocument } from '@/lib/file'
import { isoLocal } from '@/lib/date'
import { fmtCantidad } from '@/lib/format'
import { eleccionDePrecio, precioParaMostrar } from '@/lib/listasPrecio'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import { useAvisoSalida } from '@/hooks/useAvisoSalida'
import { useSession } from '@/stores/auth'
import type { Nav } from '@/config/navigation'
import type { Cliente, Producto, Factura, FacturaPrefill } from '@/types/domain'
import {
  facturaFormSchema, mapFormIssues, emptyFormErrors, type FacturaFormErrors, type ReferenciaNotaForm,
} from './factura.schema'
import { NotaReferencia } from './NotaReferencia'
import { indFactFromItbis, montosLinea, redondear, retencionIsr, totalesDocumento } from './montosLinea'
import { datosEmisionIncierta, facturaEmisionIncierta } from './enVuelo'
import '@/styles/factura-doc.css'

interface Linea {
  id: number
  prodId: string
  /** Nombre corto del ítem (DGII máx. 80 caracteres). */
  nombre: string
  /** Detalle largo opcional (DGII máx. 1000): material, medidas, color, etc. */
  descripcion: string
  cant: number
  precio: number
  desc: number
  /** Indicador de facturación DGII (1=18%, 2=16%, 3=tasa cero, 4=exento). */
  indFact: IndicadorFacturacion
  /** Código DGII de unidad de medida (id del catálogo; 43 = Unidad). */
  unidadMedida: number
  tipoItem: 'Bien' | 'Servicio'
  /** Retención de ISR en % (E31, línea de servicio); 0 = sin retención. */
  isr: number
}

/**
 * Métodos de pago que son venta a CRÉDITO (TipoPago=2 ante DGII), uno por
 * plazo. El resto —efectivo, transferencia, tarjeta, cheque— son formas de
 * cobro de una venta de contado y van como TipoPago=1.
 */
const PLAZOS_CREDITO = [30, 45, 60]
const METODOS_CREDITO = PLAZOS_CREDITO.map((dias) => `Crédito ${dias} días`)
const esMetodoCredito = (metodo: string) => METODOS_CREDITO.includes(metodo)

/**
 * FechaLimitePago del e-CF a crédito: hoy + el plazo elegido (hora local). Sin
 * ella el backend pone emisión + 30 días, así que 45 y 60 tienen que viajar.
 * Es la fecha que imprime la factura ("fecha límite del pago").
 */
function fechaLimitePago(metodo: string): string | undefined {
  const i = METODOS_CREDITO.indexOf(metodo)
  if (i < 0) return undefined
  const d = new Date()
  d.setDate(d.getDate() + PLAZOS_CREDITO[i])
  return isoLocal(d)
}

/** Opciones de indicador de facturación DGII (tasa de ITBIS por línea). */
const IND_FACT_OPCIONES: { value: IndicadorFacturacion; label: string }[] = [
  { value: 1, label: '18%' },
  { value: 2, label: '16%' },
  { value: 3, label: 'Tasa 0%' },
  { value: 4, label: 'Exento' },
]

/**
 * Tipos cuyo ITBIS no se elige: su XSD de la DGII admite una sola tasa (ver
 * ECFXmlBuilder::TOTALES_CONFIG en el backend). El E44 (regímenes especiales)
 * va exento y el E46 (exportaciones) a tasa cero; una línea al 18% en ellos
 * la rechaza la DGII y el e-NCF queda gastado.
 */
const ITBIS_FIJO_POR_TIPO: Partial<Record<TipoEcf, IndicadorFacturacion>> = { '44': 4, '46': 3 }

/**
 * Selector del tipo de comprobante, dibujado como el titulo del documento.
 * Reemplaza al <select> nativo porque su lista la pinta el sistema operativo y
 * no admite estilos. Cierra con Escape, clic fuera o al elegir; las flechas
 * recorren las opciones.
 */
function TipoDocSelect({
  value, options, onChange,
}: {
  value: TipoEcf
  options: { code: TipoEcf; n: string }[]
  onChange: (t: TipoEcf) => void
}) {
  const [abierto, setAbierto] = useState(false)
  const caja = useRef<HTMLDivElement | null>(null)
  const actual = options.find((o) => o.code === value)

  useEffect(() => {
    if (!abierto) return
    const fuera = (e: MouseEvent) => {
      if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false)
    }
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false) }
    document.addEventListener('mousedown', fuera)
    document.addEventListener('keydown', tecla)
    return () => {
      document.removeEventListener('mousedown', fuera)
      document.removeEventListener('keydown', tecla)
    }
  }, [abierto])

  const mover = (desde: number, paso: number) => {
    const destino = (desde + paso + options.length) % options.length
    const btns = caja.current?.querySelectorAll<HTMLButtonElement>('.fx-tipo-op')
    btns?.[destino]?.focus()
  }

  return (
    <div className="fx-tipo" ref={caja} data-abierto={abierto ? 'true' : 'false'}>
      <button
        type="button"
        className="fx-tipo-trigger"
        onClick={() => setAbierto((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={abierto}
        aria-label={`Tipo de comprobante: ${actual?.n ?? value}`}
      >
        {actual ? `${actual.n} · e-CF ${actual.code}` : `e-CF ${value}`}
        <Icon name="chevron-down" size={17} className="fx-tipo-chev" />
      </button>

      {abierto && (
        <div className="menu fx-tipo-menu" role="listbox" aria-label="Tipo de comprobante">
          {options.map((o, i) => (
            <button
              type="button"
              key={o.code}
              className="fx-tipo-op"
              role="option"
              aria-selected={o.code === value}
              onClick={() => { onChange(o.code); setAbierto(false) }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); mover(i, 1) }
                if (e.key === 'ArrowUp') { e.preventDefault(); mover(i, -1) }
              }}
            >
              <span className="fx-tipo-op-nombre">{o.n}</span>
              <span className="fx-tipo-op-codigo">e-CF {o.code}</span>
              {o.code === value && <Icon name="check" size={15} className="fx-tipo-op-check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * e-NCF que el backend asignará a continuación para un tipo, derivado de
 * /api/facturas/stats. `secuencia_actual` es el ÚLTIMO número asignado, así que
 * el próximo es +1, con 10 dígitos a la derecha del prefijo (ej. E320000000009).
 */
function nextENcf(tipo: TipoEcf, secuencias?: StatsSecuencia[]): string | null {
  const seq = secuencias?.find((s) => s.type === `E${tipo}`)
  if (!seq) return null
  const next = (seq.secuencia_actual ?? 0) + 1
  return `E${tipo}${String(next).padStart(10, '0')}`
}

/* FISCALO — Crear factura (emite contra POST /api/facturas).
   `prefill` permite llegar con cliente y líneas precargados (ej. al convertir
   una cotización); todo sigue siendo editable antes de emitir.
   `borradorGuardado` la abre con lo que la persona dejó guardado en este equipo
   (features/borradores); nunca llegan los dos: una conversión no es un borrador. */
export function InvoiceFormView({ nav, prefill = null, borradorGuardado = null }: {
  nav: Nav
  prefill?: FacturaPrefill | null
  borradorGuardado?: BorradorAbierto<ContenidoEcf> | null
}) {
  const queryClient = useQueryClient()
  const { user } = useSession()
  // Lo guardado en el borrador de origen (null en una factura nueva o en una conversión). Solo alimenta los valores
  // iniciales de abajo, que tienen que quedar completos en el PRIMER render: useBorrador toma de ese render la firma de
  // «lo guardado», y un borrador sin tocar sale limpio (sin aviso al salir) solo si el formulario ya nace tal como estaba.
  const deBorrador = borradorGuardado?.contenido ?? null
  const [cliente, setCliente] = useState<Cliente | null>(() =>
    prefill && prefill.clienteId
      ? {
          id: prefill.clienteId, nombre: prefill.clienteNombre || `Cliente #${prefill.clienteId}`,
          contacto: '', empresa: '', tipo: '—', doc: '', email: '', tel: '', ciudad: '',
          balance: 0, facturas: 0, estado: '', desde: '',
          // Placeholder: el efecto de abajo trae el cliente completo por id y
          // con el sus condiciones reales (descuento, lista de precio y credito).
          descuento: 0, permiteCredito: false, listaPrecio: null,
        }
      : deBorrador?.cliente ?? null,
  )
  // Una factura nueva (o una conversión) arranca en Crédito Fiscal (E31); un borrador conserva el tipo con que se guardó.
  const [tipo, setTipo] = useState<TipoEcf>(deBorrador?.tipo ?? '31')
  // Notas E33/E34: la factura que modifican (InformacionReferencia DGII). Se
  // conserva al cambiar de tipo; solo viaja si el tipo es una nota. Un borrador
  // guarda el código y la razón, pero no la factura original: su saldo cambia, así
  // que se vuelve a elegir (ver avisosBanner).
  const [referencia, setReferencia] = useState<ReferenciaNotaForm>({
    original: null, codigo: deBorrador?.referencia.codigo ?? '', razon: deBorrador?.referencia.razon ?? '',
  })
  const esNota = tipo === '33' || tipo === '34'
  /** Lo escrito en el buscador de clientes sin elegir un resultado (ver ClientCombobox). */
  const [busquedaCliente, setBusquedaCliente] = useState('')
  // `||` y no `??`: un método guardado vacío (un borrador ilegible) vuelve al de siempre, el que el <select> ya mostraría.
  const [metodo, setMetodo] = useState(deBorrador?.metodo || 'Efectivo')
  const [obs, setObs] = useState(deBorrador?.obs ?? '')
  // ¿Los precios de las líneas YA incluyen ITBIS? Una cotización de Gratex se
  // cotiza con impuesto incluido, así que al convertirla arranca en true; la de
  // Ferretería trae precios sin ITBIS y lo dice con precioConItbis: false. Una
  // factura en blanco arranca apagado. Siempre editable.
  // Solo cambia cómo se leen los precios escritos: a la DGII siempre viajan
  // sin ITBIS (ver montosLinea).
  const [precioConItbis, setPrecioConItbis] = useState(deBorrador?.precioConItbis ?? (prefill != null && (prefill.precioConItbis ?? true)))
  const [lineas, setLineas] = useState<Linea[]>(() =>
    deBorrador?.lineas ??
    (prefill?.lineas ?? []).map((l, i) => ({
      id: i + 1, prodId: l.prodId ?? '', nombre: l.nombre, descripcion: '', cant: l.cantidad, precio: l.precio,
      // Lo que el origen no trae sale con los defaults de una línea libre:
      // gravado 18%, Unidad (43), Bien (la cotización de Gratex no trae nada de
      // eso). La de Ferretería trae su producto, unidad, indicador y tipo: con
      // el producto ligado, emitir descuenta inventario. Y, si la cotización
      // traía descuento, la parte que le tocó a cada línea (en %).
      desc: l.desc ?? 0, indFact: (l.indFact ?? 1) as IndicadorFacturacion, unidadMedida: l.unidadMedida ?? 43,
      tipoItem: l.tipoItem ?? 'Bien', isr: 0,
    })),
  )
  const [prodPicker, setProdPicker] = useState(false)
  /** Producto con varias listas de precio que espera a que se elija una. */
  const [precioDe, setPrecioDe] = useState<Producto | null>(null)
  /** Id de la línea libre que se está convirtiendo en producto del catálogo. */
  const [nuevoProdLinea, setNuevoProdLinea] = useState<number | null>(null)
  /**
   * Alta de un producto desde el selector («Nuevo producto»). Mientras está abierta, el selector se oculta en vez de
   * apilarse: con dos diálogos a la vez, un Escape los cerraría a los dos (cada Modal escucha el teclado por su cuenta).
   * `prodPicker` y la búsqueda se conservan, así que al cancelar el selector vuelve tal como estaba.
   */
  const [nuevoProdSelector, setNuevoProdSelector] = useState(false)
  // Se resuelve contra el estado actual en vez de guardar una copia: si la línea
  // se borra con el modal abierto, esto queda en undefined y el modal se cierra
  // solo, sin quedar apuntando a algo que ya no existe.
  const lineaAConvertir = lineas.find((l) => l.id === nuevoProdLinea)
  const [emitting, setEmitting] = useState(false)
  // Tras un 502 "incierto" la factura quedó guardada con su e-NCF, pero no se
  // sabe si la DGII la recibió. El formulario se queda bloqueado (emitirla otra
  // vez gastaría otro número para la misma venta) y ofrece abrirla.
  const [facturaEnVuelo, setFacturaEnVuelo] = useState<Factura | null>(null)
  // Control de existencias (spec control-existencias-ventas): todo lo que sigue
  // existe solo con "Bloquear ventas sin existencia" activo en la empresa. Sin la
  // regla (o mientras no se sabe, null) la factura se comporta como siempre.
  const estricto = useInventarioEstricto() === true
  // Con la regla activa la factura se hace solo con productos del catálogo (spec 2026-12-14-facturas-solo-productos):
  // sin «Descripción» y con las líneas escritas que llegan de otro lado marcadas al emitir. Las notas de crédito
  // (E34) y de compra (E41) no sacan mercancía: ahí la regla no aplica, y cambiar el tipo la enciende o apaga.
  const exige = exigeProducto(estricto, tipo)
  // Lo que el API rechazó con STOCK_INSUFICIENTE y con qué líneas. El aviso vale
  // para ESA venta: en cuanto cambian productos, cantidades o tipo, se retira.
  const [rechazoExistencia, setRechazoExistencia] = useState<{ faltantes: FaltanteStock[]; firma: string } | null>(null)
  // Existencia de los productos elegidos o que el API nombró. El catálogo en
  // pantalla cambia con cada búsqueda y no siempre trae los de las líneas.
  const [existenciasVistas, setExistenciasVistas] = useState<Map<number, ExistenciaConocida>>(() => new Map())
  const avisoExistenciaRef = useRef<HTMLDivElement | null>(null)
  // «Agregar existencia» sin salir de la factura (el modal corto del aviso de falta de existencia).
  const agregar = useAgregarExistencia({
    // Lo que el catálogo dice ahora pisa lo que se sabía: el rechazo del API ya quedó viejo.
    alRefrescar: (frescas) => setExistenciasVistas((m) => new Map([...m, ...frescas])),
    alAgregar: () => setRechazoExistencia(null),
  })
  const [previewing, setPreviewing] = useState(false)
  const [errors, setErrors] = useState<FacturaFormErrors>(emptyFormErrors)
  // Líneas con el campo de detalle (descripcion) desplegado. Se colapsa por
  // defecto para mantener la tabla compacta; la mayoría de líneas no lo necesitan.
  const [descOpen, setDescOpen] = useState<Set<number>>(() => new Set())
  const toggleDesc = (id: number) =>
    setDescOpen((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  // Mostrar el textarea de detalle si está desplegado o si ya trae contenido.
  const showDesc = (l: Linea) => l.descripcion.trim() !== '' || descOpen.has(l.id)

  // Retención de ISR por línea (solo E31). La DGII la admite en servicios: una línea de un
  // producto de tipo Bien no la lleva, y una línea escrita a mano (que es «Bien» por defecto)
  // se factura como servicio en cuanto tiene retención (ver buildItems). Se despliega con
  // «+ Retención ISR», como el detalle, y queda abierta mientras tenga porcentaje.
  const esE31 = tipo === '31'
  const admiteIsr = (l: Linea) => esE31 && (l.tipoItem === 'Servicio' || l.prodId === '')
  const retiene = (l: Linea) => admiteIsr(l) && l.isr > 0
  const [isrOpen, setIsrOpen] = useState<Set<number>>(() => new Set())
  const toggleIsr = (id: number) =>
    setIsrOpen((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const showIsr = (l: Linea) => l.isr > 0 || isrOpen.has(l.id)

  // El prefill (cotización) solo trae id + nombre del cliente: se busca el
  // registro completo para que la ficha muestre el RNC real (E31 lo requiere).
  const prefillClientId = prefill?.clienteId ? Number(prefill.clienteId) : null
  // La cotización ya traía su descuento y va repartido en las líneas: el del
  // cliente no se pone encima (sería descontar dos veces).
  const descuentoDeOrigen = (prefill?.descuentoOrigen ?? 0) > 0
  const clienteEnriquecido = useRef(false)
  const clienteDetalle = useApiQuery(
    ['clients', 'detail', prefillClientId],
    () => (prefillClientId ? getClient(prefillClientId) : Promise.resolve(null)),
  )
  useEffect(() => {
    const row = clienteDetalle.data
    if (!clienteEnriquecido.current && row && cliente && String(row.id) === cliente.id) {
      clienteEnriquecido.current = true
      const completo = mapClientRow(row)
      setCliente(completo)
      // Al llegar el cliente real llegan sus condiciones: se aplican igual que
      // si se hubiera elegido a mano, para que convertir una cotizacion no se
      // comporte distinto que crear la factura desde cero. Salvo el descuento
      // del cliente, si la cotización ya trajo el suyo (ver descuentoDeOrigen).
      if (completo.descuento > 0 && !descuentoDeOrigen) {
        setLineas((ls) => ls.map((l) => ({ ...l, desc: completo.descuento })))
      }
      if (!completo.permiteCredito) {
        setMetodo((m) => (esMetodoCredito(m) ? 'Efectivo' : m))
      }
    }
  }, [clienteDetalle.data, cliente, descuentoDeOrigen])

  // Secuencias e-CF del ambiente activo, para mostrar el próximo e-NCF a usar.
  const stats = useApiQuery(['facturas', 'stats'], () => getStats())
  const proximoNcf = nextENcf(tipo, stats.data?.secuencias)
  // Capacidad del rango DGII vigente para este tipo (null = sin límite registrado).
  const seqTipo = stats.data?.secuencias.find((s) => s.type === `E${tipo}`)
  const rangoRestantes = seqTipo?.restantes != null ? Number(seqTipo.restantes) : null
  /**
   * Sin números para emitir este tipo. La pantalla ya lo avisaba, pero dejaba
   * pulsar Emitir y el servidor respondía con un error técnico. Solo se decide
   * con datos: si las secuencias no cargaron (o el servidor no pudo leerlas y
   * mandó el resumen vacío), emitir sigue disponible y el servidor valida.
   */
  const sinNumeros = rangoRestantes === 0
    ? 'Se acabaron los números autorizados para este comprobante. Registra un rango nuevo en Configuración › Numeraciones e-CF para poder emitir.'
    : stats.data?.resumen != null && !stats.error && !seqTipo
      ? 'No hay números autorizados para este comprobante. Registra un rango en Configuración › Numeraciones e-CF para poder emitir.'
      : null

  // Catálogo de productos (GET /api/products) para el selector de líneas.
  // La búsqueda va al servidor: el catálogo tiene cientos de artículos y filtrar
  // solo la primera página dejaría fuera la mayoría. Con el buscador vacío se
  // reusa la misma clave que ProductsView => caché compartida, una sola petición.
  const [prodQuery, setProdQuery] = useState('')
  const [prodQueryDebounced, setProdQueryDebounced] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setProdQueryDebounced(prodQuery.trim()), 300)
    return () => clearTimeout(t)
  }, [prodQuery])

  const productos = useApiQuery(
    prodQueryDebounced ? ['products', 'list', prodQueryDebounced] : ['products', 'list'],
    () => listProducts({ pageSize: 100, query: prodQueryDebounced || undefined }),
    { keepPrevious: true },
  )

  // Identidad del emisor: la hoja muestra los mismos datos que va a imprimir.
  // Mismas claves de caché que Configuración y la factura simple.
  const { data: emisor } = useApiQuery(['emisor'], getEmisor)
  const { data: branding } = useApiQuery(['branding'], getBranding)
  const unidades = useUnidadesMedida()
  const emisorNombre = emisor?.nombre_comercial || emisor?.razon_social || ''
  const contactoEmisor = [emisor?.telefono, emisor?.correo].filter(Boolean).join(' · ')
  const [nuevoCliente, setNuevoCliente] = useState(false)
  const [rncModal, setRncModal] = useState(false)
  // Ya viene filtrado por el servidor: no se vuelve a filtrar en memoria.
  const catalogo = (productos.data?.items ?? []).map(mapProductRow)

  // Descuento por defecto de las líneas: el que tenga el cliente elegido. El
  // usuario puede cambiarlo línea por línea después; esto solo lo precarga.
  const descuentoCliente = cliente?.descuento ?? 0
  // Su lista de precio por defecto: los productos que la ofrecen se agregan a ese precio sin preguntar.
  const listaCliente = cliente?.listaPrecio ?? null

  // Factura de un conduce (Facturar en Conduces): cambia los textos de la
  // conversión y no deja emitir una línea sin precio (ver validateForm).
  const deConduce = prefill?.origenTipo === 'conduce'

  // Avisos bajo el banner de una conversión: lo que el origen no copió (los
  // cargos de una cotización de Ferretería, las líneas de un conduce sin
  // precio) y, ya con el cliente cargado, su descuento fijo. La factura lo
  // aplica igual que al elegirlo a mano, así que su total ya no es el de la
  // cotización; mejor decirlo antes de emitir. Un conduce no tiene total: solo
  // se dice que sus precios llevan el descuento.
  const avisosConversion = prefill?.origen
    ? [
        ...(prefill.avisos ?? []),
        // Con el descuento de la cotización repartido en las líneas, el del
        // cliente no se aplicó: no se avisa de algo que no pasó.
        ...(descuentoCliente > 0 && !descuentoDeOrigen
          ? [deConduce
              ? `Se aplicó el descuento fijo del cliente (${descuentoCliente}%) a los precios del conduce.`
              : `Se aplicó el descuento fijo del cliente (${descuentoCliente}%): el total difiere del de la cotización.`]
          : []),
      ]
    : []

  /**
   * Elegir cliente arrastra sus condiciones comerciales al documento: su % de
   * descuento pasa a todas las líneas, y si no tiene crédito habilitado el
   * método de pago vuelve a contado (el backend rechazaría la factura con 422).
   * Su lista de precio rige los productos que se agreguen después; las líneas
   * que ya están conservan su precio y solo se avisa.
   */
  const seleccionarCliente = (c: Cliente | null) => {
    // La factura que modifica una nota es de ESTE cliente: con otro, deja de valer.
    if (c?.id !== cliente?.id && referencia.original) {
      setReferencia((r) => ({ ...r, original: null }))
    }
    setCliente(c)
    if (errors.cliente) setErrors((e) => ({ ...e, cliente: undefined }))
    // "Elige el cliente y luego la factura…" deja de aplicar al elegir cliente.
    if (errors.referencia?.original || errors.referencia?.monto) {
      setErrors((e) => ({ ...e, referencia: { ...e.referencia, original: undefined, monto: undefined } }))
    }
    const pct = c?.descuento ?? 0
    setLineas((ls) => ls.map((l) => ({ ...l, desc: pct })))
    if (c && !c.permiteCredito && esMetodoCredito(metodo)) {
      setMetodo('Efectivo')
      toast.info(`${c.nombre} no tiene crédito habilitado: el pago queda de contado.`)
    }
    if (c?.listaPrecio && lineas.some((l) => l.precio > 0)) {
      toast.info(`Este cliente compra al Precio ${c.listaPrecio}. Los productos que ya agregaste conservan su precio unitario.`)
    }
  }

  const addLinea = (p: Producto, precio: number = p.precio) => {
    // En forma de función: «Nuevo producto» llega aquí después de esperar al API, y las líneas pudieron cambiar mientras.
    setLineas((ls) => [...ls, {
      id: Date.now(), prodId: p.id, nombre: p.nombre, descripcion: '', cant: 1,
      // El producto define el indicador y la unidad por defecto; el precio, la lista elegida.
      precio, desc: descuentoCliente, indFact: indFactFromItbis(p.itbis),
      unidadMedida: p.unidadMedida || 43,
      tipoItem: p.tipo === 'Servicio' ? 'Servicio' : 'Bien', isr: 0,
    }])
    // La existencia que tenía el catálogo al elegirlo: la línea la usa aunque la búsqueda cambie.
    setExistenciasVistas((m) => new Map(m).set(Number(p.id), existenciaDe(p)))
    setProdPicker(false)
    setProdQuery('')
    setPrecioDe(null)
  }
  // Con la lista del cliente, el producto que la ofrece se agrega a ese precio sin preguntar. Si no, con
  // varias listas de precio no se agrega hasta elegir una; con una sola (o ninguna) se agrega ya.
  const elegirProducto = (p: Producto) => {
    const e = eleccionDePrecio(p, listaCliente)
    if (e.tipo === 'directo') addLinea(p, e.precio)
    else setPrecioDe(p)
  }
  // Línea libre: una descripción sin producto del catálogo (como en un gasto).
  // El usuario escribe descripción, cantidad y precio; default gravado 18% / Unidad.
  const addLineaLibre = () =>
    setLineas([...lineas, {
      id: Date.now(), prodId: '', nombre: '', descripcion: '', cant: 1,
      precio: 0, desc: descuentoCliente, indFact: 1, unidadMedida: 43, tipoItem: 'Bien', isr: 0,
    }])
  // Limpia los errores en línea de una fila al editarla (o al eliminarla).
  const clearLineaErr = (id: number) =>
    setErrors((e) =>
      e.lineas[id]
        ? { ...e, lineas: Object.fromEntries(Object.entries(e.lineas).filter(([k]) => Number(k) !== id)) }
        : e,
    )
  const updLinea = (id: number, key: keyof Linea, val: number) => {
    setLineas(lineas.map((l) => (l.id === id ? { ...l, [key]: val } : l)))
    clearLineaErr(id)
  }
  // El porcentaje se lleva a 0–100 con 2 decimales, lo que admite el API (422 si no).
  const setIsr = (id: number, valor: number) => {
    const isr = Number.isFinite(valor) ? Math.min(100, Math.max(0, redondear(valor, 2))) : 0
    setLineas((ls) => ls.map((l) => (l.id === id ? { ...l, isr } : l)))
  }
  const setNombre = (id: number, nombre: string) => {
    setLineas(lineas.map((l) => (l.id === id ? { ...l, nombre } : l)))
    clearLineaErr(id)
  }
  const setDescripcion = (id: number, descripcion: string) => {
    setLineas(lineas.map((l) => (l.id === id ? { ...l, descripcion } : l)))
    clearLineaErr(id)
  }
  const setIndFact = (id: number, indFact: IndicadorFacturacion) =>
    setLineas(lineas.map((l) => (l.id === id ? { ...l, indFact } : l)))
  const setUnidad = (id: number, unidadMedida: number) => {
    setLineas(lineas.map((l) => (l.id === id ? { ...l, unidadMedida } : l)))
    clearLineaErr(id)
  }
  const delLinea = (id: number) => {
    setLineas(lineas.filter((l) => l.id !== id))
    clearLineaErr(id)
  }

  // En E44/E46 el ITBIS de todas las líneas lo fija el tipo. Se aplica al
  // calcular y al emitir, sin tocar la línea: al volver a otro tipo, cada una
  // recupera el ITBIS que tenía.
  const itbisFijo = ITBIS_FIJO_POR_TIPO[tipo]
  const indFactDe = (l: Linea): IndicadorFacturacion => itbisFijo ?? l.indFact

  // Montos con las reglas y redondeos del backend: los totales de pantalla son
  // el MontoTotal que se va a firmar, también con precios con ITBIS.
  const calc = (l: Linea) => montosLinea({ ...l, indFact: indFactDe(l) }, precioConItbis)
  const {
    subtotal, itbis: itbisTotal, descuentos: descTotal, total,
  } = totalesDocumento(lineas.map(calc))
  // Lo que se va a firmar como TotalISRRetencion: la suma de las líneas con retención. No cambia el total.
  const retencionTotal = redondear(lineas.reduce((a, l) => a + (retiene(l) ? retencionIsr(calc(l).base, l.isr) : 0), 0), 2)

  // --- Existencia (solo con la regla activa) ---
  // Aviso ANTES de emitir: lo que el navegador sabe puede tener hasta 3 minutos,
  // así que solo avisa y nunca bloquea Emitir (C10): el API tiene la última
  // palabra. El catálogo vigente pisa lo guardado al elegir cada producto.
  const existencias = new Map(existenciasVistas)
  for (const p of catalogo) existencias.set(Number(p.id), existenciaDe(p))
  // La cantidad que viaja al API (a 2 decimales), no la escrita.
  const lineasConsumo = lineas.map((l) => ({
    productId: l.prodId ? Number(l.prodId) : null, cantidad: calc(l).cantidad, esServicio: l.tipoItem === 'Servicio',
  }))
  const faltanteDe = new Map((estricto ? faltantesLocalesEcf(tipo, lineasConsumo, existencias) : []).map((f) => [f.productId, f]))
  // Identifica la venta que el API rechazó: otro producto, cantidad o tipo la retira.
  const firmaVenta = `${tipo}|${lineasConsumo.map((l) => `${l.productId}:${l.cantidad}:${l.esServicio}`).join(',')}`
  const rechazo = rechazoExistencia?.firma === firmaVenta ? rechazoExistencia : null
  // El aviso suele quedar fuera de pantalla (Emitir está en la barra de abajo): se lleva a la vista.
  useEffect(() => {
    if (rechazo) avisoExistenciaRef.current?.scrollIntoView({ block: 'center' })
  }, [rechazo])

  // El borrador local de esta factura (features/borradores): solo se guarda si la persona lo pide, y emitir lo quita (ver
  // emitir). Una conversión también llama al hook (no hay hooks condicionales) pero no lo ofrece: ver puedeBorrador.
  const borr = useBorrador({
    kind: 'factura_ecf',
    contenido: {
      cliente,
      tipo,
      referencia: { codigo: referencia.codigo, razon: referencia.razon, originalENcf: referencia.original?.e_ncf ?? '' },
      metodo,
      precioConItbis,
      obs,
      lineas,
    },
    resumen: { cliente: cliente?.nombre ?? null, total, etiqueta: 'E' + tipo },
    abierto: borradorGuardado,
  })

  // El aviso de salida lo decide avisoSalidaEcf (lib/borradores). Una factura en blanco le pregunta a todos, con líneas y
  // algo sin guardar (decisión del dueño): lo escrito se perdería, y el diálogo ofrece dejarlo como borrador. La regla de
  // existencias solo cambia lo que pasa con la emisión en vuelo (`emitting`): con ella no se pregunta ni se sale, porque
  // el diálogo diría «no se ha emitido» de una factura que ya reservó su e-NCF; sin ella se navega como siempre, sin
  // preguntar ni esperar. Una conversión (`prefill`) conserva la regla de siempre (C9, C14): solo con la regla activa y
  // con líneas, y sin borrador. Se libera en cuanto la factura existe (ver emitir): lo emitido no se pierde al salir.
  const puedeBorrador = prefill == null
  // Con una emisión en vuelo no se guarda (la factura puede existir ya), y sin líneas no hay nada que dejar.
  const puedeGuardar = puedeBorrador && lineas.length > 0 && !emitting && facturaEnVuelo == null
  const { activo, ocupado } = avisoSalidaEcf({
    enBlanco: puedeBorrador, estricto, hayLineas: lineas.length > 0, sucio: borr.sucio, emitiendo: emitting,
  })
  const salida = useAvisoSalida(
    activo,
    'Esta factura no se ha emitido: no tiene e-NCF, no descontó inventario y no aparecerá en las ventas. Si sales ahora, se pierden sus líneas.',
    ocupado,
    puedeGuardar ? borr.guardar : null,
  )
  // El borrador de una nota E33/E34 guardó cuál factura modificaba, pero ya no se restaura (su saldo cambia): la franja
  // lo dice, y el aviso se va en cuanto se vuelve a elegir la factura (referencia.original). Solo mientras haya borrador
  // atado: tras un 502 incierto el borrador ya no existe y la franja se va.
  const originalDelBorrador = borradorGuardado?.contenido.referencia.originalENcf ?? ''
  const avisosBanner = borr.guardado !== null && originalDelBorrador !== '' && referencia.original == null
    ? [`Vuelve a elegir la factura que modifica (era ${originalDelBorrador}).`]
    : []
  const tituloGuardar = lineas.length === 0
    ? 'Agrega al menos una línea para guardar el borrador.'
    : !borr.sucio ? 'El borrador está al día.' : undefined

  // Las notas piden además el comprobante que modifican (bloque NotaReferencia).
  // E41, E43 y E47 no van aquí: la empresa los emite como comprador, desde Gastos.
  const tipos: { code: TipoEcf; n: string }[] = [
    { code: '31', n: 'Crédito Fiscal' },
    { code: '32', n: 'Consumo' },
    { code: '44', n: 'Régimen Especial' },
    { code: '45', n: 'Gubernamental' },
    { code: '46', n: 'Exportación' },
    { code: '34', n: 'Nota de Crédito' },
    { code: '33', n: 'Nota de Débito' },
  ]
  // El RNC del comprador es obligatorio en el E31 (Crédito Fiscal), el E44
  // (Régimen Especial) y el E45 (Gubernamental), y lo exige la DGII en las notas
  // que modifican un Crédito Fiscal. Se avisa en vez de bloquear: el usuario
  // puede corregirlo sin salir de la factura.
  const faltaRnc = cliente != null && !cliente.doc.trim() && ['31', '33', '34', '44', '45'].includes(tipo)

  const metodos = ['Efectivo', 'Transferencia', 'Tarjeta', ...METODOS_CREDITO, 'Cheque']
  // Solo el crédito es TipoPago=2 ante DGII. Transferencia, tarjeta y cheque son
  // formas de cobro de una venta de CONTADO: mandarlas como crédito falsea el
  // comprobante (y ahora el backend las rechaza si el cliente no tiene crédito).
  const esCredito = esMetodoCredito(metodo)
  // E32 (Consumo) y E43 (Gastos Menores) se pueden emitir sin cliente (consumidor
  // final); el resto sí lo requiere. Igual criterio que el backend.
  const requiereCliente = tipo !== '32' && tipo !== '43'

  /**
   * Valida el formulario con Zod (facturaFormSchema). Pinta errores en línea por
   * campo/línea y muestra un toast resumen. Devuelve true si el form es válido.
   */
  function validateForm(): boolean {
    const res = facturaFormSchema.safeParse({ cliente, tipo, lineas, referencia, total })
    const errs = res.success ? emptyFormErrors() : mapFormIssues(res.error, lineas)
    let n = res.success ? 0 : res.error.issues.length
    // Texto en el buscador sin elegir resultado: se ve como un cliente puesto,
    // pero no viaja. En un E32 la factura salía a Consumidor final sin avisar.
    if (!cliente && busquedaCliente) {
      if (!errs.cliente) n += 1
      errs.cliente = requiereCliente
        ? `«${busquedaCliente}» no está elegido: elígelo de la lista o créalo con el botón +.`
        : `«${busquedaCliente}» no está elegido: elígelo de la lista, o borra el texto si la factura es para consumidor final.`
    }
    for (const l of lineas) {
      // Con la regla activa la factura se hace solo con productos del catálogo: una línea escrita a mano (la
      // trajo un borrador o una cotización) se guarda como producto con su botón, o se quita.
      if (exige && l.prodId === '') {
        const bucket = (errs.lineas[l.id] ??= {})
        if (!bucket.nombre) { bucket.nombre = MSG_LINEA_ESCRITA_ECF; n += 1 }
      }
      // Unidad que no está en el catálogo DGII (productos migrados).
      if (!unidadValida(l.unidadMedida, unidades)) {
        const bucket = (errs.lineas[l.id] ??= {})
        if (!bucket.unidadMedida) { bucket.unidadMedida = MSG_UNIDAD; n += 1 }
      }
      // La cantidad según su unidad: sin fracciones en unidades que se cuentan
      // (unidad, caja) y hasta 2 decimales, el tope de CantidadItem en el XSD de
      // la DGII. Mismo texto que el backend, que también lo revisa.
      const mal = problemaCantidad(l.cant, { unidadId: l.unidadMedida, catalogo: unidades, maxDecimales: 2 })
      if (mal) {
        const bucket = (errs.lineas[l.id] ??= {})
        if (!bucket.cant) { bucket.cant = mal; n += 1 }
      }
      // Factura de un conduce: el precio 0 no se emite. El conduce no muestra
      // precios y su "Línea libre" se guarda en 0; la DGII rechaza un MontoItem
      // 0 después de reservar el e-NCF, y el número se pierde. Sin conduce, el
      // precio 0 se sigue aceptando como hoy.
      if (deConduce && l.precio === 0) {
        const bucket = (errs.lineas[l.id] ??= {})
        if (!bucket.precio) { bucket.precio = MSG_SIN_PRECIO; n += 1 }
      }
    }
    if (n > 0) {
      setErrors(errs)
      toast.error(n === 1 ? 'Revisa 1 campo del formulario.' : `Revisa ${n} campos del formulario.`)
      return false
    }
    setErrors(emptyFormErrors())
    return true
  }

  /**
   * Mapea las líneas de la UI a items del payload e-CF. `nombre_item` (≤80) y
   * `descripcion` (≤1000) van separados y recortados; la descripción se omite si
   * está vacía. La longitud ya la garantiza la validación Zod (hard block).
   */
  function buildItems(): FacturaItemInput[] {
    return lineas.map((l, i) => {
      const m = calc(l)
      return {
        numero_linea: i + 1,
        // Vinculo con el catalogo: sin esto la venta no descuenta inventario.
        ...(l.prodId ? { product_id: Number(l.prodId) } : {}),
        nombre_item: l.nombre.trim(),
        ...(l.descripcion.trim() ? { descripcion: l.descripcion.trim() } : {}),
        indicador_facturacion: indFactDe(l),
        // Con retención de ISR la línea es un servicio (la DGII la admite solo ahí).
        indicador_bien_servicio: l.tipoItem === 'Servicio' || retiene(l) ? 2 : 1,
        // La misma cantidad con la que se calcularon los montos (a 2 decimales):
        // con la escrita, el XML y lo guardado podían no dar el MontoItem.
        cantidad: m.cantidad,
        unidad_medida: String(l.unidadMedida),
        // Sin ITBIS: con "precios incluyen ITBIS" ya viene desglosado. Mandar el
        // precio con ITBIS hacía que el backend sumara el impuesto dos veces.
        precio_unitario: m.precioUnitario,
        // La UI maneja el descuento en %, pero DGII lo quiere en monto por línea.
        // Sin esto el descuento era solo visual: los totales de pantalla lo
        // restaban y el comprobante emitido salía al precio completo.
        ...(m.descuentoMonto > 0 ? { descuento_monto: m.descuentoMonto } : {}),
        // El API calcula el monto (base sin ITBIS y neta de descuento × %), lo firma y lo guarda.
        ...(retiene(l) ? { isr_retencion_porcentaje: l.isr } : {}),
      }
    })
  }

  /**
   * InformacionReferencia de una nota, o undefined si no es una nota (o si el
   * bloque está incompleto: validateForm ya lo habrá marcado). La fecha es la
   * FechaEmision del e-CF original tal como la tiene la DGII.
   */
  function buildReferencia(): InformacionReferencia | undefined {
    const { original, codigo, razon } = referencia
    if (!esNota || !original || !codigo) return undefined
    return {
      ncf_modificado: original.e_ncf,
      // Siempre vacío en las notas: con el RNC del comprador la DGII da error 614.
      rnc_otro_contribuyente: null,
      fecha_ncf_modificado: original.fecha_emision,
      codigo_modificacion: codigo,
      razon_modificacion: razon.trim(),
    }
  }

  /** Construye el payload para POST /api/facturas (asume formulario ya validado). */
  function buildPayload(): CreateFacturaInput | null {
    // E32/E43 pueden emitirse sin cliente (consumidor final); el resto lo exige.
    if (!cliente && requiereCliente) return null
    const items = buildItems()
    const informacionReferencia = buildReferencia()
    return {
      // Sin cliente (E32/E43) se omite client_id: el backend factura a consumidor final.
      ...(cliente ? { client_id: Number(cliente.id) } : {}),
      // Emisor = usuario autenticado (id del login). Fallback al .env por si acaso.
      user_id: user?.id ?? DEFAULT_USER_ID,
      tipo_ecf: tipo,
      tipo_pago: esCredito ? 2 : 1,
      ...(esCredito ? { fecha_limite_pago: fechaLimitePago(metodo) } : {}),
      // El descuento de las líneas ya va en cada item; se manda explícito para
      // que el backend no vuelva a aplicar el del cliente encima.
      descuento: 0,
      // XSD DGII: "0" = los montos de las líneas NO incluyen ITBIS, "1" = sí.
      // Siempre "0": los precios viajan sin ITBIS (el backend lo suma encima).
      // Antes iba al revés ("1" con precios sin ITBIS).
      indicador_monto_gravado: '0',
      items,
      // IndicadorNotaCredito (E34) lo calcula el backend con las dos fechas.
      ...(informacionReferencia ? { informacion_referencia: informacionReferencia } : {}),
    }
  }

  // Acción única: un doble clic emitiría DOS e-CF y quemaria un NCF en la DGII.
  const emitir = useAccionUnica(async () => {
    // emitting ya bloquea (no se suelta en un 502 incierto); facturaEnVuelo lo hace explícito.
    if (emitting || sinNumeros || facturaEnVuelo) return
    if (!validateForm()) return
    const payload = buildPayload()
    if (!payload) return
    setEmitting(true)
    // Cada intento empieza sin el aviso de existencia del anterior.
    setRechazoExistencia(null)
    // La emisión hace un viaje síncrono a la DGII: toast de progreso hasta resolver.
    const tid = toast.loading('Emitiendo e-CF a la DGII…')
    try {
      const res = await createFactura(payload)
      borr.alCrearDocumento()
      // La factura ya existe: no quedan líneas sin emitir que perder al salir (C14).
      // Va antes del nav de abajo, que corre tras una pausa: el estado de React llegaría tarde.
      salida.liberar()
      // Invalida listados y stats de facturas (la secuencia e-NCF avanzó).
      void queryClient.invalidateQueries({ queryKey: ['facturas'] })
      // La venta mueve existencia: el catálogo y el inventario en caché ya no son los de antes.
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventario'] })
      toast.success(`e-CF ${res.e_ncf} emitido (${dgiiLabel(res.estado_dgii)}).`, { id: tid })
      const created: Factura = {
        id: String(res.factura_id),
        facturaId: res.factura_id,
        ncf: res.e_ncf,
        tipo: res.tipo_ecf,
        cliente: cliente?.nombre ?? 'Consumidor final',
        clienteId: cliente?.id ?? '',
        rnc: cliente?.doc ?? '',
        fecha: formatApiDate(res.fecha_emision_dgii),
        vence: '—',
        subtotal,
        itbis: itbisTotal,
        total: res.total,
        estado: 'Emitida',
        dgii: dgiiLabel(res.estado_dgii),
        metodo,
        trackId: res.track_id,
        codigoSeguridad: res.codigo_seguridad,
        estadoDgiiRaw: res.estado_dgii,
      }
      // No se rehabilita el botón en éxito: queda deshabilitado (con spinner)
      // durante la ventana previa al redirect para evitar una segunda emisión.
      // Reemplaza el formulario en el historial: "atrás" desde la factura emitida
      // no debe reabrirlo (con una cotización convertida volvería relleno).
      setTimeout(() => nav('factura-ver', created, { replace: true }), 1200)
    } catch (e) {
      const incierta = datosEmisionIncierta(e)
      if (incierta) {
        // La factura existe (en vuelo): el listado y la secuencia cambiaron.
        void queryClient.invalidateQueries({ queryKey: ['facturas'] })
        borr.alCrearDocumento()
        // También existe para el aviso de salida: «Ver factura» no debe preguntar si se descartan las líneas.
        salida.liberar()
        const f = facturaEmisionIncierta(incierta, {
          cliente: cliente?.nombre ?? 'Consumidor final',
          clienteId: cliente?.id ?? '',
          rnc: cliente?.doc ?? '',
          subtotal,
          itbis: itbisTotal,
          total,
          metodo,
        })
        setFacturaEnVuelo(f)
        // Sin duración: el texto del servidor dice qué hacer y no debe irse solo
        // (el Toaster tiene botón de cerrar).
        toast.error((e as ApiError).message, {
          id: tid,
          duration: Infinity,
          action: { label: 'Ver factura', onClick: () => nav('factura-ver', f, { replace: true }) },
        })
        // Sin setEmitting(false): el formulario queda bloqueado.
        return
      }
      const faltantes = datosStockInsuficiente(e)
      if (faltantes) {
        // El API la rechazó ANTES de gastar el e-NCF: no se emitió nada y la factura
        // sigue editable. El aviso trae lo que falta y la salida a Ajuste de inventario.
        void queryClient.invalidateQueries({ queryKey: ['products'] })
        void queryClient.invalidateQueries({ queryKey: ['inventario'] })
        // Lo que el API dice que hay es lo más reciente que se sabe de esos productos. Su
        // `disponible` no baja de 0: con existencia negativa no sirve (ver existenciaTrasRechazo).
        setExistenciasVistas((m) => {
          const n = new Map(m)
          for (const f of faltantes) n.set(f.productId, existenciaTrasRechazo(f))
          return n
        })
        setRechazoExistencia({ faltantes, firma: firmaVenta })
        toast.error('No se emitió la factura: no hay existencia suficiente. Mira el aviso sobre los totales.', { id: tid })
        setEmitting(false)
        return
      }
      toast.error(e instanceof ApiError ? e.message : 'No se pudo emitir la factura.', { id: tid })
      setEmitting(false)
    }
  })

  const previsualizar = async () => {
    // validateForm ya exige cliente salvo en E32/E43 (consumidor final).
    if (!validateForm()) return
    setPreviewing(true)
    const tid = toast.loading('Generando vista previa…')
    try {
      const items = buildItems()
      const informacionReferencia = buildReferencia()
      const doc = await previewFactura({
        ...(cliente ? { client_id: Number(cliente.id) } : {}),
        tipo_ecf: tipo,
        items,
        // La fecha límite de pago impresa, igual que al emitir.
        tipo_pago: esCredito ? 2 : 1,
        ...(esCredito ? { fecha_limite_pago: fechaLimitePago(metodo) } : {}),
        // La vista previa de una nota muestra a qué factura modifica.
        ...(informacionReferencia ? { informacion_referencia: informacionReferencia } : {}),
      })
      presentDocument(doc)
      toast.success('Vista previa generada.', { id: tid })
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo generar la vista previa.', { id: tid })
    } finally {
      setPreviewing(false)
    }
  }

  return (
    <div className="page fx-desk factura-new">
      <div className="row between" style={{ marginBottom: 14 }}>
        <Btn variant="secondary" size="sm" icon="arrow-left" onClick={() => nav('facturas')}>Facturación</Btn>
        {prefill?.origen && (
          <div className="col" style={{ alignItems: 'flex-end', textAlign: 'right', gap: 4, minWidth: 0 }}>
            {/* El texto de siempre mientras los precios traigan ITBIS (Gratex);
                la de Ferretería los manda sin ITBIS y el banner lo dice. Un
                conduce lo nombra como conduce: sus precios tampoco traen ITBIS. */}
            <span className="row gap-sm text-sm" style={{ color: 'var(--info)' }}>
              <Icon name="file-plus" size={15} />
              {deConduce
                ? `Convertida desde el conduce ${prefill.origen} · los precios no incluyen ITBIS (se suma encima)`
                : prefill.precioConItbis !== false
                  ? `Convertida desde la cotización ${prefill.origen} · los precios ya traen ITBIS incluido`
                  : `Convertida desde la cotización ${prefill.origen} · los precios no incluyen ITBIS (se suma encima)`}
            </span>
            {avisosConversion.map((a, i) => (
              <span key={i} className="row gap-sm text-xs" style={{ color: 'var(--warning)' }}>
                <Icon name="alert-triangle" size={13} />
                {a}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Borrador guardado en este equipo: dice cuándo se guardó y deja eliminarlo. Eliminado, ya no hay nada que perder. */}
      <BorradorBanner
        borr={borr}
        avisos={avisosBanner}
        onEliminado={() => { salida.liberar(); nav('facturas', null, { replace: true }) }}
      />

      <article className="fx-sheet fx-sheet--ancha">
        {/* --- Emisor + identificación del comprobante --- */}
        <header className="fx-head">
          <div>
            {branding?.logo_data_uri && <img className="fx-logo" src={branding.logo_data_uri} alt="" />}
            <div className="fx-emisor-name">{emisorNombre || 'Tu empresa'}</div>
            {emisor?.direccion && <div className="fx-emisor-line">{emisor.direccion}</div>}
            {contactoEmisor && <div className="fx-emisor-line">{contactoEmisor}</div>}
            {emisor?.rnc && <div className="fx-emisor-line">RNC {emisor.rnc}</div>}
          </div>

          <div className="fx-meta">
            <span className="fx-eyebrow">Comprobante fiscal electrónico</span>
            {/* El tipo ES el título del documento: cambiarlo lo retitula. */}
            <TipoDocSelect
              value={tipo}
              options={tipos}
              onChange={(t) => { setTipo(t); if (errors.tipo) setErrors((er) => ({ ...er, tipo: undefined })) }}
            />
            {errors.tipo && <span className="fx-err"><Icon name="alert-circle" size={12} />{errors.tipo}</span>}

            <span className={'fx-numero' + (proximoNcf ? '' : ' fx-numero-pend')}>
              {stats.loading ? 'Cargando secuencia…' : proximoNcf ?? (stats.error ? 'Secuencia no disponible' : 'Sin secuencia')}
            </span>

            {sinNumeros ? (
              <span className="fx-aviso">
                <Icon name="alert-triangle" size={13} />
                {sinNumeros}
              </span>
            ) : rangoRestantes != null && rangoRestantes <= 10 ? (
              // Aviso, no error: todavía se puede emitir. El detalle va en el title.
              <span
                className="fx-aviso fx-aviso--alerta"
                title="Quedan pocos números en el rango autorizado por la DGII. Registra el próximo en Configuración › Numeraciones e-CF."
              >
                <Icon name="alert-triangle" size={12} />
                {rangoRestantes === 1 ? 'Queda 1 número' : `Quedan ${rangoRestantes} números`}
              </span>
            ) : (
              <span className="fx-aviso fx-aviso--suave">e-NCF automatico</span>
            )}
          </div>
        </header>

        <div className="fx-rule" />

        <div className="fx-doc-datos">
        {/* --- Receptor --- */}
        <section className="fx-a-quien">
          <span className="fx-eyebrow">
            Cliente {requiereCliente ? <span className="req">*</span> : <span className="opt">(opcional)</span>}
          </span>
          <div className="fx-cliente-row">
            <div className="fx-cliente">
              <ClientCombobox
                value={cliente}
                onChange={seleccionarCliente}
                onBusquedaChange={(t) => {
                  setBusquedaCliente(t)
                  if (errors.cliente) setErrors((e) => ({ ...e, cliente: undefined }))
                }}
                invalido={errors.cliente != null}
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
          {errors.cliente && <span className="fx-err"><Icon name="alert-circle" size={12} />{errors.cliente}</span>}
          {listaCliente && (
            <span className="text-xs muted-3" style={{ display: 'block', marginTop: 4 }}>
              Lista de precio del cliente: Precio {listaCliente}
            </span>
          )}
          {!cliente && !busquedaCliente && !requiereCliente && !errors.cliente && (
            <span className="text-xs muted-3" style={{ display: 'block', marginTop: 4 }}>
              Sin cliente, la factura sale a nombre de Consumidor final.
            </span>
          )}
          {faltaRnc && cliente && (
            <span className="fx-aviso fx-aviso--receptor">
              <Icon name="alert-triangle" size={13} />
              {tipo === '31'
                ? `${cliente.nombre} no tiene RNC, y el Crédito Fiscal lo exige.`
                : tipo === '44'
                  ? `${cliente.nombre} no tiene RNC, y el comprobante de Régimen Especial lo exige.`
                  : tipo === '45'
                    ? `${cliente.nombre} no tiene RNC, y el comprobante Gubernamental lo exige.`
                    : `${cliente.nombre} no tiene RNC. Si esta nota modifica un Crédito Fiscal, la DGII lo exige.`}
              <button type="button" className="fx-link-btn" onClick={() => setRncModal(true)}>
                Agregar RNC
              </button>
            </span>
          )}
        </section>

        {/* --- Condiciones del documento --- */}
        <section className="fx-cond">
          {/* Pago en columna: el aviso de crédito va DEBAJO del selector. Como
              hijo directo del item (una fila flex) quedaba al lado y lo ensanchaba. */}
          <span className="fx-cond-item fx-cond-pago">
            <span className="fx-cond-pago-fila">
              <span className="fx-eyebrow">Pago</span>
              <select
                className="fx-cond-sel"
                value={metodo}
                onChange={(e) => setMetodo(e.target.value)}
                aria-label="Método de pago"
              >
                {metodos.map((m) => (
                  // El crédito se deshabilita si el cliente no lo tiene permitido:
                  // vale más impedirlo aquí que dejar que la DGII lo rechace luego.
                  <option key={m} disabled={esMetodoCredito(m) && cliente != null && !cliente.permiteCredito}>
                    {m}
                  </option>
                ))}
              </select>
            </span>
            {cliente && !cliente.permiteCredito && (
              <span className="fx-cond-nota text-xs muted-3">
                Este cliente no tiene crédito habilitado
              </span>
            )}
          </span>
          <span className="fx-cond-item">
            <Switch on={precioConItbis} onChange={setPrecioConItbis} />
            <span className="text-sm">
              Los precios incluyen ITBIS
              <span className="text-xs muted-3" style={{ display: 'block' }}>
                {precioConItbis ? 'Se desglosa del precio de cada línea' : 'Se suma encima del precio de cada línea'}
              </span>
            </span>
          </span>
        </section>
        </div>

        {/* --- Nota: comprobante que modifica (InformacionReferencia) --- */}
        {esNota && (
          <NotaReferencia
            tipo={tipo}
            clienteId={cliente?.id ?? null}
            value={referencia}
            errors={errors.referencia}
            onChange={(patch) => {
              setReferencia((r) => ({ ...r, ...patch }))
              // Cambiar la factura también puede resolver el tope del monto.
              if (errors.referencia) {
                setErrors((e) => {
                  const r = { ...e.referencia }
                  if ('original' in patch) { delete r.original; delete r.monto }
                  if ('codigo' in patch) delete r.codigo
                  if ('razon' in patch) delete r.razon
                  return { ...e, referencia: r }
                })
              }
            }}
          />
        )}

        {/* --- Líneas --- */}
        <section className="fx-items" style={{ marginTop: 24 }}>
          <div className="fx-grid-ecf fx-items-head">
            <span />
            <span>Descripción</span>
            <span style={{ textAlign: 'right' }}>Cant.</span>
            <span>Unidad</span>
            <span style={{ textAlign: 'right' }}>Precio</span>
            <span style={{ textAlign: 'right' }}>Desc%</span>
            <span>ITBIS</span>
            <span style={{ textAlign: 'right' }}>Importe</span>
          </div>

          {lineas.map((l, i) => {
            const le = errors.lineas[l.id]
            const c = calc(l)
            // Aviso de existencia de esta línea (solo con la regla activa; ya trae las
            // líneas repetidas del producto sumadas y salta servicios y notas de crédito).
            const falta = estricto && l.prodId && l.tipoItem !== 'Servicio' && l.cant > 0 ? faltanteDe.get(Number(l.prodId)) : undefined
            return (
              <div className="fx-grid-ecf fx-row" key={l.id}>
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
                    className={'fx-field' + (le?.nombre ? ' fx-field--err' : '')}
                    value={l.nombre}
                    placeholder="Nombre del ítem (ej. Sticker Vinyl 2x2)"
                    onChange={(e) => setNombre(l.id, e.target.value)}
                    aria-label={`Nombre del ítem ${i + 1}`}
                  />
                  {le?.nombre && <span className="fx-err"><Icon name="alert-circle" size={12} />{le.nombre}</span>}

                  <div className="fx-linea-pie">
                    {!showDesc(l) ? (
                      <button type="button" className="fx-detalle-toggle" onClick={() => toggleDesc(l.id)}>+ Detalle</button>
                    ) : l.descripcion.trim() === '' ? (
                      <button type="button" className="fx-detalle-toggle" onClick={() => toggleDesc(l.id)}>− Ocultar detalle</button>
                    ) : null}
                    {/* Línea escrita a mano: se puede mandar al catálogo sin salir
                        de la factura. Con producto ya enlazado no aplica. */}
                    {l.prodId === '' && l.nombre.trim() !== '' && (
                      <button
                        type="button"
                        className="fx-detalle-toggle fx-detalle-toggle--sec"
                        onClick={() => setNuevoProdLinea(l.id)}
                        title="Guardar este ítem en el catálogo de productos"
                      >
                        <Icon name="package" size={12} />Guardar como producto
                      </button>
                    )}
                    {admiteIsr(l) && !showIsr(l) && (
                      <button type="button" className="fx-detalle-toggle" onClick={() => toggleIsr(l.id)}>+ Retención ISR</button>
                    )}
                    {l.prodId !== '' && <span className="fx-contador">{l.tipoItem}</span>}
                    <span className={'fx-contador' + (l.nombre.length > 80 ? ' fx-contador--tope' : '')}>
                      {l.nombre.length}/80
                    </span>
                  </div>
                  {/* Solo un aviso (ámbar, no rojo): Emitir sigue disponible y el API decide. */}
                  {falta && (
                    <span className="fx-err" style={{ color: 'var(--warning)' }}>
                      <Icon name="alert-triangle" size={12} />
                      Pides {fmtCantidad(falta.solicitado)} y hay {fmtCantidad(falta.disponible)} en existencia.
                      {agregar.puede && (
                        <button
                          type="button" className="fx-detalle-toggle" style={{ marginLeft: 6 }}
                          onClick={() => agregar.abrir([falta])}
                        >
                          Agregar existencia
                        </button>
                      )}
                    </span>
                  )}

                  {admiteIsr(l) && showIsr(l) && (
                    <div className="fx-isr">
                      <label className="fx-isr-rotulo" htmlFor={`isr-${l.id}`}>Retención ISR</label>
                      <input
                        id={`isr-${l.id}`}
                        className="fx-field fx-num fx-isr-pct"
                        type="number" inputMode="decimal" min={0} max={100} step="any"
                        value={l.isr}
                        onChange={(e) => setIsr(l.id, +e.target.value || 0)}
                        aria-label={`Porcentaje de retención de ISR del ítem ${i + 1}`}
                      />
                      <span className="fx-contador">%</span>
                      {l.isr > 0 && (
                        <span className="fx-contador">
                          retiene <Money value={retencionIsr(c.base, l.isr)} cur={false} />
                          {l.prodId === '' && ' · se factura como servicio'}
                        </span>
                      )}
                      <button
                        type="button" className="fx-detalle-toggle fx-detalle-toggle--sec"
                        onClick={() => { setIsr(l.id, 0); toggleIsr(l.id) }}
                        aria-label={`Quitar la retención de ISR del ítem ${i + 1}`}
                      >
                        Quitar
                      </button>
                    </div>
                  )}

                  {showDesc(l) && (
                    <>
                      <textarea
                        className={'fx-obs' + (le?.descripcion ? ' fx-field--err' : '')}
                        style={{ minHeight: 40, fontSize: 12.5 }}
                        value={l.descripcion}
                        placeholder="Detalle: material, medidas, color, sucursal… (opcional)"
                        onChange={(e) => setDescripcion(l.id, e.target.value)}
                        aria-label={`Detalle del ítem ${i + 1}`}
                      />
                      {le?.descripcion && <span className="fx-err"><Icon name="alert-circle" size={12} />{le.descripcion}</span>}
                    </>
                  )}
                </div>

                <div className="fx-cell" data-label="Cant.">
                  {/* Paso y teclado según la unidad: metros o kilos admiten
                      fracciones; unidades o cajas se cuentan enteras. */}
                  <input
                    className={'fx-field fx-num' + (le?.cant ? ' fx-field--err' : '')}
                    type="number" min={0}
                    step={admiteDecimales(l.unidadMedida, unidades) ? 'any' : 1}
                    inputMode={admiteDecimales(l.unidadMedida, unidades) ? 'decimal' : 'numeric'}
                    value={l.cant}
                    onChange={(e) => updLinea(l.id, 'cant', +e.target.value || 0)}
                    aria-label={`Cantidad del ítem ${i + 1}`}
                  />
                  {le?.cant && <span className="fx-err">{le.cant}</span>}
                </div>

                <div className="fx-cell" data-label="Unidad">
                  <UnidadMedidaSelect
                    className={'fx-tasa' + (le?.unidadMedida ? ' fx-tasa--err' : '')}
                    value={l.unidadMedida}
                    onChange={(v) => setUnidad(l.id, v)}
                  />
                  {le?.unidadMedida && <span className="fx-err">{le.unidadMedida}</span>}
                </div>

                <div className="fx-cell" data-label="Precio">
                  <input
                    className={'fx-field fx-num' + (le?.precio ? ' fx-field--err' : '')}
                    type="number" min={0} step="any" inputMode="decimal"
                    value={l.precio}
                    onChange={(e) => updLinea(l.id, 'precio', +e.target.value || 0)}
                    aria-label={`Precio del ítem ${i + 1}`}
                  />
                  {le?.precio && <span className="fx-err">{le.precio}</span>}
                </div>

                <div className="fx-cell" data-label="Desc%">
                  <input
                    className={'fx-field fx-num' + (le?.desc ? ' fx-field--err' : '')}
                    type="number" inputMode="decimal"
                    value={l.desc}
                    onChange={(e) => updLinea(l.id, 'desc', +e.target.value || 0)}
                    aria-label={`Descuento del ítem ${i + 1}`}
                  />
                  {le?.desc && <span className="fx-err">{le.desc}</span>}
                </div>

                {/* El rótulo (data-label) va en el contenedor: su ::before no se pinta dentro
                    de un <select> (ver scripts/test-formularios-movil.ts). */}
                <div className="fx-cell" data-label="ITBIS">
                  <select
                    className="fx-tasa"
                    value={indFactDe(l)}
                    onChange={(e) => setIndFact(l.id, Number(e.target.value) as IndicadorFacturacion)}
                    disabled={itbisFijo != null}
                    title={tipo === '44' ? 'El Régimen Especial va exento de ITBIS.' : tipo === '46' ? 'La exportación va a tasa 0%.' : undefined}
                    aria-label={`ITBIS del ítem ${i + 1}`}
                  >
                    {IND_FACT_OPCIONES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>

                <span className="fx-importe fx-cell" data-label="Importe">
                  <Money value={c.importe} cur={false} />
                  <span className="fx-contador" style={{ display: 'block' }}>ITBIS <Money value={c.itbis} cur={false} /></span>
                </span>
              </div>
            )
          })}

          {lineas.length === 0 && (
            <div className="state" style={{ padding: 26 }}>
              <span className="text-sm" style={{ color: errors.form ? 'var(--danger)' : 'var(--text-2)' }}>
                {errors.form ?? (exige ? MSG_VACIO_PRODUCTOS : 'Sin líneas. Agrega un producto del catálogo o una descripción libre.')}
              </span>
            </div>
          )}

          <div className="fx-add-row">
            <button type="button" className="fx-add" onClick={() => setProdPicker(true)}>
              <Icon name="package" size={14} />Producto
            </button>
            {/* Con la regla activa no se escribe a mano: todo sale del catálogo. */}
            {!exige && (
              <button type="button" className="fx-add" onClick={addLineaLibre}>
                <Icon name="plus" size={14} />Descripción
              </button>
            )}
          </div>
        </section>

        {/* --- Rechazo por existencia: lo que falta y «Agregar existencia» sin salir de la factura --- */}
        {rechazo && (
          <div ref={avisoExistenciaRef} style={{ marginTop: 24 }}>
            <AvisoExistencia faltantes={rechazo.faltantes} onAgregar={() => agregar.abrir(rechazo.faltantes)} />
          </div>
        )}

        {/* --- Observaciones + totales, como en una factura impresa --- */}
        <section className="fx-cierre">
          <div>
            <span className="fx-eyebrow">Observaciones</span>
            <textarea
              className="fx-obs fx-obs--visible"
              placeholder="Notas internas o mensaje para el cliente (opcional)…"
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              aria-label="Observaciones"
            />
          </div>

          <div className="fx-totales-box">
            <div className="fx-total-linea">
              <span>Subtotal</span><span><Money value={subtotal} cur={false} /></span>
            </div>
            {descTotal > 0 && (
              <div className="fx-total-linea">
                <span>Descuentos</span>
                <span style={{ color: 'var(--danger)' }}>−<Money value={descTotal} cur={false} /></span>
              </div>
            )}
            <div className="fx-total-linea">
              <span>ITBIS</span><span><Money value={itbisTotal} cur={false} /></span>
            </div>
            <div className="fx-total-final">
              <span>Total</span><span><Money value={total} cur={false} /></span>
            </div>
            {retencionTotal > 0 && (
              <div className="fx-total-linea fx-total-linea--retencion">
                <span>Retención ISR (no cambia el total)</span><span><Money value={retencionTotal} cur={false} /></span>
              </div>
            )}
          </div>
        </section>


      </article>

      {/* --- Acciones (fuera del papel) --- */}
      <div className="fx-bar fx-bar--ancha">
        <div className="fx-bar-total">
          <span className="text-sm muted">
            {lineas.length === 0
              ? 'Sin líneas todavía'
              : `${lineas.length} ${lineas.length === 1 ? 'línea' : 'líneas'}`}
          </span>
          <b><Money value={total} cur={false} /></b>
        </div>
        <div className="row gap-sm">
          {/* Por qué Emitir está en gris; el detalle va en el aviso bajo el número. */}
          {sinNumeros && !emitting && <span className="fx-motivo" role="status">Sin números autorizados para emitir este comprobante.</span>}
          <Btn variant="ghost" onClick={() => nav('facturas')}>Cancelar</Btn>
          <Btn variant="secondary" icon="eye" onClick={previsualizar} disabled={previewing}>
            {previewing ? 'Generando…' : 'Vista previa'}
          </Btn>
          {/* Solo en una factura en blanco: una conversión no se deja como borrador. Tampoco con la emisión sin confirmar:
              la factura ya existe. */}
          {puedeBorrador && facturaEnVuelo == null && (
            <Btn variant="secondary" icon="save" className="bd-guardar" onClick={() => void borr.guardar()} disabled={!puedeGuardar || !borr.sucio} title={tituloGuardar}>
              Guardar borrador
            </Btn>
          )}
          {facturaEnVuelo && (
            // El aviso sin duración no hace falta en el detalle: allí lo dice la tarjeta.
            <Btn variant="secondary" icon="eye" onClick={() => { toast.dismiss(); nav('factura-ver', facturaEnVuelo, { replace: true }) }}>
              Ver factura
            </Btn>
          )}
          <Btn variant="primary" icon="send" onClick={emitir} disabled={emitting || sinNumeros != null} title={sinNumeros ?? undefined}>
            {facturaEnVuelo ? 'Emisión sin confirmar' : emitting ? 'Emitiendo…' : 'Emitir e-CF'}
          </Btn>
        </div>
      </div>

      {lineaAConvertir && (
        <ProductFormModal
          product={null}
          initial={{
            nombre: lineaAConvertir.nombre.trim(),
            precio: lineaAConvertir.precio,
            unidadMedida: lineaAConvertir.unidadMedida,
            tipo: lineaAConvertir.isr > 0 ? 'Servicio' : lineaAConvertir.tipoItem,
            // Indicadores 1 (18%) y 2 (16%) son gravados; 3 y 4 no.
            gravado: lineaAConvertir.indFact === 1 || lineaAConvertir.indFact === 2,
          }}
          onClose={() => setNuevoProdLinea(null)}
          onSaved={(creado) => {
            setNuevoProdLinea(null)
            if (!creado) return
            // Se enlaza la línea con el producto recién creado: sin product_id
            // la venta no descuenta inventario.
            //
            // Solo se copian los campos de identidad (nombre, unidad, tipo). El
            // precio y el ITBIS de la línea NO se tocan: si el usuario puso otro
            // precio en el catálogo, ese es el precio de catálogo, no un cambio
            // silencioso al documento que está emitiendo.
            setLineas((ls) => ls.map((x) => (
              x.id === lineaAConvertir.id
                ? {
                    ...x,
                    prodId: creado.id,
                    nombre: creado.nombre,
                    unidadMedida: creado.unidadMedida,
                    tipoItem: creado.tipo === 'Servicio' ? 'Servicio' : 'Bien',
                  }
                : x
            )))
            // Ya tiene producto: el aviso de «línea escrita a mano» (si lo traía) deja de valer.
            clearLineaErr(lineaAConvertir.id)
          }}
        />
      )}
      {agregar.modal}
      {nuevoCliente && (
        <NewClientModal
          // Lo que ya escribió en el buscador no se vuelve a teclear.
          nombreInicial={cliente ? '' : busquedaCliente}
          onClose={() => setNuevoCliente(false)}
          onCreated={(c) => seleccionarCliente(c)}
        />
      )}
      {rncModal && cliente && (
        <AgregarRncModal
          cliente={cliente}
          onClose={() => setRncModal(false)}
          onGuardado={(rnc) => {
            // Se refleja en la factura al instante, sin volver a elegir el cliente.
            setCliente({ ...cliente, doc: rnc, tipo: rnc.length === 11 ? 'Cédula' : 'RNC' })
            setErrors((e) => ({ ...e, cliente: undefined }))
            setRncModal(false)
          }}
        />
      )}
      {prodPicker && !nuevoProdSelector && (
        <Modal title="Agregar producto o servicio" icon="package" onClose={() => { setProdPicker(false); setProdQuery(''); setPrecioDe(null) }}>
          {!precioDe && (
            <>
              <div className="search-input mb-md" style={{ width: '100%' }}>
                <Icon name="search" />
                <input placeholder="Buscar por nombre, SKU o categoría…" value={prodQuery} onChange={(e) => setProdQuery(e.target.value)} autoFocus />
                {productos.fetching && !productos.loading && <Icon name="loader" className="spin" />}
              </div>
              {/* Arriba de la lista y siempre a la vista, también cuando la búsqueda no encuentra nada: ahí es cuando más falta hace. */}
              <button type="button" className="fx-add fx-add--bloque" onClick={() => setNuevoProdSelector(true)}>
                <Icon name="plus" size={14} />Nuevo producto
              </button>
            </>
          )}
          {precioDe ? (
            <ElegirPrecio producto={precioDe} onElegir={(precio) => addLinea(precioDe, precio)} onVolver={() => setPrecioDe(null)} />
          ) : productos.loading ? (
            <div className="row" style={{ justifyContent: 'center', padding: 28 }}><Spinner /></div>
          ) : productos.error ? (
            <div className="state" style={{ padding: 28 }}><span className="text-sm" style={{ color: 'var(--danger)' }}>{productos.error}</span></div>
          ) : catalogo.length === 0 ? (
            <div className="state" style={{ padding: 28 }}>
              <span className="text-sm muted">
                {prodQueryDebounced ? `Ningún producto coincide con «${prodQueryDebounced}».` : 'No hay productos en el catálogo.'}
              </span>
            </div>
          ) : (
            <div className="col" style={{ maxHeight: 340, overflowY: 'auto', margin: '0 -8px' }}>
              {catalogo.map((p) => {
                // Lo que se agregaría con un toque: el precio de la lista del cliente o, si no, el de siempre.
                const fila = precioParaMostrar(p, listaCliente)
                const precio = (
                  <span className="col" style={{ alignItems: 'flex-end', gap: 3 }}>
                    <span className="fw6 text-sm"><Money value={fila.precio} cur={false} /></span>
                    {fila.etiqueta && <span className="text-xs muted">{fila.etiqueta}</span>}
                  </span>
                )
                return (
                  <div key={p.id} className="menu-item" style={{ padding: '9px 8px' }} onClick={() => elegirProducto(p)}>
                    <span className="kpi-ic" style={{ background: 'var(--neutral-soft)', color: 'var(--text-2)', width: 32, height: 32 }}><Icon name={p.tipo === 'Servicio' ? 'wrench' : 'box'} size={15} /></span>
                    <div style={{ flex: 1 }}><div className="fw6 text-sm">{p.nombre}</div><div className="text-xs muted mono">{p.sku || '—'} · {p.cat}</div></div>
                    {estricto && p.tipo !== 'Servicio' ? (
                      // Con la regla activa un Bien sin existencia anotada vale 0, igual que en el API (C18).
                      // Agotado no impide elegirlo. En una nota de crédito (E34) o una entrada (E41) el
                      // API no revisa la existencia: ahí solo se muestra el número, sin «Agotado».
                      <div className="col" style={{ alignItems: 'flex-end', gap: 3 }}>
                        {precio}
                        {ecfRevisaExistencia(tipo) && (p.stock == null || p.stock <= 0)
                          ? <Badge tone="danger">Agotado</Badge>
                          : <span className="text-xs muted">Existencia {fmtCantidad(p.stock ?? 0)}</span>}
                      </div>
                    ) : precio}
                  </div>
                )
              })}
            </div>
          )}
        </Modal>
      )}
      {nuevoProdSelector && (
        <ProductFormModal
          product={null}
          // Lo que ya escribió en el buscador no se vuelve a teclear. Pasar `initial` (aunque la búsqueda esté vacía)
          // también quita «Guardar y nuevo»: aquí el producto se agrega a la factura al guardar y el diálogo se cierra.
          initial={{ nombre: prodQuery.trim() }}
          onClose={() => setNuevoProdSelector(false)}
          // Igual que tocar el producto en la lista: con varias listas de precio, el selector vuelve a preguntar cuál.
          onSaved={(creado) => { if (creado) elegirProducto(creado) }}
        />
      )}
    </div>
  )
}

/**
 * Corrige el RNC de un cliente sin salir de la factura.
 *
 * Manda un PUT parcial (solo id + rnc): el backend conserva el resto del
 * registro. Eso importa con los catálogos migrados, donde muchos clientes no
 * tienen correo ni teléfono y un PUT completo no pasaría la validación.
 */
function AgregarRncModal({
  cliente, onClose, onGuardado,
}: {
  cliente: Cliente
  onClose: () => void
  onGuardado: (rnc: string) => void
}) {
  const queryClient = useQueryClient()
  const [rnc, setRnc] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  const guardar = async () => {
    const limpio = rnc.replace(/\D/g, '')
    // DGII solo acepta 9 dígitos (RNC de empresa) u 11 (cédula).
    if (limpio.length !== 9 && limpio.length !== 11) {
      setError('El RNC debe tener 9 dígitos (empresa) u 11 (cédula).')
      return
    }
    setGuardando(true)
    setError(null)
    try {
      await updateClient({ id: cliente.id, rnc: limpio })
      void queryClient.invalidateQueries({ queryKey: ['clients'] })
      toast.success(`RNC guardado para ${cliente.nombre}.`)
      onGuardado(limpio)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo guardar el RNC.')
      setGuardando(false)
    }
  }

  return (
    <Modal
      title="Agregar RNC"
      sub={cliente.nombre}
      icon="user-check"
      onClose={onClose}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>Cancelar</Btn>
          <Btn variant="primary" icon="check" onClick={() => void guardar()} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Btn>
        </>
      }
    >
      <div className="field">
        <label className="label">RNC o cédula</label>
        <input
          className="input mono"
          value={rnc}
          onChange={(e) => { setRnc(e.target.value); setError(null) }}
          onKeyDown={(e) => { if (e.key === 'Enter') void guardar() }}
          placeholder="131000000"
          inputMode="numeric"
          autoFocus
        />
        {error && <div className="err-msg"><Icon name="alert-circle" size={13} />{error}</div>}
        <div className="text-xs muted-3" style={{ marginTop: 6 }}>
          Se guarda en la ficha del cliente, no solo en esta factura.
        </div>
      </div>
    </Modal>
  )
}
