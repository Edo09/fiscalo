// Registrar un gasto o una compra en una PÁGINA (spec api-gratex docs/specs/compras-gastos-pagina.md, entrega A): las dos
// vistas nuevas son subvistas de Gastos y Compras (heredan el menú y el permiso), y el payload `gasto-creado` que manda el
// formulario al listado tras guardar (para abrir el detalle del comprobante recién creado) NO se repite al volver con
// atrás/adelante: no reabre el detalle de algo ya enviado.
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-nav-gastos.ts
import type { NavPayload, SesionNav } from '../src/config/navigation.ts'
import {
  TITLES, isGastoCreado, mismoDestino, navModuleFor, navTopFor, payloadAlVolver, puedeVerVista,
} from '../src/config/navigation.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}`)
}

/** Un payload a medias para probar lo que NO debe reconocerse (el compilador no los deja pasar sin el cast). */
const crudo = (v: unknown): NavPayload => v as NavPayload
const creado = crudo({ kind: 'gasto-creado', gasto: { id: 7 } })
const nuevo = crudo({ kind: 'nuevo' })

console.log('Las dos vistas nuevas son subvistas de sus listados')
chk('gasto-nuevo cuelga de Gastos y compra-nueva de Compras (el menú resalta su listado)',
  navTopFor('gasto-nuevo') === 'gastos' && navTopFor('compra-nueva') === 'compras')
chk('las dos heredan el módulo «gastos» de su vista madre',
  navModuleFor('gasto-nuevo') === 'gastos' && navModuleFor('compra-nueva') === 'gastos'
  && navModuleFor('gasto-nuevo') === navModuleFor('gastos') && navModuleFor('compra-nueva') === navModuleFor('compras'))
chk('tienen título', TITLES['gasto-nuevo'].trim() !== '' && TITLES['compra-nueva'].trim() !== '')
chk('los títulos son «Registrar gasto» y «Registrar compra»',
  TITLES['gasto-nuevo'] === 'Registrar gasto' && TITLES['compra-nueva'] === 'Registrar compra')

console.log('RBAC: quien no ve Gastos no abre la página de registro')
{
  const conGastos: SesionNav = { role: 'contable', permissions: ['gastos'] }
  const sinGastos: SesionNav = { role: 'vendedor', permissions: ['cotizaciones', 'clients'] }
  const admin: SesionNav = { role: 'admin', permissions: ['*'] }
  const previa: SesionNav = { role: 'user' }
  for (const v of ['gasto-nuevo', 'compra-nueva'] as const) {
    chk(`${v}: con el permiso de gastos, sí (y admin y sesión previa a RBAC también)`,
      puedeVerVista(conGastos, v) && puedeVerVista(admin, v) && puedeVerVista(previa, v))
    chk(`${v}: sin el permiso de gastos, no`, !puedeVerVista(sinGastos, v))
  }
}

console.log('isGastoCreado')
chk('el payload que arma el formulario se reconoce', isGastoCreado(creado))
chk('null, undefined y la señal «nuevo» no', !isGastoCreado(null) && !isGastoCreado(crudo(undefined)) && !isGastoCreado(nuevo))
chk('sin `gasto` no (no hay qué abrir)', !isGastoCreado(crudo({ kind: 'gasto-creado' })))
chk('con un `gasto` que no es un objeto o no trae id no', !isGastoCreado(crudo({ kind: 'gasto-creado', gasto: null }))
  && !isGastoCreado(crudo({ kind: 'gasto-creado', gasto: 7 })) && !isGastoCreado(crudo({ kind: 'gasto-creado', gasto: {} })))
chk('un texto o un número no', !isGastoCreado(crudo('gasto-creado')) && !isGastoCreado(crudo(7)))
chk('otra referencia con `gasto` no se confunde', !isGastoCreado(crudo({ kind: 'conduce', id: 3, gasto: { id: 7 } })))

console.log('payloadAlVolver: atrás/adelante tras registrar no reabre el detalle')
chk('en Gastos y en Compras el gasto recién creado cae a null',
  payloadAlVolver('gastos', creado) === null && payloadAlVolver('compras', creado) === null)
chk('y en cualquier otra vista también (es una señal de un solo uso)',
  payloadAlVolver('dashboard', creado) === null && payloadAlVolver('conduce-editar', creado) === null)
chk('null sigue siendo null', payloadAlVolver('compras', null) === null && payloadAlVolver('gastos', null) === null)

console.log('Lo de antes no cambia')
chk('la señal «nuevo» cae a null al volver, salvo en conduce-editar (ahí es el documento mismo)',
  payloadAlVolver('cobros', nuevo) === null && payloadAlVolver('gastos', nuevo) === null
  && payloadAlVolver('conduce-editar', nuevo) === nuevo)
chk('una referencia a un conduce vuelve tal cual',
  payloadAlVolver('conduce-editar', crudo({ kind: 'conduce', id: 3 })) !== null)

console.log('mismoDestino: el guardado cambia de vista sin preguntar de más')
chk('del formulario (gasto-nuevo) al listado con el gasto creado es otro destino',
  !mismoDestino('gasto-nuevo', null, 'gastos', creado) && !mismoDestino('gastos', creado, 'gasto-nuevo', null))
chk('dos veces el formulario en blanco es el mismo destino (no se pregunta por «salir sin guardar» al repetir el clic)',
  mismoDestino('gasto-nuevo', null, 'gasto-nuevo', null) && mismoDestino('compra-nueva', null, 'compra-nueva', null))
chk('el formulario de gasto y el de compra no son el mismo destino', !mismoDestino('gasto-nuevo', null, 'compra-nueva', null))

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
