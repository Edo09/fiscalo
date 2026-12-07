// Borradores guardados en este equipo (spec 2026-12-07-borradores-locales, tarea 2): el payload de navegación que abre un
// borrador ya guardado en el formulario de su documento. Cómo lo reconoce la navegación (isBorradorRef), cómo se arma
// (borradorRef), la key con que App monta el formulario de cada borrador (claveBorrador y, en los conduces,
// claveEditorConduce), cuándo dos de ellos son el mismo destino (mismoDestino, para no preguntar "¿salir sin guardar?" de
// más y para el botón "atrás"), qué deja pasar conduce-editar (payloadConduce) y que el historial lo reabre tal cual
// (payloadAlVolver).
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-nav-borradores.ts
import { isDeepStrictEqual } from 'node:util'
import type { BorradorRef, NavPayload } from '../src/config/navigation.ts'
import {
  borradorRef, claveBorrador, claveEditorConduce, isAjustePrefill, isBorradorRef, isClienteCobrosRef, isConduceDesdeCotizacion,
  isConduceRef, isCotizacionRef, isFacturaPrefill, isFacturaSimplePrefill, isFacturaSimpleRef, isNuevoSignal, mismoDestino,
  payloadAlVolver, payloadConduce,
} from '../src/config/navigation.ts'
import { BORRADOR_KINDS } from '../src/lib/borradores.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}`)
}

// La referencia de los ejemplos, escrita a mano y no armada con borradorRef (que se prueba más abajo).
const ref: BorradorRef = { kind: 'borrador-guardado', tipo: 'conduce', id: 'a1' }

console.log('isBorradorRef')
chk('una referencia con su kind, su tipo y su id se reconoce', isBorradorRef({ kind: 'borrador-guardado', tipo: 'conduce', id: 'a1' }))
chk('se reconoce con cada tipo de borrador y con un id como los del almacén (lleva un guion)',
  BORRADOR_KINDS.every((tipo) => isBorradorRef({ kind: 'borrador-guardado', tipo, id: 'lq3x9-ab12cd' })))
chk('null y undefined no', !isBorradorRef(null) && !isBorradorRef(undefined))
chk('un texto, un número o un booleano no (ni siquiera el texto "borrador-guardado")',
  !isBorradorRef('borrador-guardado') && !isBorradorRef(7) && !isBorradorRef(true))
chk('solo el kind, sin tipo ni id, no', !isBorradorRef({ kind: 'borrador-guardado' }))
chk('sin id, o sin tipo, no',
  !isBorradorRef({ kind: 'borrador-guardado', tipo: 'conduce' }) && !isBorradorRef({ kind: 'borrador-guardado', id: 'a1' }))
chk('un id vacío no (no apunta a ningún borrador)', !isBorradorRef({ kind: 'borrador-guardado', tipo: 'conduce', id: '' }))
chk('un id que no es un texto no (un número, null, un objeto)',
  !isBorradorRef({ kind: 'borrador-guardado', tipo: 'conduce', id: 5 })
  && !isBorradorRef({ kind: 'borrador-guardado', tipo: 'conduce', id: null })
  && !isBorradorRef({ kind: 'borrador-guardado', tipo: 'conduce', id: {} }))
chk('un tipo que no es un texto no (un número, null)',
  !isBorradorRef({ kind: 'borrador-guardado', tipo: 5, id: 'a1' }) && !isBorradorRef({ kind: 'borrador-guardado', tipo: null, id: 'a1' }))
chk('otro kind no, aunque traiga tipo e id (conduce, cotización, factura simple, señal nuevo, ajuste, uno parecido)',
  !isBorradorRef({ kind: 'conduce', tipo: 'conduce', id: 'a1' }) && !isBorradorRef({ kind: 'conduce', id: 3 })
  && !isBorradorRef({ kind: 'cotizacion', id: 3 }) && !isBorradorRef({ kind: 'factura-simple', id: 3 })
  && !isBorradorRef({ kind: 'nuevo' }) && !isBorradorRef({ kind: 'ajuste-prefill', lineas: [] })
  && !isBorradorRef({ kind: 'borrador', tipo: 'conduce', id: 'a1' }))
chk('la referencia no se confunde con los demás payloads',
  !isConduceRef(ref) && !isConduceDesdeCotizacion(ref) && !isNuevoSignal(ref) && !isFacturaPrefill(ref)
  && !isFacturaSimplePrefill(ref) && !isFacturaSimpleRef(ref) && !isCotizacionRef(ref) && !isClienteCobrosRef(ref)
  && !isAjustePrefill(ref))

console.log('borradorRef y claveBorrador')
chk('borradorRef arma la referencia con el tipo y el id tal cual', isDeepStrictEqual(borradorRef('conduce', 'a1'), ref))
chk('lo que arma borradorRef lo reconoce isBorradorRef, con cada tipo de borrador',
  BORRADOR_KINDS.every((tipo) => isBorradorRef(borradorRef(tipo, 'lq3x9-ab12cd'))))
chk('borradorRef arma un objeto nuevo cada vez (cada clic en una fila arma el suyo)',
  borradorRef('conduce', 'a1') !== borradorRef('conduce', 'a1'))
