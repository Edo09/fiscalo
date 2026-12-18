// Borradores locales (spec 2026-12-07-borradores-locales, tarea 1): el núcleo puro de src/lib/borradores.ts. Lo que se guarda
// en el navegador, lo que se lee de vuelta, y lo que NUNCA debe pasar aunque el almacén esté roto o sea de otra persona.
//
//   - Ida y vuelta de los seis tipos (dos guardados, orden, actualizar en su sitio, eliminar, la clave que desaparece).
//   - Límites: 20 por clave y 262144 bytes UTF-8 por borrador (el borde exacto, y los dos bytes de la ñ).
//   - RF1, almacén que no se puede leer ni escribir: JSON corrupto, forma equivocada, `1e999`, una línea que es un número,
//     cuota llena, almacén ausente o que lanza. Nada lanza; el borrador malo se salta y la siguiente escritura lo purga.
//   - RF3, la regla del aviso de salida del e-CF, exhaustiva contra un oráculo escrito aparte.
//   - RF4, de quién y de cuándo: otra persona u otra empresa no ve los borradores; una fecha dejada por defecto reabre como
//     hoy, una tecleada a propósito se queda, y la basura nunca da una fecha pasada.
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-borradores.ts
import { isDeepStrictEqual } from 'node:util'
import type { Cliente } from '../src/types/domain.ts'
import {
  BORRADOR_KINDS, MAX_BORRADORES, MAX_BYTES, PREFIJO_CLAVE, TEXTO_MOTIVO,
  avisoSalidaEcf, claveAlmacen, claveSesion, eliminarBorrador, etiquetaGuardado, fechaAlReabrir, guardarBorrador, horaGuardado, kindDeCotizacion,
  leerBorrador, leerContenido, listarBorradores, mostrarBorradores,
  type Almacen, type BorradorKind, type ContenidoDe, type ContenidoConduce, type ContenidoEcf, type ContenidoEstandar,
  type ContenidoFerreteria, type ContenidoGratex, type ContenidoSimple, type EntradaBorrador, type LineaEcf, type LineaFerreteria,
  type LineaGratex, type LineaSimple, type MotivoFallo, type Resumen, type ResultadoGuardar,
} from '../src/lib/borradores.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}`)
}
const igual = (a: unknown, b: unknown) => isDeepStrictEqual(a, b)
const viaJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const bytes = (s: string) => new TextEncoder().encode(s).length
const sinLanzar = (f: () => unknown): boolean => {
  try {
    f()
    return true
  } catch {
    return false
  }
}

// Un almacén de mentira sobre un Map, que cuenta las escrituras y puede lanzar en cada operación.
interface Fallos { getLanza?: unknown; setLanza?: unknown; removeLanza?: unknown }
function fakeAlmacen(fallos: Fallos = {}) {
  const m = new Map<string, string>()
  const llamadas = { set: 0, remove: 0 }
  const almacen: Almacen = {
    getItem: (k) => {
      if (fallos.getLanza !== undefined) throw fallos.getLanza
      return m.get(k) ?? null
    },
    setItem: (k, v) => {
      llamadas.set++
      if (fallos.setLanza !== undefined) throw fallos.setLanza
      m.set(k, v)
    },
    removeItem: (k) => {
      llamadas.remove++
      if (fallos.removeLanza !== undefined) throw fallos.removeLanza
      m.delete(k)
    },
  }
  return { almacen, m, llamadas }
}

// ---------------------------------------------------------------------------------------------------------------------
// Un contenido válido por tipo, con TODOS los campos distintos de su valor por defecto: un lector que se olvide de copiar
// un campo (y lo deje en su defecto) no pasa la ida y vuelta. Tipados contra ContenidoDe<K>: si ese tipo cambia, el error de
// tipos sale aquí; si un formulario cambia la forma de sus líneas, sale donde el formulario arma su contenido o se rehidrata
// de un borrador (allí sus líneas se comprueban contra ContenidoDe<K>), no aquí.
// ---------------------------------------------------------------------------------------------------------------------
const S = 'ana@x.com'
const HOY = '2026-12-07'
const R1: Resumen = { cliente: 'Ana Pérez', total: 1234.5, etiqueta: 'E32' }
const R2: Resumen = { cliente: null, total: null, etiqueta: null }

const CLIENTE: Cliente = {
  id: '12', nombre: 'Ana Pérez', contacto: 'Ana', empresa: 'Pérez SRL', tipo: 'Empresa', doc: '131000001', email: 'ana@x.com',
  tel: '809-555-0100', ciudad: 'Santiago', balance: 1500.5, facturas: 3, estado: 'Activo', desde: '2025-01-15', descuento: 10,
  permiteCredito: true, listaPrecio: 2,
}
const LINEAS_ECF: LineaEcf[] = [
  { id: 1, prodId: '7', nombre: 'Tornillo', descripcion: 'Acero 1/2', cant: 2, precio: 15.5, desc: 10, indFact: 2, unidadMedida: 12, tipoItem: 'Servicio', isr: 10 },
  { id: 2, prodId: '', nombre: 'Flete', descripcion: '', cant: 1, precio: 500, desc: 0, indFact: 4, unidadMedida: 43, tipoItem: 'Bien', isr: 0 },
]
const LINEAS_SIMPLE: LineaSimple[] = [
  { id: 1, prodId: '7', descripcion: 'Tornillo', cantidad: 2, precio: 15.5, desc: 10, unidadMedida: 12 },
  { id: 2, prodId: '', descripcion: 'Flete', cantidad: 1, precio: 500, desc: 0, unidadMedida: null },
]
const LINEAS_GRATEX: LineaGratex[] = [
  { id: 1, description: 'Diseño de logo', quantity: 2, amount: 3500 },
  { id: 2, description: 'Hosting', quantity: 1, amount: 1200.25 },
]
const LINEAS_FERRETERIA: LineaFerreteria[] = [
  { id: 1, prodId: '7', descripcion: 'Cemento gris', cantidad: 3, precio: 450, indFact: 2, unidadMedida: 12, tipoItem: 'Servicio' },
  { id: 2, prodId: '', descripcion: 'Flete', cantidad: 1, precio: 800, indFact: 4, unidadMedida: 43, tipoItem: 'Bien' },
]
const ECF: ContenidoEcf = {
  cliente: CLIENTE, tipo: '33', referencia: { codigo: '3', razon: 'Corrige montos', originalENcf: 'E310000000001' },
  metodo: 'Transferencia', precioConItbis: true, obs: 'Entregar el lunes', lineas: LINEAS_ECF,
}
const SIMPLE: ContenidoSimple = { cliente: CLIENTE, clienteLibre: 'Juan del colmado', metodo: 'Efectivo', fecha: '2026-12-12', lineas: LINEAS_SIMPLE }
const GRATEX: ContenidoGratex = { formato: 'gratex', cliente: CLIENTE, enviarCorreo: true, lineas: LINEAS_GRATEX }
const ESTANDAR: ContenidoEstandar = {
  formato: 'estandar', cliente: CLIENTE, clienteLibre: 'Obra Los Prados', fecha: '2026-12-12', descuento: 5.5, notas: 'Válida por 15 días',
  enviarCorreo: true, lineas: LINEAS_FERRETERIA,
}
const FERRETERIA: ContenidoFerreteria = {
  formato: 'ferreteria', cliente: CLIENTE, clienteLibre: 'Ferretería La Esquina', fecha: '2026-12-12',
  ajustes: { cargosBancarios: 100, manejoBancario: 50, manoObra: 2500, abono: 1000, retencion: true, descuento: 7 },
  lineas: LINEAS_FERRETERIA,
}
const CONDUCE: ContenidoConduce = { cliente: CLIENTE, clienteLibre: 'Obra del cliente', fecha: '2026-12-12', lineas: LINEAS_FERRETERIA }
const FIXTURES: { [K in BorradorKind]: ContenidoDe<K> } = {
  factura_ecf: ECF, factura_simple: SIMPLE, cotizacion_gratex: GRATEX, cotizacion_estandar: ESTANDAR,
  cotizacion_ferreteria: FERRETERIA, conduce: CONDUCE,
}
// Un borrador legible tal como lo escribe guardarBorrador, para armar cubos a mano (con un orden o un sobre que guardarBorrador no daría).
const ITEM_ECF = { id: 'bueno', guardadoEn: 500, dia: '2026-12-01', cliente: 'Ana', total: 10, etiqueta: 'E31', contenido: ECF }
// La segunda versión de un contenido: sin cliente elegido (prueba que el null también vuelve) y con solo la primera línea.
const variante = <C extends { cliente: Cliente | null; lineas: unknown[] }>(c: C): C => ({ ...c, cliente: null, lineas: c.lineas.slice(0, 1) })
const sinLineas = <C extends { lineas: unknown[] }>(c: C): C => ({ ...c, lineas: [] })
const idDe = (r: ResultadoGuardar<unknown>): string => (r.ok ? r.borrador.id : '')
const entrada = <C>(id: string | null, contenido: C, resumen: Resumen, ahora: number): EntradaBorrador<C> => ({ id, contenido, resumen, ahora, hoy: HOY })

// ---------------------------------------------------------------------------------------------------------------------
console.log('Vocabulario')
chk('BORRADOR_KINDS: los seis tipos, sin repetir y en este orden',
  BORRADOR_KINDS.length === 6 && new Set(BORRADOR_KINDS).size === 6
  && igual([...BORRADOR_KINDS], ['factura_ecf', 'factura_simple', 'cotizacion_gratex', 'cotizacion_estandar', 'cotizacion_ferreteria', 'conduce']))
