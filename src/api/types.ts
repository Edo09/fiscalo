// Tipos de petición/respuesta de la API e-CF.
// Derivados de ecf-api-payloads.md y del esquema gratexdb.
import type { GastoCategoria } from './schemas/gasto'

/** Envoltorio estándar de respuesta de la API. */
export type ApiEnvelope<T> =
  | { status: true; data: T }
  | { status: false; error: string }

// Tipos del payload e-CF inferidos desde los esquemas Zod (fuente única de verdad).
export type {
  TipoEcf,
  IndicadorFacturacion,
  IndicadorBienServicio,
  FacturaItemInput,
  CompradorInput,
  TotalesInput,
  CodigoModificacion,
  InformacionReferencia,
  CreateFacturaInput,
} from './schemas/factura'

/** Estados posibles devueltos por DGII. */
export type EstadoDgii =
  | 'ENVIADO'
  | 'ACEPTADO'
  | 'ACEPTADO_CONDICIONAL'
  | 'EN_PROCESO'
  | 'RECHAZADO'
  | 'RECHAZADO_ARCHIVADO'
  | 'NO_ENCONTRADO'
  | 'RFCE_ACEPTADO'
  | 'RFCE_RECHAZADO'
  | 'RFCE_NO_ENCONTRADO'
  // En vuelo: guardada antes de enviar a la DGII, sin respuesta todavía.
  | 'PENDIENTE_ENVIO'
  | 'ENVIO_INCIERTO'
  // Estados del POS de main que la API ya no produce (los reemplaza ENVIO_INCIERTO);
  // siguen en el tipo mientras algún componente de main los compare.
  | 'RFCE_PENDIENTE'
  | 'ENVIO_PENDIENTE'

// ---------------------------------------------------------------------------
// Crear factura — POST /api/facturas
// El payload (FacturaItemInput, CompradorInput, TotalesInput,
// InformacionReferencia, CreateFacturaInput) se infiere de los esquemas Zod en
// ./schemas/factura y se re-exporta arriba.
// ---------------------------------------------------------------------------

/** Respuesta de POST /api/facturas. */
export interface CreateFacturaResponse {
  factura_id: number
  e_ncf: string
  track_id: string | null
  estado_dgii: EstadoDgii
  codigo_seguridad: string
  total: number
  tipo_ecf: string
  ambiente: string
  fecha_emision_dgii: string
  rfce_track_id?: string | null
  dgii_response?: unknown
}

// ---------------------------------------------------------------------------
// Filas de factura (listado / detalle) — esquema gratexdb.facturas
// ---------------------------------------------------------------------------

export interface FacturaRow {
  id: number
  no_factura?: string | null
  date?: string | null
  client_id?: number | null
  client_name?: string | null
  user_id?: number | null
  total?: number | string | null
  NCF?: string | null
  tipo_ecf?: string | null
  e_ncf?: string | null
  track_id?: string | null
  estado_dgii?: string | null
  codigo_seguridad?: string | null
  fecha_emision_dgii?: string | null
  secuencia_utilizada?: boolean | null
  /** 1=Contado 2=Crédito 3=Gratuito (TipoPago DGII). El plazo del e-CF va en su XML (FechaLimitePago). */
  tipo_pago?: number | string | null
  // Presentes en el listado (GET /api/facturas): resumen plano de la factura.
  company_name?: string | null
  description?: string | null
  monto_gravado?: number | string | null
  monto_exento?: number | string | null
  total_itbis?: number | string | null
  items?: FacturaItemRow[]
  /** Solo en GET /api/facturas?id=: registro completo del cliente. */
  cliente?: ClientRow | null
  /** Solo en GET /api/facturas?id=: configuración del emisor (emisor_config). */
  emisor?: EmisorRow | null
  /**
   * Solo en GET /api/facturas?id= (f.*): el e-CF tal como se firmó. Sus Item
   * van en el orden de `items` y traen la cantidad y el precio exactos que las
   * filas viejas ya no guardan (ver InvoiceDetailView).
   */
  xml_firmado?: string | null
  /** Notas E33/E34: e-NCF del comprobante que modifican (InformacionReferencia). */
  ncf_modificado?: string | null
  /** Notas E33/E34: 1=Anula, 2=Corrige texto, 3=Corrige montos, 4=Reemplazo de contingencia, 5=Ref. factura de consumo. */
  codigo_modificacion?: string | null
  /**
   * Notas (E33/E34, no rechazadas, mismo ambiente) que modifican esta fila, por
   * id ascendente. En el listado y en el detalle; [] si no tiene. Opcional: un
   * backend anterior no lo trae. Leer con notasDeFila (features/invoices/notasVinculadas).
   */
  notas?: FacturaNotaRow[] | null
  /**
   * En una nota E33/E34: el comprobante que modifica. null en las demás filas.
   * Leer con modificaDeFila (features/invoices/notasVinculadas).
   */
  modifica?: FacturaModificaRow | null
}

/**
 * Nota que modifica una factura (campo `notas` de GET /api/facturas). PDO manda
 * el id y el total como texto ("82200.00"): convertir con Number().
 */
export interface FacturaNotaRow {
  id: number | string
  e_ncf: string
  tipo_ecf: string
  codigo_modificacion: string | null
  total: number | string
  estado_dgii: string
  date: string | null
}

/**
 * Comprobante que modifica una nota (campo `modifica`). id/tipo_ecf/total/date
 * son null cuando el e-NCF referido no está en facturas (un NCF de papel).
 */
export interface FacturaModificaRow {
  id: number | string | null
  e_ncf: string
  tipo_ecf: string | null
  total: number | string | null
  date: string | null
}

/** Configuración del emisor (emisor_config; también vía GET /api/emisor). */
export interface EmisorRow {
  id?: number
  rnc?: string | null
  razon_social?: string | null
  nombre_comercial?: string | null
  sucursal?: string | null
  direccion?: string | null
  municipio?: string | null
  provincia?: string | null
  telefono?: string | null
  correo?: string | null
  website?: string | null
  /** Solo en GET /api/emisor: ambiente del tenant (testecf | certecf | ecf). */
  ambiente?: string | null
  /** Solo en GET /api/emisor: 'emisor_config' o 'tenant' (integración). */
  fuente?: string
}

/**
 * esquema gratexdb.factura_items. Las columnas DECIMAL llegan como texto
 * ("3.000", "84.7500"): leerlas con aNumero y mostrarlas con fmtCantidad/fmtPrecio.
 */
export interface FacturaItemRow {
  id?: number
  factura_id?: number
  product_id?: number | null
  description?: string | null
  /** Precio unitario sin ITBIS (DECIMAL(18,4) desde la migración 025). */
  amount?: number | string | null
  /** DECIMAL(12,3) desde la migración 025 (antes INT). */
  quantity?: number | string | null
  /** MontoItem: cantidad × precio − descuento, sin ITBIS. */
  subtotal?: number | string | null
  descuento_monto?: number | string | null
  itbis_amount?: number | string | null
  /** 1=ITBIS 18%, 2=16%, 3=tasa cero, 4=exento. */
  indicador_facturacion?: number | null
  indicador_bien_servicio?: number | null
  /** Código DGII de la unidad de medida (43 = Unidad). */
  unidad_medida?: string | null
}

/**
 * Factura que una nota (E33/E34) puede modificar: de venta y aceptada por la
 * DGII (GET /api/facturas/modificables?client_id=).
 */
export interface FacturaModificableRow {
  id: number
  client_id: number | null
  tipo_ecf: string
  e_ncf: string
  /** Fecha de emisión del e-CF (dd-mm-aaaa): la que va en FechaNCFModificado. */
  fecha_emision: string
  estado_dgii: string
  total: number
  /** Suma de las notas de crédito ya emitidas contra esta factura (sin rechazadas). */
  notas_credito: number
  notas_debito: number
  /** total + notas de débito − notas de crédito: el tope de una nota de crédito nueva. */
  saldo: number
}

export interface ListParams {
  page?: number
  pageSize?: number
  query?: string
}

export interface ListResult<T> {
  items: T[]
  total: number | null
  /** Página actual reportada por el backend (bloque `pagination`). */
  page?: number | null
  /** Tamaño de página reportado por el backend. */
  pageSize?: number | null
  /** Total de páginas reportado por el backend. */
  totalPages?: number | null
}

/**
 * Filtro de estado DGII (server-side, `?estado=`). Minúsculas.
 * `aprobado` = ACEPTADO/ACEPTADO_CONDICIONAL/RFCE_* aceptados; `rechazado`
 * incluye RFCE_RECHAZADO; `pendiente` = sin veredicto de la DGII:
 * PENDIENTE_ENVIO, ENVIO_INCIERTO, ENVIADO, EN_PROCESO, RFCE_ENVIADO,
 * RFCE_EN_PROCESO. (Ver ecf-api-payloads.md.)
 */
export type FacturaEstadoFiltro = 'aprobado' | 'rechazado' | 'pendiente'

