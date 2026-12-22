import { useEffect, useState } from 'react'
import { Toaster } from 'sonner'
import { Sidebar } from '@/components/layout/Sidebar'
import { Navbar } from '@/components/layout/Navbar'
import { SearchPalette } from '@/components/layout/SearchPalette'
import { AvisoPagoBanner } from '@/features/avisoPago/AvisoPagoBanner'
import { DashboardView } from '@/features/dashboard/DashboardView'
import { InvoiceListView } from '@/features/invoices/InvoiceListView'
import { InvoiceDetailView } from '@/features/invoices/InvoiceDetailView'
import { InvoiceFormView } from '@/features/invoices/InvoiceFormView'
import { SimpleInvoiceListView } from '@/features/invoices/SimpleInvoiceListView'
import { SimpleInvoiceFormView } from '@/features/invoices/SimpleInvoiceFormView'
import { RecurringView } from '@/features/invoices/RecurringView'
import { EcfDashboardView } from '@/features/ecf/EcfDashboardView'
import { EcfTypeView } from '@/features/ecf/EcfTypeView'
import { ApproveEcfView } from '@/features/ecf/ApproveEcfView'
import { DgiiInboxView } from '@/features/ecf/DgiiInboxView'
import { ClientsView } from '@/features/clients/ClientsView'
import { CobrosTenantsView, CobrosView } from '@/features/cobros/CobrosView'
import { CuentasCobrarView, CuentasPagarView } from '@/features/cuentas/CuentasView'
import { PagosView } from '@/features/cuentas/PagosView'
import { CotizacionesView } from '@/features/cotizaciones/CotizacionesView'
import { CotizacionEditor } from '@/features/cotizaciones/formatos/CotizacionEditor'
import { ConducesView } from '@/features/conduces/ConducesView'
import { ConduceEditor } from '@/features/conduces/ConduceEditor'
import { useFormatoTenant } from '@/features/cotizaciones/formatos/useFormatoTenant'
import { PuntoVentaView } from '@/features/pos/PuntoVentaView'
import { usePosActivo } from '@/features/pos/usePosActivo'
import { ProductsView } from '@/features/products/ProductsView'
import { CategoriesView } from '@/features/categories/CategoriesView'
import { WarehousesView } from '@/features/warehouses/WarehousesView'
import { AdjustmentsView } from '@/features/inventory/AdjustmentsView'
import { InventoryValueView } from '@/features/inventory/InventoryValueView'
import { AdjustmentFormView } from '@/features/inventory/AdjustmentFormView'
import { ExpensesView } from '@/features/expenses/ExpensesView'
import { GastoFormView } from '@/features/expenses/GastoFormView'
import { PurchasesView } from '@/features/purchases/PurchasesView'
import { SuppliersView } from '@/features/suppliers/SuppliersView'
import { ReportsView } from '@/features/reports/ReportsView'
import { ReportesFiscalesView } from '@/features/reports/ReportesFiscalesView'
import { Reporte606View } from '@/features/reports/Reporte606View'
import { Reporte607View } from '@/features/reports/Reporte607View'
import { VentasView } from '@/features/reports/VentasView'
import { TreasuryView } from '@/features/treasury/TreasuryView'
import { UsersView } from '@/features/users/UsersView'
import { AuditLogView } from '@/features/audit/AuditLogView'
import { SettingsView } from '@/features/settings/SettingsView'
import { NotificationsView } from '@/features/notifications/NotificationsView'
import { LoginView } from '@/features/auth/LoginView'
import { BorradorAbrir } from '@/features/borradores/BorradorAbrir'
import { SalidaSinGuardarModal } from '@/features/borradores/SalidaSinGuardarModal'
import { useSession, getToken, setSession } from '@/stores/auth'
import { me } from '@/api/auth'
import { useHistoryNav } from '@/hooks/useHistoryNav'
import {
  claveBorrador, claveEditorConduce, claveFormularioAjuste, claveFormularioFactura, debeSalirDeVista, isAjustePrefill,
  isBorradorRef, isClienteCobrosRef, isCotizacionRef, isFacturaPrefill, isFacturaSimplePrefill, isFacturaSimpleRef,
  isGastoCreado, isNuevoSignal, navTopFor, payloadConduce, type Nav, type ViewId,
} from '@/config/navigation'
import type { EcfTipo, Factura } from '@/types/domain'

