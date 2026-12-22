// Navegación de la aplicación: vistas, grupos del sidebar y títulos.
//
// Imports de valor SOLO por ruta relativa con .ts: así
// scripts/test-nav-formato.ts carga este archivo con `node` tal cual. Lo de
// '@/…' va solo como `import type`, que Node borra.
import type { IconName } from '@/components/ui/Icon'
import type { Factura, EcfTipo, FacturaPrefill, FacturaSimplePrefill } from '@/types/domain'
import type { FormatoId } from '@/features/cotizaciones/formatos'
import type { GastoRow } from '@/api'
import type { BorradorKind } from '../lib/borradores.ts'
import { esRolAdmin, hasModule } from './permissions.ts'

export type ViewId =
  | 'dashboard'
  | 'notificaciones'
  | 'facturas'
  | 'factura-nueva'
  | 'factura-ver'
  | 'facturas-simples'
  | 'factura-simple-nueva'
  | 'factura-simple-editar'
  | 'recurrentes'
  | 'cotizaciones'
  | 'cotizacion-nueva'
  | 'conduces'
  | 'punto-venta'
  | 'conduce-editar'
  | 'clientes'
  | 'cobros'
  | 'cobros-tenants'
  | 'productos'
  | 'categorias'
  | 'almacenes'
  | 'inventario-valor'
  | 'ajustes'
  | 'ajuste-nuevo'
  | 'ecf'
  | 'ecf-tipo'
  | 'aprobar-ecf'
  | 'bandeja-dgii'
  | 'gastos'
  | 'gasto-nuevo'
  | 'compras'
  | 'compra-nueva'
  | 'proveedores'
  | 'por-cobrar'
  | 'por-pagar'
  | 'pagos'
  | 'tesoreria'
  | 'reportes'
  | 'reportes-fiscales'
  | 'reportes-ventas'
  | 'reportes-606'
  | 'reportes-607'
  | 'usuarios'
  | 'bitacora'
  | 'configuracion'

/**
 * Señal del botón "Nueva" del navbar: abre el formulario de alta al llegar a la
 * vista. También es el payload de `conduce-editar` para un conduce nuevo sin
 * cotización (botón "Nuevo conduce" de Conduces): ahí es el destino mismo, el
 * formulario en blanco (ver payloadConduce y payloadAlVolver).
 */
export interface NuevoSignal { kind: 'nuevo' }

/** Referencia a una factura simple para abrirla en su formulario de edición. */
export interface FacturaSimpleRef { kind: 'factura-simple'; id: number }

/** Referencia a una cotización para abrirla en su editor. */
export interface CotizacionRef { kind: 'cotizacion'; id: number }

/** Referencia a un conduce guardado para abrirlo en su formulario. */
export interface ConduceRef { kind: 'conduce'; id: number }

/** Conduce nuevo a partir de una cotización de Ferretería (botón "Conduce"). */
export interface ConduceDesdeCotizacion { kind: 'conduce-desde-cotizacion'; cotizacionId: number }

/**
 * Referencia a un borrador guardado en este equipo (ver lib/borradores) para
 * abrirlo en el formulario de su documento: lo que manda la fila "(Borrador)" de
 * un listado. `tipo` es el cubo del almacén y `id` el del borrador dentro de él;
 * con los dos el formulario lo vuelve a leer al montarse. No es una vista nueva:
 * el borrador es el documento mismo (ver payloadAlVolver), y se manda a la vista
 * del formulario en blanco de ese documento.
 */
export interface BorradorRef { kind: 'borrador-guardado'; tipo: BorradorKind; id: string }

/** Abre Cobros con el panel de ese cliente (botón "Cobros" de la ficha del cliente). */
export interface ClienteCobrosRef { kind: 'cliente-cobros'; clientId: number }