export interface FacturaListParams extends ListParams {
  estado?: FacturaEstadoFiltro
  /** Tipo e-CF con prefijo, p.ej. `E31`, `E32` (`?tipo_ecf=`). */
  tipoEcf?: string
}

export interface ProductListParams extends ListParams {
  /**
   * Filtra el listado por la categoría del producto (`?category_id=`). Distinto
   * de `query`, que además matchea el nombre de la categoría (y traería los
   * productos que la mencionan en su propio nombre o descripción).
   */
  categoryId?: number
}

/**
 * Lo que entiende GET /api/products para la lista de Productos y servicios (listProductsCatalogo). Aparte de ProductListParams
 * a propósito: `listProducts` (la que usan los selectores y Express) no manda nada de esto, y así un parámetro nuevo no se pierde
 * en silencio por pasarlo a la función equivocada.
 */
export interface ProductCatalogoParams extends ProductListParams {
  /** `?activo=`: 1 = solo los activos, 0 = solo los inactivos; ausente = todos. */
  activo?: 0 | 1
  /** `?tipo=`: bienes y/o servicios (varios valores = cualquiera de ellos). */
  tipo?: ('bien' | 'servicio')[]
  /** `?existencia=`: el estado de la existencia, con la misma regla que los sellos de la pantalla (varios = cualquiera). */
  existencia?: ('agotado' | 'bajo' | 'disponible' | 'sin_control')[]
  /** `?falta=`: productos a los que les falta el dato (varios = cualquiera de ellos). */
  falta?: ('sku' | 'categoria' | 'costo')[]
  /** `?warehouse_id=`: el almacén del producto. */
  warehouseId?: number
  /** `?sort=` y `?dir=`: el orden; sin `sort`, el más reciente primero. */
  sort?: 'nombre' | 'costo' | 'precio' | 'existencia'
  dir?: 'asc' | 'desc'
  /** `?lista=`: con `sort=precio`, ordena por el precio de esa lista (1 a 4). */
  lista?: 1 | 2 | 3 | 4
}

// ---------------------------------------------------------------------------
// Estado DGII — GET /api/facturas/{id}/estado
// ---------------------------------------------------------------------------

export interface DgiiMensaje {
  valor: string
  codigo: number
}

export interface EstadoData {
  factura_id: number
  e_ncf: string
  track_id: string | null
  estado_dgii: EstadoDgii
  secuencia_utilizada: boolean | null
  tipo_ecf?: string
  /**
   * true: la factura está en vuelo (PENDIENTE_ENVIO / ENVIO_INCIERTO). La API
   * responde con lo guardado, sin consultar a la DGII.
   */
  en_vuelo?: boolean
  /**
   * Texto para el usuario: en vuelo, o ENVIADO sin número de seguimiento (lo
   * resuelve soporte), o la consulta RFCE que no se pudo hacer.
   */
  nota?: string
  consulta?: {
    trackId?: string
    codigo?: string
    estado?: string
    rnc?: string
    encf?: string
    secuenciaUtilizada?: boolean
    fechaRecepcion?: string
    mensajes?: DgiiMensaje[]
  }
}

// ---------------------------------------------------------------------------
// Documentos en base64 — ?format=base64
// ---------------------------------------------------------------------------

export interface DocBase64 {
  filename: string
  content: string
  mime_type: string
}

/**
 * Papel de la representación impresa. 'carta' es la hoja 8½×11 de siempre;
 * 'pos' es la tirilla de rollo, de alto variable, en el ancho configurado en
 * este equipo (ver AnchoTirilla). El contenido fiscal es idéntico en las dos —
 * la DGII exige los mismos datos — así que la elección es del usuario en el
 * momento de imprimir, no un ajuste de la cuenta.
 */
export type FormatoImpresion = 'carta' | 'pos'

/**
 * Ancho del rollo de la impresora de recibos, en mm. Es de cada equipo, no de
 * la empresa: ver src/stores/impresora.ts.
 */
export type AnchoTirilla = 72 | 76 | 80

/**
 * Cómo se manda la tirilla a la impresora. 'web': página HTML con el largo
 * exacto del recibo (@page). 'pdf': el PDF de siempre, cuyo largo de papel
 * decide el tamaño elegido en el driver.
 */
export type ModoImpresion = 'web' | 'pdf'

// ---------------------------------------------------------------------------
// Bitácora de auditoría (/api/audit-logs)
// ---------------------------------------------------------------------------

/** Una fila de audit_logs, tal como la devuelve el backend. */
export interface AuditLogRow {
  id: number
  tenant_id: number | null
  /** null en eventos sin usuario: e-CF recibido, login de un usuario inexistente… */
  user_id: number | null
  username: string | null
  email: string | null
  /** Módulo del evento: 'facturas', 'auth', 'dgii-auth'… (o el módulo al que se intentó entrar, en ACCESS_DENIED). */
  module: string
  entity_type: string | null
  /** id numérico o texto (e-NCF, track id), según la entidad. */
  entity_id: string | null
  /** CREATE, UPDATE, DELETE, EMIT, LOGIN_SUCCESS, ACCESS_DENIED… */
  action: string
  http_method: string | null
  endpoint: string | null
  ip_address: string | null
  user_agent: string | null
  browser: string | null
  os: string | null
  device_type: string | null
  /** Estado previo (UPDATE/DELETE), ya decodificado. Secretos como '***REDACTED***'. */
  old_values: unknown
  /** Estado nuevo (CREATE/UPDATE) o detalle del evento, ya decodificado. */
  new_values: unknown
  description: string | null
  success: boolean
  error_message: string | null
  /** 'YYYY-MM-DD HH:MM:SS' (hora del servidor). */
  created_at: string
}

/** Filtros de la bitácora; los ausentes no filtran. */
export interface AuditLogFiltros {
  /** 'YYYY-MM-DD' inclusive. */
  desde?: string
  /** 'YYYY-MM-DD' inclusive (el backend toma el día completo). */
  hasta?: string
  userId?: number
  modulo?: string
  accion?: string
  resultado?: 'exito' | 'fallo'
  /** Texto libre: usuario, email, entidad, descripción, endpoint o IP. */
  texto?: string
}

export interface AuditResumen {
  total: number
  fallidos: number
  accesos_denegados: number
  logins_fallidos: number
  usuarios: number
  top_usuarios: { user_id: number; username: string | null; email: string | null; total: number }[]
  por_modulo: { module: string; total: number }[]
}

export interface AuditFacetas {
  modulos: string[]
  acciones: string[]
  usuarios: { user_id: number; username: string | null; email: string | null }[]
}

/**
 * Recibo de tirilla como datos (`?format=datos` en los endpoints de PDF), para
 * imprimirlo como página web. Los textos llegan ya formateados por el backend
 * con los mismos helpers que el PDF (ReciboPos::datos): aquí solo se dibujan.
 */
export interface ReciboDatos {
  /** Nombre del documento sin extensión, p. ej. "Factura_E310000000011_POS80". */
  nombre: string
  /** Ancho de página y margen en mm: lo que imprime el driver, no lo que mide el rollo. */
  papel: { opcion: AnchoTirilla; ancho_mm: number; margen_mm: number }
  fuente: 'Arial' | 'Times' | 'Courier'
  /** data URI (PNG/JPG) o null. */
  logo: string | null
  emisor: { razon_social: string; rnc: string; direccion: string; contacto: string }
  titulo: string
  /** Pares [etiqueta, valor]: e-NCF y fechas, o número y NCF en las simples. */
  identificacion: [string, string][]
  /** null cuando el comprobante no lleva comprador (E43). */
  receptor: { pares: [string, string][]; contacto: string } | null
  lineas: { descripcion: string; cantidad_precio: string; itbis: string; valor: string }[]
  /** Motivo de nota E33/E34 que no cupo en una línea; '' si no aplica. */
  motivo: string
  totales: { etiqueta: string; valor: string; total: boolean }[]
  /**
   * Cómo se pagó (recibos del POS): [{ etiqueta: 'Efectivo', valor: '3,558.00' }, { etiqueta: 'Devuelta', valor: '914.80' }],
   * con el valor ya formateado como los renglones de `totales`. Se imprime tras los totales. Ausente, null o []
   * (recibos de la app): no se imprime nada.
   */
  pago?: { etiqueta: string; valor: string }[] | null
  /** null en facturas no electrónicas. */
  timbre: { qr: string | null; aviso_preview: string; codigo_seguridad: string; fecha_firma: string } | null
  leyenda_qr: string
  gracias: string
}

// ---------------------------------------------------------------------------
// Reporte de ventas (gestión) — GET /api/reportes/ventas
// ---------------------------------------------------------------------------

/** Agrupación del reporte. 'documento' = detalle sin agrupar. */
export type AgrupacionVentas =
  | 'documento' | 'cliente' | 'forma_pago' | 'usuario' | 'vendedor' | 'caja'
  | 'tipo' | 'dia' | 'mes' | 'hora' | 'producto' | 'categoria'

