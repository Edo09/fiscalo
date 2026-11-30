// Validación y cuerpo de la cotización del formato Estándar (spec cotizacion-
// formato-estandar 4.2, 4.5 y 4.7): lo que el formulario deja pasar, lo que
// manda al API (sin cargos ni abono: solo descuento y notas) y cómo se lee el
// resultado del correo. Las reglas de la unidad se inyectan como en el
// formulario, aquí con un catálogo de prueba (43 = Unidad, entera; 47 = Metro,
// admite fracciones; 99 no existe).
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-schema-cotizacion-estandar.ts
import {
  MAX_DESCRIPCION, MAX_NOTAS, correoDe, cuerpoEstandar, estandarFormSchema, largoNotas, lineaEnBlanco, mapearErrores,
  notasParaCuerpo, sinErrores, totalesEstandar,
} from '../src/features/cotizaciones/formatos/estandar/schema.ts'
import type { FormEstandar } from '../src/features/cotizaciones/formatos/estandar/schema.ts'
import type { LineaFerreteriaForm } from '../src/features/cotizaciones/formatos/ferreteria/schema.ts'
import type { Cliente } from '../src/types/domain.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}`)
}

const esquema = estandarFormSchema({
  problemaCantidad: (cantidad, unidad) => {
    if (!(cantidad > 0)) return 'La cantidad debe ser mayor que 0.'
    if (unidad === 43 && !Number.isInteger(cantidad)) return 'La unidad «Unidad» no admite fracciones: usa una cantidad entera o cambia la unidad.'
    if (Math.round(cantidad * 100) !== cantidad * 100) return 'La cantidad admite hasta 2 decimales.'
    return null
  },
  problemaUnidad: (unidad) => ([43, 47].includes(unidad) ? null : 'Elige la unidad de medida de esta línea.'),
})

const cliente: Cliente = {
  id: '7', nombre: 'Q & F VARIEDADES', contacto: '', empresa: '', tipo: 'RNC', doc: '133454394', email: '', tel: '',
  ciudad: '', balance: 0, facturas: 0, estado: '', desde: '', descuento: 0, permiteCredito: false, listaPrecio: null,
}
const linea = (id: number, cambio: Partial<LineaFerreteriaForm> = {}): LineaFerreteriaForm => ({
  id, prodId: '', descripcion: `ARTICULO ${id}`, cantidad: 1, precio: 100, indFact: 1, unidadMedida: 43, tipoItem: 'Bien',
  ...cambio,
})
const form = (cambio: Partial<FormEstandar> = {}): FormEstandar => ({
  cliente, clienteEscrito: { buscador: '', libre: '' }, fecha: '2026-11-30', lineas: [linea(1)], descuento: 0, notas: '',
  ...cambio,
})
/** Errores ya mapeados, o null si el formulario pasa. */
const errores = (f: FormEstandar) => {
  const r = esquema.safeParse(f)
  return r.success ? null : mapearErrores(r.error, f.lineas)
}

// --- Lo que pasa y el cuerpo que viaja --------------------------------------
chk('un formulario completo pasa', errores(form()) === null)