/**
 * Ajuste de inventario con las líneas ya puestas: lo que el aviso de existencia
 * de una factura manda a `ajuste-nuevo` (botón "Ir a Ajuste de inventario"). Cada
 * línea trae el producto y la cantidad que le falta a la venta; el formulario
 * trae el resto (nombre, existencia, costo) del producto mismo. Solo las líneas:
 * al guardar o cancelar el ajuste se va al listado de Ajustes, no de vuelta a la
 * venta (spec control de existencias, C16).
 */
export interface AjustePrefill {
  kind: 'ajuste-prefill'
  lineas: { productId: number; cantidad: number }[]
}

/**
 * El gasto o la compra que acaba de guardar el formulario de registro (GastoFormView): lo que manda al listado para
 * abrir su detalle (ahí está el estado ante la DGII y, si hace falta, el aviso de qué pasó). Es de un solo uso: al volver
 * con atrás/adelante NO se repite (ver payloadAlVolver), o el detalle de algo ya registrado se reabriría solo.
 */
export interface GastoCreado { kind: 'gasto-creado'; gasto: GastoRow }

export type NavPayload =
  | Factura | EcfTipo | FacturaPrefill | FacturaSimplePrefill | NuevoSignal | FacturaSimpleRef | CotizacionRef
  | ConduceRef | ConduceDesdeCotizacion | AjustePrefill | ClienteCobrosRef | BorradorRef | GastoCreado | null

/** ¿El payload es un borrador de factura (conversión de cotización)? */
export function isFacturaPrefill(p: NavPayload): p is FacturaPrefill {
  return p != null && (p as FacturaPrefill).kind === 'factura-prefill'
}

/** ¿El payload es un borrador de factura simple (conversión de cotización de Ferretería)? */
export function isFacturaSimplePrefill(p: unknown): p is FacturaSimplePrefill {
  return p != null && (p as FacturaSimplePrefill).kind === 'factura-simple-prefill'
}

/**
 * La `key` con que App monta el formulario de factura (e-CF o simple) para un
 * borrador. Cada borrador monta un formulario limpio: el formulario toma el
 * borrador solo al montarse (sus líneas son estado propio), así que sin una key
 * distinta, ir de una factura convertida a Nueva > Factura, o de una conversión
 * a otra, dejaría lo de la primera. El origen se identifica por su tipo
 * (`origenTipo`; ausente = cotización) y su código (COT-…, CON-… o #id), que no
 * se repiten entre documentos: dos orígenes distintos nunca comparten key.
 * Sin borrador la key es siempre 'nueva': Nueva > Factura no borra lo que ya se
 * escribió en un formulario en blanco.
 */
export function claveFormularioFactura(borrador: { origenTipo?: 'conduce'; origen?: string } | null): string {
  return borrador ? `${borrador.origenTipo ?? 'cotizacion'}-${borrador.origen ?? ''}` : 'nueva'
}

/** ¿El payload apunta a una factura simple? */
export function isFacturaSimpleRef(p: NavPayload): p is FacturaSimpleRef {
  return p != null && (p as FacturaSimpleRef).kind === 'factura-simple'
}

/** ¿El payload apunta a una cotización existente? */
export function isCotizacionRef(p: NavPayload): p is CotizacionRef {
  return p != null && (p as CotizacionRef).kind === 'cotizacion'
}

/** ¿El payload apunta a un conduce guardado? */
export function isConduceRef(p: unknown): p is ConduceRef {
  return p != null && (p as ConduceRef).kind === 'conduce'
}

/** ¿El payload pide abrir Cobros en el panel de un cliente? */
export function isClienteCobrosRef(p: unknown): p is ClienteCobrosRef {
  return p != null && (p as ClienteCobrosRef).kind === 'cliente-cobros'
    && Number.isInteger((p as ClienteCobrosRef).clientId) && (p as ClienteCobrosRef).clientId > 0
}

/** ¿El payload pide un conduce nuevo desde una cotización? */
export function isConduceDesdeCotizacion(p: unknown): p is ConduceDesdeCotizacion {
  return p != null && (p as ConduceDesdeCotizacion).kind === 'conduce-desde-cotizacion'
}