/* ============================================================
   FISCALO — App shell (sidebar + navbar + ruteo)
   ============================================================ */

// Apariencia fija del prototipo (en producción saldría de Configuración).
// Sin `as const`: las propiedades son `string`, así las comparaciones siguen siendo válidas.
// accent: 'brand' = el turquesa del logo (los tokens de :root). Hay variantes: 'blue' (el de antes), 'green', 'violet', 'teal'.
const THEME = { accent: 'brand', sidebarStyle: 'espaciado', dashLayout: 'completo', density: 'comodo' }

type ThemeMode = 'light' | 'dark'

// Vistas que necesitan un payload en memoria (la factura abierta, el tipo e-CF).
// `view` se persiste pero el payload NO, asi que al reabrir la pestana quedarian
// en blanco ('No hay factura seleccionada') con el menu marcando su grupo, que
// se lee como "el listado salio vacio". Se cae al listado correspondiente.
// Mismo criterio al volver con "atras" a una de ellas despues de una recarga.
const VIEW_SIN_PAYLOAD: Partial<Record<ViewId, ViewId>> = {
  'factura-ver': 'facturas',
  'factura-simple-editar': 'facturas-simples',
  'ecf-tipo': 'ecf',
  // Recargar sobre una cotizacion en edicion mostraria un formulario en blanco
  // que parece listo para guardar: se vuelve al listado, que deja claro que lo
  // que se estaba escribiendo ya no esta.
  'cotizacion-nueva': 'cotizaciones',
  // Mismo criterio para un conduce: sin su payload no se sabe cuál era.
  'conduce-editar': 'conduces',
}

function restoreView(): ViewId {
  const guardada = localStorage.getItem('fiscalo.view') as ViewId | null
  if (!guardada) return 'dashboard'
  return VIEW_SIN_PAYLOAD[guardada] ?? guardada
}

/**
 * Vista que llegó sin su payload: no pinta nada y vuelve a `destino` sin
 * apilar. Desde un efecto: navegar mientras se pinta no está permitido.
 */
function SinPayload({ nav, destino }: { nav: Nav; destino: ViewId }) {
  useEffect(() => { nav(destino, null, { replace: true }) }, [nav, destino])
  return null
}

function App() {
  // Puerta de autenticación: sin sesión se muestra el login; con sesión, el shell.
  const { authenticated } = useSession()
  return authenticated ? <AppShell /> : <LoginView />
}