/** Los cinco filtros del reporte: cada uno es un parámetro de la consulta con ese mismo nombre. */
export type NombreFiltroVentas = 'cliente' | 'vendedor' | 'forma_pago' | 'tipo' | 'caja'

/** Un filtro puesto: `valor` es lo que viaja al API y `etiqueta` lo que se le muestra a la persona. */
export interface FiltroVentasValor { valor: string; etiqueta: string }

/** Solo los filtros activos (así los devuelve `data.filtros`: `{}` sin filtros). */
export type FiltrosVentas = Partial<Record<NombreFiltroVentas, FiltroVentasValor>>

/** Totales del rango y los filtros. Devoluciones ya van restadas del total; descuentos es informativo. */
export interface TotalesVentas {
  cantidad: number
  base: number
  itbis: number
  total: number
  devoluciones: number
  descuentos: number
}

/** Formato de descarga del reporte: PDF para imprimir, Excel para seguir trabajando. */
export type FormatoExportacion = 'pdf' | 'xlsx'

/** Una venta del detalle. Las notas de crédito vienen con los montos en negativo. */
export interface VentaDocumento {
  id: number
  fecha: string
  documento: string
  tipo: string
  estado: string
  client_id: number | null
  cliente: string
  cliente_rnc: string
  tipo_pago: number
  forma_pago: string
  user_id: number | null
  usuario: string
  vendedor: string
  /** Caja del POS; «Sin caja (fuera del POS)» en lo que no salió de una. */
  caja: string
  es_devolucion: boolean
  sin_lineas: boolean
  base: number
  itbis: number
  total: number
}

/** Una fila agrupada (por cliente, forma de pago o usuario). */
export interface VentaGrupo {
  clave: number | string | null
  etiqueta: string
  cantidad: number
  cliente_rnc?: string
  /** Unidades vendidas, con signo y hasta 3 decimales. Solo en las vistas por producto y categoría. */
  unidades?: number
  /** Código del producto. Solo en la vista por producto; null en las filas de cuadre. */
  sku?: string | null
  base: number
  itbis: number
  total: number
}

export interface ReporteVentas {
  desde: string
  hasta: string
  agrupar: AgrupacionVentas
  /** Los filtros que el API aplicó, con su rótulo; `{}` si no hay ninguno. */
  filtros: FiltrosVentas
  totales: TotalesVentas
  advertencias: string[]
  filas: VentaDocumento[] | VentaGrupo[]
}

// ---------------------------------------------------------------------------
// Estadísticas — GET /api/facturas/stats
// ---------------------------------------------------------------------------

export interface StatsResumen {
  total_ecf: number
  monto_total: number
  /**
   * monto_total neto: la nota de crédito (E34) resta y los rechazados no
   * cuentan. Llega como texto (DECIMAL). Opcional: un backend anterior no lo trae.
   */
  monto_neto?: number | string | null
  tipos_distintos: number
  primer_ecf: string | null
  ultimo_ecf: string | null
}

export interface StatsPorTipo {
  tipo_ecf: string
  nombre: string
  total: number
  monto_total: number
  aceptados: number
  rfce: number
  rechazados: number
  enviados: number
  ultimo_emitido: string | null
}

export interface StatsPorEstado {
  estado: string
  total: number
  monto_total: number
}

export interface StatsPorMes {
  mes: string
  total: number
  monto_total: number
}

export interface StatsPorDia {
  /** YYYY-MM-DD */
  dia: string
  total: number
  monto_total: number
}

export interface StatsSecuencia {
  type: string
  nombre: string
  secuencia_actual: number
  total_emitidos: number
  /** Números disponibles en rangos vigentes; null = sin rango con límite registrado. */
  restantes?: number | string | null
  /** Vencimiento del rango vigente que dispensa. */
  vencimiento?: string | null
}

export interface StatsData {
  resumen: StatsResumen
  por_tipo: StatsPorTipo[]
  por_estado: StatsPorEstado[]
  /** e-CF emitidos por mes, de TODOS los tipos (compras incluidas): no son ventas. */
  por_mes: StatsPorMes[]
  /**
   * Ventas en e-CF por mes (últimos 12), con las reglas del reporte de ventas:
   * la nota de crédito (E34) resta y E41/E43/E47 no entran. Sin facturas simples.
   * Opcional: un backend anterior no lo trae.
   */
  ventas_por_mes?: StatsPorMes[]
  /** Igual que `ventas_por_mes`, por día (últimos 31). */
  ventas_por_dia?: StatsPorDia[]
  secuencias: StatsSecuencia[]
}

// ---------------------------------------------------------------------------
// Avisos del e-CF para quien administra — GET /api/facturas/avisos
// ---------------------------------------------------------------------------

export interface AvisoSecuencia {
  /** 'E31'. */
  tipo: string
  ambiente: string
  /** Números libres en los rangos vigentes; 0 si está agotada. */
  restantes: number | null
  /** pocos: 50 o menos libres. agotada: ya no hay. */
  estado: 'pocos' | 'agotada'
}

export interface AvisosEcf {
  /** Ventas del POS de hoy que salieron como factura simple porque el e-CF no se pudo generar. */
  certificado_fallo: { ventas_hoy: number }
  secuencias: AvisoSecuencia[]
  /** Ventas del POS con el número siguiente al último de su rango, sin enviar: esperan un rango autorizado. */
  sin_rango: { ventas: number }
}

// ---------------------------------------------------------------------------
// Clientes — esquema gratexdb.clients
// ---------------------------------------------------------------------------

export interface ClientRow {
  id: number
  email?: string | null
  rnc?: string | null
  razon_social?: string | null
  direccion?: string | null
  municipio?: string | null
  provincia?: string | null
  client_name?: string | null
  company_name?: string | null
  phone_number?: string | null
  /** % de descuento fijo del cliente (0 = ninguno). Llega como string desde MySQL. */
  descuento?: number | string | null
  /** 1 = se le puede facturar a crédito; 0 = solo contado. */
  permitir_credito?: number | string | boolean | null
  /** Lista de precio por defecto, 1 a 4 (puede llegar como texto: "2"); NULL = sin lista, se pregunta cada vez. */
  lista_precio?: number | string | null
}

// ---------------------------------------------------------------------------
// Productos — tabla `products` (catálogo del tenant)
// ---------------------------------------------------------------------------

export interface ProductRow {
  id: number
  sku?: string | null
  nombre?: string | null
  descripcion?: string | null
  categoria?: string | null
  /** FK a `categories` (nullable). */
  category_id?: number | null
  /** FK a `warehouses` (obligatorio; default Almacén Principal). */
  warehouse_id?: number | null
  /** Nombres resueltos vía JOIN para mostrar en tablas. */
  categoria_nombre?: string | null
  almacen_nombre?: string | null
  /** 1=Bien | 2=Servicio */
  indicador_bien_servicio?: number | null
  /** 0=No facturable | 1=ITBIS 18% (gravado) | 2=16% | 3=Tasa cero | 4=Exento */
  indicador_facturacion?: number | null
  precio?: number | string | null
  /** Listas de precio 2 a 4 (migración 019, DECIMAL(18,4) desde la 029): NULL = no aplica. */
  precio_2?: number | string | null
  precio_3?: number | string | null
  precio_4?: number | string | null
  costo?: number | string | null
  unidad_medida?: string | null
  /**
   * DECIMAL(12,3) desde la migración 025: llega como texto ("12.500"). Se
   * convierte en mapProductRow; compararlo o sumarlo crudo fallaría en silencio.
   */
  stock?: number | string | null
  stock_minimo?: number | string | null
  /** Foto (migración 032): ruta relativa al API; null = sin foto. */
  imagen_path?: string | null
  activo?: number | boolean | null
}

export interface CreateProductInput {
  nombre: string
  sku?: string
  descripcion?: string
  categoria?: string
  category_id?: number | null
  warehouse_id?: number
  indicador_bien_servicio?: number
  indicador_facturacion?: number
  precio?: number
  /**
   * Listas de precio 2 a 4: un número, o null = no aplica. El formulario las manda SIEMPRE: el API
   * reescribe la fila entera al editar y lo que no llegue queda en NULL.
   */
  precio_2?: number | null
  precio_3?: number | null
  precio_4?: number | null
  costo?: number
  unidad_medida?: string
  /** Hasta 3 decimales, y solo si la unidad admite fracciones (kg, metro…). */
  stock?: number | null
  stock_minimo?: number | null
  activo?: boolean | number
}

/** Lo que `POST /api/products/lote` cambia en varios productos a la vez: solo estas columnas, nada más. */
export interface LoteCambios {
  activo?: 0 | 1
  /** null = quitarles la categoría. */
  category_id?: number | null
}

/** Respuesta de `/api/products/lote` (POST y DELETE): los ids hechos y los que no, cada uno con su razón. */
export interface LoteRespuesta {
  ok: number[]
  fallidos: { id: number; error: string }[]
}

// ---------------------------------------------------------------------------
// Cotizaciones — tablas `cotizaciones` / `cotizacion_items`
// ---------------------------------------------------------------------------