/**
 * ¿El payload apunta a un borrador guardado en este equipo? Se valida la forma
 * entera: el kind, un tipo de texto y un id de texto que no esté vacío (un id
 * vacío no apunta a ningún borrador). El tipo solo se comprueba como texto: la
 * lista de tipos es de lib/borradores, que aquí entra solo como tipo.
 */
export function isBorradorRef(p: unknown): p is BorradorRef {
  if (p === null || typeof p !== 'object') return false
  const { kind, tipo, id } = p as { kind?: unknown; tipo?: unknown; id?: unknown }
  return kind === 'borrador-guardado' && typeof tipo === 'string' && typeof id === 'string' && id !== ''
}

/** Arma la referencia a un borrador guardado: el payload que manda la fila "(Borrador)" de un listado a su formulario. */
export function borradorRef(tipo: BorradorKind, id: string): BorradorRef {
  return { kind: 'borrador-guardado', tipo, id }
}

/**
 * La `key` con que App monta el formulario de un borrador guardado: una por
 * borrador (`b-<tipo>-<id>`). El formulario toma el borrador solo al montarse
 * (después sus líneas son estado propio), así que sin una key distinta, pasar de
 * un borrador a otro dejaría lo del primero. Los tipos no llevan guion (los ids
 * sí), así que dos borradores distintos nunca comparten key.
 */
export function claveBorrador(p: BorradorRef): string {
  return `b-${p.tipo}-${p.id}`
}

/**
 * ¿El payload es un ajuste con líneas ya puestas? Se valida la forma entera
 * (productos enteros positivos y cantidades mayores que 0): el formulario de
 * Ajuste las usa tal cual para pedir cada producto al API, y un ajuste de 0 no
 * es válido. Lo que no cumpla se trata como un ajuste en blanco.
 */
export function isAjustePrefill(p: unknown): p is AjustePrefill {
  if (p === null || typeof p !== 'object' || (p as AjustePrefill).kind !== 'ajuste-prefill') return false
  const lineas: unknown = (p as AjustePrefill).lineas
  return Array.isArray(lineas) && lineas.every((l: unknown) => {
    if (l === null || typeof l !== 'object') return false
    const { productId, cantidad } = l as { productId?: unknown; cantidad?: unknown }
    return typeof productId === 'number' && Number.isInteger(productId) && productId > 0
      && typeof cantidad === 'number' && Number.isFinite(cantidad) && cantidad > 0
  })
}

/**
 * La `key` con que App monta el formulario de Ajuste: una por borrador, porque el
 * formulario toma las líneas del prefill solo al montarse (después son estado
 * propio). Dos prefills con las mismas líneas son el mismo borrador (misma key,
 * como en mismoDestino); un ajuste en blanco es siempre 'nuevo', así que abrir
 * "Crear ajuste" de nuevo no borra lo que ya se escribió.
 */
export function claveFormularioAjuste(prefill: AjustePrefill | null): string {
  return prefill ? `prefill-${prefill.lineas.map((l) => `${l.productId}x${l.cantidad}`).join(',')}` : 'nuevo'
}

/** ¿El payload pide abrir el formulario de "nuevo" (desde el botón Nueva)? */
export function isNuevoSignal(p: NavPayload): p is NuevoSignal {
  return p != null && (p as NuevoSignal).kind === 'nuevo'
}

/**
 * ¿El payload es el gasto o la compra recién guardados? Se valida lo que el listado necesita para abrir el detalle: el
 * kind y una fila con `id` numérico; sin eso no hay qué abrir y el payload se trata como ninguno.
 */
export function isGastoCreado(p: NavPayload): p is GastoCreado {
  if (p === null || typeof p !== 'object' || (p as GastoCreado).kind !== 'gasto-creado') return false
  const gasto: unknown = (p as GastoCreado).gasto
  return gasto !== null && typeof gasto === 'object' && typeof (gasto as { id?: unknown }).id === 'number'
}