const cuerpo = cuerpoEstandar({
  clienteId: 7,
  lineas: [
    linea(1, { prodId: '55', descripcion: '  Pantalla Led p3.91 (Huidu) ', cantidad: 24, precio: 28000 }),
    linea(2, { descripcion: 'Instalación', cantidad: 1.5, precio: 84.74583, unidadMedida: 47, indFact: 4, tipoItem: 'Servicio' }),
  ],
  descuento: 0,
  notas: '',
  enviarCorreo: false,
  date: '2026-11-30 11:12:32',
})
chk('cuerpo: formato estandar, cliente, fecha, líneas, ajustes, notas y correo como los espera el API', JSON.stringify(cuerpo) === JSON.stringify({
  formato: 'estandar',
  client_id: 7,
  date: '2026-11-30 11:12:32',
  items: [
    { product_id: 55, description: 'Pantalla Led p3.91 (Huidu)', quantity: 24, amount: 28000, unidad_medida: '43', indicador_facturacion: 1, indicador_bien_servicio: 1 },
    { product_id: null, description: 'Instalación', quantity: 1.5, amount: 84.7458, unidad_medida: '47', indicador_facturacion: 4, indicador_bien_servicio: 2 },
  ],
  ajustes: {},
  notas: null,
  sent_email: false,
}))
chk('cuerpo: formato es siempre "estandar" (la guardia 409 del backend)', cuerpo.formato === 'estandar')
const sinFecha = cuerpoEstandar({ clienteId: 7, lineas: [linea(1)], descuento: 0, notas: '', enviarCorreo: false })
chk('cuerpo sin fecha: no lleva `date` (el PUT conserva la guardada)', !('date' in sinFecha))
chk('cuerpo con fecha vacía: tampoco lleva `date`',
  !('date' in cuerpoEstandar({ clienteId: 7, lineas: [linea(1)], descuento: 0, notas: '', enviarCorreo: false, date: '' })))
chk('cuerpo: cantidad a 2 decimales, precio a 4 y la unidad como texto',
  (() => {
    const it = cuerpoEstandar({
      clienteId: 7, descuento: 0, notas: '', enviarCorreo: false,
      lineas: [linea(1, { cantidad: 1.005, precio: 1.23456, unidadMedida: 47 })],
    }).items[0]
    return it.quantity === 1.01 && it.amount === 1.2346 && it.unidad_medida === '47'
  })())

// El descuento solo viaja si hay uno: sin él, `ajustes` queda vacío (un PUT reemplaza todo: se guarda sin descuento).
chk('cuerpo sin descuento: `ajustes` es {} (ni con 0 ni con un residuo menor que un centavo)',
  JSON.stringify(sinFecha.ajustes) === '{}'
  && JSON.stringify(cuerpoEstandar({ clienteId: 7, lineas: [linea(1)], descuento: 0.004, notas: '', enviarCorreo: false }).ajustes) === '{}')
chk('cuerpo con descuento: `ajustes.descuento` en RD$ a centavos',
  cuerpoEstandar({ clienteId: 7, lineas: [linea(1)], descuento: 5940.004, notas: '', enviarCorreo: false }).ajustes.descuento === 5940)
chk('cuerpo: sin cargos, abono ni retención (con descuento, `ajustes` tiene solo `descuento`)',
  Object.keys(cuerpoEstandar({ clienteId: 7, lineas: [linea(1)], descuento: 10, notas: '', enviarCorreo: false }).ajustes).join() === 'descuento')

// Las notas: limpias, o null si no queda nada.
const conNotas = (notas: string) => cuerpoEstandar({ clienteId: 7, lineas: [linea(1)], descuento: 0, notas, enviarCorreo: false }).notas
chk('cuerpo: notas con espacios y salto en los extremos viajan recortadas', conNotas('  Pago 50%\n ') === 'Pago 50%')
chk('cuerpo: notas vacías o solo espacios viajan como null (el backend las toma como "sin notas")',
  conNotas('') === null && conNotas('   ') === null && conNotas(' \n\t\n ') === null)
chk('cuerpo: los saltos de línea del medio se conservan, y CRLF pasa a LF',
  conNotas('50% al ordenar\n\nresto contra entrega') === '50% al ordenar\n\nresto contra entrega'
  && conNotas('uno\r\ndos\rtres') === 'uno\ndos\ntres')
chk('notasParaCuerpo es lo mismo que viaja', notasParaCuerpo('  x ') === 'x' && notasParaCuerpo(' ') === null)

// El correo viaja como booleano, tal cual se pidió.
chk('cuerpo: sent_email es lo que se pide, siempre booleano',
  cuerpoEstandar({ clienteId: 7, lineas: [linea(1)], descuento: 0, notas: '', enviarCorreo: true }).sent_email === true
  && sinFecha.sent_email === false)