export interface CotizacionItemRow {
  id?: number
  cotizacion_id?: number
  description?: string | null
  amount?: number | string | null
  quantity?: number | string | null
  subtotal?: number | string | null
  // Columnas de la migración 026 (formatos con catálogo, ej. Ferretería).
  // null en las líneas de Gratex y ausentes antes de la 026.
  product_id?: number | null
  /** Código DGII de la unidad (= unidades_medida.id), ej. '43'. */
  unidad_medida?: string | null
  /** 1 = 18%, 2 = 16%, 3 = 0%, 4 = exento. */
  indicador_facturacion?: number | null
  /** 1 = Bien, 2 = Servicio. */
  indicador_bien_servicio?: number | null
  /** DECIMAL como string: leer con aNumero. */
  itbis_amount?: string | number | null
}

export interface CotizacionRow {
  id: number
  /** Código único generado por el backend (Gratex: ej. 48213AB; Ferretería y Estándar: COT-000123). */
  code?: string | null
  date?: string | null
  client_id?: number | null
  client_name?: string | null
  total?: number | string | null
  /** Resumen: descripciones de los ítems unidas (lo arma el backend). */
  description?: string | null
  items?: CotizacionItemRow[]
  /** Formato con que se guardó. null o ausente = gratex (filas de antes de la 026). */
  formato?: string | null
  /** Consecutivo de los formatos Ferretería y Estándar (el de `code`); null en Gratex. */
  numero?: number | null
  /** DECIMAL como string (leer con aNumero); null en Gratex. */
  subtotal?: string | number | null
  itbis?: string | number | null
  /**
   * Ajustes por concepto (cargos_bancarios, manejo_bancario, mano_obra, abono,
   * retencion_isr y descuento), montos DECIMAL como string. Siempre objeto: `{}`
   * en Gratex; una clave ausente es 0. `retencion_isr` es el monto guardado, no
   * la casilla. `descuento` es el descuento en RD$ de la fila "Descuento":
   * `subtotal` va SIN restarlo e `itbis` y `total` ya lo llevan.
   */
  ajustes?: Record<string, string | number>
  /**
   * Notas y condiciones de la cotización (formato `estandar`). null = sin notas;
   * ausente en Gratex y Ferretería, y en una base sin la migración 042.
   */
  notas?: string | null
}

export interface CotizacionItemInput {
  description: string
  /** Precio con ITBIS incluido, hasta 4 decimales. */
  amount: number
  /** Hasta 2 decimales: la cotización se convierte en e-CF (CantidadItem de la DGII). */
  quantity: number
  /** round(cantidad × precio, 2): el backend lo guarda tal cual en cotizacion_items. */
  subtotal?: number
}

export interface CreateCotizacionInput {
  client_id: number
  items: CotizacionItemInput[]
  total: number
  date?: string
  user_id?: number
  /** true => el backend envía la cotización por correo al cliente. */
  sent_email?: boolean
}

/**
 * Cargos y abonos del formato Ferretería (debajo del ITBIS). Montos ≥ 0 con
 * hasta 2 decimales; una clave ausente es 0. Cargos y mano de obra se suman al
 * TOTAL sin ITBIS; retención y abono solo bajan lo adeudado.
 */
export interface AjustesFerreteria {
  cargos_bancarios?: number
  manejo_bancario?: number
  mano_obra?: number
  abono?: number
  /** Casilla "Retención Renta 5%": el backend calcula el 5% del Sub-total (ya con el descuento) en cada guardado. */
  retencion_isr: boolean
  /**
   * Descuento en RD$ (fila "Descuento", bajo el Sub-total): se resta del
   * Sub-total ANTES del ITBIS. ≥ 0, hasta 2 decimales y no más que el
   * Sub-total. Solo se manda si hay uno: un backend sin soporte rechaza el
   * concepto desconocido (ver BrandingData.cotizacion_descuento).
   */
  descuento?: number
}

/** Línea del formato Ferretería: de un producto del catálogo o libre (`product_id` null). */
export interface CotizacionFerreteriaItemInput {
  product_id: number | null
  description: string
  /** Hasta 2 decimales, y solo si la unidad admite fracciones. */
  quantity: number
  /** Precio unitario SIN ITBIS (el backend suma el ITBIS encima), hasta 4 decimales. */
  amount: number
  /** Código DGII de la unidad (= unidades_medida.id), ej. '43'. */
  unidad_medida: string
  /** 1 = 18%, 2 = 16%, 3 = 0%, 4 = exento. */
  indicador_facturacion: number
  /** 1 = Bien, 2 = Servicio. Con `product_id`, el backend usa el del producto. */
  indicador_bien_servicio: number
}

/**
 * Cuerpo de POST / PUT / preview del formato Ferretería. Sin `total` ni
 * `user_id`: el backend calcula los totales y toma el usuario del token.
 * `formato` va siempre: si no es el del tenant (pantalla vieja) el backend
 * responde 409 sin guardar.
 */
export interface CotizacionFerreteriaInput {
  formato: 'ferreteria'
  client_id: number
  /** 'YYYY-MM-DD HH:MM:SS'. Ausente en PUT = se conserva la fecha guardada. */
  date?: string
  items: CotizacionFerreteriaItemInput[]
  /** Un PUT reemplaza el juego completo. */
  ajustes: AjustesFerreteria
}

/**
 * Cuerpo de POST / PUT / preview del formato `estandar` (la cotización neutra de
 * las empresas sin formato propio). Las líneas son las de Ferretería: precio SIN
 * ITBIS, y el backend suma el ITBIS encima. Sin `total` ni `user_id`: el backend
 * calcula los totales y toma el usuario del token. `formato` va siempre: si no
 * es el del tenant (pantalla vieja) responde 409 sin guardar.
 */
export interface CotizacionEstandarInput {
  formato: 'estandar'
  client_id: number
  /** 'YYYY-MM-DD HH:MM:SS'. Ausente en PUT = se conserva la fecha guardada. */
  date?: string
  items: CotizacionFerreteriaItemInput[]
  /**
   * Solo `descuento` (RD$, ≥ 0, hasta 2 decimales y no más que el Sub-total);
   * cualquier otro concepto es un 422. Un PUT reemplaza todo: sin descuento, se
   * guarda sin descuento.
   */
  ajustes: { descuento?: number }
  /**
   * Notas y condiciones que salen impresas en el papel: hasta 2000 caracteres;
   * `null` = sin notas. Un PUT las reemplaza (con `null` las borra).
   */
  notas: string | null
  /**
   * true => después de guardar, el backend envía el PDF por correo al cliente.
   * Siempre el booleano: `"true"` o `1` no envían nada.
   */
  sent_email: boolean
}

/**
 * Resultado del envío por correo de una cotización `estandar` (`data.correo`).
 * Solo viene si se pidió (`sent_email: true`). Un correo que falla no deshace el
 * guardado: `enviado: false` y el motivo en `aviso`.
 */
export interface CorreoCotizacion {
  enviado: boolean
  /** Por qué no salió (empresa sin correo, cliente sin correo válido, el envío falló); null si salió. */
  aviso: string | null
}

// ---------------------------------------------------------------------------
// Conduces de mercancía (Ferretería) — tablas `conduces` / `conduce_items`
//   Nada se borra: `activo` 0 es un conduce eliminado o una línea que una
//   edición reemplazó. El API solo devuelve lo activo.
// ---------------------------------------------------------------------------

export interface ConduceItemRow {
  id?: number
  conduce_id?: number
  /** null = línea libre, o el producto se borró del catálogo después. */
  product_id?: number | null
  description?: string | null
  /** DECIMAL como string: leer con aNumero. */
  quantity?: string | number | null
  /** Código DGII de la unidad (= unidades_medida.id), ej. '43'. */
  unidad_medida?: string | null
  /** Precio interno SIN ITBIS, solo para Facturar: el conduce nunca lo muestra. DECIMAL como string. */
  amount?: string | number | null
  /** 1 = 18%, 2 = 16%, 3 = 0%, 4 = exento. */
  indicador_facturacion?: number | string | null
  /** 1 = Bien, 2 = Servicio. */
  indicador_bien_servicio?: number | string | null
  activo?: number | string | null
}

export interface ConduceRow {
  id: number
  /** Consecutivo del conduce (el de `code`). */
  numero?: number | string | null
  /** CON-000001. No se vuelve a usar nunca, ni después de Eliminar. */
  code?: string | null
  date?: string | null
  /** Cotización de origen; null = sin cotización (se creó sin ella, o esa cotización se eliminó). */
  cotizacion_id?: number | null
  /** Código de la cotización de origen (COT-…); null = sin cotización. */
  cotizacion_code?: string | null
  client_id?: number | null
  /** Del cliente actual (LEFT JOIN clients): null si el cliente se borró. */
  client_name?: string | null
  company_name?: string | null
  rnc?: string | null
  /**
   * Nombre guardado en el conduce al crearlo o editarlo. Es el que se muestra
   * cuando el cliente ya no existe: `client_name || client_name_guardado`.
   */
  client_name_guardado?: string | null
  user_id?: number | null
  activo?: number | string | null
  /** Solo las líneas activas, por id. */
  items?: ConduceItemRow[]
}