/**
 * Lo que `conduce-editar` sabe abrir: un conduce guardado, uno nuevo desde una
 * cotización, uno nuevo en blanco, o un borrador de conduce guardado en este equipo.
 */
export type PayloadConduce = ConduceRef | ConduceDesdeCotizacion | NuevoSignal | BorradorRef

/**
 * El payload de `conduce-editar`, o null si no es de un conduce (App vuelve
 * entonces al listado: sin payload no se sabe qué conduce era). Un borrador
 * guardado solo cuenta si es de un conduce: el de una factura o una cotización
 * no abre este editor.
 */
export function payloadConduce(p: NavPayload): PayloadConduce | null {
  if (isBorradorRef(p)) return p.tipo === 'conduce' ? p : null
  return isConduceRef(p) || isConduceDesdeCotizacion(p) || isNuevoSignal(p) ? p : null
}

/**
 * La `key` con que App monta el editor de conduces: una por documento, para que
 * pasar de uno a otro monte un editor limpio. Un conduce nuevo en blanco es
 * siempre el mismo documento: dos señales "nuevo" distintas dan la misma key. Un
 * borrador guardado es un documento más, con la key de claveBorrador.
 */
export function claveEditorConduce(p: PayloadConduce): string {
  if (isBorradorRef(p)) return claveBorrador(p)
  return isConduceRef(p) ? `c-${p.id}` : isConduceDesdeCotizacion(p) ? `q-${p.cotizacionId}` : 'nuevo'
}

/**
 * Dos destinos muestran lo mismo. Los payloads se comparan por lo que abren y
 * no por identidad: cada clic en una factura arma un objeto nuevo, y "atrás" a
 * otra entrada de la misma factura no es salir de ella. Dos señales "nuevo" de
 * `conduce-editar` son el mismo formulario en blanco; en las demás vistas
 * (Cobros) la señal solo se compara por identidad, como siempre.
 */
export function mismoDestino(v1: ViewId, p1: NavPayload, v2: ViewId, p2: NavPayload): boolean {
  if (v1 !== v2) return false
  if (p1 === p2) return true
  if (isFacturaSimpleRef(p1) && isFacturaSimpleRef(p2)) return p1.id === p2.id
  if (isCotizacionRef(p1) && isCotizacionRef(p2)) return p1.id === p2.id
  if (isConduceRef(p1) && isConduceRef(p2)) return p1.id === p2.id
  if (isConduceDesdeCotizacion(p1) && isConduceDesdeCotizacion(p2)) return p1.cotizacionId === p2.cotizacionId
  if (isClienteCobrosRef(p1) && isClienteCobrosRef(p2)) return p1.clientId === p2.clientId
  // Dos referencias al mismo borrador guardado (mismo tipo y mismo id) abren lo mismo.
  if (isBorradorRef(p1) && isBorradorRef(p2)) return p1.tipo === p2.tipo && p1.id === p2.id
  // Dos ajustes con las mismas líneas (mismo producto y cantidad, en el mismo orden) abren lo mismo.
  if (isAjustePrefill(p1) && isAjustePrefill(p2)) {
    return p1.lineas.length === p2.lineas.length
      && p1.lineas.every((l, i) => l.productId === p2.lineas[i].productId && l.cantidad === p2.lineas[i].cantidad)
  }
  if (v1 === 'conduce-editar' && isNuevoSignal(p1) && isNuevoSignal(p2)) return true
  return false
}

/**
 * El payload con que se reabre una entrada del historial al volver "atrás" o
 * "adelante". La señal "nuevo" abre el formulario de alta al llegar a la vista
 * (Nueva > Cobro) y no se repite al volver: cae a null. En `conduce-editar` es
 * el documento mismo (el conduce en blanco), y sin ella volver a esa entrada
 * mostraría el listado. La referencia a un borrador guardado también es el
 * documento mismo: vuelve tal cual, en cualquier vista. El gasto recién registrado (`gasto-creado`) es un aviso de un
 * solo uso, en cualquier vista: no se repite al volver, o atrás/adelante reabriría el detalle de algo ya registrado.
 */
