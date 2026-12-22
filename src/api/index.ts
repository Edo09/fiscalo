// Punto de entrada del cliente API.
export * from './types'
export { createFacturaSchema } from './schemas/factura'
export { createGastoSchema } from './schemas/gasto'
export { ApiError, CODIGO_CLIENTE_SIN_ELEGIR, MSG_SESION_EXPIRADA } from './errores'
export { DEFAULT_USER_ID } from './config'
export {
  listFacturas,
  getFactura,
  listFacturasModificables,
  createFactura,
  reenviarFactura,
  previewFactura,
  getEstado,
  getDocumentBase64,
  getReciboFactura,
  type DocKind,
} from './facturas'
export {
  listFacturasSimples,
  getFacturaSimple,
  createFacturaSimple,
  updateFacturaSimple,
  deleteFacturaSimple,
  getFacturaSimplePdf,
  previewFacturaSimple,
  getReciboFacturaSimple,
  previewReciboFacturaSimple,
  getFacturaSimpleStats,
} from './facturasSimples'
export { listClients, getClient, createClient, updateClient, deleteClient } from './clients'
export { listAuditLogs, getAuditResumen, getAuditFacetas } from './auditoria'
export type { NewClientInput } from './clients'
export {
  listCotizaciones,
  getCotizacion,
  createCotizacion,
  updateCotizacion,
  deleteCotizacion,
  getCotizacionPdf,
  previewCotizacion,
} from './cotizaciones'
export {
  listConduces,
  getConduce,
  createConduce,
  updateConduce,
  deleteConduce,
  getConducePdf,
  previewConduce,
} from './conduces'
export { listProducts, getProduct, createProduct, updateProduct, deleteProduct, subirFotoProducto, quitarFotoProducto } from './products'
export { listProductsCatalogo, bulkUpdateProducts, bulkDeleteProducts } from './productosCatalogo'
export { listProveedores, getProveedor, createProveedor, updateProveedor, deleteProveedor } from './proveedores'
export { consultarRnc } from './rnc'
export type { ConsultaRnc } from './rnc'
export { listCategories, getCategory, createCategory, updateCategory, deleteCategory } from './categories'
export { listWarehouses, getWarehouse, createWarehouse, updateWarehouse, deleteWarehouse } from './warehouses'
export { listNcfRangos, registerNcfRango, updateNcfRango } from './ncf'
export { listEcfRecibidos, aprobarEcfRecibido } from './recepcion'
export { listUnidadesMedida } from './unidadesMedida'
export { listTiposBienesServicios } from './tiposBienesServicios'
export { listUbicaciones } from './ubicaciones'
export {
  listAjustes, getAjuste, crearAjuste, anularAjuste, listMovimientos, getValorInventario,
  getConfiguracionInventario, updateConfiguracionInventario,
} from './inventario'
export type { ConfiguracionInventario } from './inventario'
export { listUsers, getUser, createUser, updateUser, deleteUser } from './users'
export { listRoles, getRole, createRole, updateRole, deleteRole, assignUserRole } from './roles'
export { getStats, getAvisosEcf } from './stats'
export {
  getReporte606Preview, downloadReporte606,
  getReporte607Preview, downloadReporte607,
  getReporteVentas, downloadReporteVentas,
  type VentasParams,
} from './reportes'
export { getEmisor, updateEmisor } from './emisor'
export {
  getBranding,
  updateBranding,
  uploadBrandingLogo,
  deleteBrandingLogo,
  previewBranding,
  type BrandingInput,
} from './branding'
export { login, logout, type LoginResult } from './auth'
export {
  listGastos,
  getGasto,
  getGastoStats,
  getGastoEstado,
  getGastoXml,
  createGasto,
  emitirGasto,
  cambiarCondicionGasto,
  leerFacturaFoto,
  leerGastoFoto,
  type OpcionesLectura,
} from './gastos'
export {
  crearApiCobros,
  apiCobros,
  apiCobrosTenants,
  listCobros,
  getResumenCobros,
  getRecordatoriosCobros,
  getClienteCobros,
  getCobro,
  guardarConfigCobro,
  createCobro,
  updateCobro,
  registrarPagoCobro,
  cancelarCobro,
  reabrirCobro,
  registrarRecordatorioCobro,
  anularPagoCobro,
} from './cobros'
export type {
  ApiCobros, ListarCobrosParams, ConfigCobroInput, NuevoCobroInput, CambiosCobroInput, PagoInput, RecordatorioInput,
  PoliticaGeneralInput, ExcepcionPoliticaInput, SimulacionBloqueo,
} from './cobros'
export type {
  Cobro, CobroConPagos, CobroDetalle, ClienteCobro, PagoCobro, RecordatorioCobro, ConfigCobro, ResumenCobros,
  PanelCliente, RecordatoriosCobros, ItemRecordatorio, PagoResultado, CobroActualizado, RecordatorioResultado,
  PagoAnulado, EstadoCobro, MetodoPago, CanalRecordatorio, ClienteRecordatorio, MotivoSiguiente, TenantBuscado,
  ExclusionResultado, GrupoTenant, PagaResultado,
  NivelPago, PoliticaGeneral, ExcepcionPolitica, EmpresaPolitica, PoliticaCobros, ExcepcionResultado, AvisoPago,
} from './schemas/cobros'
export { apiCuentas } from './cuentas'
export type { ApiCuentas, ListarCuentasParams, ListarPagosParams, TerceroCuenta, AbonoInput, SaldoInput } from './cuentas'
export type {
  TipoCuenta, EstadoCuenta, MetodoAbono, Cuenta, AbonoCuenta, ListaCuentas, ResumenCuentas, ExtractoTercero,
  CuentaDetalle, AbonoResultado, CuentaResultado, Arranque, Pago, ListaPagos,
} from './schemas/cuentas'
export { getAvisoPago } from './avisoPago'
export { formatApiDate, dgiiLabel, isAceptado, isRechazo, isEnVuelo, formatMonthKey, mapFacturaRow, mapClientRow, mapProductRow, mapProductRowConRegla, mapProveedorRow, mapUserRow } from './mappers'