/** Línea de un conduce: de un producto del catálogo o libre (`product_id` null). */
export interface ConduceItemInput {
  product_id: number | null
  description: string
  /** Las reglas de la cotización: hasta 2 decimales, y solo si la unidad admite fracciones. */
  quantity: number
  /** Código DGII de la unidad (= unidades_medida.id), ej. '43'. */
  unidad_medida: string
  /** Precio interno SIN ITBIS, hasta 4 decimales; 0 se acepta (línea libre). El formulario no lo muestra. */
  amount: number
  /** 1 = 18%, 2 = 16%, 3 = 0%, 4 = exento. */
  indicador_facturacion: number
  /** 1 = Bien, 2 = Servicio. Con `product_id`, el backend usa el del producto. */
  indicador_bien_servicio: number
}

/**
 * Cuerpo de POST / PUT / preview de /api/conduces. Sin `ajustes` (el backend
 * responde 422: un conduce no lleva cargos ni abonos) ni `user_id` (sale del
 * token). En PUT el `id` va en el cuerpo, como en cotizaciones.
 */
export interface ConduceInput {
  /**
   * Al crear: la cotización de Ferretería de origen. Ausente = un conduce sin
   * cotización. En PUT se ignora.
   */
  cotizacion_id?: number
  client_id: number
  /** 'YYYY-MM-DD HH:MM:SS'. Ausente en PUT = se conserva la fecha guardada. */
  date?: string
  /** Un PUT reemplaza el juego completo (las líneas anteriores quedan inactivas). */
  items: ConduceItemInput[]
}

// ---------------------------------------------------------------------------
// Proveedores — tabla `proveedores` (directorio del tenant)
// ---------------------------------------------------------------------------

export interface ProveedorRow {
  id: number
  rnc?: string | null
  nombre?: string | null
  contacto?: string | null
  telefono?: string | null
  correo?: string | null
  direccion?: string | null
  notas?: string | null
  activo?: number | boolean | null
  /** Derivado: cantidad de gastos/compras asociados al RNC. */
  compras?: number | string | null
}

export interface CreateProveedorInput {
  nombre: string
  rnc?: string
  contacto?: string
  telefono?: string
  correo?: string
  direccion?: string
  notas?: string
  activo?: boolean | number
}

// ---------------------------------------------------------------------------
// Inventario — tablas `categories` / `warehouses` (DB del tenant)
// Mismo contrato CRUD que /api/products. Ver docs/inventario.md.
//   estado: 1 = activo | 0 = inactivo (desactivar en vez de borrar).
// ---------------------------------------------------------------------------

export interface CategoryRow {
  id: number
  nombre?: string | null
  descripcion?: string | null
  /** Color en el POS, '#RRGGBB' (migración 034). Único por categoría; null = calculado del nombre. */
  color?: string | null
  estado?: number | boolean | null
  created_at?: string
  updated_at?: string
}

export interface CreateCategoryInput {
  nombre: string
  descripcion?: string
  /** '#RRGGBB' o null (automático). Ausente en un PUT = no se cambia. */
  color?: string | null
  estado?: number
}

export interface WarehouseRow {
  id: number
  nombre?: string | null
  descripcion?: string | null
  estado?: number | boolean | null
  created_at?: string
  updated_at?: string
}

export interface CreateWarehouseInput {
  nombre: string
  descripcion?: string
  estado?: number
}

// ---------------------------------------------------------------------------
// Usuarios — esquema gratexdb.users
// ---------------------------------------------------------------------------

export interface UserRow {
  id: number
  name?: string | null
  last_name?: string | null
  email?: string | null
  username?: string | null
  role?: string | null
}

/** Alta de usuario — POST /api/users. El tenant sale del token, nunca del body. */
export interface CreateUserInput {
  email: string
  password: string
  name: string
  username: string
  last_name?: string
  /** Rol validado contra los roles del tenant; default `user`. */
  role?: string
}

/** Edición de usuario — PUT /api/users/{id}. Todo opcional; password en blanco = sin cambio. */
export interface UpdateUserInput {
  name?: string
  last_name?: string
  email?: string
  username?: string
  role?: string
  password?: string
}

// ---------------------------------------------------------------------------
// Roles y permisos (RBAC) — /api/roles. Ver docs/roles-permisos.md.
//   Permiso = nombre de módulo (`facturas`, `gastos`, …) o `*` (todos).
//   Roles de sistema (`is_system=1`: admin/user) no se editan ni borran.
// ---------------------------------------------------------------------------

export interface RoleRow {
  id: number
  tenant_id?: number | null
  name: string
  description?: string | null
  /** 1 = rol de sistema (admin/user): no editable ni borrable. */
  is_system?: number | boolean | null
  /** Módulos que concede el rol (`['*']` = todos). */
  permissions: string[]
}

export interface CreateRoleInput {
  name: string
  description?: string
  permissions: string[]
}

/** Actualización de un rol (no aplica a roles de sistema). */
export interface UpdateRoleInput {
  description?: string
  permissions?: string[]
}

/** Asignar un rol (por nombre) a un usuario. */
export interface AssignRoleInput {
  user_id: number
  role: string
}

// ---------------------------------------------------------------------------
// Gastos — /api/gastos (tablas gastos / gasto_items)
// ---------------------------------------------------------------------------

// Tipos del payload de gastos inferidos desde los esquemas Zod (./schemas/gasto).
export type {
  GastoCategoria,
  GastoTipo,
  GastoItemInput,
  CreateGastoInput,
} from './schemas/gasto'

// ---------------------------------------------------------------------------
// Unidades de medida — catálogo DGII (/api/unidades-medida)
// ---------------------------------------------------------------------------

/** `id` = código numérico DGII (va en el XML); codigo/descripcion para mostrar. */
export interface UnidadMedida {
  id: number
  codigo: string
  descripcion: string
  /**
   * La cantidad puede llevar decimales en esta unidad (metro, kg, litro, hora).
   * null/ausente = la master aún no tiene la marca (migración 010): no bloquea.
   */
  permite_decimales?: boolean | null
}

// ---------------------------------------------------------------------------
// Tipo de Bienes y Servicios Comprados — catálogo DGII
// (/api/tipos-bienes-servicios). Campo 3 del Formato 606.
// ---------------------------------------------------------------------------

/** `codigo` = '01'..'11'; se declara tal cual en el 606, siempre como cadena. */
export interface TipoBienesServicios {
  codigo: string
  descripcion: string
}

// ---------------------------------------------------------------------------
// Ubicaciones — catálogo DGII de provincias y municipios (/api/provincias-municipios)
// ---------------------------------------------------------------------------

/** `codigo` es lo que se persiste (emisor/cliente); descripcion solo para mostrar. */
export interface Ubicacion {
  /** El catálogo trae los tres niveles: 32 provincias, 156 municipios, 394 distritos. */
  tipo: 'PROVINCIA' | 'MUNICIPIO' | 'DISTRITO'
  codigo: string
  descripcion: string
  provincia_codigo?: string | null
}

// CreateGastoInput se infiere desde ./schemas/gasto (re-exportado arriba).

export interface GastoItemRow {
  id?: number
  gasto_id?: number
  description?: string | null
  amount?: number | string | null
  quantity?: number | string | null
  subtotal?: number | string | null
  itbis_amount?: number | string | null
  indicador_facturacion?: number | null
  indicador_bien_servicio?: number | null
  /** Producto del catálogo (migración 024); null = línea libre. */
  product_id?: number | null
  unidad_medida?: string | null
}

export interface GastoRow {
  id: number
  categoria?: string | null
  tipo_gasto?: string | null
  /** Código DGII '01'..'11' (campo 3 del 606). null = gasto previo al campo. */
  tipo_bienes_servicios?: string | null
  ncf?: string | null
  rnc_proveedor?: string | null
  nombre_proveedor?: string | null
  fecha?: string | null
  /** Compras: 1 contado, 2 crédito (features/expenses/condicion.ts). PHP puede mandarlo como texto. */
  tipo_pago?: number | string | null
  fecha_limite_pago?: string | null
  /** Cómo se pagó (compra de contado o gasto menor). Ausente sin la migración 047; null si no se anotó. */
  metodo_pago?: string | null
  subtotal?: number | string | null
  itbis?: number | string | null
  total?: number | string | null
  es_auto_emision?: number | boolean | null
  estado_dgii?: string | null
  track_id?: string | null
  codigo_seguridad?: string | null
  ambiente?: string | null
  user_id?: number | null
  items?: GastoItemRow[]
  /** Presente cuando la emisión DGII está deshabilitada (guard apagado). */
  aviso?: string
}

export interface GastoListParams extends ListParams {
  categoria?: GastoCategoria
}