chk('claveBorrador: b-<tipo>-<id>', claveBorrador(ref) === 'b-conduce-a1')
chk('claveBorrador respeta el guion de un id del almacén',
  claveBorrador(borradorRef('factura_ecf', 'lq3x9-ab12cd')) === 'b-factura_ecf-lq3x9-ab12cd')
chk('el mismo borrador da siempre la misma key; otro id, otra; el mismo id con otro tipo, otra (con los seis tipos)',
  claveBorrador(borradorRef('conduce', 'a1')) === claveBorrador(ref)
  && claveBorrador(borradorRef('conduce', 'a2')) !== claveBorrador(ref)
  && new Set(BORRADOR_KINDS.map((tipo) => claveBorrador(borradorRef(tipo, 'a1')))).size === BORRADOR_KINDS.length)

console.log('mismoDestino con referencias a borradores')
{
  const refA: NavPayload = borradorRef('factura_ecf', 'a1')
  const copiaDeA: NavPayload = borradorRef('factura_ecf', 'a1')
  chk('el mismo objeto es el mismo destino (como siempre)', mismoDestino('factura-nueva', refA, 'factura-nueva', refA))
  chk('dos objetos con el mismo tipo y el mismo id son el mismo destino (cada clic arma el suyo)',
    refA !== copiaDeA && mismoDestino('factura-nueva', refA, 'factura-nueva', copiaDeA))
  chk('otro id: otro destino', !mismoDestino('factura-nueva', refA, 'factura-nueva', borradorRef('factura_ecf', 'a2')))
  chk('el mismo id con otro tipo: otro destino',
    !mismoDestino('factura-nueva', refA, 'factura-nueva', borradorRef('factura_simple', 'a1')))
  chk('la misma referencia en otra vista: otro destino', !mismoDestino('factura-nueva', refA, 'factura-simple-nueva', copiaDeA))
  chk('la referencia contra null (la vista sin payload), en un sentido y en el otro: otro destino',
    !mismoDestino('factura-nueva', refA, 'factura-nueva', null) && !mismoDestino('factura-nueva', null, 'factura-nueva', refA))
  chk('un borrador no es el formulario en blanco: contra la señal "nuevo" es otro destino, también en conduce-editar',
    !mismoDestino('factura-nueva', refA, 'factura-nueva', { kind: 'nuevo' })
    && !mismoDestino('conduce-editar', borradorRef('conduce', 'a1'), 'conduce-editar', { kind: 'nuevo' })
    && !mismoDestino('conduce-editar', { kind: 'nuevo' }, 'conduce-editar', borradorRef('conduce', 'a1')))
  chk('un borrador de conduce no es un conduce guardado ni uno desde una cotización, aunque el id se parezca',
    !mismoDestino('conduce-editar', borradorRef('conduce', '3'), 'conduce-editar', { kind: 'conduce', id: 3 })
    && !mismoDestino('conduce-editar', { kind: 'conduce', id: 3 }, 'conduce-editar', borradorRef('conduce', '3'))
    && !mismoDestino('conduce-editar', borradorRef('conduce', '12'), 'conduce-editar', { kind: 'conduce-desde-cotizacion', cotizacionId: 12 }))
}

console.log('conduce-editar con un borrador de conduce')
{
  const refConduce = borradorRef('conduce', 'a1')
  chk('payloadConduce deja pasar la referencia a un borrador de conduce, tal cual', payloadConduce(refConduce) === refConduce)
  chk('payloadConduce: la de un borrador de factura e-CF no es de un conduce (null: App vuelve al listado)',
    payloadConduce(borradorRef('factura_ecf', 'a1')) === null)
  chk('payloadConduce: tampoco la de ningún otro tipo de borrador ni la de un tipo que no existe',
    BORRADOR_KINDS.filter((tipo) => tipo !== 'conduce').every((tipo) => payloadConduce(borradorRef(tipo, 'a1')) === null)
    && payloadConduce({ kind: 'borrador-guardado', tipo: 'otro', id: 'a1' } as unknown as NavPayload) === null)
  chk('payloadConduce: una referencia sin id (mal formada) tampoco pasa',
    payloadConduce({ kind: 'borrador-guardado', tipo: 'conduce', id: '' } as unknown as NavPayload) === null)
  chk('claveEditorConduce: b-conduce-<id> para un borrador, la misma que da claveBorrador',
    claveEditorConduce(refConduce) === 'b-conduce-a1' && claveEditorConduce(refConduce) === claveBorrador(refConduce))
  chk('claveEditorConduce: la de un borrador no se repite con las de siempre (c-<id>, q-<cotización>, nuevo) ni con la de otro borrador',
    new Set([
      claveEditorConduce({ kind: 'conduce', id: 3 }), claveEditorConduce({ kind: 'conduce-desde-cotizacion', cotizacionId: 3 }),
      claveEditorConduce({ kind: 'nuevo' }), claveEditorConduce(refConduce), claveEditorConduce(borradorRef('conduce', 'a2')),
    ]).size === 5)
}

console.log('payloadAlVolver con una referencia a un borrador')
chk('"atrás" y "adelante" reabren el borrador tal cual (no es la señal "nuevo", es el documento), en cada vista de formulario',
  payloadAlVolver('factura-nueva', ref) === ref && payloadAlVolver('factura-simple-nueva', ref) === ref
  && payloadAlVolver('cotizacion-nueva', ref) === ref && payloadAlVolver('conduce-editar', ref) === ref)

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