export function payloadAlVolver(view: ViewId, guardado: NavPayload): NavPayload {
  if (isGastoCreado(guardado)) return null
  return isNuevoSignal(guardado) && view !== 'conduce-editar' ? null : guardado
}

export interface NavOptions {
  /**
   * Reemplaza la entrada actual del historial en vez de apilar una nueva. Para
   * redirecciones: tras guardar o borrar, "atrás" no debe volver al formulario
   * ya enviado; y una vista sin permiso no debe quedar detrás, o "atrás"
   * volvería a ella y redirigiría otra vez.
   */
  replace?: boolean
  /**
   * Sale aunque la vista tenga algo sin guardar, sin preguntar (ver
   * hooks/useAvisoSalida). Para cuando quedarse no es opción: una vista sin
   * permiso tampoco podría guardar.
   */
  forzar?: boolean
}

/** Cambia de vista, con un payload opcional (factura, tipo e-CF…). Cada cambio
    queda en el historial del navegador (ver hooks/useHistoryNav). */
export type Nav = (view: ViewId, payload?: NavPayload, opts?: NavOptions) => void

export type BadgeTone = 'danger' | 'warn'

export interface NavItem {
  id: ViewId
  label: string
  icon: IconName
  badge?: number
  badgeTone?: BadgeTone
  /** Módulo RBAC requerido para ver este item (del catálogo en config/permissions).
      Sin `module` => siempre visible. Ver hasModule() / docs/roles-permisos.md. */
  module?: string
  /** Solo para el rol admin (por nombre de rol, no por módulo). Ver esRolAdmin(). */
  soloAdmin?: boolean
  /**
   * Solo para las cuentas de soporte (users.acceso_global, ver features/auth/accesoGlobal). No es fail-open: sin
   * `acceso_global: true` en la sesión no se muestra, ni con rol admin ni con todos los módulos. El servidor lo exige
   * igual (api-gratex: /api/cobros-tenants responde 403 a quien no lo tiene).
   */
  soloAccesoGlobal?: boolean
  /**
   * Solo para los tenants con este formato de cotización (los conduces son de
   * Ferretería). Además de `module`, no en vez de él. Ver puedeVerItem().
   */
  formato?: FormatoId
  /**
   * Solo si la empresa tiene el POS activo (branding.pos_enabled, master
   * tenants.pos_enabled). Además de `module`, no en vez de él. Igual que
   * `formato`, no es fail-open: mientras no se sabe, no se muestra.
   */
  requierePos?: boolean
}

export interface NavGroup {
  group: string
  items: NavItem[]
}

