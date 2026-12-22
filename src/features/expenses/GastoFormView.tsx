import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Icon, Btn, Money, Card, PageHead, Badge, Checkbox, Switch } from '@/components/ui'
import { ApiError, createGasto, getGastoStats } from '@/api'
import type { CreateGastoInput, GastoCategoria, GastoItemInput, GastoTipo } from '@/api'
import { useApiQuery } from '@/hooks/useApiQuery'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import { useAvisoSalida } from '@/hooks/useAvisoSalida'
import { hoyLocal } from '@/lib/date'
import { CATEGORIA_TIPOS, GASTO_TIPOS, efectoInventario, isAutoEmision } from '@/config/gastos'
import type { Nav } from '@/config/navigation'
import { ProveedorCombobox } from '@/features/suppliers/ProveedorCombobox'
import { ProductoCombobox } from '@/features/products/ProductoCombobox'
import { UnidadMedidaSelect } from '@/components/UnidadMedidaSelect'
import {
  MSG_UNIDAD, admiteDecimales, problemaCantidad, unidadValida, useUnidadesMedida,
} from '@/components/unidadesMedida'
import { TipoBienesServiciosSelect } from '@/components/TipoBienesServiciosSelect'
import { r2, redondear } from '@/features/invoices/montosLinea'
import type { Producto, Proveedor } from '@/types/domain'
import { gastoFormSchema, mapGastoIssues, emptyGastoErrors, type GastoFormErrors } from './gasto.schema'
import { admiteCondicion, admiteMetodo, cuerpoCondicion, vencimientoPorDefecto, type Condicion } from './condicion'
import { CampoMetodoPago } from './CampoMetodoPago'
import type { MetodoContado } from '@/api/schemas/cuentas'
import { avisoNoEnviado } from './envioDgii'
import {
  admiteEnvioDiferido, AVISO_LARGO_MS, avisoGuardadoSinEnviar, avisoSiNoQuedoSinEnviar, cuerpoEmitir, etiquetaRegistrar,
} from './envioDiferido'
import { baseSoloTotal, lineaDeSoloTotal, modoDeMonto, validarSoloTotal, type MontoSoloTotal } from './montoTotal'
import { useEnvioDiferido } from './useEnvioDiferido'
import { LecturaFacturaAviso, MarcaLectura } from './LecturaFacturaAviso'
import { LecturaFacturaPanel } from './LecturaFacturaPanel'
import { LecturaGastoAviso, MarcaLecturaGasto } from './LecturaGastoAviso'
import { LecturaGastoPanel } from './LecturaGastoPanel'
import { useLecturaEnFormulario } from './useLecturaEnFormulario'
import { useLecturaFactura } from './useLecturaFactura'
import { useLecturaGastoActiva, useLecturaGastoEnFormulario } from './useLecturaGasto'

interface Linea {
  id: number
  /** Producto del catálogo del que salió la línea ('' = línea libre, no mueve inventario). */
  prodId: string
  /** SKU del producto enlazado, solo para mostrarlo. */
  sku: string
  description: string
  amount: number
  quantity: number
  itbis_amount: number
  /** Código DGII de unidad de medida (id del catálogo; 43 = Unidad). */
  unidad_medida: number
  /** 1 = Bien, 2 = Servicio. En el 606 separa bienes (campo 9) de servicios (campo 8). */
  bien_servicio: 1 | 2
}

/** Lo que se escribió en un campo de monto: vacío = 0 (el ITBIS es opcional); lo que no es número, NaN (cuenta como vacío). */
const numeroDe = (texto: string): number => (texto.trim() === '' ? 0 : Number(texto))

/* FISCALO — Registrar gasto/compra (POST /api/gastos), en una página.
   Antes era un modal: misma lógica y mismos textos, con el espacio de una página.
   La categoría la fija la vista que lo abre:
   gasto-nuevo -> gastos_menores · compra-nueva -> facturas_proveedores

   Un E31 (crédito fiscal recibido) se registra por defecto con «solo el total»: la factura del proveedor ya trae su
   detalle, así que basta el total, el ITBIS y si es servicio o bien (el 606 los declara por separado). Viaja como UNA
   línea que recalcula el mismo total (ver montoTotal.ts); «Detallar líneas» vuelve a las líneas, con productos e
   inventario. Cada modo conserva lo que se escribió al alternar, y solo cuenta el del modo activo.

   Al guardar vuelve al listado con el comprobante creado (payload `gasto-creado`) para abrir su detalle. */