// --- Cliente -----------------------------------------------------------------
chk('sin cliente', errores(form({ cliente: null }))?.cliente === 'Elige un cliente de la lista o créalo con el botón +.')
chk('texto en el buscador sin elegir', errores(form({ cliente: null, clienteEscrito: { buscador: 'Juan', libre: '' } }))?.cliente
  === '«Juan» no está elegido: elígelo de la lista o créalo con el botón +.')
chk('nombre libre sin guardar', (errores(form({ cliente: null, clienteEscrito: { buscador: '', libre: 'Pedro Pérez' } }))?.cliente ?? '')
  .startsWith('«Pedro Pérez» todavía no es un cliente'))

// --- Fecha -------------------------------------------------------------------
chk('fecha vacía', errores(form({ fecha: '' }))?.fecha === 'Pon la fecha de la cotización.')
chk('fecha que no existe (30 de febrero)', errores(form({ fecha: '2026-02-30' }))?.fecha === 'La fecha no es válida.')

// --- Líneas ------------------------------------------------------------------
chk('sin líneas: error del formulario',
  errores(form({ lineas: [] }))?.form === 'Agrega al menos una línea: un producto del catálogo o una línea libre.')
chk('lineaEnBlanco (la de Ferretería, reexportada): fila vacía sí, con precio o con producto no',
  lineaEnBlanco(linea(1, { descripcion: ' ', precio: 0 }))
  && !lineaEnBlanco(linea(1, { descripcion: '', precio: 5 }))
  && !lineaEnBlanco(linea(1, { descripcion: '', precio: 0, prodId: '9' })))
chk('MAX_DESCRIPCION es 1000 (reexportado)', MAX_DESCRIPCION === 1000)
const malas = errores(form({
  lineas: [
    linea(10),
    linea(20, { descripcion: '  ', precio: 0 }),
    linea(30, { descripcion: 'X'.repeat(1001), precio: 1.23456, cantidad: 1.5 }),
    linea(40, { unidadMedida: 99, cantidad: 0 }),
  ],
}))
chk('línea sin descripción: el error va a su id (20)', malas?.lineas[20]?.descripcion === 'Escribe la descripción.')
chk('precio 0', malas?.lineas[20]?.precio === 'El precio debe ser mayor que 0.')
chk('descripción de 1001 caracteres', malas?.lineas[30]?.descripcion === 'La descripción admite hasta 1000 caracteres.')
chk('precio con 5 decimales', malas?.lineas[30]?.precio === 'El precio admite hasta 4 decimales.')
chk('fracción en una unidad entera', (malas?.lineas[30]?.cantidad ?? '').includes('no admite fracciones'))
chk('unidad fuera del catálogo', malas?.lineas[40]?.unidadMedida === 'Elige la unidad de medida de esta línea.')
chk('cantidad 0', malas?.lineas[40]?.cantidad === 'La cantidad debe ser mayor que 0.')
chk('la línea correcta (10) no lleva errores', malas?.lineas[10] === undefined)
chk('1.5 metros sí se acepta', errores(form({ lineas: [linea(1, { unidadMedida: 47, cantidad: 1.5 })] })) === null)

// --- Notas -------------------------------------------------------------------
chk('MAX_NOTAS es 2000 (el tope del backend)', MAX_NOTAS === 2000)
chk('notas de 2000 caracteres pasan', errores(form({ notas: 'k'.repeat(2000) })) === null)
chk('notas de 2001 caracteres: el error va a `notas`, no a otro campo',
  (() => {
    const e = errores(form({ notas: 'k'.repeat(2001) }))
    return e?.notas === 'Las notas admiten hasta 2000 caracteres.' && e.cliente === undefined && e.form === undefined
  })())