export const NAV: NavGroup[] = [
  {
    group: 'Principal',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: 'layout-dashboard' },
      // 'notificaciones' (Centro de notificaciones) oculto hasta implementarlo.
    ],
  },
  {
    group: 'Ventas',
    items: [
      { id: 'facturas', label: 'Facturación', icon: 'file-text', module: 'facturas' },
      { id: 'facturas-simples', label: 'Facturas simples', icon: 'file', module: 'facturas-simples' },
      { id: 'cotizaciones', label: 'Cotizaciones', icon: 'file-plus', module: 'cotizaciones' },
      // Solo Ferretería: el conduce sale de sus cotizaciones (spec conduces 5.1).
      // El permiso es el de Cotizaciones; el formato lo dice branding (puedeVerItem).
      { id: 'conduces', label: 'Conduces', icon: 'truck', module: 'cotizaciones', formato: 'ferreteria' },
      // POS (api-gratex docs/specs/pos.md M1): empleados con PIN, cajas y equipos.
      // El POS solo vende; esto se administra aqui. Solo con el POS activo.
      { id: 'punto-venta', label: 'Punto de venta', icon: 'printer', module: 'pos', requierePos: true },
      { id: 'clientes', label: 'Clientes', icon: 'users', module: 'clients' },
      // Cuentas por cobrar por cliente (api-gratex docs/modules/cobros.md): módulo RBAC propio.
      { id: 'cobros', label: 'Cobros', icon: 'wallet', module: 'cobros' },
    ],
  },
  {
    group: 'Inventario',
    items: [
      { id: 'productos', label: 'Productos y servicios', icon: 'package', module: 'products' },
      { id: 'categorias', label: 'Categorías', icon: 'tag', module: 'categories' },
      { id: 'almacenes', label: 'Almacenes', icon: 'archive', module: 'warehouses' },
      { id: 'ajustes', label: 'Ajuste de inventario', icon: 'git-compare', module: 'products' },
      { id: 'inventario-valor', label: 'Valor de inventario', icon: 'hand-coins', module: 'products' },
    ],
  },
  {
    group: 'Compras',
    items: [
      { id: 'gastos', label: 'Gastos', icon: 'receipt', module: 'gastos' },
      { id: 'compras', label: 'Compras', icon: 'shopping-cart', module: 'gastos' },
      { id: 'proveedores', label: 'Proveedores', icon: 'truck', module: 'proveedores' },
    ],
  },
    {
    group: 'Fiscal · DGII',
    items: [
      { id: 'ecf', label: 'Comprobantes e-CF', icon: 'badge-check', module: 'facturas' },
      { id: 'aprobar-ecf', label: 'Aprobar e-CF', icon: 'check-circle', module: 'aprobaciones' },
      // 'bandeja-dgii' (Bandeja DGII) oculto: redundante con el dashboard e-CF (estado por tipo).
    ],
  },
  {
    group: 'Finanzas',
    items: [
      // Cuentas por cobrar y por pagar, documento por documento (api-gratex docs/modules/cuentas.md): módulos RBAC
      // propios. No es «Cobros» (Ventas), que lleva el cobro mensual de cada cliente.
      { id: 'por-cobrar', label: 'Por cobrar', icon: 'hand-coins', module: 'cuentas-cobrar' },
      { id: 'por-pagar', label: 'Por pagar', icon: 'banknote', module: 'cuentas-pagar' },
      // Lo ya pagado a proveedores (abonos, compras de contado y gastos): el mismo permiso que Por pagar.
      { id: 'pagos', label: 'Pagos', icon: 'credit-card', module: 'cuentas-pagar' },
      // 'tesoreria' no tiene módulo RBAC propio → siempre visible (solo se ocultan
      // las páginas con un permiso real que el rol no tenga).
      { id: 'tesoreria', label: 'Tesorería', icon: 'landmark' },
      { id: 'reportes', label: 'Reportes', icon: 'bar-chart-3', module: 'reportes' },
    ],
  },
  {
    group: 'Administración',
    items: [
      { id: 'usuarios', label: 'Usuarios y roles', icon: 'shield', module: 'users' },
      { id: 'bitacora', label: 'Bitácora', icon: 'history', soloAdmin: true },
      // Lo que LA PLATAFORMA le cobra a las empresas que la usan (api-gratex docs/modules/cobros.md, "Cobros de tenants"):
      // solo cuentas de soporte. No es el módulo Cobros de la empresa (que cobra a sus clientes), ni depende de la empresa
      // en la que esté la sesión.
      { id: 'cobros-tenants', label: 'Cobros de tenants', icon: 'wallet', soloAccesoGlobal: true },
      // 'configuracion' sin módulo RBAC propio → siempre visible.
      { id: 'configuracion', label: 'Configuración', icon: 'settings' },
    ],
  },
]

/**
 * Subvistas (formularios, detalles, sub-reportes) → item del menú al que
 * pertenecen. El sidebar resalta ese item y la subvista hereda su módulo RBAC,
 * su restricción de admin y su formato. Una vista que no esté en NAV ni aquí
 * queda SIN gatear: toda vista nueva de un módulo tiene que entrar en uno de los dos.
 */