function AppShell() {
  const { user } = useSession()
  // Formato de cotización del tenant: decide lo que es de un solo formato (los
  // conduces de Ferretería) en el sidebar, el buscador y la redirección de
  // abajo. null mientras branding no responde.
  const { formato } = useFormatoTenant()
  // POS activo en la empresa (branding.pos_enabled): decide si se ve Punto de
  // venta en el sidebar, el buscador y la redirección. null mientras no se sabe.
  const posActivo = usePosActivo()
  const [theme, setTheme] = useState<ThemeMode>(() => (localStorage.getItem('fiscalo.theme') as ThemeMode) || 'light')
  const [mobileNav, setMobileNav] = useState(false)
  const [search, setSearch] = useState(false)

  // Vista actual enlazada al historial del navegador: atrás/adelante se mueven
  // entre vistas de la app. Cualquier cambio de vista, venga de un clic o del
  // navegador, cierra el menú móvil y la búsqueda y sube el scroll.
  const { view, payload, nav, salidaPendiente, confirmarSalida } = useHistoryNav({
    inicial: restoreView,
    sinPayload: VIEW_SIN_PAYLOAD,
    onCambio: () => {
      setMobileNav(false)
      setSearch(false)
      const c = document.querySelector('.content')
      if (c) c.scrollTop = 0
    },
  })

  // Un cambio de vista detenido no pasa por onCambio, y el menú móvil (z-index
  // por encima de los modales) taparía la pregunta. Solo el menú: subir el
  // scroll perdería el sitio en el formulario si el usuario se queda.
  useEffect(() => { if (salidaPendiente) setMobileNav(false) }, [salidaPendiente])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('fiscalo.theme', theme)
  }, [theme])
  useEffect(() => { localStorage.setItem('fiscalo.view', view) }, [view])
  useEffect(() => { document.documentElement.setAttribute('data-accent', THEME.accent) }, [])

  // Refresca rol/permisos vivos desde el backend al montar (sin re-login), así el
  // menú refleja cambios de rol. Best-effort: si falla, se conserva la sesión actual.
  useEffect(() => {
    const token = getToken()
    if (!token) return
    me().then((u) => setSession(token, u)).catch(() => {})
  }, [])

  const sbClass = THEME.sidebarStyle === 'contraste' ? ' sb-contrast' : THEME.sidebarStyle === 'compacto' ? ' sb-compact' : ''

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch(true) }
      if (e.key === 'Escape') setSearch(false)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  // Item del menú de la vista actual: las subvistas (formularios, detalles)
  // marcan el de su grupo y heredan su permiso (ver SUBVISTA_DE en navigation).
  const activeTop = navTopFor(view)

  // Si el rol no puede ver la vista actual, volver al dashboard (evita quedar
  // en una página que el backend va a rechazar con 403). Mismo criterio que el
  // sidebar: fail-open sin permisos, lo soloAdmin no (ver puedeVerItem).
  // Reemplaza en vez de apilar: si no, "atrás" volvería a la vista prohibida y
  // la redirección se repetiría, dejando al usuario atrapado. Forzada: el
  // efecto no se repite, y un aviso de "sin guardar" la cancelaría para siempre
  // (sin el módulo, lo escrito tampoco se podría guardar).
  // Lo de un formato espera a saberlo: con el formato en null (branding
  // cargando o con error) no se redirige, o recargar sobre Conduces mandaría
  // al dashboard antes de tiempo. Sabido y distinto, se sale (ver debeSalirDeVista).
  useEffect(() => {
    if (debeSalirDeVista(user, activeTop, formato, posActivo)) nav('dashboard', null, { replace: true, forzar: true })
  }, [activeTop, user, nav, formato, posActivo])

  const renderView = () => {
    switch (view) {
      case 'dashboard': return <DashboardView nav={nav} variant={THEME.dashLayout === 'enfoque' ? 'focus' : 'balanced'} />
      case 'facturas': return <InvoiceListView nav={nav} />
      // Cada borrador (una cotización convertida, un conduce) tiene su key: el formulario
      // toma el borrador solo al montarse y sus líneas son estado propio. Pasar de una
      // factura convertida a Nueva > Factura (o a la conversión de otro documento) monta un
      // formulario limpio; si no, quedarían las líneas del documento anterior, y en un
      // conduce, sin su bloqueo del precio 0. Una nueva en blanco conserva la key 'nueva': el
      // menú Nueva no le borra lo escrito (ver claveFormularioFactura). Un borrador guardado en este equipo se abre con
      // BorradorAbrir, que lo lee una sola vez, con su propia key (claveBorrador).
      case 'factura-nueva': {
        if (isBorradorRef(payload) && payload.tipo === 'factura_ecf') {
          return (
            <BorradorAbrir key={claveBorrador(payload)} kind="factura_ecf" id={payload.id} nav={nav} listado="facturas">
              {(abierto) => <InvoiceFormView nav={nav} borradorGuardado={abierto} />}
            </BorradorAbrir>
          )
        }
        const prefill = isFacturaPrefill(payload) ? payload : null
        return <InvoiceFormView key={claveFormularioFactura(prefill)} nav={nav} prefill={prefill} />
      }
      case 'factura-ver': return <InvoiceDetailView factura={payload as Factura | null} nav={nav} />
      case 'facturas-simples': return <SimpleInvoiceListView nav={nav} />
      // Con key: pasar de una factura a otra (o de nueva a editar) monta un
      // formulario limpio en vez de heredar el cliente y el aviso de salida del anterior.
      // El borrador de una cotización o de un conduce convertido solo llega a la factura
      // NUEVA, con su propia key (la misma regla que la e-CF): no se mezcla con una nueva en
      // blanco ni con otra conversión. Un borrador guardado en este equipo se abre con BorradorAbrir, que lo lee una sola
      // vez, con su propia key (claveBorrador).
      case 'factura-simple-nueva': {
        if (isBorradorRef(payload) && payload.tipo === 'factura_simple') {
          return (
            <BorradorAbrir key={claveBorrador(payload)} kind="factura_simple" id={payload.id} nav={nav} listado="facturas-simples">
              {(abierto) => <SimpleInvoiceFormView nav={nav} facturaId={null} borradorGuardado={abierto} />}
            </BorradorAbrir>
          )
        }
        const prefill = isFacturaSimplePrefill(payload) ? payload : null
        return (
          <SimpleInvoiceFormView key={claveFormularioFactura(prefill)} nav={nav} facturaId={null} prefill={prefill} />
        )
      }
      case 'factura-simple-editar': {
        const id = isFacturaSimpleRef(payload) ? payload.id : null
        return <SimpleInvoiceFormView key={id ?? 'sin-id'} nav={nav} facturaId={id} />
      }
      case 'recurrentes': return <RecurringView nav={nav} />
      case 'cotizaciones': return <CotizacionesView nav={nav} />
      // El editor elige el formulario del formato (Gratex, Ferretería…). Con
      // key: pasar de una cotización a otra, o a una nueva, monta un editor
      // limpio en vez de heredar las líneas y el aviso de salida del anterior.
      // Un borrador guardado en este equipo (de cualquier formato de cotización) se abre en el editor, que lo lee una sola vez
      // en el formulario del formato de la empresa, con su propia key (claveBorrador).
      case 'cotizacion-nueva': {
        const id = isCotizacionRef(payload) ? payload.id : null
        const borrador = isBorradorRef(payload) && payload.tipo.startsWith('cotizacion_') ? payload : null
        return (
          <CotizacionEditor
            key={borrador != null ? claveBorrador(borrador) : (id ?? 'nueva')}
            nav={nav}
            cotizacionId={id}
            borradorId={borrador?.id ?? null}
          />
        )
      }
      // Solo Ferretería: la vista espera al formato, y App saca de aquí a otro (debeSalirDeVista).
      case 'conduces': return <ConducesView nav={nav} />
      case 'punto-venta': return <PuntoVentaView />
      // El conduce de un payload (uno guardado, uno nuevo desde una cotización,
      // o uno nuevo en blanco: { kind: 'nuevo' }). Con key por documento: pasar
      // de uno a otro monta un editor limpio. Sin payload (no debería pasar:
      // VIEW_SIN_PAYLOAD cubre la recarga) no se sabe cuál era: al listado.
      case 'conduce-editar': {
        const p = payloadConduce(payload)
        if (!p) return <SinPayload nav={nav} destino="conduces" />
        return <ConduceEditor key={claveEditorConduce(p)} nav={nav} payload={p} />
      }
      case 'clientes': return <ClientsView nav={nav} />
      // Cobros: "Nueva > Cobro" abre el alta; "Cobros" desde la ficha de un cliente abre el panel de ese cliente.
      // senalNuevo = el objeto mismo del payload (no un booleano): el menú manda uno nuevo en cada clic y así el alta se
      // abre cada vez, no solo la primera.
      case 'cobros': return <CobrosView senalNuevo={isNuevoSignal(payload) ? payload : null} clienteInicial={isClienteCobrosRef(payload) ? payload.clientId : null} />
      // Cobros de tenants: lo que la plataforma le cobra a sus empresas. Solo cuentas de soporte (acceso global): el item
      // del menú no se muestra a otros, debeSalirDeVista saca a quien llegue por otro camino, y el servidor responde 403.
      case 'cobros-tenants': return <CobrosTenantsView />
      case 'productos': return <ProductsView nav={nav} />
      case 'categorias': return <CategoriesView />
      case 'almacenes': return <WarehousesView />
      case 'ajustes': return <AdjustmentsView nav={nav} />
      case 'inventario-valor': return <InventoryValueView />
      // Con prefill (el aviso de existencia de una factura): las líneas de lo que falta, ya
      // puestas. Con key por prefill, como los borradores de factura: el formulario las toma
      // solo al montarse. Sin prefill, la key fija 'nuevo': "Crear ajuste" no borra lo escrito.
      case 'ajuste-nuevo': {
        const prefill = isAjustePrefill(payload) ? payload : null
        return <AdjustmentFormView key={claveFormularioAjuste(prefill)} nav={nav} prefill={prefill} />
      }
      case 'ecf': return <EcfDashboardView nav={nav} />
      case 'ecf-tipo': return <EcfTypeView tipo={payload as EcfTipo | null} nav={nav} />
      case 'aprobar-ecf': return <ApproveEcfView />
      case 'bandeja-dgii': return <DgiiInboxView nav={nav} />
      // Registrar un gasto o una compra: una página, no un modal. Las dos montan el mismo componente, así que cada una lleva
      // su key: sin ella, pasar de una a la otra (Nueva > Compra estando en Registrar gasto) reusaría el estado de la
      // primera (tipo, líneas) con la categoría de la segunda.
      case 'gasto-nuevo': return <GastoFormView key="gasto-nuevo" categoria="gastos_menores" nav={nav} />
      case 'compra-nueva': return <GastoFormView key="compra-nueva" categoria="facturas_proveedores" nav={nav} />
      // `creado`: lo que acaba de guardar esa página; el listado abre su detalle (solo al montarse).
      case 'gastos': return <ExpensesView nav={nav} creado={isGastoCreado(payload) ? payload.gasto : null} />
      case 'compras': return <PurchasesView nav={nav} creado={isGastoCreado(payload) ? payload.gasto : null} />
      case 'proveedores': return <SuppliersView />
      case 'por-cobrar': return <CuentasCobrarView />
      case 'por-pagar': return <CuentasPagarView />
      case 'pagos': return <PagosView />
      case 'tesoreria': return <TreasuryView />
      case 'reportes': return <ReportsView nav={nav} />
      case 'reportes-fiscales': return <ReportesFiscalesView nav={nav} />
      case 'reportes-606': return <Reporte606View nav={nav} />
      case 'reportes-607': return <Reporte607View nav={nav} />
      case 'reportes-ventas': return <VentasView nav={nav} />
      case 'usuarios': return <UsersView />
      case 'bitacora': return <AuditLogView nav={nav} />
      case 'configuracion': return <SettingsView />
      case 'notificaciones': return <NotificationsView />
      default: return <DashboardView nav={nav} />
    }
  }

  return (
    <div className={'app' + (THEME.density === 'compacto' ? ' density-compact' : '')}>
      <Sidebar
        nav={nav}
        activeTop={activeTop}
        sbClass={sbClass}
        mobileOpen={mobileNav}
        onCloseMobile={() => setMobileNav(false)}
        formato={formato}
        posActivo={posActivo}
      />

      <div className="main-col">
        <Navbar
          nav={nav}
          theme={theme}
          onToggleTheme={() => setTheme(theme === 'light' ? 'dark' : 'light')}
          onOpenSearch={() => setSearch(true)}
          onOpenMobileNav={() => setMobileNav(true)}
          confirmarSalida={confirmarSalida}
        />
        {/* El aviso de la mensualidad por vencer o vencida: bajo la barra y fuera del contenido, así se queda a la vista al desplazarse. */}
        <AvisoPagoBanner />
        <div className="content">{renderView()}</div>
      </div>

      {search && <SearchPalette nav={nav} formato={formato} posActivo={posActivo} onClose={() => setSearch(false)} />}
      {/* key: cada pregunta es un Modal nuevo. El Modal fija su Escape al montar,
          y uno reciclado cerraría con las acciones del diálogo anterior. */}
      {salidaPendiente && <SalidaSinGuardarModal key={salidaPendiente.id} salida={salidaPendiente} />}
      <Toaster theme={theme} position="top-right" richColors closeButton />
    </div>
  )
}

export default App