// ---------------------------------------------------------------------------
// Lectura de una factura por foto — POST /api/gastos/leer-factura (multipart, un campo `archivo`)
//   El servidor da los hechos (valor, confianza, validez y cuadre de montos) y el front decide qué rellena y qué le deja
//   a la persona: features/expenses/lecturaFactura.ts. Nada se guarda en el servidor hasta que la persona registra.
// ---------------------------------------------------------------------------

/** La que declara el modelo para un dato. Con `baja`, el valor llega como `posible` y `valor` queda en null. */
export type Confianza = 'alta' | 'media' | 'baja'

/** Un dato leído de la factura. */
export interface CampoLeido<T> {
  valor: T | null
  confianza: Confianza
  /** ¿Pasó las reglas del servidor (RNC, e-NCF, fecha, montos)? */
  valido: boolean
  /** Por qué no es válido o no se pudo leer, escrito para la persona. */
  motivo?: string
  /** Lo que se alcanzó a leer con confianza `baja`: para compararlo con el papel, nunca para rellenar solo. */
  posible?: T
}

export interface LecturaFacturaData {
  /** Sale del prefijo del e-NCF leído. */
  tipo_comprobante: 'E31' | 'E33' | 'E34' | null
  moneda: string | null
  /** El del emisor, como está impreso. Solo referencia: lo que identifica al proveedor es su RNC. */
  nombre_proveedor: string | null
  campos: {
    rnc_proveedor: CampoLeido<string>
    ncf: CampoLeido<string>
    /** AAAA-MM-DD. */
    fecha: CampoLeido<string>
    total: CampoLeido<number>
    itbis: CampoLeido<number>
    /** 1 = Bien, 2 = Servicio. */
    bien_servicio: CampoLeido<1 | 2>
  }
  /** ¿Cuadran subtotal + ITBIS + otros cargos con el total? `sin_subtotal`: no hay con qué comprobarlo (la factura no imprime un
   * subtotal, o una cifra no se leyó). `cifra_invalida`: el total, o el ITBIS frente a un total válido, se leyeron y no pasan las
   * reglas (un ITBIS mayor que el posible, un total en cero): no hay cuadre y no se rellena ninguno de los dos montos. */
  cuadre: {
    estado: 'cuadra' | 'no_cuadra' | 'sin_subtotal' | 'cifra_invalida'
    subtotal: number | null
    /** Propina legal, ISC y otros cargos que no son ITBIS (0 si no hay). */
    otros_cargos: number
    diferencia: number | null
  }
  /** Textos para la persona (p. ej. una factura en dólares). */
  avisos: string[]
  /** Lecturas del mes de la empresa. */
  uso: { limite: number; restantes: number }
}

/**
 * Lo leído de un ticket, recibo o factura para «Registrar gasto» (POST /api/gastos/leer-factura con `perfil=gasto`; spec
 * api-gratex docs/specs/lectura-factura-gastos.md). Sin NCF, fecha ni tipo de comprobante: el e-NCF lo asigna el sistema y la
 * fecha la pone el servidor al registrar. Una API anterior ignora el campo `perfil` y contesta con la lectura de la compra: sin
 * `perfil: 'gasto'` la respuesta no se usa (lib/fotoFactura.ts, comoLecturaGasto).
 */
export interface LecturaGastoData {
  perfil: 'gasto'
  moneda: string | null
  /** El del emisor, como está impreso. Solo referencia: lo que identifica al proveedor es su RNC. */
  nombre_proveedor: string | null
  /** Una línea corta de lo que se compró (hasta 80 caracteres); null si no se entiende. */
  concepto: string | null
  /** ¿El papel imprime ITBIS? Un peaje o un parqueo no. Con false, `campos.itbis` es un dato no leído y no una falta. */
  itbis_impreso: boolean
  campos: {
    rnc_proveedor: CampoLeido<string>
    total: CampoLeido<number>
    itbis: CampoLeido<number>
    /** 1 = Bien, 2 = Servicio. */
    bien_servicio: CampoLeido<1 | 2>
  }
  cuadre: LecturaFacturaData['cuadre']
  avisos: string[]
  uso: LecturaFacturaData['uso']
}

// Estadísticas de gastos — GET /api/gastos/stats
export interface GastoStatsResumen {
  total_gastos: number
  monto_total: number
  subtotal_total: number
  itbis_total: number
  tipos_distintos: number
  primer_gasto: string | null
  ultimo_gasto: string | null
}
export interface GastoStatsPorTipo {
  tipo_gasto: string
  total: number
  monto_total: number
  subtotal_total: number
  itbis_total: number
  auto_emitidos: number
  recibidos: number
  nombre: string
}
export interface GastoStatsPorCategoria {
  categoria: string
  total: number
  monto_total: number
  itbis_total: number
  nombre: string
}
export interface GastoStatsPorMes {
  mes: string
  total: number
  monto_total: number
}
export interface GastoStatsSecuencia {
  type: string
  secuencia_actual: number
  total_emitidos: number
  nombre: string
  /** Números disponibles en rangos vigentes; null = sin rango con límite registrado. */
  restantes?: number | string | null
  /** Vencimiento del rango vigente que dispensa. */
  vencimiento?: string | null
}

// ---------------------------------------------------------------------------
// Rangos e-NCF autorizados por DGII — /api/ncf/rangos
// ---------------------------------------------------------------------------

export interface NcfRango {
  id: number
  type: string
  ambiente?: string | null
  current_value: number | string
  numero_desde: number | string
  numero_hasta?: number | string | null
  fecha_vencimiento?: string | null
  no_solicitud?: string | null
  no_autorizacion?: string | null
  usados?: number | string | null
  restantes?: number | string | null
  /** activo | pendiente | agotado | vencido | sin_limite */
  estado?: string
}

export interface RegisterRangoInput {
  type: string
  numero_desde: number
  numero_hasta: number
  /** YYYY-MM-DD */
  fecha_vencimiento: string
  no_solicitud?: string
  no_autorizacion?: string
}

/**
 * Lo que se puede corregir de un rango con PUT /api/ncf/rangos/{id}. Parcial: solo lo que cambió. Un
 * `no_*` en '' borra el dato. El servidor rechaza (422) el tipo, el ambiente y el contador.
 */
export interface UpdateRangoInput {
  /** YYYY-MM-DD */
  fecha_vencimiento?: string
  numero_desde?: number
  numero_hasta?: number
  no_solicitud?: string
  no_autorizacion?: string
}
export interface GastoStatsData {
  resumen: GastoStatsResumen
  por_tipo: GastoStatsPorTipo[]
  por_categoria: GastoStatsPorCategoria[]
  por_mes: GastoStatsPorMes[]
  secuencias: GastoStatsSecuencia[]
  ambiente_activo: string
}

// ---------------------------------------------------------------------------
// Emisor — GET /api/emisor (datos fiscales de la empresa, los lee cualquier rol)
//          PUT /api/emisor (el administrador cambia todo menos el RNC y la razón social)
// ---------------------------------------------------------------------------

/**
 * Lo que se puede cambiar con PUT /api/emisor. Parcial: solo lo que cambió.
 * `municipio` y `provincia` son el código DGII de 6 dígitos; un opcional en
 * blanco ('') lo deja vacío. El RNC y la razón social no van: el servidor
 * rechaza (422) cualquiera distinto del guardado.
 */
export interface EmisorInput {
  nombre_comercial?: string
  sucursal?: string
  direccion?: string
  municipio?: string
  provincia?: string
  telefono?: string
  correo?: string
  website?: string
  actividad_economica?: string
}

export interface EmisorData {
  rnc: string
  razon_social: string
  nombre_comercial?: string | null
  sucursal?: string | null
  direccion?: string | null
  municipio?: string | null
  provincia?: string | null
  telefono?: string | null
  correo?: string | null
  website?: string | null
  actividad_economica?: string | null
  fecha_vencimiento_secuencia?: string | null
  ambiente: string
  fuente?: string
}

// ---------------------------------------------------------------------------
// e-CF recibidos + aprobación comercial
//   GET  /api/ecf/recepcion            -> e-CF que otros emisores te enviaron
//   POST /api/aprobaciones-comerciales -> apruebas/rechazas uno (ACECF a DGII)
// Ver docs/aprobacion-comercial-recibidos.md.
// ---------------------------------------------------------------------------

/** Fila de un e-CF que otro emisor te envió (GET /api/ecf/recepcion). */
export interface EcfRecibidoRow {
  track_id: string
  tipo_ecf: string
  e_ncf: string
  rnc_emisor: string
  razon_social_emisor: string | null
  rnc_comprador: string | null
  monto_total: number | string | null
  fecha_emision: string | null
  /** Estado TÉCNICO de recepción (firma): ENVIADO/ACEPTADO/EN_PROCESO/RECHAZADO. */
  estado: string | null
  ambiente: string | null
  /** Tu decisión COMERCIAL enviada a DGII: ACEPTADO/RECHAZADO; null = pendiente. */
  aprobacion_comercial: string | null
  aprobacion_comercial_codigo_dgii?: string | null
  aprobacion_comercial_estado_dgii?: string | null
  /** 1 = DGII procesó tu aprobación; 0 = no procesada (mismatch/error). */
  aprobacion_comercial_procesada?: number | string | null
  aprobacion_comercial_fecha?: string | null
}