const SUBVISTA_DE: Partial<Record<ViewId, ViewId>> = {
  'factura-nueva': 'facturas',
  'factura-ver': 'facturas',
  recurrentes: 'facturas',
  'factura-simple-nueva': 'facturas-simples',
  'factura-simple-editar': 'facturas-simples',
  'cotizacion-nueva': 'cotizaciones',
  'conduce-editar': 'conduces',
  'ajuste-nuevo': 'ajustes',
  'gasto-nuevo': 'gastos',
  'compra-nueva': 'compras',
  'ecf-tipo': 'ecf',
  'bandeja-dgii': 'ecf',
  'reportes-fiscales': 'reportes',
  'reportes-ventas': 'reportes',
  'reportes-606': 'reportes',
  'reportes-607': 'reportes',
}

/** Item del menú de una vista: ella misma, o el de su grupo si es una subvista. */
export function navTopFor(view: ViewId): ViewId {
  return SUBVISTA_DE[view] ?? view
}

/** ¿La vista (o su item del menú) es solo para el rol admin? */
export function navSoloAdmin(view: ViewId): boolean {
  const top = navTopFor(view)
  return NAV.some((g) => g.items.some((i) => i.id === top && i.soloAdmin))
}

/** ¿La vista (o su item del menú) es solo para las cuentas de soporte (acceso global)? */
export function navSoloAccesoGlobal(view: ViewId): boolean {
  const top = navTopFor(view)
  return NAV.some((g) => g.items.some((i) => i.id === top && i.soloAccesoGlobal))
}

/** Módulo RBAC asociado a una vista (resolviendo subvistas a su item del menú).
    undefined => la vista no está gateada (siempre accesible). */
export function navModuleFor(view: ViewId): string | undefined {
  const top = navTopFor(view)
  for (const g of NAV) {
    const it = g.items.find((i) => i.id === top)
    if (it) return it.module
  }
  return undefined
}

/** Formato de cotización que exige una vista (resolviendo subvistas a su item del menú).
    undefined => la vista no depende del formato del tenant. */
export function navFormatoFor(view: ViewId): FormatoId | undefined {
  const top = navTopFor(view)
  for (const g of NAV) {
    const it = g.items.find((i) => i.id === top)
    if (it) return it.formato
  }
  return undefined
}

/** ¿La vista (o su item del menú) exige que la empresa tenga el POS activo? */
export function navRequierePos(view: ViewId): boolean {
  const top = navTopFor(view)
  return NAV.some((g) => g.items.some((i) => i.id === top && i.requierePos === true))
}

/** Lo que hace falta de la sesión para decidir qué se muestra (ver stores/auth). */
export interface SesionNav {
  role?: string
  permissions?: string[]
  /** Cuenta de soporte (master.users.acceso_global): solo ella ve lo `soloAccesoGlobal`. */
  acceso_global?: boolean
}

/**
 * ¿La sesión puede ver el item? Único criterio para el sidebar, el buscador, el
 * botón "Nueva" y la redirección de App. Fail-open cuando no hay lista de
 * permisos (sesión previa a RBAC): el backend sigue siendo la barrera real. Lo
 * exclusivo del admin NO es fail-open: sin rol admin no se muestra.
 *
 * El formato tampoco es fail-open: un item con `formato` solo se ve cuando el
 * del tenant se sabe y es ese. Sin saberlo (branding cargando o con error, o
 * quien llama sin pasarlo) no se ve, porque Gratex no debe ver nunca lo de
 * Ferretería. Los items sin `formato` dan lo mismo que antes, se pase o no.
 */
export function puedeVerItem(
  user: SesionNav | null | undefined,
  it: { module?: string; soloAdmin?: boolean; soloAccesoGlobal?: boolean; formato?: FormatoId; requierePos?: boolean },
  formato?: FormatoId | null,
  posActivo?: boolean | null,
): boolean {
  // Lo de soporte tampoco es fail-open: sin el acceso global en la sesión no se muestra (ni a un admin).
  if (it.soloAccesoGlobal && user?.acceso_global !== true) return false
  if (it.formato !== undefined && formato !== it.formato) return false
  // Como el formato: un item del POS solo se ve cuando se SABE que la empresa lo tiene.
  if (it.requierePos && posActivo !== true) return false
  if (it.soloAdmin) return esRolAdmin(user?.role)
  const perms = user?.permissions
  return !it.module || !perms || hasModule(perms, it.module)
}