chk('el tope se mide con el texto recortado: 2000 caracteres con espacios y saltos alrededor pasan',
  errores(form({ notas: `  \n${'k'.repeat(2000)}\n  ` })) === null)
chk('el tope se cuenta en caracteres, no en unidades UTF-16: 2000 emojis pasan, 2001 no',
  errores(form({ notas: '😀'.repeat(2000) })) === null && errores(form({ notas: '😀'.repeat(2001) })) !== null)
chk('el tope no cuenta el \\r de un CRLF (el backend lo normaliza a \\n)',
  errores(form({ notas: `${'k\r\n'.repeat(999)}k` })) === null && largoNotas('a\r\nb') === 3)
chk('largoNotas: lo que muestra el contador', largoNotas('') === 0 && largoNotas('  Pago 50%\n ') === 8 && largoNotas('ñá😀') === 3)
chk('notas vacías o solo espacios pasan (sin notas)', errores(form({ notas: '' })) === null && errores(form({ notas: '  \n ' })) === null)

// --- Descuento ---------------------------------------------------------------
// Sub-total de las líneas del formulario: 200 (2 × 100). Hasta ahí vale; más, no.
const dosLineas = [linea(1), linea(2)]
const conDescuento = (descuento: number) => errores(form({ lineas: dosLineas, descuento }))
chk('descuento menor que el sub-total pasa', conDescuento(50) === null)
chk('descuento igual al sub-total pasa (un 100%)', conDescuento(200) === null)
chk('descuento mayor que el sub-total: el error va a `descuento`, con los dos montos',
  conDescuento(200.01)?.descuento === 'El descuento (RD$ 200.01) no puede ser mayor que el sub-total (RD$ 200.00).')
chk('descuento de RD$ 1,000.00 sobre un sub-total de RD$ 100.00',
  errores(form({ descuento: 1000 }))?.descuento === 'El descuento (RD$ 1,000.00) no puede ser mayor que el sub-total (RD$ 100.00).')
chk('descuento negativo', conDescuento(-1)?.descuento === 'El monto de «Descuento» no puede ser negativo.')
chk('descuento con 3 decimales', conDescuento(10.005)?.descuento === 'El monto de «Descuento» admite hasta 2 decimales.')
chk('con un descuento que se pasa, el resto del formulario no se marca',
  (() => {
    const e = conDescuento(500)
    return e != null && e.descuento !== undefined && e.cliente === undefined && e.fecha === undefined
      && e.form === undefined && e.notas === undefined && Object.keys(e.lineas).length === 0
  })())
// Sin líneas con valor el Sub-total es 0: cualquier descuento se pasa.
chk('descuento sin sub-total', errores(form({ lineas: [linea(1, { precio: 0.001 })], descuento: 1 }))
  ?.descuento?.includes('(RD$ 0.00)') === true)

// --- Totales: las mismas cuentas que Ferretería con cargos, abono y retención en 0 ---------------------
// Hoja de Q & F (2026-11-30): 24 × 28,000 + 1 × 24,000 + 1 × 60,000, ITBIS encima al 18%.
const hojaQf = [
  { cantidad: 24, precio: 28000, indFact: 1 }, { cantidad: 1, precio: 24000, indFact: 1 }, { cantidad: 1, precio: 60000, indFact: 1 },
]
const sinDescuento = totalesEstandar(hojaQf, 0)
chk('totales: Sub-total 756,000.00 + ITBIS 136,080.00 = TOTAL 892,080.00 (ITBIS 18%)',
  sinDescuento.subtotal === 756000 && sinDescuento.itbis === 136080 && sinDescuento.total === 892080
  && sinDescuento.etiquetaItbis === 'ITBIS 18%')