chk('kindDeCotizacion: cada formato da su tipo',
  kindDeCotizacion('gratex') === 'cotizacion_gratex' && kindDeCotizacion('estandar') === 'cotizacion_estandar'
  && kindDeCotizacion('ferreteria') === 'cotizacion_ferreteria')
chk('constantes: 20 por clave, 262144 bytes, prefijo de la clave', MAX_BORRADORES === 20 && MAX_BYTES === 262144 && PREFIJO_CLAVE === 'fiscalo.borradores.v1:')
chk('claveAlmacen: fiscalo.borradores.v1:<sesion>:<tipo>', claveAlmacen('ana@x.com', 'conduce') === 'fiscalo.borradores.v1:ana@x.com:conduce')
{
  const motivos: MotivoFallo[] = ['grande', 'limite', 'lleno', 'bloqueado']
  chk('TEXTO_MOTIVO: las cuatro claves y ninguna vacía',
    igual(Object.keys(TEXTO_MOTIVO).sort(), [...motivos].sort()) && motivos.every((k) => TEXTO_MOTIVO[k].trim() !== ''))
  chk('TEXTO_MOTIVO: los cuatro textos, tal cual',
    TEXTO_MOTIVO.grande === 'Este borrador es demasiado grande para guardarse en este equipo. Quita líneas o texto e inténtalo de nuevo.'
    && TEXTO_MOTIVO.limite === 'Ya hay 20 borradores de este tipo en este equipo. Elimina alguno desde el listado e inténtalo de nuevo.'
    && TEXTO_MOTIVO.lleno === 'No hay espacio en el navegador para guardar el borrador. Elimina borradores viejos o libera espacio.'
    && TEXTO_MOTIVO.bloqueado === 'Este navegador no permite guardar borradores (almacenamiento bloqueado o modo privado).')
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('Ida y vuelta, por tipo')
for (const kind of BORRADOR_KINDS) {
  const { almacen, m } = fakeAlmacen()
  const clave = claveAlmacen(S, kind)
  const c1 = FIXTURES[kind]
  const c2 = variante(c1)
  const r1 = guardarBorrador(almacen, S, kind, entrada(null, c1, R1, 1000))
  const r2 = guardarBorrador(almacen, S, kind, entrada(null, c2, R2, 2000))
  const id1 = idDe(r1)
  const id2 = idDe(r2)
  chk(`${kind}: dos guardados nuevos, con ids distintos`, r1.ok && r2.ok && id1 !== '' && id2 !== '' && id1 !== id2)
  chk(`${kind}: el id nuevo es <ahora en base 36>-<6 letras o números>`,
    r1.ok && r1.borrador.id.startsWith(`${(1000).toString(36)}-`) && /^[0-9a-z]+-[0-9a-z]{1,6}$/.test(id1))

  const lista = listarBorradores(almacen, S, kind)
  chk(`${kind}: la lista trae los dos, el más nuevo primero`, lista.length === 2 && lista[0].id === id2 && lista[1].id === id1)
  chk(`${kind}: los contenidos vuelven iguales a lo guardado (líneas 1..n)`,
    igual(lista[0]?.contenido, viaJson(c2)) && igual(lista[1]?.contenido, viaJson(c1)))
  chk(`${kind}: el resumen, la hora y el día vuelven`,
    lista[1]?.cliente === 'Ana Pérez' && lista[1].total === 1234.5 && lista[1].etiqueta === 'E32' && lista[1].guardadoEn === 1000
    && lista[1].dia === HOY && lista[0].cliente === null && lista[0].total === null && lista[0].etiqueta === null && lista[0].guardadoEn === 2000)
  chk(`${kind}: leerBorrador encuentra uno por su id; uno que no existe da null`,
    igual(leerBorrador(almacen, S, kind, id1), lista[1]) && leerBorrador(almacen, S, kind, 'no-existe') === null)

  const r3 = guardarBorrador(almacen, S, kind, entrada(id1, sinLineas(c1), R2, 3000))
  const lista3 = listarBorradores(almacen, S, kind)
  chk(`${kind}: guardar con el id devuelto actualiza en su sitio (siguen 2, cambian la hora y el contenido)`,
    r3.ok && idDe(r3) === id1 && lista3.length === 2 && lista3[0].id === id1 && lista3[0].guardadoEn === 3000
    && igual(lista3[0].contenido, viaJson(sinLineas(c1))) && lista3[1].id === id2 && lista3[1].guardadoEn === 2000)

  chk(`${kind}: eliminarBorrador quita uno y deja el otro`,
    eliminarBorrador(almacen, S, kind, id1) && listarBorradores(almacen, S, kind).map((b) => b.id).join() === id2 && m.has(clave))
  chk(`${kind}: al irse el último desaparece la clave`,
    eliminarBorrador(almacen, S, kind, id2) && !m.has(clave) && listarBorradores(almacen, S, kind).length === 0)
  const { almacen: a2, m: m2, llamadas } = fakeAlmacen()
  guardarBorrador(a2, S, kind, entrada('x', c1, R1, 1))
  const antes = m2.get(clave)
  llamadas.set = 0
  chk(`${kind}: eliminar un id que no está da true y no escribe nada`,
    eliminarBorrador(a2, S, kind, 'otro') && m2.get(clave) === antes && llamadas.set === 0 && llamadas.remove === 0)
}
{
  // El orden de la lista lo manda guardadoEn, no el orden en que el cubo tenga los borradores.
  const { almacen, m } = fakeAlmacen()
  const it = (id: string, guardadoEn: number) => ({ ...ITEM_ECF, id, guardadoEn })
  m.set(claveAlmacen(S, 'factura_ecf'), JSON.stringify({ v: 1, items: [it('a', 100), it('c', 300), it('b', 200)] }))
  chk('la lista ordena por guardadoEn, el más nuevo primero, aunque el cubo esté en otro orden',
    listarBorradores(almacen, S, 'factura_ecf').map((b) => b.id).join() === 'c,b,a')
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('Límites: 20 por clave y 262144 bytes')
{
  const { almacen, m } = fakeAlmacen()
  const clave = claveAlmacen(S, 'conduce')
  const ids: string[] = []
  for (let i = 0; i < MAX_BORRADORES; i++) ids.push(idDe(guardarBorrador(almacen, S, 'conduce', entrada(null, CONDUCE, R1, 1000 + i))))
  chk('20 guardados: caben', ids.every((id) => id !== '') && listarBorradores(almacen, S, 'conduce').length === MAX_BORRADORES)
  const antes = m.get(clave)
  const r21 = guardarBorrador(almacen, S, 'conduce', entrada(null, CONDUCE, R1, 5000))
  chk('el 21 nuevo (id null): límite, y el cubo queda idéntico byte a byte', !r21.ok && r21.motivo === 'limite' && m.get(clave) === antes)
  const r21b = guardarBorrador(almacen, S, 'conduce', entrada('de-otro-lado', CONDUCE, R1, 5000))
  chk('un id que no está en el cubo también es un borrador nuevo: límite', !r21b.ok && r21b.motivo === 'limite' && m.get(clave) === antes)
  const rAct = guardarBorrador(almacen, S, 'conduce', entrada(ids[7], sinLineas(CONDUCE), R2, 6000))
  const lista = listarBorradores(almacen, S, 'conduce')
  chk('actualizar uno de los 20 sí se puede, y siguen siendo 20', rAct.ok && lista.length === MAX_BORRADORES && lista[0].id === ids[7])
  chk('el límite es por clave: el mismo tipo de otra persona y otro tipo de la misma persona no lo sienten',
    guardarBorrador(almacen, 'beto@x.com', 'conduce', entrada(null, CONDUCE, R1, 7000)).ok
    && guardarBorrador(almacen, S, 'factura_simple', entrada(null, SIMPLE, R1, 7000)).ok)
}
{
  // Los borradores ilegibles no cuentan para el límite: la escritura los purga.
  const { almacen, m } = fakeAlmacen()
  const clave = claveAlmacen(S, 'conduce')
  const bueno = (i: number) => ({ id: `b${i}`, guardadoEn: 100 + i, dia: HOY, cliente: null, total: null, etiqueta: null, contenido: CONDUCE })
  const malo = (i: number) => ({ id: `m${i}`, guardadoEn: 100 + i, dia: HOY, cliente: null, total: null, etiqueta: null, contenido: null })
  const items = [...Array.from({ length: 17 }, (_, i) => bueno(i)), malo(0), malo(1), malo(2)]
  m.set(clave, JSON.stringify({ v: 1, items }))
  const r = guardarBorrador(almacen, S, 'conduce', entrada(null, CONDUCE, R1, 9000))
  chk('20 en el cubo pero 3 ilegibles: el nuevo cabe y el cubo queda con 18 legibles', r.ok && listarBorradores(almacen, S, 'conduce').length === 18
    && (JSON.parse(m.get(clave) ?? '{}') as { items: unknown[] }).items.length === 18)
}
{
  const clave = claveAlmacen(S, 'factura_ecf')
  const ecfConObs = (obs: string): EntradaBorrador<ContenidoEcf> => ({
    id: 'fijo', contenido: { ...ECF, obs }, resumen: R1, ahora: 5000, hoy: HOY,
  })
  const itemGuardado = (m: Map<string, string>) => JSON.stringify((JSON.parse(m.get(clave) ?? '{}') as { items: unknown[] }).items[0])

  const medida = fakeAlmacen()
  guardarBorrador(medida.almacen, S, 'factura_ecf', ecfConObs(''))
  const base = bytes(itemGuardado(medida.m))
  chk('medida: el borrador con obs vacío pesa bastante menos que el tope', base > 0 && base < MAX_BYTES / 4)

  const justo = fakeAlmacen()
  const rJusto = guardarBorrador(justo.almacen, S, 'factura_ecf', ecfConObs('a'.repeat(MAX_BYTES - base)))
  chk('un borrador de exactamente MAX_BYTES bytes se guarda', rJusto.ok && bytes(itemGuardado(justo.m)) === MAX_BYTES)

  const exceso = fakeAlmacen()
  const rExceso = guardarBorrador(exceso.almacen, S, 'factura_ecf', ecfConObs('a'.repeat(MAX_BYTES - base + 1)))
  chk('un byte más: grande, y no se escribe nada', !rExceso.ok && rExceso.motivo === 'grande' && exceso.m.size === 0 && exceso.llamadas.set === 0)

  const enie = fakeAlmacen()
  const rEnie = guardarBorrador(enie.almacen, S, 'factura_ecf', ecfConObs('ñ'.repeat(140000)))
  chk("'ñ' x 140000 (2 bytes cada una, menos letras que MAX_BYTES): grande, porque se miden bytes y no letras",
    !rEnie.ok && rEnie.motivo === 'grande' && enie.m.size === 0)
  const bajoElTope = fakeAlmacen()
  chk("'ñ' x 110000 (220000 bytes, bajo el tope): se guarda", guardarBorrador(bajoElTope.almacen, S, 'factura_ecf', ecfConObs('ñ'.repeat(110000))).ok)

  // El borrador que ya estaba no se pierde porque la nueva versión sea demasiado grande.
  const previo = fakeAlmacen()
  guardarBorrador(previo.almacen, S, 'factura_ecf', ecfConObs('chico'))
  const copia = previo.m.get(clave)
  const rGrande = guardarBorrador(previo.almacen, S, 'factura_ecf', ecfConObs('a'.repeat(MAX_BYTES)))
  chk('actualizar con algo demasiado grande: grande, y la versión anterior sigue intacta', !rGrande.ok && rGrande.motivo === 'grande' && previo.m.get(clave) === copia)
  // `grande` se decide antes de mirar el almacén: gana al límite.
  const lleno20 = fakeAlmacen()
  for (let i = 0; i < MAX_BORRADORES; i++) guardarBorrador(lleno20.almacen, S, 'factura_ecf', entrada(null, ECF, R1, 100 + i))
  const rOrden = guardarBorrador(lleno20.almacen, S, 'factura_ecf', ecfConObs('a'.repeat(MAX_BYTES)))
  chk('en un cubo lleno, uno nuevo y enorme dice grande (se comprueba antes que el límite)', !rOrden.ok && rOrden.motivo === 'grande')
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('Almacén que falla o está roto (RF1)')
{
  const cuota = fakeAlmacen({ setLanza: { name: 'QuotaExceededError' } })
  const rCuota = guardarBorrador(cuota.almacen, S, 'conduce', entrada(null, CONDUCE, R1, 1))
  chk('setItem lanza { name: QuotaExceededError } (ni siquiera es un Error): lleno', !rCuota.ok && rCuota.motivo === 'lleno')
  const firefox = fakeAlmacen({ setLanza: { name: 'NS_ERROR_DOM_QUOTA_REACHED' } })
  const rFirefox = guardarBorrador(firefox.almacen, S, 'conduce', entrada(null, CONDUCE, R1, 1))
  chk('setItem lanza NS_ERROR_DOM_QUOTA_REACHED: lleno', !rFirefox.ok && rFirefox.motivo === 'lleno')
  const otro = fakeAlmacen({ setLanza: new Error('x') })
  const rOtro = guardarBorrador(otro.almacen, S, 'conduce', entrada(null, CONDUCE, R1, 1))
  chk('setItem lanza un Error cualquiera (SecurityError, modo privado): bloqueado', !rOtro.ok && rOtro.motivo === 'bloqueado')
  const raro = fakeAlmacen({ setLanza: 'texto suelto' })
  const rRaro = guardarBorrador(raro.almacen, S, 'conduce', entrada(null, CONDUCE, R1, 1))
  chk('setItem lanza algo que no es un objeto: bloqueado', !rRaro.ok && rRaro.motivo === 'bloqueado')
  chk('sin almacén: bloqueado', (() => {
    const r = guardarBorrador(null, S, 'conduce', entrada(null, CONDUCE, R1, 1))
    return !r.ok && r.motivo === 'bloqueado'
  })())
  chk('sin sesión: bloqueado, y no se escribe nada', (() => {
    const { almacen, m } = fakeAlmacen()
    const r = guardarBorrador(almacen, null, 'conduce', entrada(null, CONDUCE, R1, 1))
    return !r.ok && r.motivo === 'bloqueado' && m.size === 0
  })())
  chk('ninguna de esas lanza',
    sinLanzar(() => guardarBorrador(cuota.almacen, S, 'conduce', entrada(null, CONDUCE, R1, 1)))
    && sinLanzar(() => guardarBorrador(raro.almacen, S, 'conduce', entrada(null, CONDUCE, R1, 1)))
    && sinLanzar(() => guardarBorrador(null, S, 'conduce', entrada(null, CONDUCE, R1, 1)))
    && sinLanzar(() => guardarBorrador(cuota.almacen, null, 'conduce', entrada(null, CONDUCE, R1, 1))))

  // Contenido que JSON no puede serializar (un formulario no debería armarlo, pero guardar tampoco lanza con él): falla con
  // `grande` (la causa realista es "Invalid string length"), no escribe nada y deja intacta la versión que ya estaba guardada.
  const circular: ContenidoConduce = { ...CONDUCE }
  Object.assign(circular, { yo: circular })
  const noSerializables: [string, ContenidoConduce][] = [
    ['una referencia circular', circular],
    ['un BigInt', { ...CONDUCE, clienteLibre: BigInt(1) as unknown as string }],
    ['un toJSON que lanza (RangeError: Invalid string length)', {
      ...CONDUCE, clienteLibre: { toJSON: () => { throw new RangeError('Invalid string length') } } as unknown as string,
    }],
  ]
  for (const [nombre, contenido] of noSerializables) {
    const clave = claveAlmacen(S, 'conduce')
    const nuevo = fakeAlmacen()
    const salidaNuevo: ResultadoGuardar<ContenidoConduce>[] = []
    const sinErrorNuevo = sinLanzar(() => salidaNuevo.push(guardarBorrador(nuevo.almacen, S, 'conduce', entrada(null, contenido, R1, 1))))
    const rNuevo = salidaNuevo[0]
    chk(`borrador nuevo con ${nombre}: guardar no lanza, dice grande y no escribe nada`,
      sinErrorNuevo && rNuevo !== undefined && !rNuevo.ok && rNuevo.motivo === 'grande' && nuevo.llamadas.set === 0 && nuevo.m.size === 0)

    const previo = fakeAlmacen()
    guardarBorrador(previo.almacen, S, 'conduce', entrada('previo', CONDUCE, R1, 1))
    const antes = previo.m.get(clave)
    previo.llamadas.set = 0
    const salidaPrevio: ResultadoGuardar<ContenidoConduce>[] = []
    const sinErrorPrevio = sinLanzar(() => salidaPrevio.push(guardarBorrador(previo.almacen, S, 'conduce', entrada('previo', contenido, R1, 2))))
    const rPrevio = salidaPrevio[0]
    chk(`actualizar con ${nombre}: no lanza, dice grande, no escribe y la versión anterior sigue intacta`,
      sinErrorPrevio && rPrevio !== undefined && !rPrevio.ok && rPrevio.motivo === 'grande' && previo.llamadas.set === 0
      && previo.m.get(clave) === antes && listarBorradores(previo.almacen, S, 'conduce').length === 1)
  }

  // getItem que lanza: se lee como vacío, y guardar no escribe encima de lo que no se pudo leer.
  const sinLectura = fakeAlmacen({ getLanza: new Error('SecurityError') })
  chk('getItem lanza: listarBorradores devuelve [] y leerBorrador null, sin lanzar',
    igual(listarBorradores(sinLectura.almacen, S, 'conduce'), []) && leerBorrador(sinLectura.almacen, S, 'conduce', 'x') === null
    && sinLanzar(() => listarBorradores(sinLectura.almacen, S, 'conduce')))
  const rSinLectura = guardarBorrador(sinLectura.almacen, S, 'conduce', entrada(null, CONDUCE, R1, 1))
  chk('getItem lanza: guardar dice bloqueado y no escribe encima (no se sabe qué había)',
    !rSinLectura.ok && rSinLectura.motivo === 'bloqueado' && sinLectura.llamadas.set === 0)
  chk('getItem lanza: eliminar da false, sin lanzar', !eliminarBorrador(sinLectura.almacen, S, 'conduce', 'x') && sinLanzar(() => eliminarBorrador(sinLectura.almacen, S, 'conduce', 'x')))

  // eliminar cuando la escritura lanza: con dos borradores se reescribe (setItem); con uno se quita la clave (removeItem).
  const clave = claveAlmacen(S, 'conduce')
  const item = (id: string) => ({ id, guardadoEn: 10, dia: HOY, cliente: null, total: null, etiqueta: null, contenido: CONDUCE })
  const dos = JSON.stringify({ v: 1, items: [item('a'), item('b')] })
  const uno = JSON.stringify({ v: 1, items: [item('a')] })
  const sinSet = fakeAlmacen({ setLanza: new Error('x') })
  sinSet.m.set(clave, dos)
  chk('setItem lanza al eliminar uno de dos: false, y lo guardado sigue ahí', !eliminarBorrador(sinSet.almacen, S, 'conduce', 'a') && sinSet.m.get(clave) === dos)
  const sinRemove = fakeAlmacen({ removeLanza: new Error('x') })
  sinRemove.m.set(clave, uno)
  chk('removeItem lanza al eliminar el último: false, y lo guardado sigue ahí', !eliminarBorrador(sinRemove.almacen, S, 'conduce', 'a') && sinRemove.m.get(clave) === uno)
  chk('eliminar sin almacén o sin sesión: nada que quitar, true, sin lanzar',
    eliminarBorrador(null, S, 'conduce', 'a') && eliminarBorrador(sinRemove.almacen, null, 'conduce', 'a')
    && sinLanzar(() => eliminarBorrador(null, null, 'conduce', 'a')))
  chk('sin almacén o sin sesión: la lista es [] y leerBorrador null',
    igual(listarBorradores(null, S, 'conduce'), []) && igual(listarBorradores(sinRemove.almacen, null, 'conduce'), [])
    && leerBorrador(null, S, 'conduce', 'a') === null && leerBorrador(sinRemove.almacen, null, 'conduce', 'a') === null)
  // Sin sesión no es la sesión llamada "null": ni lista, ni lee, ni quita lo que haya bajo esa clave.
  const delTextoNull = fakeAlmacen()
  const claveNull = claveAlmacen('null', 'conduce')
  delTextoNull.m.set(claveNull, uno)
  chk('sin sesión no se confunde con una sesión de nombre "null": no lista, no lee y no quita lo que hay bajo esa clave',
    igual(listarBorradores(delTextoNull.almacen, null, 'conduce'), []) && leerBorrador(delTextoNull.almacen, null, 'conduce', 'a') === null
    && eliminarBorrador(delTextoNull.almacen, null, 'conduce', 'a') && delTextoNull.m.get(claveNull) === uno
    && listarBorradores(delTextoNull.almacen, 'null', 'conduce').length === 1)
}
{
  const clave = claveAlmacen(S, 'factura_ecf')
  // Los cinco primeros son los del brief; los que llevan un borrador bueno dentro prueban que el sobre se rechaza ENTERO
  // (con el cubo vacío, ignorar la versión daría [] igual).
  const corruptos: [string, string][] = [
    ['JSON que no es JSON', '{no json'], ['null', 'null'], ['un arreglo', '[]'], ['otra versión (v:2)', '{"v":2,"items":[]}'],
    ['items que es un objeto', '{"v":1,"items":{}}'], ['texto vacío', ''], ['un número', '5'], ['sin v', '{"items":[]}'],
    ['v:2 con un borrador bueno dentro', JSON.stringify({ v: 2, items: [ITEM_ECF] })],
    ['sin v, con un borrador bueno dentro', JSON.stringify({ items: [ITEM_ECF] })],
    ['v como texto ("1"), con un borrador bueno dentro', JSON.stringify({ v: '1', items: [ITEM_ECF] })],
    ['items que es un objeto con un borrador bueno', JSON.stringify({ v: 1, items: { 0: ITEM_ECF } })],
  ]
  for (const [nombre, raw] of corruptos) {
    const { almacen, m } = fakeAlmacen()
    m.set(clave, raw)
    chk(`cubo corrupto (${nombre}): la lista es []`, igual(listarBorradores(almacen, S, 'factura_ecf'), []))
  }
  {
    const { almacen, m } = fakeAlmacen()
    m.set(clave, JSON.stringify({ v: 1, items: [ITEM_ECF] }))
    chk('control: el mismo sobre bien formado ({"v":1,"items":[bueno]}) sí lista el borrador', listarBorradores(almacen, S, 'factura_ecf').length === 1)
  }
  const { almacen, m } = fakeAlmacen()
  m.set(clave, '{no json')
  const r = guardarBorrador(almacen, S, 'factura_ecf', entrada(null, ECF, R1, 1000))
  chk('guardar sobre un cubo corrupto lo purga: queda solo el nuevo', r.ok && listarBorradores(almacen, S, 'factura_ecf').length === 1
    && (JSON.parse(m.get(clave) ?? '{}') as { v: number; items: unknown[] }).v === 1)
}
{
  const clave = claveAlmacen(S, 'factura_ecf')
  const bueno = ITEM_ECF
  const malos: unknown[] = [
    { guardadoEn: 600, dia: '2026-12-01', contenido: ECF }, // sin id
    { id: '', guardadoEn: 600, dia: '2026-12-01', contenido: ECF }, // id vacío
    { id: 7, guardadoEn: 600, dia: '2026-12-01', contenido: ECF }, // id que no es texto
    { id: 'a', guardadoEn: '700', dia: '2026-12-01', contenido: ECF }, // guardadoEn texto
    { id: 'b', guardadoEn: 800, dia: '2026-12-01', contenido: { ...ECF, lineas: {} } }, // lineas un objeto
    { id: 'c', guardadoEn: 900, dia: '2026-12-01', contenido: null }, // contenido null
    { id: 'd', guardadoEn: 910, dia: '2026-12-01' }, // sin contenido
    { id: 'e', guardadoEn: 920, dia: '2026-12-01', contenido: { ...ECF, tipo: '41' } }, // tipo que el formulario no emite
    5, null, 'x', [],
  ]
  const { almacen, m } = fakeAlmacen()
  m.set(clave, JSON.stringify({ v: 1, items: [malos[0], bueno, ...malos.slice(1)] }))
  const lista = listarBorradores(almacen, S, 'factura_ecf')
  chk('un cubo con uno bueno y trece malos lista solo el bueno', lista.length === 1 && lista[0].id === 'bueno' && igual(lista[0].contenido, viaJson(ECF)))
  chk('leerBorrador de uno malo da null; del bueno lo encuentra', leerBorrador(almacen, S, 'factura_ecf', 'c') === null && leerBorrador(almacen, S, 'factura_ecf', 'bueno')?.id === 'bueno')
  const r = guardarBorrador(almacen, S, 'factura_ecf', entrada(null, ECF, R1, 1000))
  const crudo = (JSON.parse(m.get(clave) ?? '{}') as { items: { id: string }[] }).items
  chk('la siguiente escritura purga los malos: el cubo guarda solo el bueno y el nuevo',
    r.ok && crudo.length === 2 && crudo.some((i) => i.id === 'bueno') && crudo.some((i) => i.id === idDe(r)))

  // guardadoEn infinito (1e999 se lee como Infinity) y los que se leen bien aunque les falte algo.
  const conInfinito = `{"v":1,"items":[{"id":"inf","guardadoEn":1e999,"dia":"2026-12-01","contenido":${JSON.stringify(ECF)}},`
    + `{"id":"sin-dia","guardadoEn":10,"dia":"2026-13-45","cliente":5,"total":"x","etiqueta":7,"contenido":${JSON.stringify(ECF)}}]}`
  const b2 = fakeAlmacen()
  b2.m.set(clave, conInfinito)
  const lista2 = listarBorradores(b2.almacen, S, 'factura_ecf')
  chk('guardadoEn 1e999 (infinito) se salta', lista2.length === 1 && lista2[0].id === 'sin-dia')
  chk('un día que no es una fecha real se lee como vacío; un resumen que no es texto ni número, como null',
    lista2[0]?.dia === '' && lista2[0].cliente === null && lista2[0].total === null && lista2[0].etiqueta === null)
  const cuerpoSucio = { id: 'x', guardadoEn: 1, dia: HOY, contenido: { ...ECF, lineas: [{ ...LINEAS_ECF[0], cant: 'x', desc: 150 }] } }
  const b3 = fakeAlmacen()
  b3.m.set(clave, JSON.stringify({ v: 1, items: [cuerpoSucio] }))
  const limpio = listarBorradores(b3.almacen, S, 'factura_ecf')[0]
  chk('la lista devuelve el contenido ya saneado por el lector (cant "x" → 1, desc 150 → 100)', limpio?.contenido.lineas[0].cant === 1 && limpio.contenido.lineas[0].desc === 100)
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('De quién es cada borrador (RF4)')
chk('claveSesion: el correo recortado y en minúsculas', claveSesion({ id: 1, email: ' Ana@X.com ' }) === 'ana@x.com')
chk('claveSesion: sin correo, u<id>', claveSesion({ id: 7 }) === 'u7')
chk('claveSesion: correo en blanco o null, u<id>', claveSesion({ id: 7, email: '  ' }) === 'u7' && claveSesion({ id: 7, email: null }) === 'u7')
chk('claveSesion: con empresa, @<empresa.id> (y otra empresa da otra clave)',
  claveSesion({ id: 1, email: 'a@x.com', empresa: { id: 5 } }) === 'a@x.com@5'
  && claveSesion({ id: 1, email: 'a@x.com', empresa: { id: 6 } }) === 'a@x.com@6'
  && claveSesion({ id: 1, email: 'a@x.com', empresa: { id: 5 } }) !== claveSesion({ id: 1, email: 'a@x.com', empresa: { id: 6 } }))
chk('claveSesion: u<id> también lleva la empresa; empresa null no añade nada',
  claveSesion({ id: 7, empresa: { id: 5 } }) === 'u7@5' && claveSesion({ id: 7, email: 'a@x.com', empresa: null }) === 'a@x.com')
chk('claveSesion: null o undefined, null (sin sesión no hay almacén)', claveSesion(null) === null && claveSesion(undefined) === null)
{
  const { almacen } = fakeAlmacen()
  guardarBorrador(almacen, 'ana@x.com', 'factura_ecf', entrada(null, ECF, R1, 1000))
  chk('otra persona no ve los borradores de Ana', listarBorradores(almacen, 'beto@x.com', 'factura_ecf').length === 0)
  chk('la misma persona en otra empresa no ve los de la primera', listarBorradores(almacen, 'ana@x.com@5', 'factura_ecf').length === 0)
  chk('otro tipo de la misma persona no ve los de factura e-CF',
    BORRADOR_KINDS.filter((k) => k !== 'factura_ecf').every((k) => listarBorradores(almacen, 'ana@x.com', k).length === 0))
  chk('Ana sí ve el suyo', listarBorradores(almacen, 'ana@x.com', 'factura_ecf').length === 1)

  const { almacen: a2 } = fakeAlmacen()
  guardarBorrador(a2, S, 'cotizacion_gratex', entrada(null, GRATEX, R1, 1000))
  chk('los tres formatos de cotización son cubos aparte: lo de Gratex no sale en Estándar ni en Ferretería',
    listarBorradores(a2, S, 'cotizacion_gratex').length === 1 && listarBorradores(a2, S, 'cotizacion_estandar').length === 0
    && listarBorradores(a2, S, 'cotizacion_ferreteria').length === 0)
  chk('y tampoco con la clave de otro tipo: eliminar el id de otra persona no toca lo de Ana',
    eliminarBorrador(a2, 'beto@x.com', 'cotizacion_gratex', listarBorradores(a2, S, 'cotizacion_gratex')[0].id)
    && listarBorradores(a2, S, 'cotizacion_gratex').length === 1)

  // Un contenido de un formato metido en la clave de otro (cubo mezclado) no se lee.
  const { almacen: a3, m: m3 } = fakeAlmacen()
  m3.set(claveAlmacen(S, 'cotizacion_estandar'), JSON.stringify({ v: 1, items: [{ id: 'z', guardadoEn: 1, dia: HOY, contenido: FERRETERIA }] }))
  chk('un contenido de Ferretería guardado bajo la clave de Estándar no se lista', listarBorradores(a3, S, 'cotizacion_estandar').length === 0)
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('Lectores tolerantes: lo que aceptan y lo que rechazan (RF1)')
for (const kind of BORRADOR_KINDS) {
  chk(`${kind}: un contenido válido se acepta tal cual (tras pasar por JSON)`, igual(leerContenido(kind, viaJson(FIXTURES[kind])), viaJson(FIXTURES[kind])))
  chk(`${kind}: devuelve un objeto nuevo, no el mismo que se le dio`, (() => {
    const raw = viaJson(FIXTURES[kind])
    return leerContenido(kind, raw) !== raw
  })())
  chk(`${kind}: null, texto, número y arreglo se rechazan`,
    leerContenido(kind, null) === null && leerContenido(kind, undefined) === null && leerContenido(kind, 'x') === null
    && leerContenido(kind, 5) === null && leerContenido(kind, []) === null && leerContenido(kind, true) === null)
  const sinLineasClave = Object.fromEntries(Object.entries(viaJson(FIXTURES[kind])).filter(([k]) => k !== 'lineas'))
  chk(`${kind}: lineas que falta, que es un objeto, un texto, un número o null: se rechaza`,
    leerContenido(kind, sinLineasClave) === null && leerContenido(kind, { ...FIXTURES[kind], lineas: {} }) === null
    && leerContenido(kind, { ...FIXTURES[kind], lineas: 'x' }) === null && leerContenido(kind, { ...FIXTURES[kind], lineas: 5 }) === null
    && leerContenido(kind, { ...FIXTURES[kind], lineas: null }) === null)
  chk(`${kind}: una línea que es un número, null, texto o arreglo rechaza todo el borrador`,
    leerContenido(kind, { ...FIXTURES[kind], lineas: [5] }) === null && leerContenido(kind, { ...FIXTURES[kind], lineas: [null] }) === null
    && leerContenido(kind, { ...FIXTURES[kind], lineas: ['x'] }) === null && leerContenido(kind, { ...FIXTURES[kind], lineas: [[]] }) === null
    && leerContenido(kind, { ...FIXTURES[kind], lineas: [FIXTURES[kind].lineas[0], 5] }) === null)
  chk(`${kind}: sin líneas (arreglo vacío) es un borrador válido`, leerContenido(kind, sinLineas(FIXTURES[kind])) !== null)
}
chk('e-CF: tipo "41" se rechaza (el formulario en blanco no lo emite); también 43, 47, falta, número, null',
  ['41', '43', '47', '99', '', undefined, 31, null].every((tipo) => leerContenido('factura_ecf', { ...ECF, tipo }) === null))
chk('e-CF: los siete tipos que sí se emiten se aceptan', ['31', '32', '33', '34', '44', '45', '46'].every((tipo) => leerContenido('factura_ecf', { ...ECF, tipo })?.tipo === tipo))
{
  const cotizaciones: [BorradorKind, string][] = [['cotizacion_gratex', 'gratex'], ['cotizacion_estandar', 'estandar'], ['cotizacion_ferreteria', 'ferreteria']]
  for (const [kind, formato] of cotizaciones) {
    const otros = cotizaciones.map(([, f]) => f).filter((f) => f !== formato)
    chk(`${kind}: su formato "${formato}" se acepta; ${otros.map((o) => `"${o}"`).join(' y ')}, uno desconocido, falta o un número, no`,
      leerContenido(kind, FIXTURES[kind]) !== null && otros.every((f) => leerContenido(kind, { ...FIXTURES[kind], formato: f }) === null)
      && leerContenido(kind, { ...FIXTURES[kind], formato: 'otro' }) === null && leerContenido(kind, { ...FIXTURES[kind], formato: undefined }) === null
      && leerContenido(kind, { ...FIXTURES[kind], formato: 1 }) === null)
  }
}

console.log('Lectores: lo que se sanea (texto, números, booleanos y líneas)')
{
  const lineaEcf = (extra: Record<string, unknown>) => leerContenido('factura_ecf', { ...ECF, lineas: [{ ...LINEAS_ECF[0], ...extra }] })?.lineas[0]
  chk('e-CF: cant "x" → 1', lineaEcf({ cant: 'x' })?.cant === 1)
  chk('e-CF: cant leído de 1e999 (infinito) → 1', lineaEcf({ cant: JSON.parse('1e999') })?.cant === 1)
  chk('e-CF: cant NaN, null, una cadena numérica ("3"): el defecto 1', lineaEcf({ cant: NaN })?.cant === 1 && lineaEcf({ cant: null })?.cant === 1 && lineaEcf({ cant: '3' })?.cant === 1)
  chk('e-CF: precio que no es un número finito → 0', lineaEcf({ precio: 'x' })?.precio === 0 && lineaEcf({ precio: JSON.parse('-1e999') })?.precio === 0)
  chk('e-CF: un número finito se respeta tal cual (cant 0, precio 1234.5678)', lineaEcf({ cant: 0 })?.cant === 0 && lineaEcf({ precio: 1234.5678 })?.precio === 1234.5678)
  chk('e-CF: desc 150 → 100, desc -5 → 0, desc 33.3 se queda, desc "x" → 0',
    lineaEcf({ desc: 150 })?.desc === 100 && lineaEcf({ desc: -5 })?.desc === 0 && lineaEcf({ desc: 33.3 })?.desc === 33.3 && lineaEcf({ desc: 'x' })?.desc === 0)
  chk('e-CF: indFact 9 → 1 (también 0, 5, 2.5, "2", null); 1 a 4 se respetan',
    [9, 0, 5, 2.5, '2', null].every((v) => lineaEcf({ indFact: v })?.indFact === 1) && ([1, 2, 3, 4] as const).every((v) => lineaEcf({ indFact: v })?.indFact === v))
  chk('e-CF: unidadMedida 0 → 43 (también -1, 2.5, "7", null); un entero positivo se respeta',
    [0, -1, 2.5, '7', null, JSON.parse('1e999')].every((v) => lineaEcf({ unidadMedida: v })?.unidadMedida === 43) && lineaEcf({ unidadMedida: 7 })?.unidadMedida === 7)
  chk('e-CF: tipoItem "x" → "Bien"; solo "Servicio" exacto es Servicio ("servicio" no)',
    lineaEcf({ tipoItem: 'x' })?.tipoItem === 'Bien' && lineaEcf({ tipoItem: 'servicio' })?.tipoItem === 'Bien' && lineaEcf({ tipoItem: 'Servicio' })?.tipoItem === 'Servicio')
  chk('e-CF: un texto que no es texto → "" (prodId, nombre, descripcion)', (() => {
    const l = lineaEcf({ prodId: 7, nombre: null, descripcion: {} })
    return l?.prodId === '' && l.nombre === '' && l.descripcion === ''
  })())
  chk('e-CF: isr 150 → 100, isr -5 → 0, isr 10.5 se queda, isr "x" o null → 0; sin el campo (borrador viejo) → 0',
    lineaEcf({ isr: 150 })?.isr === 100 && lineaEcf({ isr: -5 })?.isr === 0 && lineaEcf({ isr: 10.5 })?.isr === 10.5
    && lineaEcf({ isr: 'x' })?.isr === 0 && lineaEcf({ isr: null })?.isr === 0 && lineaEcf({ isr: undefined })?.isr === 0)
  const ids = leerContenido('factura_ecf', { ...ECF, lineas: [{ ...LINEAS_ECF[0], id: 7 }, { ...LINEAS_ECF[0], id: 7 }, { ...LINEAS_ECF[0], id: 0.5 }, { ...LINEAS_ECF[0] }, { ...LINEAS_ECF[0], id: 'x' }] })
  chk('ids de línea impares o repetidos → 1..n', igual(ids?.lineas.map((l) => l.id), [1, 2, 3, 4, 5]))
  const defectoEcf = leerContenido('factura_ecf', { tipo: '31', lineas: [{}] })
  chk('e-CF: una línea vacía toma todos los defectos',
    igual(defectoEcf?.lineas[0], { id: 1, prodId: '', nombre: '', descripcion: '', cant: 1, precio: 0, desc: 0, indFact: 1, unidadMedida: 43, tipoItem: 'Bien', isr: 0 }))
  chk('e-CF: un contenido casi vacío toma los defectos de todo lo demás',
    igual(defectoEcf, { cliente: null, tipo: '31', referencia: { codigo: '', razon: '', originalENcf: '' }, metodo: '', precioConItbis: false, obs: '', lineas: defectoEcf?.lineas }))
  chk('e-CF: texto que no es texto → ""; booleano que no es true → false',
    (() => {
      const c = leerContenido('factura_ecf', { ...ECF, metodo: 5, obs: null, precioConItbis: 'true' })
      return c?.metodo === '' && c.obs === '' && c.precioConItbis === false
    })() && leerContenido('factura_ecf', { ...ECF, precioConItbis: 1 })?.precioConItbis === false && leerContenido('factura_ecf', { ...ECF, precioConItbis: true })?.precioConItbis === true)
  chk('e-CF: referencia.codigo "9" → ""; 1 a 5 (como texto) se respetan; un número o un texto raro, no',
    leerContenido('factura_ecf', { ...ECF, referencia: { ...ECF.referencia, codigo: '9' } })?.referencia.codigo === ''
    && (['1', '2', '3', '4', '5'] as const).every((c) => leerContenido('factura_ecf', { ...ECF, referencia: { ...ECF.referencia, codigo: c } })?.referencia.codigo === c)
    && leerContenido('factura_ecf', { ...ECF, referencia: { ...ECF.referencia, codigo: 3 } })?.referencia.codigo === ''
    && leerContenido('factura_ecf', { ...ECF, referencia: { ...ECF.referencia, codigo: '0' } })?.referencia.codigo === '')
  chk('e-CF: una referencia que falta o no es un objeto no rechaza el borrador (queda en blanco)',
    igual(leerContenido('factura_ecf', { ...ECF, referencia: undefined })?.referencia, { codigo: '', razon: '', originalENcf: '' })
    && igual(leerContenido('factura_ecf', { ...ECF, referencia: 'x' })?.referencia, { codigo: '', razon: '', originalENcf: '' })
    && igual(leerContenido('factura_ecf', { ...ECF, referencia: [] })?.referencia, { codigo: '', razon: '', originalENcf: '' }))

  const lineaSimple = (extra: Record<string, unknown>) => leerContenido('factura_simple', { ...SIMPLE, lineas: [{ ...LINEAS_SIMPLE[0], ...extra }] })?.lineas[0]
  chk('simple: cantidad "x" → 1, precio "x" → 0, desc 150 → 100, desc -5 → 0',
    lineaSimple({ cantidad: 'x' })?.cantidad === 1 && lineaSimple({ precio: 'x' })?.precio === 0 && lineaSimple({ desc: 150 })?.desc === 100 && lineaSimple({ desc: -5 })?.desc === 0)
  chk('simple: unidadMedida entero > 0 se respeta; 0, -1, 2.5, "7", null y lo que falta → null',
    lineaSimple({ unidadMedida: 7 })?.unidadMedida === 7 && [0, -1, 2.5, '7', null, undefined].every((v) => lineaSimple({ unidadMedida: v })?.unidadMedida === null))
  chk('simple: una línea vacía toma los defectos',
    igual(leerContenido('factura_simple', { lineas: [{}] })?.lineas[0], { id: 1, prodId: '', descripcion: '', cantidad: 1, precio: 0, desc: 0, unidadMedida: null }))
  chk('simple: un contenido casi vacío toma los defectos de lo demás',
    igual(leerContenido('factura_simple', { lineas: [] }), { cliente: null, clienteLibre: '', metodo: '', fecha: '', lineas: [] }))

  // Cargos y abonos de la factura simple (solo los trae una empresa con la hoja de Ferretería): la llave `ajustes` solo existe
  // si el borrador la traía, así uno viejo se lee exactamente igual que antes.
  const AJ_SIMPLE = { cargosBancarios: 500, manejoBancario: 0, manoObra: 12000, abono: 20000, retencion: true }
  const AJ_CEROS = { cargosBancarios: 0, manejoBancario: 0, manoObra: 0, abono: 0, retencion: false }
  const simpleConAjustes = (a: unknown) => leerContenido('factura_simple', { ...SIMPLE, ajustes: a })
  const tieneAjustes = (c: ContenidoSimple | null) => c !== null && 'ajustes' in c
  chk('simple: un borrador sin ajustes se lee sin esa llave (ni undefined: uno viejo no cambia)',
    !tieneAjustes(leerContenido('factura_simple', SIMPLE)) && !tieneAjustes(leerContenido('factura_simple', { lineas: [] })))
  chk('simple: con cargos y abonos, vuelven iguales', igual(simpleConAjustes(AJ_SIMPLE)?.ajustes, AJ_SIMPLE))
  chk('simple: un monto negativo, texto o infinito se lee como 0; uno finito y ≥ 0 se respeta',
    (['cargosBancarios', 'manejoBancario', 'manoObra', 'abono'] as const).every((k) =>
      simpleConAjustes({ ...AJ_SIMPLE, [k]: -0.01 })?.ajustes?.[k] === 0 && simpleConAjustes({ ...AJ_SIMPLE, [k]: 'x' })?.ajustes?.[k] === 0
      && simpleConAjustes({ ...AJ_SIMPLE, [k]: JSON.parse('1e999') })?.ajustes?.[k] === 0 && simpleConAjustes({ ...AJ_SIMPLE, [k]: 0.5 })?.ajustes?.[k] === 0.5))
  chk('simple: la retención solo es true si es true',
    simpleConAjustes({ ...AJ_SIMPLE, retencion: 'true' })?.ajustes?.retencion === false && simpleConAjustes({ ...AJ_SIMPLE, retencion: 1 })?.ajustes?.retencion === false
    && simpleConAjustes({ ...AJ_SIMPLE, retencion: true })?.ajustes?.retencion === true)
  chk('simple: un ajustes que no es un objeto se ignora (sin la llave)',
    [null, 'x', 5, [], true, undefined].every((v) => !tieneAjustes(simpleConAjustes(v))))
  chk('simple: un ajustes vacío ({}) da todo en cero', igual(simpleConAjustes({})?.ajustes, AJ_CEROS))
  chk('simple: los cargos y abonos sobreviven a guardar y leer el borrador', (() => {
    const { almacen } = fakeAlmacen()
    const r = guardarBorrador(almacen, S, 'factura_simple', entrada(null, { ...SIMPLE, ajustes: AJ_SIMPLE }, R1, 1000))
    return r.ok && igual(listarBorradores(almacen, S, 'factura_simple')[0]?.contenido, viaJson({ ...SIMPLE, ajustes: AJ_SIMPLE }))
  })())

  const lineaGratex = (extra: Record<string, unknown>) => leerContenido('cotizacion_gratex', { ...GRATEX, lineas: [{ ...LINEAS_GRATEX[0], ...extra }] })?.lineas[0]
  chk('Gratex: quantity "x" → 1, amount "x" → 0, description que no es texto → ""',
    lineaGratex({ quantity: 'x' })?.quantity === 1 && lineaGratex({ amount: 'x' })?.amount === 0 && lineaGratex({ description: 5 })?.description === '')
  chk('Gratex: una línea vacía y un contenido casi vacío toman los defectos',
    igual(leerContenido('cotizacion_gratex', { formato: 'gratex', lineas: [{}] })?.lineas[0], { id: 1, description: '', quantity: 1, amount: 0 })
    && igual(leerContenido('cotizacion_gratex', { formato: 'gratex', lineas: [] }), { formato: 'gratex', cliente: null, enviarCorreo: false, lineas: [] }))
  chk('Gratex: enviarCorreo solo es true si es true', leerContenido('cotizacion_gratex', { ...GRATEX, enviarCorreo: 'true' })?.enviarCorreo === false
    && leerContenido('cotizacion_gratex', { ...GRATEX, enviarCorreo: true })?.enviarCorreo === true)

  const lineaFer = (extra: Record<string, unknown>) => leerContenido('conduce', { ...CONDUCE, lineas: [{ ...LINEAS_FERRETERIA[0], ...extra }] })?.lineas[0]
  chk('Ferretería (líneas): cantidad "x" → 1, indFact 9 → 1, unidadMedida 0 → 43, tipoItem "x" → "Bien"',
    lineaFer({ cantidad: 'x' })?.cantidad === 1 && lineaFer({ indFact: 9 })?.indFact === 1 && lineaFer({ unidadMedida: 0 })?.unidadMedida === 43 && lineaFer({ tipoItem: 'x' })?.tipoItem === 'Bien')
  chk('Ferretería (líneas): como las del e-CF pero sin nombre ni desc, ni siquiera si vienen',
    igual(leerContenido('conduce', { lineas: [{ nombre: 'n', desc: 5 }] })?.lineas[0], { id: 1, prodId: '', descripcion: '', cantidad: 1, precio: 0, indFact: 1, unidadMedida: 43, tipoItem: 'Bien' }))
  chk('Ferretería, Estándar y Conduce: un contenido casi vacío toma los defectos',
    igual(leerContenido('conduce', { lineas: [] }), { cliente: null, clienteLibre: '', fecha: '', lineas: [] })
    && igual(leerContenido('cotizacion_estandar', { formato: 'estandar', lineas: [] }),
      { formato: 'estandar', cliente: null, clienteLibre: '', fecha: '', descuento: 0, notas: '', enviarCorreo: false, lineas: [] })
    && igual(leerContenido('cotizacion_ferreteria', { formato: 'ferreteria', lineas: [] }), {
      formato: 'ferreteria', cliente: null, clienteLibre: '', fecha: '',
      ajustes: { cargosBancarios: 0, manejoBancario: 0, manoObra: 0, abono: 0, retencion: false, descuento: 0 }, lineas: [],
    }))
  const ajustes = (extra: Record<string, unknown>) => leerContenido('cotizacion_ferreteria', { ...FERRETERIA, ajustes: { ...FERRETERIA.ajustes, ...extra } })?.ajustes
  chk('Ferretería: ajustes.abono -3 → 0; cada monto finito y ≥ 0 se respeta; los que no son números → 0',
    ajustes({ abono: -3 })?.abono === 0 && igual(ajustes({}), FERRETERIA.ajustes)
    && (['cargosBancarios', 'manejoBancario', 'manoObra', 'abono', 'descuento'] as const).every((k) => ajustes({ [k]: 'x' })?.[k] === 0
      && ajustes({ [k]: JSON.parse('1e999') })?.[k] === 0 && ajustes({ [k]: -0.01 })?.[k] === 0 && ajustes({ [k]: 0.5 })?.[k] === 0.5))
  chk('Ferretería: ajustes.retencion solo es true si es true; ajustes que falta o no es un objeto → todo en cero',
    ajustes({ retencion: 'true' })?.retencion === false && ajustes({ retencion: true })?.retencion === true
    && igual(leerContenido('cotizacion_ferreteria', { ...FERRETERIA, ajustes: undefined })?.ajustes, { cargosBancarios: 0, manejoBancario: 0, manoObra: 0, abono: 0, retencion: false, descuento: 0 })
    && igual(leerContenido('cotizacion_ferreteria', { ...FERRETERIA, ajustes: 'x' })?.ajustes, { cargosBancarios: 0, manejoBancario: 0, manoObra: 0, abono: 0, retencion: false, descuento: 0 }))
  chk('Estándar: descuento -1 → 0; un número finito ≥ 0 se respeta (también más de 100); no número → 0',
    leerContenido('cotizacion_estandar', { ...ESTANDAR, descuento: -1 })?.descuento === 0 && leerContenido('cotizacion_estandar', { ...ESTANDAR, descuento: 250 })?.descuento === 250
    && leerContenido('cotizacion_estandar', { ...ESTANDAR, descuento: 'x' })?.descuento === 0 && leerContenido('cotizacion_estandar', { ...ESTANDAR, descuento: JSON.parse('1e999') })?.descuento === 0)
  chk('Estándar: notas que no es texto → ""; clienteLibre también', (() => {
    const c = leerContenido('cotizacion_estandar', { ...ESTANDAR, notas: 5, clienteLibre: null })
    return c?.notas === '' && c.clienteLibre === ''
  })())

  chk('fecha "2026-02-30" → "" (en los cuatro tipos que la llevan)',
    leerContenido('factura_simple', { ...SIMPLE, fecha: '2026-02-30' })?.fecha === '' && leerContenido('cotizacion_estandar', { ...ESTANDAR, fecha: '2026-02-30' })?.fecha === ''
    && leerContenido('cotizacion_ferreteria', { ...FERRETERIA, fecha: '2026-02-30' })?.fecha === '' && leerContenido('conduce', { ...CONDUCE, fecha: '2026-02-30' })?.fecha === '')
  chk('fecha: una real se respeta (también 29 de febrero de un año bisiesto); basura, otro formato o un número → ""',
    leerContenido('conduce', { ...CONDUCE, fecha: '2028-02-29' })?.fecha === '2028-02-29' && leerContenido('conduce', { ...CONDUCE, fecha: '2026-12-07' })?.fecha === '2026-12-07'
    && ['2026-02-29', '2100-02-29', '2026-13-01', '2026-00-10', '2026-12-00', '2026-12-32', '2026-4-5', '07/12/2026', 'basura', '', 20261207, null].every((f) => leerContenido('conduce', { ...CONDUCE, fecha: f })?.fecha === '')
    && leerContenido('conduce', { ...CONDUCE, fecha: '2000-02-29' })?.fecha === '2000-02-29')
}

console.log('Lectores: el cliente')
{
  const cli = (cliente: unknown) => leerContenido('conduce', { ...CONDUCE, cliente })
  chk('un cliente completo vuelve entero (con empresa)', igual(cli(viaJson(CLIENTE))?.cliente, CLIENTE))
  chk('cliente id 12 (número) → "12"', cli({ ...CLIENTE, id: 12 })?.cliente?.id === '12')
  chk('cliente id "12" (texto) se queda', cli({ ...CLIENTE, id: '12' })?.cliente?.id === '12')
  chk('cliente id "" → cliente null, pero el borrador se sigue leyendo', (() => {
    const c = cli({ ...CLIENTE, id: '' })
    return c !== null && c.cliente === null && c.lineas.length === 2
  })())
  chk('cliente con id 0, negativo, decimal, null, de otro tipo o ausente → null',
    [0, -3, 1.5, null, true, {}, undefined].every((id) => cli({ ...CLIENTE, id })?.cliente === null))
  chk('cliente sin nombre, con nombre vacío o que no es texto → null', [undefined, '', 5, null].every((nombre) => cli({ ...CLIENTE, nombre })?.cliente === null))
  chk('cliente que no es un objeto → null, y el borrador se lee igual',
    ['x', 5, [], null, true].every((c) => { const r = cli(c); return r !== null && r.cliente === null }))
  chk('cliente.listaPrecio 9 → null; 1 a 4 se respetan; 0, "2" o null → null',
    cli({ ...CLIENTE, listaPrecio: 9 })?.cliente?.listaPrecio === null && ([1, 2, 3, 4] as const).every((n) => cli({ ...CLIENTE, listaPrecio: n })?.cliente?.listaPrecio === n)
    && [0, '2', null, 2.5].every((n) => cli({ ...CLIENTE, listaPrecio: n })?.cliente?.listaPrecio === null))
  chk('cliente.descuento 150 → 100; -5 → 0; "x" → 0; 12.5 se queda',
    cli({ ...CLIENTE, descuento: 150 })?.cliente?.descuento === 100 && cli({ ...CLIENTE, descuento: -5 })?.cliente?.descuento === 0
    && cli({ ...CLIENTE, descuento: 'x' })?.cliente?.descuento === 0 && cli({ ...CLIENTE, descuento: 12.5 })?.cliente?.descuento === 12.5)
  chk('cliente.balance y facturas que no son finitos → 0 (1e999 también); los finitos se respetan (aunque sean negativos)',
    cli({ ...CLIENTE, balance: 'x', facturas: JSON.parse('1e999') })?.cliente?.balance === 0 && cli({ ...CLIENTE, facturas: JSON.parse('1e999') })?.cliente?.facturas === 0
    && cli({ ...CLIENTE, balance: -20.5 })?.cliente?.balance === -20.5 && cli({ ...CLIENTE, facturas: 9 })?.cliente?.facturas === 9)
  chk('cliente.permiteCredito solo es true si es true', cli({ ...CLIENTE, permiteCredito: 'true' })?.cliente?.permiteCredito === false
    && cli({ ...CLIENTE, permiteCredito: 1 })?.cliente?.permiteCredito === false && cli({ ...CLIENTE, permiteCredito: true })?.cliente?.permiteCredito === true)
  chk('cliente: los textos que faltan o no son texto → ""', (() => {
    const c = cli({ id: '3', nombre: 'Luis', contacto: 5, tipo: null, doc: {}, email: undefined, ciudad: [] })?.cliente
    return c?.contacto === '' && c.tipo === '' && c.doc === '' && c.email === '' && c.tel === '' && c.ciudad === '' && c.estado === '' && c.desde === ''
  })())
  chk('cliente.empresa: solo si es texto; si no, la clave no existe (no queda undefined)', (() => {
    const sin = cli({ ...CLIENTE, empresa: 5 })?.cliente
    const falta = cli({ id: '3', nombre: 'Luis' })?.cliente
    return sin !== undefined && sin !== null && !('empresa' in sin) && falta !== undefined && falta !== null && !('empresa' in falta)
      && cli({ ...CLIENTE, empresa: '' })?.cliente?.empresa === ''
  })())
  chk('un cliente con solo id y nombre se lee con todo lo demás en su defecto', igual(cli({ id: 3, nombre: 'Luis' })?.cliente, {
    id: '3', nombre: 'Luis', contacto: '', tipo: '', doc: '', email: '', tel: '', ciudad: '', balance: 0, facturas: 0, estado: '', desde: '',
    descuento: 0, permiteCredito: false, listaPrecio: null,
  }))
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('Fecha al reabrir un borrador (RF4)')
{
  const HOY2 = '2026-12-09'
  chk('la fecha era la del día del guardado (el defecto): reabre como hoy', fechaAlReabrir('2026-12-07', '2026-12-07', HOY2) === HOY2)
  chk('una fecha posterior a la del guardado, puesta a propósito, se queda', fechaAlReabrir('2026-12-12', '2026-12-07', HOY2) === '2026-12-12')
  chk('una fecha anterior, puesta a propósito, también se queda', fechaAlReabrir('2026-12-01', '2026-12-07', HOY2) === '2026-12-01')
  chk('fecha vacía: hoy', fechaAlReabrir('', '2026-12-07', HOY2) === HOY2)
  chk('día del guardado vacío: hoy', fechaAlReabrir('2026-12-07', '', HOY2) === HOY2)
  chk('fecha que es basura: hoy (nunca una fecha pasada)', fechaAlReabrir('basura', '2026-12-07', HOY2) === HOY2)
  chk('día del guardado que no es real (2026-13-45): hoy', fechaAlReabrir('2026-12-07', '2026-13-45', HOY2) === HOY2)
  chk('las dos vacías o basura: hoy', fechaAlReabrir('', '', HOY2) === HOY2 && fechaAlReabrir('x', 'y', HOY2) === HOY2)
  chk('un 30 de febrero no es fecha real: hoy, aunque fecha y día sean distintos', fechaAlReabrir('2026-02-30', '2026-12-07', HOY2) === HOY2
    && fechaAlReabrir('2026-12-07', '2026-02-30', HOY2) === HOY2)
  chk('el 29 de febrero de un año bisiesto sí es real y se queda; el de uno que no lo es, hoy',
    fechaAlReabrir('2028-02-29', '2026-12-07', HOY2) === '2028-02-29' && fechaAlReabrir('2026-02-29', '2026-12-07', HOY2) === HOY2)
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('Aviso de salida del e-CF (RF3)')
{
  type Entrada = { enBlanco: boolean; estricto: boolean; hayLineas: boolean; sucio: boolean; emitiendo: boolean }
  // El oráculo, escrito aparte y con otra forma que la regla (escaleras de if en vez de álgebra de booleanos).
  const oraculo = (a: Entrada): { activo: boolean; ocupado: boolean } => {
    if (!a.enBlanco) {
      // Una conversión: la regla de hoy. Solo existe con la regla de existencias; no mira si se tocó algo.
      if (!a.estricto) return { activo: false, ocupado: false }
      return { activo: a.hayLineas, ocupado: a.emitiendo }
    }
    if (a.estricto) {
      // En blanco y con la regla de existencias: avisa si hay algo que perder; durante una emisión espera, como hoy.
      return { activo: a.hayLineas ? a.sucio : false, ocupado: a.emitiendo }
    }
    // En blanco y sin la regla: avisa si hay algo que perder, salvo mientras se emite (ahí no avisa ni espera).
    if (a.emitiendo) return { activo: false, ocupado: false }
    return { activo: a.hayLineas ? a.sucio : false, ocupado: false }
  }
  const dif: string[] = []
  let n = 0
  for (let bits = 0; bits < 32; bits++) {
    const a: Entrada = { enBlanco: !!(bits & 1), estricto: !!(bits & 2), hayLineas: !!(bits & 4), sucio: !!(bits & 8), emitiendo: !!(bits & 16) }
    n++
    const obtenido = avisoSalidaEcf(a)
    if (!igual(obtenido, oraculo(a))) dif.push(JSON.stringify(a))
  }
  chk(`las ${n} combinaciones de entrada dan lo que dice el oráculo${dif.length ? `: difiere en ${dif.slice(0, 3).join(' ')}` : ''}`, n === 32 && dif.length === 0)

  const base: Entrada = { enBlanco: true, estricto: true, hayLineas: true, sucio: true, emitiendo: true }
  chk('en blanco + regla + con líneas + sucio + emitiendo: avisa y espera, como hoy', igual(avisoSalidaEcf(base), { activo: true, ocupado: true }))
  chk('en blanco + sin la regla + emitiendo: ni avisa ni espera', igual(avisoSalidaEcf({ ...base, estricto: false }), { activo: false, ocupado: false }))
  chk('en blanco + sin la regla + sin tocar: no avisa', !avisoSalidaEcf({ ...base, estricto: false, sucio: false, emitiendo: false }).activo)
  chk('en blanco + sin la regla + sucio + con líneas + sin emitir: avisa, sin esperar',
    igual(avisoSalidaEcf({ ...base, estricto: false, emitiendo: false }), { activo: true, ocupado: false }))
  chk('en blanco + sin líneas: nunca avisa (no hay nada que perder)', [true, false].every((estricto) => [true, false].every((sucio) =>
    [true, false].every((emitiendo) => !avisoSalidaEcf({ enBlanco: true, estricto, hayLineas: false, sucio, emitiendo }).activo))))
  chk('una conversión sin la regla de existencias: {false, false} con cualquier otra entrada', (() => {
    for (let bits = 0; bits < 8; bits++) {
      const r = avisoSalidaEcf({ enBlanco: false, estricto: false, hayLineas: !!(bits & 1), sucio: !!(bits & 2), emitiendo: !!(bits & 4) })
      if (r.activo || r.ocupado) return false
    }
    return true
  })())
  chk('una conversión con la regla: avisa si hay líneas y espera si se emite, tocada o no (tal como hoy)',
    igual(avisoSalidaEcf({ enBlanco: false, estricto: true, hayLineas: true, sucio: false, emitiendo: true }), { activo: true, ocupado: true })
    && igual(avisoSalidaEcf({ enBlanco: false, estricto: true, hayLineas: true, sucio: false, emitiendo: false }), { activo: true, ocupado: false })
    && igual(avisoSalidaEcf({ enBlanco: false, estricto: true, hayLineas: false, sucio: true, emitiendo: true }), { activo: false, ocupado: true }))
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('Borradores en la lista y etiqueta de la hora')
chk('mostrarBorradores: solo en la página 1 y sin filtro ni búsqueda',
  mostrarBorradores({ pagina: 1, hayFiltro: false }) && !mostrarBorradores({ pagina: 2, hayFiltro: false })
  && !mostrarBorradores({ pagina: 1, hayFiltro: true }) && !mostrarBorradores({ pagina: 2, hayFiltro: true }) && !mostrarBorradores({ pagina: 0, hayFiltro: false }))
chk('etiquetaGuardado: 15:45 → "07/12/2026 3:45 p. m."', etiquetaGuardado(new Date(2026, 11, 7, 15, 45).getTime()) === '07/12/2026 3:45 p. m.')
chk('etiquetaGuardado: 00:05 → "07/12/2026 12:05 a. m."', etiquetaGuardado(new Date(2026, 11, 7, 0, 5).getTime()) === '07/12/2026 12:05 a. m.')
chk('etiquetaGuardado: 12:30 → "07/12/2026 12:30 p. m."', etiquetaGuardado(new Date(2026, 11, 7, 12, 30).getTime()) === '07/12/2026 12:30 p. m.')
chk('etiquetaGuardado: 00:00, 11:59, 12:00 y 23:59',
  etiquetaGuardado(new Date(2026, 11, 7, 0, 0).getTime()) === '07/12/2026 12:00 a. m.' && etiquetaGuardado(new Date(2026, 11, 7, 11, 59).getTime()) === '07/12/2026 11:59 a. m.'
  && etiquetaGuardado(new Date(2026, 11, 7, 12, 0).getTime()) === '07/12/2026 12:00 p. m.' && etiquetaGuardado(new Date(2026, 11, 7, 23, 59).getTime()) === '07/12/2026 11:59 p. m.')
chk('etiquetaGuardado: día y mes con dos cifras, hora sin ceros a la izquierda (1 de enero, 9:07)',
  etiquetaGuardado(new Date(2027, 0, 1, 9, 7).getTime()) === '01/01/2027 9:07 a. m.')
chk('etiquetaGuardado: solo ASCII con espacios normales (idéntica en cualquier Node/ICU)',
  /^[\x20-\x7e]+$/.test(etiquetaGuardado(new Date(2026, 11, 7, 15, 45).getTime())) && !etiquetaGuardado(new Date(2026, 11, 7, 15, 45).getTime()).includes(' '))
chk('etiquetaGuardado: NaN → "" (también infinito)', etiquetaGuardado(NaN) === '' && etiquetaGuardado(Infinity) === '')
chk('horaGuardado: 15:45 → "3:45 p. m.", 00:05 → "12:05 a. m." y 12:30 → "12:30 p. m."',
  horaGuardado(new Date(2026, 11, 7, 15, 45).getTime()) === '3:45 p. m.' && horaGuardado(new Date(2026, 11, 7, 0, 5).getTime()) === '12:05 a. m.'
  && horaGuardado(new Date(2026, 11, 7, 12, 30).getTime()) === '12:30 p. m.')
chk('horaGuardado: 00:00, 11:59, 12:00 y 23:59',
  horaGuardado(new Date(2026, 11, 7, 0, 0).getTime()) === '12:00 a. m.' && horaGuardado(new Date(2026, 11, 7, 11, 59).getTime()) === '11:59 a. m.'
  && horaGuardado(new Date(2026, 11, 7, 12, 0).getTime()) === '12:00 p. m.' && horaGuardado(new Date(2026, 11, 7, 23, 59).getTime()) === '11:59 p. m.')
chk('horaGuardado: hora sin ceros a la izquierda y minutos con dos cifras (9:07)', horaGuardado(new Date(2027, 0, 1, 9, 7).getTime()) === '9:07 a. m.')
chk('horaGuardado: solo ASCII con espacios normales (idéntica en cualquier Node/ICU)',
  /^[\x20-\x7e]+$/.test(horaGuardado(new Date(2026, 11, 7, 15, 45).getTime())) && !horaGuardado(new Date(2026, 11, 7, 15, 45).getTime()).includes(' '))
chk('horaGuardado: NaN → "" (también infinito)', horaGuardado(NaN) === '' && horaGuardado(Infinity) === '')
chk('etiquetaGuardado es el día "dd/mm/aaaa", un espacio y la horaGuardado (la franja y las filas no se desfasan)',
  [new Date(2026, 11, 7, 15, 45), new Date(2026, 11, 7, 0, 0), new Date(2027, 0, 1, 9, 7)].every((d) =>
    etiquetaGuardado(d.getTime()) === `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()} ${horaGuardado(d.getTime())}`))

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