/** El endpoint de recepción pagina por page/pageSize (sin búsqueda server-side). */
export type EcfRecibidoListParams = ListParams

/** Cuerpo de POST /api/aprobaciones-comerciales (aprobar/rechazar un recibido). */
export interface AprobacionComercialInput {
  rnc_emisor: string
  e_ncf: string
  fecha_emision: string
  monto_total: string | number
  /** '1' = Aceptado, '2' = Rechazado. */
  estado: '1' | '2'
  /** Obligatorio si estado='2'. */
  detalle_motivo?: string
  /** Override de ambiente (testecf|certecf|ecf); por defecto el del e-CF recibido. */
  ambiente?: string
}

export interface AprobacionComercialResponse {
  rnc_emisor: string
  e_ncf: string
  estado_aprobacion: string
  track_id: string | null
  estado_dgii: string | null
  codigo_seguridad: string | null
  ambiente: string | null
  fecha_envio: string | null
  dgii_response?: unknown
}

// ---------------------------------------------------------------------------
// Branding — /api/branding (plantilla PDF, acento y logo del tenant)
// ---------------------------------------------------------------------------

export interface BrandingData {
  template: string
  accent_color: string | null
  logo_path: string | null
  has_custom_logo: boolean
  /** Logo listo para <img src>. El API no sirve logos/ por URL: llega embebido. */
  logo_data_uri: string | null
  available_templates: string[]
  /**
   * Formato de cotización del tenant ('gratex' | 'ferreteria' | 'estandar'; master
   * tenants.cotizacion_formato). Ausente si el backend todavía no lo expone:
   * el front lo trata como 'gratex'.
   */
  cotizacion_formato?: string
  /**
   * El backend acepta `ajustes.descuento` en las cotizaciones de Ferretería y lo
   * suma bien al TOTAL y al PDF. Ausente si el backend todavía no lo expone: la
   * fila "Descuento" no se muestra (salvo en una cotización que ya tiene uno),
   * porque ese backend rechazaría el guardado con un concepto que no conoce.
   */
  cotizacion_descuento?: boolean
  /**
   * El POS está activo para la empresa (master tenants.pos_enabled). Con esto
   * se muestra el botón POS del navbar. Ausente si el backend no lo expone: sin POS.
   */
  pos_enabled?: boolean
  /**
   * La empresa bloquea las ventas sin existencia (master tenants.inventario_estricto,
   * que un admin cambia en Configuración > Inventario). Con esto las facturas
   * muestran la existencia y avisan antes de enviar. Ausente si el backend no lo
   * expone: sin bloqueo (todo como siempre).
   */
  inventario_estricto?: boolean
  /**
   * La empresa tiene el grupo «Cargos y abonos» en la factura simple (migración 045 del API): las de tipo app con la hoja de
   * cotización «Ferretería». Con esto la factura simple muestra el grupo y manda `ajustes`; el API responde 422 a una empresa
   * sin la hoja que mande algún monto. Ausente si el API es anterior: no se muestra, y todo sigue como siempre.
   */
  factura_simple_ajustes?: boolean
  /**
   * El API sabe guardar un gasto o compra propio (E41/E43/E47) «Por emitir», sin enviarlo a la DGII, y enviarlo después
   * (`emitir: false` en el alta y POST /api/gastos/{id}/emitir). Es una capacidad del código del API, igual para todas las
   * empresas. Ausente si el API es anterior: no se ofrecen el interruptor «Emitir a la DGII» ni el botón «Enviar a la DGII»,
   * porque ese API ignoraría `emitir: false` y enviaría el comprobante igual.
   */
  gastos_envio_diferido?: boolean
  /**
   * El API lee una factura de proveedor a partir de una foto o un PDF (POST /api/gastos/leer-factura) y ESTA empresa puede
   * usarlo: hay llaves de IA en el servidor, la empresa está en el piloto y su tope del mes no es 0. Es capacidad del
   * código y de la empresa; ante cualquier duda el API la manda en false. Ausente si el API es anterior: no se ofrece
   * «Leer factura». Se lee al cargar la página: un cambio de llaves, de piloto o de tope se ve al recargar.
   */
  lectura_factura_foto?: boolean
  /**
   * Lo mismo para el formulario «Registrar gasto» (POST /api/gastos/leer-factura con `perfil=gasto`): el API la calcula con la
   * misma función y por lo tanto con el mismo valor que `lectura_factura_foto` (mismas llaves, piloto y tope). Ausente si el API
   * es anterior: no se ofrece «Leer factura» en gastos, porque ese API ignoraría el perfil y leería con las reglas de la compra.
   */
  lectura_factura_gasto?: boolean
}

// ---------------------------------------------------------------------------
// Reportes fiscales — Formato 606 (compras) — GET /api/reportes/606/preview
//   Los montos vienen como `number` (listos para formatear). Las fechas son
//   strings `AAAAMMDD` (vacías si no aplican). Ver docs/reporte-606-frontend.md.
// ---------------------------------------------------------------------------

/** Un registro del 606: 3 campos auxiliares de display + los 23 oficiales DGII. */
export interface Reporte606Registro {
  // Auxiliares de display (no forman parte de los 23 campos del 606).
  razon_social: string
  origen: string // 'ecf_recibido' | 'gasto'
  tipo_comprobante: string // E31, E41, E43, B01…
  // Los 23 campos oficiales del 606, en orden.
  rnc: string
  tipo_id: string // 1=RNC, 2=Cédula
  tipo_bienes_serv: string
  ncf: string
  ncf_modificado: string
  fecha_comprobante: string // AAAAMMDD
  fecha_pago: string // AAAAMMDD o ''
  monto_servicios: number
  monto_bienes: number
  total_facturado: number
  itbis_facturado: number
  itbis_retenido: number
  itbis_proporcionalidad: number
  itbis_costo: number
  itbis_adelantar: number
  itbis_percibido: number
  tipo_retencion_isr: string
  retencion_renta: number
  isr_percibido: number
  isc: number
  otros_impuestos: number
  propina_legal: number
  forma_pago: string // código DGII 01–08
}

export interface Reporte606Totales {
  monto_servicios: number
  monto_bienes: number
  total_facturado: number
  itbis_facturado: number
  itbis_retenido: number
  retencion_renta: number
}

export interface Reporte606Preview {
  periodo: string // AAAAMM
  rnc_emisor: string
  cantidad: number
  totales: Reporte606Totales
  advertencias: string[]
  registros: Reporte606Registro[]
}

// ---------------------------------------------------------------------------
// Reportes fiscales — Formato 607 (ventas) — GET /api/reportes/607/preview
//   Contraparte del 606. Montos como `number`; fechas `AAAAMMDD` (vacías si no
//   aplican). Ver docs/reporte-607-frontend.md.
// ---------------------------------------------------------------------------

/** Un registro del 607: 3 campos auxiliares de display + los 23 oficiales DGII. */
export interface Reporte607Registro {
  // Auxiliares de display (no forman parte de los 23 campos del 607).
  razon_social: string
  tipo_comprobante: string // E31/E32/E33/E34 (e-CF) o NCF (factura simple)
  estado_dgii: string // ACEPTADO, PENDIENTE…
  // Los 23 campos oficiales del 607, en orden.
  rnc: string
  tipo_id: string // 1=RNC, 2=Cédula
  ncf: string
  ncf_modificado: string
  tipo_ingreso: string // default 01
  fecha_comprobante: string // AAAAMMDD
  fecha_retencion: string // AAAAMMDD o ''
  monto_facturado: number
  itbis_facturado: number
  itbis_retenido: number
  itbis_percibido: number
  retencion_renta: number
  isr_percibido: number
  isc: number
  otros_impuestos: number
  propina_legal: number
  efectivo: number
  cheque_transf: number
  tarjeta: number
  credito: number
  bonos: number
  permuta: number
  otras: number
}

export interface Reporte607Totales {
  monto_facturado: number
  itbis_facturado: number
  itbis_retenido: number
  retencion_renta: number
}

export interface Reporte607Preview {
  periodo: string // AAAAMM
  rnc_emisor: string
  cantidad: number
  totales: Reporte607Totales
  advertencias: string[]
  registros: Reporte607Registro[]
}

// ---------------------------------------------------------------------------
// Facturas simples — /api/facturas-simples
//   Factura interna que NO se emite a la DGII (tipo_ecf IS NULL): sin e-NCF, sin
//   NCF fiscal y fuera del reporte 607. El backend genera el numero (0001-230826)
//   y calcula subtotal e ITBIS de cada linea desde indicador_facturacion.
// ---------------------------------------------------------------------------