export function GastoFormView({ categoria, nav }: { categoria: GastoCategoria; nav: Nav }) {
  const queryClient = useQueryClient()
  const esCompra = categoria === 'facturas_proveedores'
  const esGastoMenor = !esCompra
  const listado = esCompra ? 'compras' : 'gastos'
  // Bien o servicio por defecto: una compra suele ser mercancía; un gasto menor
  // (peajes, parqueos) suele ser servicio, que es como se venía declarando.
  const lineaVacia = (id: number): Linea => ({
    id, prodId: '', sku: '', description: '', amount: 0, quantity: 1, itbis_amount: 0,
    unidad_medida: 43, bien_servicio: esCompra ? 1 : 2,
  })

  const [tipo, setTipo] = useState<GastoTipo>(CATEGORIA_TIPOS[categoria][0])
  const [proveedor, setProveedor] = useState<Proveedor | null>(null)
  const [ncf, setNcf] = useState('')
  // Tipo de Costos y Gastos (campo 3 del 606). Arranca vacio a proposito: es un
  // dato que se declara a la DGII y nadie deberia heredarlo de un default.
  const [tipoBienes, setTipoBienes] = useState('')
  const [fecha, setFecha] = useState(hoyLocal)
  // Condición de la compra. El vencimiento sigue a la fecha (+30) mientras no se escriba otro (venceTxt null).
  const [condicion, setCondicion] = useState<Condicion>(1)
  const [venceTxt, setVenceTxt] = useState<string | null>(null)
  // Cómo se pagó lo que se paga al registrarlo (pantalla Pagos).
  const [metodo, setMetodo] = useState<MetodoContado>('efectivo')
  const [conProveedor, setConProveedor] = useState(false)
  const [lineas, setLineas] = useState<Linea[]>(() => [lineaVacia(1)])
  // «Solo el total» (E31): lo escrito se guarda como texto, no como número. Con un número en el estado, el campo se
  // reescribe en cada tecla y no deja teclear «0.50» ni borrar el 0 inicial. El número sale del texto (soloTotal).
  const [detallar, setDetallar] = useState(false)
  const [totalTxt, setTotalTxt] = useState('')
  const [itbisTxt, setItbisTxt] = useState('')
  // Servicio por defecto: lo que casi siempre es lo que no se detalla en una factura de proveedor.
  const [bienServicio, setBienServicio] = useState<1 | 2>(2)
  const [erroresMonto, setErroresMonto] = useState<{ total?: string; itbis?: string }>({})
  const [error, setError] = useState<string | null>(null)
  const [errors, setErrors] = useState<GastoFormErrors>(emptyGastoErrors)
  const [saving, setSaving] = useState(false)
  // Interruptor «Emitir a la DGII»: encendido al abrir y no se recuerda de una vez a otra.
  const [emitirADgii, setEmitirADgii] = useState(true)

  const tiposPermitidos = CATEGORIA_TIPOS[categoria]
  const recibido = !isAutoEmision(tipo)
  // Ni las notas de crédito ni los gastos menores llevan condición.
  const conCondicion = admiteCondicion(categoria, tipo)
  const conMetodo = admiteMetodo(categoria, tipo, condicion)
  const vence = venceTxt ?? vencimientoPorDefecto(fecha)
  // El interruptor solo existe para lo que emite la empresa (E41/E43/E47) y solo si el API sabe guardarlo «Por emitir» (bandera
  // de branding): un API anterior ignoraría `emitir: false` y enviaría a la DGII lo que se quiso dejar sin enviar.
  const envioDiferido = useEnvioDiferido()
  const admite = envioDiferido && admiteEnvioDiferido(tipo)
  // Registrar sin enviar: se guarda «Por emitir», sin número; el e-NCF se asigna al enviarlo desde el listado.
  const sinEnviar = admite && !emitirADgii
  // Qué hacen con el inventario las líneas con producto (null = nada).
  const efecto = efectoInventario(tipo)
  const soloTotal = useMemo<MontoSoloTotal>(
    () => ({ total: numeroDe(totalTxt), itbis: numeroDe(itbisTxt), bienServicio }),
    [totalTxt, itbisTxt, bienServicio],
  )
  const soloElTotal = modoDeMonto(tipo, detallar) === 'solo-total'

  // Lectura de una factura por foto (solo en una compra y con la bandera de branding): rellena el formulario por los mismos
  // `set…` que usa la persona al escribir (el tipo, por el del selector), y «Deshacer lectura» devuelve lo que tocó.
  const lecturaDisponible = useLecturaFactura() && esCompra
  const lectura = useLecturaEnFormulario({
    estado: { tipo, detallar, ncf, fecha, totalTxt, itbisTxt, bienServicio, proveedor },
    poner: {
      tipo: setTipo,
      ncf: setNcf,
      fecha: setFecha,
      totalTxt: setTotalTxt,
      itbisTxt: setItbisTxt,
      bienServicio: setBienServicio,
      proveedor: setProveedor,
      limpiarErrores: () => { setErrors(emptyGastoErrors()); setErroresMonto({}) },
    },
  })

  // Lectura de un ticket o recibo por foto (solo en un gasto menor y con la bandera de branding): escribe UNA línea y, si el proveedor
  // es uno propio, lo elige y enciende «Información del proveedor». Nunca toca el tipo de costos y gastos ni «Emitir a la DGII»;
  // «Deshacer lectura» devuelve las líneas, el proveedor y esa casilla a como estaban.
  const lecturaGastoDisponible = useLecturaGastoActiva() && esGastoMenor
  const lecturaGasto = useLecturaGastoEnFormulario({
    estado: { lineas, conProveedor, proveedor },
    poner: {
      escribirLinea: (l) => {
        const id = Date.now()
        setLineas([{ ...l, id, prodId: '', sku: '' }])
        return id
      },
      restaurarLineas: setLineas,
      conProveedor: setConProveedor,
      proveedor: setProveedor,
      limpiarErrores: () => { setErrors(emptyGastoErrors()); setErroresMonto({}) },
    },
  })

  // Próximo NCF (informativo): misma query cacheada que la página de Gastos;
  // se invalida al crear, así que siempre refleja la secuencia vigente.
  const stats = useApiQuery(['gastos', 'stats'], () => getGastoStats())
  const unidades = useUnidadesMedida()
  const seqE43 = stats.data?.secuencias.find((s) => s.type === 'E43')
  const proximoNcf = seqE43 != null ? `E43${String(seqE43.secuencia_actual + 1).padStart(10, '0')}` : null
  const seqCompra = (!recibido && esCompra) ? stats.data?.secuencias.find((s) => s.type === tipo) : undefined
  const proximoNcfCompra = seqCompra != null ? `${tipo}${String(seqCompra.secuencia_actual + 1).padStart(10, '0')}` : null

  /**
   * Auto-emisión sin números autorizados. El formulario ya mostraba "Sin secuencia"
   * y aun así dejaba registrar: el servidor guardaba el gasto con error y
   * respondía con un aviso técnico. Solo se decide con datos reales (con el
   * resumen vacío el servidor no pudo leer las secuencias): si no, registra y
   * el servidor valida como siempre.
   */
  const tipoAuto: GastoTipo | null = esGastoMenor ? 'E43' : !recibido ? tipo : null
  const seqAuto = esGastoMenor ? seqE43 : seqCompra
  const sinRango = tipoAuto != null && stats.data?.resumen != null && !stats.error
    && (seqAuto == null || (seqAuto.restantes != null && Number(seqAuto.restantes) === 0))
  const faltaRango = sinRango && tipoAuto != null ? `No hay números autorizados para ${GASTO_TIPOS[tipoAuto].label} (${tipoAuto}).` : null
  // Enviando al registrar no se puede: el e-NCF se asigna ahora. Registrando sin enviar sí: los números se necesitan al enviarlo
  // desde el listado, y el aviso lo dice sin bloquear.
  const sinNumeros = faltaRango != null && !sinEnviar
    ? `${faltaRango} Registra un rango en Configuración › Numeraciones e-CF antes de registrar ${esCompra ? 'la compra' : 'el gasto'}.`
    : null
  const numerosAlEnviar = faltaRango != null && sinEnviar
    ? `${faltaRango} Puedes registrar ${esCompra ? 'la compra' : 'el gasto'} sin enviar, pero para enviarlo a la DGII hace falta un rango en Configuración › Numeraciones e-CF.`
    : null

  // Limpia los errores en línea de una fila al editarla (o al eliminarla).
  const clearLineaErr = (id: number) =>
    setErrors((e) =>
      e.lineas[id]
        ? { ...e, lineas: Object.fromEntries(Object.entries(e.lineas).filter(([k]) => Number(k) !== id)) }
        : e,
    )
  const addLinea = () => setLineas((ls) => [...ls, lineaVacia(Date.now())])
  /**
   * Línea desde el catálogo: trae nombre, unidad y si es bien o servicio. El
   * importe arranca con el costo de ficha como referencia; el que manda es el
   * de la factura del proveedor. Si la última línea sigue vacía se reutiliza,
   * para no dejar en blanco la fila con la que abre el formulario.
   */
  const addProducto = (p: Producto) => {
    const desde = (id: number): Linea => ({
      id,
      prodId: p.id,
      sku: p.sku,
      description: p.nombre,
      amount: p.costo,
      quantity: 1,
      itbis_amount: 0,
      unidad_medida: p.unidadMedida || 43,
      bien_servicio: p.tipo === 'Servicio' ? 2 : 1,
    })
    setLineas((ls) => {
      const ultima = ls[ls.length - 1]
      const ultimaVacia = ultima && ultima.prodId === '' && ultima.description.trim() === ''
        && ultima.amount === 0 && ultima.itbis_amount === 0
      return ultimaVacia
        ? [...ls.slice(0, -1), desde(ultima.id)]
        : [...ls, desde(Date.now())]
    })
    if (errors.form) setErrors((e) => ({ ...e, form: undefined }))
  }
  /** Suelta el producto: la línea sigue en la compra, pero ya no mueve inventario. */
  const desvincular = (id: number) =>
    setLineas((ls) => ls.map((l) => (l.id === id ? { ...l, prodId: '', sku: '' } : l)))
  const delLinea = (id: number) => {
    setLineas((ls) => (ls.length > 1 ? ls.filter((l) => l.id !== id) : ls))
    clearLineaErr(id)
  }
  const updLinea = (id: number, key: keyof Linea, val: string | number) => {
    setLineas((ls) => ls.map((l) => (l.id === id ? { ...l, [key]: val } : l)))
    clearLineaErr(id)
  }

  /**
   * Decimales de la cantidad: 2 si el comprobante lo emite la empresa (E41/E43/
   * E47), el tope de CantidadItem en el XML de la DGII; 3 si es recibido (solo
   * se registra). Cantidad y precio se redondean como los guarda la base, y el
   * subtotal de cada línea igual que gastoModel (round(cantidad × precio, 2)):
   * sumando sin redondear, el total de pantalla podía diferir un centavo.
   */
  const maxDecimales: 2 | 3 = recibido ? 3 : 2
  const { subtotal, itbis, total } = useMemo(() => {
    if (soloElTotal) {
      // Lo que el API recalcula de la única línea: la base es el total menos el ITBIS. Mientras se teclea y no cuadra
      // (ITBIS mayor que el total) se muestra 0 en vez de una base negativa.
      return {
        subtotal: Math.max(0, baseSoloTotal(soloTotal)),
        itbis: Math.max(0, soloTotal.itbis),
        total: Math.max(0, r2(soloTotal.total)),
      }
    }
    const sub = r2(lineas.reduce((a, l) => a + r2(redondear(l.quantity, maxDecimales) * redondear(l.amount, 4)), 0))
    const itb = r2(lineas.reduce((a, l) => a + l.itbis_amount, 0))
    return { subtotal: sub, itbis: itb, total: r2(sub + itb) }
  }, [soloElTotal, soloTotal, lineas, maxDecimales])

  // Líneas con algún contenido (las completamente vacías se ignoran). Gastos
  // menores (E43): proveedor opcional; el backend pone fecha/etiqueta por defecto.
  const lineasConContenido = () =>
    lineas.filter((l) => l.prodId !== '' || l.description.trim() !== '' || l.amount > 0 || l.itbis_amount > 0)

  /**
   * Valida el formulario con Zod (gastoFormSchema). Pinta errores en línea por
   * campo/línea y muestra un toast resumen. Devuelve true si el form es válido.
   */
  function validateForm(): boolean {
    const validables = lineasConContenido()
    const res = gastoFormSchema.safeParse({ esCompra, recibido, tipo, tipoBienes, proveedor, ncf, fecha, condicion: conCondicion ? condicion : 1, vence, lineas: validables })
    const errs = res.success ? emptyGastoErrors() : mapGastoIssues(res.error, validables)
    let n = res.success ? 0 : res.error.issues.length
    for (const l of validables) {
      // Unidad que no está en el catálogo DGII (producto migrado): el e-CF fallaba al emitir.
      if (!unidadValida(l.unidad_medida, unidades)) {
        const bucket = (errs.lineas[l.id] ??= {})
        if (!bucket.unidad_medida) { bucket.unidad_medida = MSG_UNIDAD; n += 1 }
      }
      // Cantidad según la unidad de la línea (sin fracciones en unidad o caja)
      // y el tope de decimales del comprobante. Mismo texto que el backend.
      const mal = problemaCantidad(l.quantity, { unidadId: l.unidad_medida, catalogo: unidades, maxDecimales })
      if (mal) {
        const bucket = (errs.lineas[l.id] ??= {})
        if (!bucket.quantity) { bucket.quantity = mal; n += 1 }
      }
    }
    if (n > 0) {
      setErrors(errs)
      toast.error(n === 1 ? 'Revisa 1 campo del formulario.' : `Revisa ${n} campos del formulario.`)
      return false
    }
    setErrors(emptyGastoErrors())
    return true
  }

  /**
   * «Solo el total»: proveedor, NCF, fecha y tipo de costo se validan igual que con líneas, con UNA línea sintética
   * hecha de lo escrito; sus propios errores (el importe en 0 cuando falta el total, por ejemplo) no existen para la
   * persona y se descartan: el monto lo dice validarSoloTotal. No hay unidades ni cantidades que revisar.
   */
  function validarSoloElTotal(): boolean {
    const sintetica = {
      id: 0, description: `Factura ${ncf}`, quantity: 1, amount: baseSoloTotal(soloTotal),
      itbis_amount: soloTotal.itbis, unidad_medida: 43,
    }
    const res = gastoFormSchema.safeParse({ esCompra, recibido, tipo, tipoBienes, proveedor, ncf, fecha, condicion: conCondicion ? condicion : 1, vence, lineas: [sintetica] })
    const errs = res.success ? emptyGastoErrors() : mapGastoIssues(res.error, [sintetica])
    const delFormulario = res.success ? 0 : res.error.issues.filter((i) => i.path[0] !== 'lineas').length
    errs.lineas = {}
    errs.form = undefined
    const delMonto = validarSoloTotal(soloTotal)
    setErroresMonto(delMonto)
    const n = delFormulario + Object.keys(delMonto).length
    if (n > 0) {
      setErrors(errs)
      toast.error(n === 1 ? 'Revisa 1 campo del formulario.' : `Revisa ${n} campos del formulario.`)
      return false
    }
    setErrors(emptyGastoErrors())
    return true
  }

  // Algo escrito que se perdería al salir: el aviso de «sin guardar» solo salta con esto. Un formulario recién abierto no
  // cuenta; tampoco el modo que no está a la vista si nunca se tocó.
  const hayAlgoEscrito = ncf.trim() !== '' || proveedor != null || tipoBienes !== '' || condicion === 2
    || lineasConContenido().length > 0 || soloTotal.total > 0 || soloTotal.itbis > 0
  // Sin «dejar como borrador»: este formulario no lo ofrece (el diálogo muestra solo salir o seguir).
  const salida = useAvisoSalida(
    hayAlgoEscrito,
    esCompra
      ? 'Tienes una compra sin registrar. Si sales, se pierde lo escrito.'
      : 'Tienes un gasto sin registrar. Si sales, se pierde lo escrito.',
    saving,
  )

  // Acción única: un doble clic en «Registrar» emitiría dos e-CF (un número de e-NCF quemado en la DGII) o registraría dos
  // compras. El `disabled` del botón llega tarde, tras el siguiente render; la ref de useAccionUnica cierra en el acto.
  const registrar = useAccionUnica(async () => {
    setError(null)
    if (sinNumeros) return
    if (!(soloElTotal ? validarSoloElTotal() : validateForm())) return
    const conContenido = soloElTotal ? [] : lineasConContenido()
    const items: GastoItemInput[] = soloElTotal
      ? [lineaDeSoloTotal(ncf.trim().toUpperCase(), soloTotal)]
      : conContenido.map<GastoItemInput>((l) => ({
          // Vínculo con el catálogo: sin esto la compra no mueve inventario.
          ...(l.prodId ? { product_id: Number(l.prodId) } : {}),
          description: l.description.trim(),
          // Los mismos valores con los que se calculó el subtotal en pantalla; en
          // una auto-emisión, lo que imprime el XML (precio a 4 decimales).
          amount: redondear(l.amount, 4),
          quantity: redondear(l.quantity, maxDecimales),
          itbis_amount: l.itbis_amount,
          unidad_medida: String(l.unidad_medida),
          indicador_bien_servicio: l.bien_servicio,
        }))

    // En gastos menores el proveedor solo viaja si el usuario activó la sección.
    const incluirProveedor = (esCompra || conProveedor) && proveedor != null
    const payload: CreateGastoInput = {
      categoria,
      tipo_gasto: tipo,
      tipo_bienes_servicios: tipoBienes,
      rnc_proveedor: incluirProveedor && proveedor ? proveedor.rnc : '',
      nombre_proveedor: incluirProveedor && proveedor ? proveedor.nombre : '',
      items,
      // `emitir: false` solo si se apagó el interruptor; en cualquier otro caso el cuerpo queda como siempre.
      ...cuerpoEmitir({ admite, emitirADgii }),
    }
    if (esCompra) payload.fecha = fecha
    if (recibido) payload.ncf = ncf.trim().toUpperCase()
    // La condición y el vencimiento viajan solo a crédito; a contado y en un gasto menor, cómo se pagó.
    if (conCondicion && condicion === 2) Object.assign(payload, cuerpoCondicion(condicion, vence))
    else if (conMetodo) payload.metodo_pago = metodo

    setSaving(true)
    try {
      const g = await createGasto(payload)
      if (sinEnviar) {
        // Guardado a propósito «Por emitir»: es un éxito, no un fallo. El aviso de «no se envió» diría lo mismo. Salvo que el
        // API no lo respetara (uno anterior ignora `emitir: false` y envía): entonces se dice tal cual, y se vuelve a leer la
        // bandera para que esta pantalla deje de ofrecer el interruptor.
        const alerta = avisoSiNoQuedoSinEnviar(g)
        if (alerta) {
          toast.error(alerta, { duration: AVISO_LARGO_MS })
          void queryClient.invalidateQueries({ queryKey: ['branding'] })
        } else {
          toast.success(avisoGuardadoSinEnviar(esCompra))
        }
      } else {
        toast.success(`${esCompra ? 'Compra registrada' : 'Gasto registrado'}${g.ncf ? ` · ${g.ncf}` : ''}.`)
        // Auto-emisión que no llegó a la DGII: qué pasó y qué hacer (ver avisoNoEnviado).
        const noEnviado = !recibido ? avisoNoEnviado(g, 'guardado') : null
        if (noEnviado) toast.warning(noEnviado)
      }
      void queryClient.invalidateQueries({ queryKey: ['gastos'] })
      // También los gastos menores: salen como pagados en Pagos.
      void queryClient.invalidateQueries({ queryKey: ['cuentas-pagar'] })
      // Las líneas con producto movieron existencias: los listados de productos
      // y el inventario quedaron viejos.
      if (efecto && conContenido.some((l) => l.prodId !== '')) {
        void queryClient.invalidateQueries({ queryKey: ['products'] })
        void queryClient.invalidateQueries({ queryKey: ['inventario'] })
      }
      // Ya existe: no queda nada escrito que perder. Va antes del nav, que corre sin esperar el siguiente render. El
      // reemplazo (no apilar) hace que «atrás» no vuelva a este formulario ya enviado.
      salida.liberar()
      nav(listado, { kind: 'gasto-creado', gasto: g }, { replace: true })
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo registrar el gasto.')
    } finally {
      setSaving(false)
    }
  })

  const cancelar = () => nav(listado)

  return (
    <div className="page page-wide">
      <PageHead
        title={esCompra ? 'Registrar compra' : 'Registrar gasto'}
        sub={esCompra
          ? 'Factura de proveedor: auto-emisión (E41/E47) o recibida (E31/E33/E34)'
          : 'Gasto menor (E43, auto-emisión a DGII)'}
        actions={
          <>
            <Btn variant="ghost" onClick={cancelar}>Cancelar</Btn>
            <Btn variant="primary" icon="check" onClick={() => void registrar()} disabled={saving || sinNumeros != null} title={sinNumeros ?? undefined}>
              {saving ? 'Guardando…' : etiquetaRegistrar({ admite, emitirADgii })}
            </Btn>
          </>
        }
      />

      {error && (
        <div className="card card-pad row gap-sm mb-md" role="alert" style={{ background: 'var(--danger-soft)', borderColor: 'transparent', color: 'var(--danger)' }}>
          <Icon name="alert-circle" size={16} /><span className="fw6 text-sm">{error}</span>
        </div>
      )}
      {(sinNumeros ?? numerosAlEnviar) && (
        <div className="card card-pad row gap-sm mb-md" style={{ background: 'var(--warning-soft)', borderColor: 'transparent', color: 'var(--warning)' }}>
          <Icon name="alert-triangle" size={16} /><span className="text-sm">{sinNumeros ?? numerosAlEnviar}</span>
        </div>
      )}

      {lecturaDisponible && (
        <div className="mb-md">
          <LecturaFacturaPanel onLeida={lectura.aplicar} />
          <LecturaFacturaAviso
            leida={lectura.leida}
            proveedorActual={proveedor}
            onDeshacer={lectura.deshacer}
            onAgregar={() => void lectura.agregarProveedor()}
            onCerrar={lectura.descartar}
          />
        </div>
      )}

      {lecturaGastoDisponible && (
        <div className="mb-md">
          <LecturaGastoPanel onLeida={lecturaGasto.aplicar} />
          <LecturaGastoAviso
            leida={lecturaGasto.leida}
            proveedorActual={proveedor}
            onDeshacer={lecturaGasto.deshacer}
            onAgregar={() => void lecturaGasto.agregarProveedor()}
            onCerrar={lecturaGasto.descartar}
          />
        </div>
      )}

      <Card title="Comprobante">
        <div className="form-grid">
          <div className="field">
            <label>Tipo de comprobante</label>
            {tiposPermitidos.length === 1 ? (
              <div className="input row gap-sm" style={{ color: 'var(--text-2)', alignItems: 'center', background: 'var(--surface-2)', cursor: 'default' }}>
                <span className="ecf-tag">{tipo}</span>
                <span className="text-sm">{GASTO_TIPOS[tipo].label} · NCF {GASTO_TIPOS[tipo].ncf}</span>
              </div>
            ) : (
              <select className="select" value={tipo} onChange={(e) => setTipo(e.target.value as GastoTipo)}>
                {tiposPermitidos.map((t) => <option key={t} value={t}>{t} · {GASTO_TIPOS[t].label}</option>)}
              </select>
            )}
          </div>

          {admite && (
            <div className="field">
              <label>Emitir a la DGII</label>
              <div className="row gap-sm" style={{ alignItems: 'center', minHeight: 38 }}>
                <Switch on={emitirADgii} onChange={setEmitirADgii} label="Emitir a la DGII" />
                <span className="text-sm">{emitirADgii ? 'Se envía al registrar' : 'Queda «Por emitir», sin enviar'}</span>
              </div>
              <div className="text-xs muted-3" style={{ marginTop: 5 }}>
                {emitirADgii
                  ? 'Se le asigna su número y la DGII lo recibe al registrar.'
                  : 'Todavía sin número: lo envías después desde la lista.'}
              </div>
            </div>
          )}

          {/* Tipo de Costos y Gastos: va al campo 3 del 606. Ocupa la fila
              completa porque las descripciones DGII son largas y cortadas no se
              distinguen ("Gastos de activos fijos" vs "Adquisiciones de activos"). */}
          <div className={'field full' + (errors.tipoBienes ? ' field-error' : '')}>
            <label htmlFor="gasto-tipo-bienes">
              Tipo de Costos y Gastos <span className="req">*</span>
            </label>
            <TipoBienesServiciosSelect
              id="gasto-tipo-bienes"
              value={tipoBienes}
              onChange={(codigo) => {
                setTipoBienes(codigo)
                if (errors.tipoBienes) setErrors((e) => ({ ...e, tipoBienes: undefined }))
              }}
              invalid={Boolean(errors.tipoBienes)}
            />
            {errors.tipoBienes
              ? <div className="err-msg"><Icon name="alert-circle" size={13} />{errors.tipoBienes}</div>
              : <div className="text-xs muted-3" style={{ marginTop: 5 }}>Se declara en el Reporte 606 (campo 3).</div>}
          </div>

          {esGastoMenor ? (
            <div className="field">
              <label>NCF a asignar</label>
              <div className="input row gap-sm" style={{ alignItems: 'center', background: 'var(--surface-2)', cursor: 'default' }}>
                <Icon name="hash" size={14} style={{ color: 'var(--text-3)' }} />
                {sinEnviar ? (
                  <span className="text-sm muted-3">Se asigna al enviarlo</span>
                ) : stats.loading ? (
                  <span className="text-sm muted">Cargando…</span>
                ) : proximoNcf ? (
                  <span className="mono fw6">{proximoNcf}</span>
                ) : (
                  <span className="text-sm muted-3">Sin secuencia E43</span>
                )}
              </div>
            </div>
          ) : recibido ? (
            <div className={'field' + (errors.ncf ? ' field-error' : '')}>
              <label>NCF del proveedor <span className="req">*</span><MarcaLectura leida={lectura.leida} campo="e-NCF" actual={ncf} /></label>
              <input
                className="input mono"
                value={ncf}
                onChange={(e) => { setNcf(e.target.value.toUpperCase()); if (errors.ncf) setErrors((er) => ({ ...er, ncf: undefined })) }}
                placeholder={`${tipo}0000000123`}
              />
              {errors.ncf && <div className="err-msg"><Icon name="alert-circle" size={13} />{errors.ncf}</div>}
            </div>
          ) : (
            <div className="field">
              <label>NCF a asignar</label>
              <div className="input row gap-sm" style={{ alignItems: 'center', background: 'var(--surface-2)', cursor: 'default' }}>
                <Icon name="hash" size={14} style={{ color: 'var(--text-3)' }} />
                {sinEnviar ? (
                  <span className="text-sm muted-3">Se asigna al enviarlo</span>
                ) : stats.loading ? (
                  <span className="text-sm muted">Cargando…</span>
                ) : proximoNcfCompra ? (
                  <span className="mono fw6">{proximoNcfCompra}</span>
                ) : (
                  <span className="text-sm muted-3">Sin secuencia {tipo}</span>
                )}
              </div>
            </div>
          )}

          {esGastoMenor ? (
            <>
              <div className="field">
                <label>Proveedor</label>
                <div
                  className="input row gap-sm"
                  style={{ alignItems: 'center', cursor: 'pointer' }}
                  onClick={() => setConProveedor(!conProveedor)}
                >
                  <Checkbox on={conProveedor} onChange={setConProveedor} />
                  <span className="text-sm">Información del proveedor (opcional)</span>
                </div>
              </div>
              {conMetodo && <CampoMetodoPago id="gasto-metodo" value={metodo} onChange={setMetodo} />}
              {conProveedor && (
                <div className="field full">
                  <label>Proveedor <span className="opt">(busca o crea uno)</span><MarcaLecturaGasto leida={lecturaGasto.leida} campo="proveedor" actual={proveedor?.id ?? null} /></label>
                  <ProveedorCombobox value={proveedor} onChange={setProveedor} />
                </div>
              )}
            </>
          ) : (
            <>
              <div className={'field full' + (errors.proveedor ? ' field-error' : '')}>
                <label>Proveedor <span className="req">*</span><MarcaLectura leida={lectura.leida} campo="proveedor" actual={proveedor?.id ?? null} /></label>
                <ProveedorCombobox value={proveedor} onChange={(p) => { setProveedor(p); if (errors.proveedor) setErrors((er) => ({ ...er, proveedor: undefined })) }} />
                {errors.proveedor && <div className="err-msg"><Icon name="alert-circle" size={13} />{errors.proveedor}</div>}
              </div>
              {recibido && (
                <div className={'field' + (errors.fecha ? ' field-error' : '')}>
                  <label>Fecha <span className="req">*</span><MarcaLectura leida={lectura.leida} campo="fecha" actual={fecha} /></label>
                  <input
                    className="input" type="date" value={fecha}
                    onChange={(e) => { setFecha(e.target.value); if (errors.fecha) setErrors((er) => ({ ...er, fecha: undefined })) }}
                  />
                  {errors.fecha && <div className="err-msg"><Icon name="alert-circle" size={13} />{errors.fecha}</div>}
                </div>
              )}
              {conCondicion && (
                <>
                  <div className="field">
                    <label>Condición</label>
                    <div className="row gap-md" role="radiogroup" aria-label="Condición de pago">
                      {([1, 2] as const).map((v) => (
                        <label key={v} className="row gap-sm" style={{ cursor: 'pointer' }}>
                          <input
                            type="radio" name="gasto-condicion" checked={condicion === v}
                            onChange={() => setCondicion(v)}
                            style={{ margin: 0, accentColor: 'var(--accent)' }}
                          />
                          <span className="text-sm">{v === 1 ? 'Contado' : 'Crédito'}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  {condicion === 2 && (
                    <div className={'field' + (errors.vence ? ' field-error' : '')}>
                      <label htmlFor="gasto-vence">Vence <span className="req">*</span></label>
                      <input
                        id="gasto-vence" className="input" type="date" value={vence} min={fecha}
                        onChange={(e) => { setVenceTxt(e.target.value); if (errors.vence) setErrors((er) => ({ ...er, vence: undefined })) }}
                      />
                      {errors.vence && <div className="err-msg"><Icon name="alert-circle" size={13} />{errors.vence}</div>}
                    </div>
                  )}
                  {conMetodo && <CampoMetodoPago id="gasto-metodo" value={metodo} onChange={setMetodo} />}
                </>
              )}
            </>
          )}
        </div>
      </Card>

      <div className="mt-md">
        <Card
          title="Monto"
          actions={tipo === 'E31'
            ? (soloElTotal
              ? <Btn variant="ghost" size="sm" onClick={() => setDetallar(true)}>Detallar líneas</Btn>
              : <Btn variant="ghost" size="sm" onClick={() => setDetallar(false)}>Solo el total</Btn>)
            : undefined}
        >
          {soloElTotal ? (
            <>
              <div className="form-grid">
                <div className={'field' + (erroresMonto.total ? ' field-error' : '')}>
                  <label htmlFor="gasto-total">Total de la factura <span className="req">*</span><MarcaLectura leida={lectura.leida} campo="total" actual={totalTxt} /></label>
                  <input
                    id="gasto-total" className="input num" style={{ textAlign: 'right' }}
                    type="number" min={0} step="any" inputMode="decimal" placeholder="0.00"
                    value={totalTxt}
                    onChange={(e) => { setTotalTxt(e.target.value); if (erroresMonto.total) setErroresMonto((m) => ({ ...m, total: undefined })) }}
                  />
                  {erroresMonto.total && <div className="err-msg"><Icon name="alert-circle" size={13} />{erroresMonto.total}</div>}
                </div>
                <div className={'field' + (erroresMonto.itbis ? ' field-error' : '')}>
                  <label htmlFor="gasto-itbis">ITBIS <span className="opt">(opcional)</span><MarcaLectura leida={lectura.leida} campo="ITBIS" actual={itbisTxt} /></label>
                  <input
                    id="gasto-itbis" className="input num" style={{ textAlign: 'right' }}
                    type="number" min={0} step="any" inputMode="decimal" placeholder="0.00"
                    value={itbisTxt}
                    onChange={(e) => { setItbisTxt(e.target.value); if (erroresMonto.itbis) setErroresMonto((m) => ({ ...m, itbis: undefined })) }}
                  />
                  {erroresMonto.itbis
                    ? <div className="err-msg"><Icon name="alert-circle" size={13} />{erroresMonto.itbis}</div>
                    : <div className="text-xs muted-3" style={{ marginTop: 5 }}>Lo que dice la factura, ya incluido en el total. Sin ITBIS, déjalo vacío.</div>}
                </div>
                <div className="field full">
                  <label>Servicio o bien<MarcaLectura leida={lectura.leida} campo="servicio o bien" actual={bienServicio} /></label>
                  <div className="row gap-md" role="radiogroup" aria-label="Servicio o bien (Reporte 606)">
                    {([2, 1] as const).map((v) => (
                      <label key={v} className="row gap-sm" style={{ cursor: 'pointer' }}>
                        <input
                          type="radio" name="gasto-bien-servicio" checked={bienServicio === v}
                          onChange={() => setBienServicio(v)}
                          style={{ margin: 0, accentColor: 'var(--accent)' }}
                        />
                        <span className="text-sm">{v === 2 ? 'Servicio' : 'Bien'}</span>
                      </label>
                    ))}
                  </div>
                  <div className="text-xs muted-3" style={{ marginTop: 5 }}>En el Reporte 606 los servicios y los bienes van a campos distintos.</div>
                </div>
              </div>
              <div className="text-xs muted-3">Sin detalle no se suma inventario. Si la factura trae productos que deban entrar al inventario, usa «Detallar líneas».</div>
            </>
          ) : (
            <>
              <div className="row between mb-sm" style={{ alignItems: 'center' }}>
                <span className="fw6 text-sm">{esCompra ? 'Líneas de la compra' : 'Líneas del gasto'}</span>
                <Btn variant="secondary" size="sm" icon="plus" onClick={addLinea}>Agregar línea</Btn>
              </div>

              {esCompra && (
                <div className="mb-sm">
                  <ProductoCombobox onSelect={addProducto} placeholder="Agregar producto del catálogo: nombre, SKU o categoría…" />
                  <div className="text-xs muted-3" style={{ marginTop: 5 }}>
                    {efecto === 'entrada'
                      ? 'Las líneas con producto suman al inventario al registrar, valorizadas al importe de la línea.'
                      : efecto === 'salida'
                        ? 'Las líneas con producto salen del inventario (devolución al proveedor). Si la nota es solo un descuento, usa líneas sin producto.'
                        : 'Este comprobante no mueve inventario: el producto queda solo como referencia.'}
                  </div>
                </div>
              )}

              <div className="tbl-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th style={{ minWidth: 170 }}>Descripción</th>
                      <th className="num" style={{ width: 84 }}>Cant.</th>
                      <th style={{ width: 120 }}>Unidad</th>
                      <th style={{ width: 104 }} title="Bien o servicio: en el 606 van a campos distintos">Tipo</th>
                      <th className="num" style={{ width: 104 }}>Importe</th>
                      <th className="num" style={{ width: 96 }}>ITBIS</th>
                      <th style={{ width: 36 }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {lineas.map((l) => {
                      const le = errors.lineas[l.id]
                      return (
                      <tr key={l.id} style={{ cursor: 'default' }}>
                        <td className={le?.description ? 'field-error' : undefined}>
                          <input className="input" style={{ padding: '5px 8px' }} value={l.description} onChange={(e) => updLinea(l.id, 'description', e.target.value)} placeholder="Concepto…" />
                          {l.id === lineas[0]?.id && <MarcaLecturaGasto leida={lecturaGasto.leida} campo="concepto" actual={l.description} enCelda />}
                          {l.prodId && (
                            <div className="cell-sub row gap-sm" style={{ alignItems: 'center', marginTop: 3 }}>
                              <Icon name="package" size={12} />
                              <span className="mono">{l.sku || 'Producto del catálogo'}</span>
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ padding: 2 }}
                                onClick={() => desvincular(l.id)}
                                title="Quitar el producto: la línea queda libre y no mueve inventario"
                                aria-label="Quitar el vínculo con el producto"
                              >
                                <Icon name="x" size={12} />
                              </button>
                            </div>
                          )}
                          {le?.description && <div className="err-msg">{le.description}</div>}
                        </td>
                        <td className={le?.quantity ? 'field-error' : undefined}>
                          {/* Paso y teclado según la unidad: metros o kilos admiten
                              fracciones; unidades o cajas se cuentan enteras. Más ancho
                              para que quepa "12.375". */}
                          <input
                            className="input" style={{ padding: '5px 8px', textAlign: 'right', width: 76 }}
                            type="number" min={0}
                            step={admiteDecimales(l.unidad_medida, unidades) ? 'any' : 1}
                            inputMode={admiteDecimales(l.unidad_medida, unidades) ? 'decimal' : 'numeric'}
                            value={l.quantity}
                            onChange={(e) => updLinea(l.id, 'quantity', +e.target.value || 0)}
                            aria-label="Cantidad"
                          />
                          {le?.quantity && <div className="err-msg">{le.quantity}</div>}
                        </td>
                        <td className={le?.unidad_medida ? 'field-error' : undefined}>
                          <UnidadMedidaSelect style={{ padding: '5px 8px' }} value={l.unidad_medida} onChange={(v) => updLinea(l.id, 'unidad_medida', v)} />
                          {le?.unidad_medida && <div className="err-msg">{le.unidad_medida}</div>}
                        </td>
                        <td>
                          <select
                            className="select"
                            style={{ padding: '5px 8px' }}
                            value={l.bien_servicio}
                            onChange={(e) => updLinea(l.id, 'bien_servicio', Number(e.target.value))}
                            aria-label="Bien o servicio (Reporte 606)"
                          >
                            <option value={1}>Bien</option>
                            <option value={2}>Servicio</option>
                          </select>
                          {l.id === lineas[0]?.id && <MarcaLecturaGasto leida={lecturaGasto.leida} campo="servicio o bien" actual={l.bien_servicio} enCelda />}
                        </td>
                        <td className={le?.amount ? 'field-error' : undefined}>
                          <input className="input num" style={{ padding: '5px 8px', textAlign: 'right' }} type="number" min={0} step="any" inputMode="decimal" value={l.amount} onChange={(e) => updLinea(l.id, 'amount', +e.target.value || 0)} />
                          {l.id === lineas[0]?.id && <MarcaLecturaGasto leida={lecturaGasto.leida} campo="importe" actual={l.amount} enCelda />}
                          {le?.amount && <div className="err-msg">{le.amount}</div>}
                        </td>
                        <td className={le?.itbis_amount ? 'field-error' : undefined}>
                          <input className="input num" style={{ padding: '5px 8px', textAlign: 'right' }} type="number" min={0} step="any" inputMode="decimal" value={l.itbis_amount} onChange={(e) => updLinea(l.id, 'itbis_amount', +e.target.value || 0)} />
                          {le?.itbis_amount && <div className="err-msg">{le.itbis_amount}</div>}
                        </td>
                        <td><Btn variant="ghost" size="sm" icon="trash-2" onClick={() => delLinea(l.id)} /></td>
                      </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {errors.form && (
                <div className="row gap-sm text-sm mt-sm" style={{ color: 'var(--danger)', alignItems: 'center' }}>
                  <Icon name="alert-circle" size={13} />{errors.form}
                </div>
              )}
            </>
          )}

          {/* wrap: en un teléfono el aviso y los totales no caben en una línea; los totales bajan, pegados a la derecha. */}
          <div className="row between wrap mt-md" style={{ alignItems: 'center', rowGap: 8 }}>
            <Badge tone={recibido ? 'neutral' : 'accent'}>
              {recibido
                ? 'Recibido · registro interno, no se envía a la DGII'
                : sinEnviar
                  ? 'Auto-emisión · se guarda sin enviar a la DGII'
                  : 'Auto-emisión · se emite a DGII'}
            </Badge>
            <div className="col" style={{ alignItems: 'flex-end', gap: 2, marginLeft: 'auto' }}>
              <span className="text-xs muted">Subtotal <Money value={subtotal} cur={false} /> · ITBIS <Money value={itbis} cur={false} /></span>
              <span className="fw6" style={{ fontSize: 17 }}>Total <Money value={total} /></span>
            </div>
          </div>
          <div className="text-xs muted-3 mt-sm">
            {sinEnviar
              ? 'El backend recalcula los totales al guardar; el número NCF se asigna al enviarlo.'
              : 'El backend recalcula los totales y la secuencia NCF al guardar.'}
          </div>
        </Card>
      </div>

      <div className="row mt-md" style={{ justifyContent: 'flex-end' }}>
        <Btn variant="secondary" onClick={cancelar}>Cancelar</Btn>
        <Btn variant="primary" icon="check" onClick={() => void registrar()} disabled={saving || sinNumeros != null} title={sinNumeros ?? undefined}>
          {saving ? 'Guardando…' : etiquetaRegistrar({ admite, emitirADgii })}
        </Btn>
      </div>
    </div>
  )
}