/** ¿La sesión puede abrir la vista? Las subvistas heredan el permiso y el formato de su item del menú. */
export function puedeVerVista(
  user: SesionNav | null | undefined, view: ViewId, formato?: FormatoId | null, posActivo?: boolean | null,
): boolean {
  return puedeVerItem(
    user,
    {
      module: navModuleFor(view), soloAdmin: navSoloAdmin(view), soloAccesoGlobal: navSoloAccesoGlobal(view),
      formato: navFormatoFor(view), requierePos: navRequierePos(view),
    },
    formato,
    posActivo,
  )
}

/**
 * ¿App tiene que sacar al usuario de la vista? El módulo y lo del admin se
 * aplican ya, como siempre. El formato, solo cuando se sabe: con `formato`
 * null (branding cargando o con error) no se saca a nadie, porque recargar
 * sobre Conduces mandaría al dashboard antes de que branding responda. Sabido
 * y distinto (un Gratex con 'conduces' guardado en el navegador), se sale.
 */
export function debeSalirDeVista(
  user: SesionNav | null | undefined, view: ViewId, formato: FormatoId | null, posActivo: boolean | null = null,
): boolean {
  if (!puedeVerItem(user, { module: navModuleFor(view), soloAdmin: navSoloAdmin(view), soloAccesoGlobal: navSoloAccesoGlobal(view) })) return true
  // POS: igual que el formato, solo se saca cuando se SABE que la empresa no lo tiene.
  if (navRequierePos(view) && posActivo === false) return true
  const exigido = navFormatoFor(view)
  return exigido !== undefined && formato !== null && formato !== exigido
}

export const TITLES: Record<ViewId, string> = {
  dashboard: 'Dashboard',
  facturas: 'Facturación',
  'factura-nueva': 'Nueva factura',
  'factura-ver': 'Factura',
  'facturas-simples': 'Facturas simples',
  'factura-simple-nueva': 'Nueva factura simple',
  'factura-simple-editar': 'Factura simple',
  recurrentes: 'Recurrentes',
  cotizaciones: 'Cotizaciones',
  'cotizacion-nueva': 'Nueva cotización',
  conduces: 'Conduces',
  'punto-venta': 'Punto de venta',
  'conduce-editar': 'Conduce',
  clientes: 'Clientes',
  cobros: 'Cobros',
  'por-cobrar': 'Cuentas por cobrar',
  'por-pagar': 'Cuentas por pagar',
  pagos: 'Pagos a proveedores',
  'cobros-tenants': 'Cobros de tenants',
  productos: 'Productos',
  categorias: 'Categorías',
  almacenes: 'Almacenes',
  ajustes: 'Ajustes de inventario',
  'inventario-valor': 'Valor de inventario',
  'ajuste-nuevo': 'Crear ajuste',
  ecf: 'e-CF',
  'ecf-tipo': 'Tipo e-CF',
  'aprobar-ecf': 'Aprobar e-CF',
  'bandeja-dgii': 'Bandeja DGII',
  gastos: 'Gastos',
  'gasto-nuevo': 'Registrar gasto',
  compras: 'Compras',
  'compra-nueva': 'Registrar compra',
  proveedores: 'Proveedores',
  tesoreria: 'Tesorería',
  reportes: 'Reportes',
  'reportes-fiscales': 'Reportes fiscales',
  'reportes-ventas': 'Ventas',
  'reportes-606': 'Reporte 606',
  'reportes-607': 'Reporte 607',
  usuarios: 'Usuarios',
  bitacora: 'Bitácora',
  configuracion: 'Configuración',
  notificaciones: 'Notificaciones',
}