/** Linea que el formulario envia. El backend deriva subtotal e itbis_amount. */
// Una factura simple no lleva impuestos: es un documento interno, no se emite a
// la DGII y no entra en el 606/607. Sus líneas no tienen tasa ni ITBIS.
export interface FacturaSimpleItemInput {
  /** Producto del catálogo; ausente = línea libre (no mueve inventario). */
  product_id?: number
  description: string
  /** Hasta 3 decimales (DECIMAL(12,3)); sin fracciones si la unidad no las admite. */
  quantity: number
  /** Hasta 4 decimales (DECIMAL(18,4)). */
  amount: number
  /** Descuento de la línea EN MONTO. El backend deja el subtotal neto de él. */
  descuento_monto?: number
  /** Unidad DGII del producto. Ausente = el backend usa la del producto, o ninguna en una línea libre. */
  unidad_medida?: string
}

/**
 * «Cargos y abonos» de la factura simple: el grupo de la cotización de Ferretería sin el descuento ni el
 * ITBIS aparte. Solo para las empresas con esa hoja (BrandingData.factura_simple_ajustes): a las demás,
 * el API les responde 422 si mandan algún monto. Con algún valor el API calcula el total
 * (Subtotal + cargos + manejo + mano de obra) y ignora el `total` del cuerpo; la retención es el 5% del
 * Subtotal y el abono no puede pasar de lo adeudado. Ver ajustesFactura.ts.
 */
export interface FacturaSimpleAjustesInput {
  cargos_bancarios: number
  manejo_bancario: number
  mano_obra: number
  abono: number
  /** Casilla «Retención Renta 5%»: el API calcula el monto y lo guarda. */
  retencion_isr: boolean
}

export interface FacturaSimpleInput {
  client_id?: number | null
  client_name?: string
  date?: string
  /** 1=Contado 2=Crédito 3=Gratuito 4=Permuta 5=Otros (códigos DGII). */
  tipo_pago?: number
  /** Plazo del crédito en días (30, 45, 60). null = contado; sin plazo, el backend asume 30. */
  dias_credito?: number | null
  items: FacturaSimpleItemInput[]
  /**
   * Cargos y abonos (solo con BrandingData.factura_simple_ajustes). Con la llave en un PUT el conjunto se REEMPLAZA (en ceros =
   * se borra); sin ella se conservan los guardados.
   */
  ajustes?: FacturaSimpleAjustesInput
}

/**
 * Linea tal como la devuelve el backend. Las columnas DECIMAL llegan como texto
 * ("1.500", "84.7500"): con `+` se concatenarían, así que se leen con aNumero.
 */
export interface FacturaSimpleItem {
  id?: number
  /** Producto del catálogo del que salió la línea (null = línea libre). */
  product_id?: number | null
  description: string
  quantity: number | string
  amount: number | string
  subtotal: number | string
  /** Descuento aplicado a la línea; `subtotal` ya viene neto de él. */
  descuento_monto?: number | string | null
  /** Código DGII de la unidad ('43' = Unidad, también el valor por defecto). */
  unidad_medida?: string | null
}

/** Fila del listado (GET /api/facturas-simples). */
export interface FacturaSimpleRow {
  id: number
  no_factura: string
  date: string
  client_id: number | null
  client_name: string | null
  company_name?: string | null
  total: number | string
  /** 1=Contado 2=Crédito 3=Gratuito 4=Permuta 5=Otros (códigos DGII). */
  tipo_pago?: number | string | null
  /** Plazo del crédito en días (migración 033). null = contado o crédito de 30. */
  dias_credito?: number | string | null
  /** Descripciones de las lineas concatenadas (para la columna Concepto). */
  description?: string | null
  /**
   * Clave de idempotencia del POS: la factura es la venta de respaldo del POS (el e-CF no se
   * pudo generar). El API no deja editarla ni eliminarla (409): el listado oculta esas acciones.
   */
  pos_idempotency_key?: string | null
}

/**
 * Resumen de facturas simples para el dashboard (GET /api/facturas-simples/stats).
 * Mismos campos que los stats de e-CF, para sumarlos tal cual. Los meses y días
 * sin facturas no vienen.
 */
export interface FacturaSimpleStats {
  resumen: { total: number; monto_total: number } | null
  /** Últimos 12 meses (`mes` = YYYY-MM). */
  por_mes: StatsPorMes[]
  /** Últimos 31 días (`dia` = YYYY-MM-DD). */
  por_dia: StatsPorDia[]
}

/** Detalle (GET /api/facturas-simples/{id}), con sus lineas. */
export interface FacturaSimple extends FacturaSimpleRow {
  items: FacturaSimpleItem[]
  client_email?: string | null
  /**
   * Cargos y abonos guardados: `{ concepto: monto }` con los montos como texto DECIMAL y solo los conceptos con valor (`{}` si no
   * tiene). `retencion_isr` es el MONTO de la retención, no la casilla (ver ajustesDeFactura). Solo lo devuelve el API a las
   * empresas con la hoja de Ferretería: sin la llave, la factura no tiene cargos ni abonos.
   */
  ajustes?: Record<string, number | string>
}

// ---------------------------------------------------------------------------
// Inventario — ajustes y libro de movimientos (/api/inventario)
//
// El ajuste es la CABECERA (motivo, nota, totales) y cada línea es un
// movimiento del libro, con la foto del saldo antes y después. `products.stock`
// es el saldo derivado: toda variación pasa por aquí.
// ---------------------------------------------------------------------------

/** Motivos de un ajuste. ANULACION la pone el sistema, no el usuario. */
export type MotivoAjuste =
  | 'CONTEO_FISICO' | 'ENTRADA' | 'INVENTARIO_INICIAL' | 'MERMA' | 'DANO' | 'ROBO'
  | 'DEVOLUCION' | 'ERROR_CAPTURA' | 'ANULACION' | 'OTRO'

export interface AjusteRow {
  id: number
  codigo: string
  fecha: string
  motivo: MotivoAjuste
  nota?: string | null
  warehouse_id: number
  almacen_nombre?: string | null
  total_lineas: number | string
  total_valor: number | string
  /** Ajuste que anuló a este (si tiene valor, este ajuste está anulado). */
  anulado_por_id?: number | null
  /** Este ajuste es la anulación de aquel. */
  anula_a_id?: number | null
}

/** Un movimiento del libro. Es también la línea de un ajuste. */
/** Estado de los productos que entran al reporte de valor. */
export type EstadoValorInv = 'activos' | 'inactivos' | 'todos'

export interface ValorInventarioParams {
  page?: number
  pageSize?: number
  query?: string
  warehouse_id?: number
  category_id?: number
  estado?: EstadoValorInv
  /** Corte AAAA-MM-DD. Vacío = hoy. */
  hasta?: string
}

/**
 * Una fila del reporte de valor: un producto a la fecha de corte. Los campos
 * numéricos ya vienen convertidos a number por getValorInventario, aunque la API
 * los mande como texto DECIMAL.
 */
export interface ValorInventarioRow {
  id: number
  sku: string
  nombre: string
  categoria: string
  almacen: string
  activo: boolean
  /**
   * Cantidades acumuladas hasta el corte, no número de movimientos. Pueden
   * traer hasta 3 decimales (kg, metro…): mostrarlas con fmtCantidad.
   */
  entradas: number
  salidas: number
  existencia: number
  costo_promedio: number
  /**
   * false => el costo mostrado es el de la ficha del producto, no un promedio
   * calculado: ese producto no tiene entradas registradas en el libro.
   */
  costo_ponderado: boolean
  valor_inventario: number
}

export interface ValorInventarioTotales {
  productos: number
  existencia: number
  valor: number
}

export interface MovimientoRow {
  id: number
  product_id: number
  producto_nombre?: string | null
  sku?: string | null
  warehouse_id: number
  tipo_movimiento: 'AJUSTE' | 'VENTA' | 'COMPRA' | 'DEVOLUCION' | string
  referencia_tipo?: string | null
  referencia_id?: number | null
  /**
   * Con signo: positivo suma al stock, negativo resta. DECIMAL(12,3): llega
   * como texto ("-2.500"); parsear con aNumero y mostrar con fmtCantidad.
   */
  cantidad: number | string
  cantidad_anterior: number | string
  cantidad_nueva: number | string
  costo_unitario: number | string
  valor_movimiento: number | string
  created_at: string
  /** Solo en el kardex: el ajuste que lo originó. */
  ajuste_codigo?: string | null
  motivo?: MotivoAjuste | null
}

export interface Ajuste extends AjusteRow {
  lineas: MovimientoRow[]
}

export interface CrearAjusteLinea {
  product_id: number
  tipo: 'INCREMENTO' | 'DISMINUCION'
  /**
   * Siempre positiva: el signo lo decide `tipo`. Hasta 3 decimales, y solo si
   * la unidad del producto admite fracciones.
   */
  cantidad: number
  /** Valoriza el movimiento. Si se omite, usa el costo del producto. */
  costo_unitario?: number
}

export interface CrearAjusteInput {
  motivo: MotivoAjuste
  nota?: string
  warehouse_id?: number
  lineas: CrearAjusteLinea[]
}