// El mismo caso que la suite del backend (EstandarFormato::cotizacionParaPapel): 24 × 28,000 + 1 × 60,000 con un
// descuento de 1,000 da Sub-total 732,000, ITBIS 131,580 (sobre lo que queda) y TOTAL 862,580.
const conDesc = totalesEstandar([hojaQf[0], hojaQf[2]], 1000)
chk('totales con descuento de 1,000: el ITBIS se calcula sobre lo que queda (Sub-total 732,000; ITBIS 131,580; TOTAL 862,580)',
  conDesc.subtotal === 732000 && conDesc.descuento === 1000 && conDesc.subtotalNeto === 731000
  && conDesc.itbis === 131580 && conDesc.total === 862580)
chk('totales: nada de cargos, retención ni abono (TOTAL = Sub-total − descuento + ITBIS)',
  conDesc.cargosBancarios === 0 && conDesc.manejoBancario === 0 && conDesc.manoObra === 0
  && conDesc.retencion === 0 && conDesc.abono === 0 && conDesc.mostrarRestante === false
  && conDesc.total === conDesc.subtotalNeto + conDesc.itbis)
chk('totales: todo exento rotula ITBIS, no ITBIS 18%',
  totalesEstandar([{ cantidad: 1, precio: 500, indFact: 4 }], 0).etiquetaItbis === 'ITBIS')

// --- Errores: sinErrores y mapearErrores -----------------------------------
chk('sinErrores: vacío y con `lineas` listo para indexar', JSON.stringify(sinErrores()) === '{"lineas":{}}')
chk('sinErrores devuelve un objeto nuevo cada vez (el estado de React no se comparte)', sinErrores() !== sinErrores())
{
  const f = form({
    cliente: null, fecha: '2026-02-30', descuento: 5000, notas: 'k'.repeat(2001),
    lineas: [linea(10), linea(20, { descripcion: '', precio: 0 })],
  })
  const e = errores(f)
  chk('mapearErrores: cada incidencia va a su campo (cliente, fecha, descuento, notas) y a su línea por id',
    e != null && e.cliente === 'Elige un cliente de la lista o créalo con el botón +.' && e.fecha === 'La fecha no es válida.'
    && (e.descuento ?? '').startsWith('El descuento (RD$ 5,000.00) no puede ser mayor que el sub-total')
    && e.notas === 'Las notas admiten hasta 2000 caracteres.'
    && e.lineas[20]?.descripcion === 'Escribe la descripción.' && e.lineas[20]?.precio === 'El precio debe ser mayor que 0.'
    && e.lineas[10] === undefined && e.form === undefined)
}

// --- Resultado del correo ----------------------------------------------------
chk('correoDe: no salió, con el aviso', JSON.stringify(correoDe({ correo: { enviado: false, aviso: 'x' } })) === '{"enviado":false,"aviso":"x"}')
chk('correoDe: salió (aviso null)', JSON.stringify(correoDe({ correo: { enviado: true, aviso: null } })) === '{"enviado":true,"aviso":null}')
chk('correoDe: no salió y sin aviso → aviso null (la pantalla dice algo genérico)',
  JSON.stringify(correoDe({ correo: { enviado: false } })) === '{"enviado":false,"aviso":null}')
chk('correoDe: sin `correo` (no se pidió), o no es un objeto, o no es lo esperado → null',
  correoDe({}) === null && correoDe('texto') === null && correoDe(null) === null && correoDe(undefined) === null
  && correoDe({ correo: 5 }) === null && correoDe({ correo: null }) === null && correoDe({ correo: 'sí' }) === null
  && correoDe({ correo: {} }) === null && correoDe({ correo: { enviado: 'true', aviso: null } }) === null
  && correoDe([]) === null && correoDe(7) === null)
chk('correoDe: lo que responde un POST de Estándar con el correo pedido',
  correoDe({ id: 12, code: 'COT-000012', numero: 12, total: 892080, correo: { enviado: false, aviso: 'El cliente no tiene un correo válido.' } })
    ?.aviso === 'El cliente no tiene un correo válido.')

console.log(`\n${total - fallos}/${total} OK`)
process.exit(fallos === 0 ? 0 : 1)
