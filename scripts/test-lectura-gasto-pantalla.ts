// Lectura de un ticket o recibo por foto al registrar un gasto (spec api-gratex docs/specs/lectura-factura-gastos.md, entrega B):
// la lógica de la PANTALLA «Registrar gasto» que no depende de React, probada en node con dependencias falsas:
//   1. el multipart de la lectura (el campo `perfil` solo viaja cuando se pide `gasto`),
//   2. la comprobación de la respuesta (una API anterior ignora el campo y lee con las reglas de la compra),
//   3. el texto de fallo del lector (el de gastos dice «el gasto», no «la compra»),
//   4. el cableado del cliente (`leerGastoFoto`, su exportación y los tipos; texto de los archivos),
//   5. el núcleo del aplicador con un perfil (la compra es el de siempre),
//   6. el aplicador de «Registrar gasto»: la línea, el proveedor, «Deshacer lectura» y la memoria de lo que escribió la lectura,
//   7. el cableado de los componentes, el hook y el formulario (texto de los archivos: Node no corre JSX).
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-lectura-gasto-pantalla.ts
import { deepStrictEqual } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { LecturaGastoData } from '../src/api/types.ts'
import type { Proveedor } from '../src/types/domain.ts'
import { comoLecturaGasto, formularioLectura, TEXTO_FALLO_LECTURA_GASTO } from '../src/lib/fotoFactura.ts'
import { crearLector, TEXTO_FALLO_LECTURA } from '../src/features/expenses/lectorDeFacturas.ts'
import {
  crearAplicador, type DepsAplicador, type LecturaAplicada, type PerfilAplicador, type SuperficieBase,
} from '../src/features/expenses/aplicadorDeLectura.ts'
import type { ProveedorLeido } from '../src/features/expenses/proveedorDeLectura.ts'
import type { LineaGasto } from '../src/features/expenses/lecturaGasto.ts'
import {
  contenidoDelAvisoGasto, crearAplicadorGasto, marcaDeCampoGasto,
  type EstadoFormularioGasto, type LecturaAplicadaGasto, type PonerEnFormularioGasto,
} from '../src/features/expenses/aplicadorDeLecturaGasto.ts'

let fallos = 0
let total = 0
const chk = (desc: string, ok: boolean, obtenido?: unknown) => {
  total++
  if (!ok) fallos++
  console.log(`  [${ok ? 'OK  ' : 'FALLA'}] ${desc}${ok || obtenido === undefined ? '' : ` → ${JSON.stringify(obtenido)}`}`)
}
/** Igualdad estricta de objetos (un `undefined` de más cuenta como diferencia). */
const igual = (a: unknown, b: unknown): boolean => {
  try { deepStrictEqual(a, b); return true } catch { return false }
}
/** Deja pasar los micro-trabajos pendientes (las promesas ya resueltas). */
const asentar = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }
/** Lo que lanza `f`, o `null` si no lanza. */
const lanza = (f: () => unknown): unknown => {
  try { f(); return null } catch (e) { return e }
}
/** Corre `f` y, si lanza (una excepción que no debería salir), lo cuenta como UNA falla en vez de tirar toda la suite. */
const sinCaer = async (nombre: string, f: () => Promise<void> | void) => {
  try { await f() } catch (e) { chk(`${nombre}: no debería lanzar`, false, String(e)) }
}
const leer = (ruta: string): string => {
  try { return readFileSync(fileURLToPath(new URL(ruta, import.meta.url)), 'utf8').replace(/\r\n/g, '\n') } catch { return '' }
}

// ---- Fixtures -------------------------------------------------------------------------------------------------------
const lecturaDeGasto = (): LecturaGastoData => ({
  perfil: 'gasto', moneda: 'DOP', nombre_proveedor: 'Ferretería Ejemplo SRL', concepto: 'Materiales de ferretería', itbis_impreso: true,
  campos: {
    rnc_proveedor: { valor: '131234567', confianza: 'alta', valido: true },
    total: { valor: 4879.3, confianza: 'alta', valido: true },
    itbis: { valor: 744.3, confianza: 'alta', valido: true },
    bien_servicio: { valor: 1, confianza: 'media', valido: true },
  },
  cuadre: { estado: 'cuadra', subtotal: 4135, otros_cargos: 0, diferencia: 0 },
  avisos: [],
  uso: { limite: 100, restantes: 87 },
})
const foto = () => new Blob([new Uint8Array(1234)], { type: 'image/jpeg' })

// =====================================================================================================================
console.log('1. el multipart de la lectura de un gasto: el campo `perfil` solo viaja cuando se pide `gasto`')
{
  const sin = formularioLectura(foto())
  chk('sin perfil, el único campo es `archivo` (la lectura de compras no cambia)', igual([...sin.keys()], ['archivo']), [...sin.keys()])
  const conNombre = formularioLectura(foto(), 'a.jpg')
  chk('...con nombre pero sin perfil, tampoco trae `perfil`', igual([...conNombre.keys()], ['archivo']), [...conNombre.keys()])
  const gasto = formularioLectura(foto(), 'a.jpg', 'gasto')
  chk('con perfil «gasto» trae `archivo` y `perfil`, en ese orden', igual([...gasto.keys()], ['archivo', 'perfil']), [...gasto.keys()])
  chk('...`perfil` es un texto («gasto»), no un archivo', gasto.get('perfil') === 'gasto' && typeof gasto.get('perfil') === 'string', gasto.get('perfil'))
  const archivo = gasto.get('archivo')
  chk('...y `archivo` sigue siendo el archivo, con su nombre, su tipo y sus bytes', archivo instanceof File && archivo.name === 'a.jpg' && archivo.type === 'image/jpeg' && archivo.size === 1234)
  const sinNombre = formularioLectura(foto(), undefined, 'gasto').get('archivo')
  chk('...sin nombre explícito el archivo sale como factura.jpg (según su tipo)', sinNombre instanceof File && sinNombre.name === 'factura.jpg')
}

// =====================================================================================================================
console.log('2. comoLecturaGasto: una respuesta sin el perfil «gasto» es de una API anterior y no se usa')
{
  const buena = lecturaDeGasto()
  chk('con `perfil: "gasto"` devuelve la misma lectura, sin copiarla', comoLecturaGasto(buena) === buena)
  chk('el texto de fallo es el de gastos (no el de la compra)', igual(TEXTO_FALLO_LECTURA_GASTO, 'No se pudo leer la factura. Registra el gasto a mano.') && !igual(TEXTO_FALLO_LECTURA_GASTO, TEXTO_FALLO_LECTURA))
  const deCompra: Record<string, unknown> = { ...lecturaDeGasto(), tipo_comprobante: 'E31' }
  delete deCompra.perfil
  const malas: Array<[string, unknown]> = [
    ['null', null], ['undefined', undefined], ['un objeto vacío', {}], ['un arreglo vacío', []], ['un texto («gasto»)', 'gasto'], ['un número', 42],
    ['`perfil: "compra"`', { perfil: 'compra' }], ['`perfil: "GASTO"` (otras mayúsculas)', { perfil: 'GASTO' }],
    ['una lectura de compra sin `perfil` (la de una API anterior)', deCompra],
  ]
  for (const [nombre, valor] of malas) {
    const error = lanza(() => comoLecturaGasto(valor))
    chk(`${nombre} lanza el texto de fallo de gastos`, error instanceof Error && error.message === TEXTO_FALLO_LECTURA_GASTO, error instanceof Error ? error.message : error)
  }
}

// =====================================================================================================================
console.log('3. el lector: el texto de fallo se puede cambiar (el de gastos dice «el gasto», no «la compra»)')
{
  const nuevo = (leerDelServidor: () => Promise<LecturaGastoData>, textoFallo?: string) => {
    const textos: Array<string | null> = []
    const lector = crearLector<LecturaGastoData>({
      preparar: async (archivo) => archivo,
      leer: () => leerDelServidor(),
      alCambiar: () => {},
      alLeer: () => {},
      alFallar: (t) => { textos.push(t) },
      ...(textoFallo === undefined ? {} : { textoFallo }),
    })
    return { lector, textos }
  }
  const archivo = new File([new Uint8Array(10)], 'f', { type: 'image/jpeg' })
  const rechazos: Array<[string, unknown]> = [['un error sin texto', new Error('')], ['un error en blanco', new Error('   ')], ['algo que no es un error', 'raro'], ['undefined', undefined]]
  for (const [nombre, causa] of rechazos) {
    const con = nuevo(() => Promise.reject(causa), 'X')
    await con.lector.leer(archivo); await asentar()
    chk(`con textoFallo «X», ${nombre} sale como «X»`, igual(con.textos, [null, 'X']), con.textos)
    const sin = nuevo(() => Promise.reject(causa))
    await sin.lector.leer(archivo); await asentar()
    chk(`...y sin esa opción sale el texto de siempre (el de la compra)`, igual(sin.textos, [null, TEXTO_FALLO_LECTURA]), sin.textos)
  }
  for (const textoFallo of ['X', undefined]) {
    const { lector, textos } = nuevo(() => Promise.reject(new Error('Se acabaron las lecturas por foto de este mes (100). Registra el gasto a mano.')), textoFallo)
    await lector.leer(archivo); await asentar()
    chk(`un error que trae su texto sale tal cual (${textoFallo === undefined ? 'sin textoFallo' : 'con textoFallo'})`, igual(textos, [null, 'Se acabaron las lecturas por foto de este mes (100). Registra el gasto a mano.']), textos)
  }
  const buena = lecturaDeGasto()
  const leidas: LecturaGastoData[] = []
  const lector = crearLector<LecturaGastoData>({
    preparar: async (a) => a, leer: async () => buena, alCambiar: () => {}, alLeer: (l) => { leidas.push(l) }, alFallar: () => {}, textoFallo: 'X',
  })
  await lector.leer(archivo); await asentar()
  chk('una lectura buena llega a `alLeer` con su tipo (la de gasto)', leidas.length === 1 && leidas[0] === buena)
}

// =====================================================================================================================
console.log('4. cableado (texto de los archivos): lo que Node no puede ejecutar')
{
  const gastosTs = leer('../src/api/gastos.ts')
  const cuerpo = gastosTs.match(/export async function leerGastoFoto\([\s\S]*?\n\}/)?.[0] ?? ''
  const antes = gastosTs.split('export async function leerGastoFoto')[0]
  chk('leerGastoFoto existe y devuelve Promise<LecturaGastoData>', /export async function leerGastoFoto\(archivo: Blob, opciones: OpcionesLectura = \{\}\): Promise<LecturaGastoData>/.test(gastosTs))
  const iFactura = gastosTs.indexOf('export function leerFacturaFoto')
  chk('...va DESPUÉS de leerFacturaFoto (que no se toca: otras suites leen su texto)', iFactura > -1 && iFactura < gastosTs.indexOf('export async function leerGastoFoto'))
  chk('pide POST /api/gastos/leer-factura con el formulario del perfil «gasto»',
    /request<unknown>\('\/api\/gastos\/leer-factura', \{/.test(cuerpo) && /method: 'POST'/.test(cuerpo) && /body: formularioLectura\(archivo, opciones\.nombre, 'gasto'\)/.test(cuerpo))
  chk('...y comprueba lo que devuelve con comoLecturaGasto (una API anterior ignora el perfil)', /comoLecturaGasto\(await request<unknown>/.test(cuerpo))
  chk('...la señal combina la de la persona con un límite de tiempo (como la lectura de compras)', /signal: senalConLimite\(opciones\.signal, TIEMPO_LECTURA_MS\)/.test(cuerpo))
  chk('...no pone Content-Type (el navegador agrega el boundary) ni usa postJson', !/Content-Type/i.test(cuerpo) && !/postJson/.test(cuerpo))
  chk('gastos.ts importa comoLecturaGasto y formularioLectura de lib/fotoFactura, y el tipo LecturaGastoData',
    /import \{[^}]*\bcomoLecturaGasto\b[^}]*\bformularioLectura\b[^}]*\} from '@\/lib\/fotoFactura'/.test(antes) && /\bLecturaGastoData\b/.test(antes))
  chk('api/index.ts exporta leerGastoFoto desde ./gastos, en la línea siguiente a leerFacturaFoto', /\n\s+leerFacturaFoto,\n\s+leerGastoFoto,\n[\s\S]*?\} from '\.\/gastos'/.test(leer('../src/api/index.ts')))
  const typesTs = leer('../src/api/types.ts')
  chk('BrandingData declara lectura_factura_gasto?: boolean junto a lectura_factura_foto', /lectura_factura_foto\?: boolean\n(?:[\s\S]*?\n)?\s*lectura_factura_gasto\?: boolean\n\}/.test(typesTs))
  const tipo = typesTs.match(/export interface LecturaGastoData \{[\s\S]*?\n\}/)?.[0] ?? ''
  chk('types.ts declara LecturaGastoData con el perfil, el concepto, itbis_impreso y solo los cuatro campos del gasto',
    /perfil: 'gasto'/.test(tipo) && /concepto: string \| null/.test(tipo) && /itbis_impreso: boolean/.test(tipo)
    && /rnc_proveedor: CampoLeido<string>/.test(tipo) && /total: CampoLeido<number>/.test(tipo) && /itbis: CampoLeido<number>/.test(tipo) && /bien_servicio: CampoLeido<1 \| 2>/.test(tipo)
    && !/\bncf\b|\bfecha\b|tipo_comprobante/.test(tipo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')))
  chk('...y reutiliza el cuadre y el uso de la lectura de compras (LecturaFacturaData[\'cuadre\'] y [\'uso\'])', /cuadre: LecturaFacturaData\['cuadre'\]/.test(tipo) && /uso: LecturaFacturaData\['uso'\]/.test(tipo))
}

// =====================================================================================================================
console.log('5. el núcleo del aplicador admite un perfil (la compra es el de siempre; «Registrar gasto» trae el suyo)')
{
  interface Sup extends SuperficieBase { id: string }
  type Lec = { rnc: string | null }
  type Res = { rncProveedor: string | null }
  type Val = { marca: number }
  const ACME: Proveedor = { id: '7', nombre: 'Acme Comercial', rnc: '131234567', contacto: '', tel: '', balance: 0, compras: 0, activo: true }
  const OTRO: Proveedor = { ...ACME, id: '9', nombre: 'Otro Proveedor', rnc: '101010101' }
  const archivo = () => new File([new Uint8Array(10)], 'f', { type: 'image/jpeg' })

  function armar() {
    const registro: string[] = []
    const estado = { proveedor: null as Proveedor | null }
    let llamadas = 0
    /** Cada llamada devuelve una superficie NUEVA: el aplicador tiene que usar la de ese momento y no una vieja (los `set…` de React se rehacen en cada render). */
    const superficie = (): Sup => {
      llamadas += 1
      return {
        id: `s${llamadas}`,
        estado,
        poner: { proveedor: (p) => { estado.proveedor = p; registro.push(`proveedor=${p ? p.id : 'null'}`) }, limpiarErrores: () => { registro.push('limpiarErrores') } },
      }
    }
    const perfil: PerfilAplicador<Lec, Res, Val, Sup> = {
      aplicar(lectura, sup) {
        registro.push(`perfil.aplicar(${sup.id})`)
        return { resultado: { rncProveedor: lectura.rnc }, valoresAlLeer: { marca: 1 }, deshacer: (s) => { registro.push(`perfil.deshacer(${s.id})`) } }
      },
      alElegirProveedor(sup) { registro.push(`perfil.alElegirProveedor(${sup.id})`) },
      olvidar() { registro.push('perfil.olvidar') },
    }
    const publicadas: Array<LecturaAplicada<Lec, Res, Val> | null> = []
    const busquedas: Array<(p: ProveedorLeido) => void> = []
    const altas: Array<(p: Proveedor) => void> = []
    const deps: DepsAplicador = {
      resolverProveedor: () => new Promise<ProveedorLeido>((r) => { busquedas.push(r) }),
      crearProveedor: () => new Promise<Proveedor>((r) => { altas.push(r) }),
      crearUrl: () => { registro.push('crearUrl'); return 'blob:x' },
      revocarUrl: () => { registro.push('revocarUrl') },
    }
    const aplicador = crearAplicador(deps, (l) => { registro.push(l === null ? 'publicar(null)' : 'publicar'); publicadas.push(l) }, superficie, perfil)
    return { registro, estado, aplicador, publicadas, busquedas, altas }
  }
  await sinCaer('aplicar', async () => {
    const t = armar()
    t.aplicador.aplicar({ rnc: '131234567' }, archivo())
    chk('aplicar: primero el perfil (que vuelca), después limpiar errores, la foto y avisar a la pantalla',
      igual(t.registro, ['perfil.aplicar(s1)', 'limpiarErrores', 'crearUrl', 'publicar']), t.registro)
    const l = t.publicadas.at(-1)
    chk('...la lectura publicada trae lo que devolvió el perfil (su resultado y sus valores de antes) y la lectura tal cual', l?.resultado.rncProveedor === '131234567' && l.valoresAlLeer.marca === 1 && l.data.rnc === '131234567' && l.buscando === true, l)
    t.busquedas[0]({ tipo: 'propio', proveedor: ACME })
    await asentar()
    chk('un proveedor propio se elige y el perfil se entera DESPUÉS, con la superficie de ese momento',
      igual(t.registro.slice(4), ['proveedor=7', 'perfil.alElegirProveedor(s2)', 'publicar']), t.registro)
    chk('...y la lectura publicada dice que el proveedor se eligió', t.publicadas.at(-1)?.proveedorElegido === true)
    t.registro.length = 0
    t.aplicador.deshacer()
    chk('deshacer: primero lo del perfil (con la superficie de AHORA), luego el proveedor, luego la foto, el olvido del perfil y el aviso',
      igual(t.registro, ['perfil.deshacer(s3)', 'proveedor=null', 'revocarUrl', 'perfil.olvidar', 'publicar(null)']), t.registro)
    t.registro.length = 0
    t.aplicador.deshacer()
    chk('deshacer otra vez no hace nada (ni al perfil)', t.registro.length === 0, t.registro)
  })

  await sinCaer('deshacer sin proveedor elegido', async () => {
    const t = armar()
    t.aplicador.aplicar({ rnc: null }, archivo())
    t.registro.length = 0
    t.aplicador.deshacer()
    chk('si la lectura no tocó el proveedor, deshacer no lo toca (solo el perfil, la foto y el aviso)',
      igual(t.registro, ['perfil.deshacer(s2)', 'revocarUrl', 'perfil.olvidar', 'publicar(null)']), t.registro)
  })

  await sinCaer('descartar y liberar', async () => {
    const t = armar()
    t.aplicador.aplicar({ rnc: null }, archivo())
    t.registro.length = 0
    t.aplicador.descartar()
    chk('cerrar el aviso: libera la foto, el perfil olvida lo que escribió y se oculta el aviso (sin deshacer nada)',
      igual(t.registro, ['revocarUrl', 'perfil.olvidar', 'publicar(null)']), t.registro)
    t.registro.length = 0
    t.aplicador.descartar()
    chk('...y cerrarlo otra vez no hace nada', t.registro.length === 0, t.registro)
    t.aplicador.aplicar({ rnc: null }, archivo())
    t.registro.length = 0
    t.aplicador.liberar()
    chk('liberar (al salir de la página): libera la foto y el perfil olvida, sin avisar a una pantalla que ya no está',
      igual(t.registro, ['revocarUrl', 'perfil.olvidar']), t.registro)
  })

  await sinCaer('proveedor tardío', async () => {
    const t = armar()
    t.aplicador.aplicar({ rnc: '131234567' }, archivo())
    t.aplicador.aplicar({ rnc: '131234567' }, archivo())
    t.registro.length = 0
    t.busquedas[0]({ tipo: 'propio', proveedor: ACME })
    await asentar()
    chk('el proveedor de una lectura que ya no es la vigente se ignora: ni se pone ni se entera el perfil', t.registro.length === 0 && t.estado.proveedor === null, t.registro)
    t.busquedas[1]({ tipo: 'propio', proveedor: ACME })
    await asentar()
    chk('...el de la vigente sí', t.estado.proveedor?.id === '7' && t.registro.some((r) => r.startsWith('perfil.alElegirProveedor')), t.registro)
  })

  await sinCaer('proveedor elegido por la persona', async () => {
    const t = armar()
    t.aplicador.aplicar({ rnc: '131234567' }, archivo())
    t.estado.proveedor = OTRO
    t.registro.length = 0
    t.busquedas[0]({ tipo: 'propio', proveedor: ACME })
    await asentar()
    chk('si la persona eligió otro proveedor mientras se buscaba, no se le cambia y el perfil no se entera', t.estado.proveedor?.id === '9' && !t.registro.some((r) => r.startsWith('perfil.alElegirProveedor')), t.registro)
    t.registro.length = 0
    t.aplicador.deshacer()
    chk('...y deshacer no le devuelve un proveedor que la lectura no puso', !t.registro.some((r) => r.startsWith('proveedor=')), t.registro)
  })

  await sinCaer('agregar proveedor', async () => {
    const t = armar()
    t.aplicador.aplicar({ rnc: '131234567' }, archivo())
    t.busquedas[0]({ tipo: 'dgii', rnc: '131234567', razonSocial: 'Acme Comercial S.R.L.' })
    await asentar()
    chk('un proveedor solo de la DGII no se elige solo ni avisa al perfil', t.estado.proveedor === null && !t.registro.some((r) => r.startsWith('perfil.alElegirProveedor')), t.registro)
    t.registro.length = 0
    const pendiente = t.aplicador.agregarProveedor()
    t.altas[0](ACME)
    await pendiente
    chk('al agregarlo: primero se avisa que está agregando, luego se elige y el perfil se entera (con la superficie de ese momento) y se publica el resultado',
      igual(t.registro, ['publicar', 'proveedor=7', 'perfil.alElegirProveedor(s2)', 'publicar']), t.registro)
  })
}

// =====================================================================================================================
console.log('6. el aplicador de «Registrar gasto»: la línea, el proveedor, «Deshacer lectura» y la memoria de lo que escribió la lectura')
{
  const ACME: Proveedor = { id: '7', nombre: 'Ferretería Ejemplo SRL', rnc: '131234567', contacto: '', tel: '', balance: 0, compras: 0, activo: true }
  const OTRO: Proveedor = { ...ACME, id: '9', nombre: 'Otro Proveedor', rnc: '101010101' }
  const archivo = () => new File([new Uint8Array(10)], 'ticket.jpg', { type: 'image/jpeg' })
  const lineaVacia = (id = 1): LineaGasto => ({ id, prodId: '', sku: '', description: '', amount: 0, quantity: 1, itbis_amount: 0, unidad_medida: 43, bien_servicio: 2 })
  /** Una segunda foto, distinta de la primera: otro concepto, otro total y sin ITBIS impreso. */
  const otraLectura = (): LecturaGastoData => {
    const l = lecturaDeGasto()
    l.concepto = 'Gasolina'
    l.itbis_impreso = false
    l.campos = {
      rnc_proveedor: { valor: '131234567', confianza: 'alta', valido: true },
      total: { valor: 1500, confianza: 'alta', valido: true },
      itbis: { valor: 0, confianza: 'alta', valido: true },
      bien_servicio: { valor: 1, confianza: 'alta', valido: true },
    }
    l.cuadre = { estado: 'cuadra', subtotal: 1500, otros_cargos: 0, diferencia: 0 }
    return l
  }
  /** La primera lectura, sin un RNC que se pueda usar: no busca a ningún proveedor. */
  const sinRnc = (l: LecturaGastoData): LecturaGastoData => {
    l.campos.rnc_proveedor = { valor: null, confianza: 'baja', valido: false, motivo: 'No se pudo leer.' }
    return l
  }

  function formularioGastoFalso(inicial: Partial<EstadoFormularioGasto> = {}) {
    const estado: EstadoFormularioGasto = { lineas: [lineaVacia()], conProveedor: false, proveedor: null, ...inicial }
    const llamadas: string[] = []
    let ids = 100
    const poner: PonerEnFormularioGasto = {
      escribirLinea: (l) => { const id = ++ids; estado.lineas = [{ ...l, id, prodId: '', sku: '' }]; llamadas.push(`escribirLinea(${l.description}|${l.amount})`); return id },
      restaurarLineas: (ls) => { estado.lineas = ls; llamadas.push('restaurarLineas') },
      conProveedor: (v) => { estado.conProveedor = v; llamadas.push(`conProveedor=${v}`) },
      proveedor: (p) => { estado.proveedor = p; llamadas.push(`proveedor=${p ? p.id : 'null'}`) },
      limpiarErrores: () => { llamadas.push('limpiarErrores') },
    }
    return { estado, poner, llamadas }
  }
  function nuevoGasto(inicial: Partial<EstadoFormularioGasto> = {}) {
    const f = formularioGastoFalso(inicial)
    const avisos: Array<LecturaAplicadaGasto | null> = []
    const urls = { creadas: [] as string[], revocadas: [] as string[] }
    const busquedas: Array<{ rnc: string; r: (p: ProveedorLeido) => void }> = []
    const altas: Array<{ nombre: string; rnc: string; r: (p: Proveedor) => void }> = []
    const deps: DepsAplicador = {
      resolverProveedor: (rnc) => new Promise<ProveedorLeido>((r) => { busquedas.push({ rnc, r }) }),
      crearProveedor: (nombre, rnc) => new Promise<Proveedor>((r) => { altas.push({ nombre, rnc, r }) }),
      crearUrl: () => { const u = `blob:foto-${urls.creadas.length + 1}`; urls.creadas.push(u); return u },
      revocarUrl: (u) => { urls.revocadas.push(u) },
    }
    const aplicador = crearAplicadorGasto(deps, (l) => avisos.push(l), () => ({ estado: f.estado, poner: f.poner }))
    return { ...f, aplicador, avisos, urls, busquedas, altas, ultima: () => avisos.at(-1) ?? null }
  }

  await sinCaer('(a) formulario vacío', async () => {
    const t = nuevoGasto()
    const antes = t.estado.lineas
    t.aplicador.aplicar(lecturaDeGasto(), archivo())
    const l0 = t.estado.lineas[0]
    chk('en un formulario vacío escribe UNA línea: concepto, total completo como importe, ITBIS 0, cantidad 1, «Unidad» (43) y el tipo leído',
      t.estado.lineas.length === 1 && l0.description === 'Materiales de ferretería' && l0.amount === 4879.3 && l0.itbis_amount === 0
        && l0.quantity === 1 && l0.unidad_medida === 43 && l0.bien_servicio === 1 && l0.prodId === '', t.estado.lineas)
    chk('...las líneas de antes ya no están (otra referencia)', t.estado.lineas !== antes)
    chk('primero se escribe la línea y después se limpian los errores del formulario (una sola vez); nada más se toca',
      igual(t.llamadas, ['escribirLinea(Materiales de ferretería|4879.3)', 'limpiarErrores']), t.llamadas)
    chk('crea la foto local, publica la lectura y busca al proveedor por el RNC leído (mientras tanto, «buscando»)',
      igual(t.urls.creadas, ['blob:foto-1']) && t.ultima()?.fotoUrl === 'blob:foto-1' && t.ultima()?.buscando === true && t.busquedas[0]?.rnc === '131234567',
      { urls: t.urls.creadas, buscando: t.ultima()?.buscando, busquedas: t.busquedas.map((b) => b.rnc) })
    chk('la lectura publicada recuerda la primera línea como estaba (de ahí sale la marca «Escríbelo tú»)',
      igual(t.ultima()?.valoresAlLeer, { description: '', amount: 0, bien_servicio: 2 }), t.ultima()?.valoresAlLeer)
  })

  await sinCaer('(b) proveedor propio', async () => {
    const t = nuevoGasto()
    t.aplicador.aplicar(lecturaDeGasto(), archivo())
    t.llamadas.length = 0
    t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
    await asentar()
    chk('un proveedor propio se elige y se enciende «Información del proveedor» (sin eso no viaja en el alta), en ese orden',
      igual(t.llamadas, ['proveedor=7', 'conProveedor=true']) && t.estado.conProveedor === true, t.llamadas)
    chk('...y el aviso dice que el proveedor quedó elegido y que ya no busca', t.ultima()?.proveedorElegido === true && t.ultima()?.buscando === false)
    const u = nuevoGasto({ conProveedor: true })
    u.aplicador.aplicar(lecturaDeGasto(), archivo())
    u.llamadas.length = 0
    u.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
    await asentar()
    chk('si «Información del proveedor» ya estaba encendida, no se vuelve a poner', igual(u.llamadas, ['proveedor=7']), u.llamadas)
    u.aplicador.deshacer()
    chk('...y «Deshacer lectura» no la apaga (no la encendió la lectura)', u.estado.conProveedor === true && !u.llamadas.includes('conProveedor=false'), u.llamadas)
  })

  await sinCaer('(c) deshacer', async () => {
    const t = nuevoGasto()
    const antes = t.estado.lineas
    t.aplicador.aplicar(lecturaDeGasto(), archivo())
    t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
    await asentar()
    t.llamadas.length = 0
    t.aplicador.deshacer()
    chk('«Deshacer lectura» devuelve las líneas (la MISMA referencia), «Información del proveedor» y el proveedor, en ese orden',
      t.estado.lineas === antes && t.estado.conProveedor === false && t.estado.proveedor === null
        && igual(t.llamadas, ['restaurarLineas', 'conProveedor=false', 'proveedor=null']), t.llamadas)
    chk('...oculta el aviso (alCambiar(null)) y libera la foto', t.ultima() === null && igual(t.urls.revocadas, ['blob:foto-1']))
    const n = t.llamadas.length
    t.aplicador.deshacer()
    chk('deshacer otra vez no hace nada', t.llamadas.length === n && t.urls.revocadas.length === 1)
    const u = nuevoGasto()
    u.aplicador.aplicar(sinRnc(lecturaDeGasto()), archivo())
    u.estado.conProveedor = true
    u.llamadas.length = 0
    u.aplicador.deshacer()
    chk('«Información del proveedor» que la persona encendió después de la lectura (que no la tocó) no se le apaga al deshacer',
      u.estado.conProveedor === true && !u.llamadas.some((x) => x.startsWith('conProveedor=')), u.llamadas)
  })

  await sinCaer('(c2) deshacer conserva las líneas que la persona agregó después de leer', async () => {
    const t = nuevoGasto()
    t.aplicador.aplicar(lecturaDeGasto(), archivo())
    t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
    await asentar()
    const suya: LineaGasto = { ...lineaVacia(500), description: 'Parqueo', amount: 200 }
    t.estado.lineas = [...t.estado.lineas, suya]
    t.llamadas.length = 0
    t.aplicador.deshacer()
    chk('«Deshacer lectura» quita la línea que escribió la lectura y deja la que la persona agregó después (la misma, sin la línea vacía de antes)',
      t.estado.lineas.length === 1 && t.estado.lineas[0] === suya, t.estado.lineas)
    chk('...y devuelve «Información del proveedor» y el proveedor como siempre, después de las líneas',
      t.estado.conProveedor === false && t.estado.proveedor === null && igual(t.llamadas, ['restaurarLineas', 'conProveedor=false', 'proveedor=null']), t.llamadas)
  })

  await sinCaer('(c3) lo que la persona editó en la línea de la lectura se va con ella; lo que agregó se queda', async () => {
    const t = nuevoGasto()
    t.aplicador.aplicar(lecturaDeGasto(), archivo())
    const suya: LineaGasto = { ...lineaVacia(500), description: 'Parqueo', amount: 200 }
    t.estado.lineas = [{ ...t.estado.lineas[0], amount: 99 }, suya]
    t.aplicador.deshacer()
    chk('la línea de la lectura, aunque la persona le cambió el importe, se va; la agregada se queda', t.estado.lineas.length === 1 && t.estado.lineas[0] === suya, t.estado.lineas)
    const u = nuevoGasto()
    u.aplicador.aplicar(lecturaDeGasto(), archivo())
    u.estado.lineas = [suya]
    u.aplicador.deshacer()
    chk('si la persona borró la línea de la lectura y dejó solo la suya, queda la suya', u.estado.lineas.length === 1 && u.estado.lineas[0] === suya, u.estado.lineas)
  })

  await sinCaer('(c4) tras una segunda foto, deshacer devuelve la línea de la primera y deja la de la persona', async () => {
    const t = nuevoGasto()
    t.aplicador.aplicar(sinRnc(lecturaDeGasto()), archivo())
    const primera = t.estado.lineas[0]
    t.aplicador.aplicar(otraLectura(), archivo())
    const suya: LineaGasto = { ...lineaVacia(500), description: 'Parqueo', amount: 200 }
    t.estado.lineas = [...t.estado.lineas, suya]
    t.aplicador.deshacer()
    chk('quedan la línea que dejó la primera foto y, detrás, la que agregó la persona (las mismas)',
      t.estado.lineas.length === 2 && t.estado.lineas[0] === primera && t.estado.lineas[1] === suya, t.estado.lineas)
  })

  await sinCaer('(d1) una segunda foto sustituye a la primera mientras la persona no tocó la línea', async () => {
    const t = nuevoGasto()
    t.aplicador.aplicar(lecturaDeGasto(), archivo())
    t.aplicador.aplicar(otraLectura(), archivo())
    const l0 = t.estado.lineas[0]
    chk('la línea de la segunda foto reemplaza a la de la primera (una sola línea, no dos)',
      t.estado.lineas.length === 1 && l0.description === 'Gasolina' && l0.amount === 1500 && l0.bien_servicio === 1, t.estado.lineas)
    chk('...y la lectura publicada es la de la segunda (no respeta nada)', t.ultima()?.resultado.lineasRespetadas === false && t.ultima()?.data.concepto === 'Gasolina')
    chk('...la foto de la primera se libera', igual(t.urls.revocadas, ['blob:foto-1']), t.urls.revocadas)
  })

  await sinCaer('(d2) si la persona ya tocó la línea, no se sustituye, pero el proveedor sí se aplica', async () => {
    const t = nuevoGasto()
    t.aplicador.aplicar(sinRnc(lecturaDeGasto()), archivo())
    t.estado.lineas = [{ ...t.estado.lineas[0], amount: 99 }]
    const tocada = t.estado.lineas
    t.llamadas.length = 0
    t.aplicador.aplicar(otraLectura(), archivo())
    chk('la línea que la persona cambió se queda como está', t.estado.lineas === tocada && t.estado.lineas[0].amount === 99 && t.estado.lineas[0].description === 'Materiales de ferretería')
    chk('...la lectura lo dice (lineasRespetadas) y el aviso explica por qué no se tocaron',
      t.ultima()?.resultado.lineasRespetadas === true && (contenidoDelAvisoGasto(t.ultima()!).lineas ?? '').startsWith('Ya hay algo escrito en las líneas del gasto'),
      contenidoDelAvisoGasto(t.ultima()!).lineas)
    chk('...solo se limpian los errores: no se escribe ni se restaura nada', igual(t.llamadas, ['limpiarErrores']), t.llamadas)
    t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
    await asentar()
    chk('el proveedor SÍ se aplica (y se enciende «Información del proveedor»)', t.estado.proveedor?.id === '7' && t.estado.conProveedor === true, t.llamadas)
    t.llamadas.length = 0
    t.aplicador.deshacer()
    chk('«Deshacer lectura» de esa lectura no toca las líneas (no escribió ninguna) pero sí devuelve el proveedor y «Información del proveedor»',
      t.estado.lineas === tocada && igual(t.llamadas, ['conProveedor=false', 'proveedor=null']), t.llamadas)
  })

  await sinCaer('(d3) cerrar el aviso termina la memoria', async () => {
    const t = nuevoGasto()
    t.aplicador.aplicar(lecturaDeGasto(), archivo())
    t.aplicador.descartar()
    const trasPrimera = t.estado.lineas
    t.aplicador.aplicar(otraLectura(), archivo())
    chk('después de cerrar el aviso, una foto nueva NO sustituye la línea (desde ahí es de la persona)',
      t.estado.lineas === trasPrimera && t.estado.lineas[0].description === 'Materiales de ferretería' && t.ultima()?.resultado.lineasRespetadas === true, t.estado.lineas)
  })

  await sinCaer('(d4) deshacer también termina la memoria', async () => {
    const t = nuevoGasto()
    t.aplicador.aplicar(sinRnc(lecturaDeGasto()), archivo())
    const trasPrimera = t.estado.lineas
    t.aplicador.aplicar(otraLectura(), archivo())
    t.aplicador.deshacer()
    chk('«Deshacer lectura» de la segunda devuelve las líneas a lo que dejó la primera (la misma referencia) y oculta el aviso', t.estado.lineas === trasPrimera && t.ultima() === null)
    t.aplicador.aplicar(otraLectura(), archivo())
    chk('...y una tercera foto ya no las sustituye (el spec: deshacer termina esa memoria)',
      t.estado.lineas === trasPrimera && t.ultima()?.resultado.lineasRespetadas === true, t.estado.lineas)
    t.busquedas.at(-1)!.r({ tipo: 'propio', proveedor: ACME })
    await asentar()
    chk('...pero su proveedor sí', t.estado.proveedor?.id === '7' && t.estado.conProveedor === true)
  })

  await sinCaer('(e) lo que llega tarde', async () => {
    const t = nuevoGasto()
    t.aplicador.aplicar(lecturaDeGasto(), archivo())
    t.aplicador.deshacer()
    t.llamadas.length = 0
    t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
    await asentar()
    chk('un proveedor que llega después de «Deshacer lectura» se ignora: ni se elige ni se enciende «Información del proveedor»',
      t.estado.proveedor === null && t.estado.conProveedor === false && t.llamadas.length === 0 && t.ultima() === null, t.llamadas)
    const u = nuevoGasto()
    u.aplicador.aplicar(lecturaDeGasto(), archivo())
    u.aplicador.descartar()
    u.llamadas.length = 0
    u.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
    await asentar()
    chk('...y el que llega después de cerrar el aviso, también', u.estado.proveedor === null && u.estado.conProveedor === false && u.llamadas.length === 0, u.llamadas)
    const v = nuevoGasto()
    v.aplicador.aplicar(lecturaDeGasto(), archivo())
    v.aplicador.aplicar(otraLectura(), archivo())
    v.llamadas.length = 0
    v.busquedas[0].r({ tipo: 'propio', proveedor: OTRO })
    await asentar()
    chk('...y el de una foto que ya no es la vigente (llegó otra mientras tanto)', v.estado.proveedor === null && v.llamadas.length === 0, v.llamadas)
    const w = nuevoGasto()
    w.aplicador.aplicar(lecturaDeGasto(), archivo())
    w.estado.proveedor = OTRO
    w.llamadas.length = 0
    w.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
    await asentar()
    chk('la persona que eligió a otro proveedor mientras se buscaba no lo pierde, y «Información del proveedor» no se toca',
      w.estado.proveedor?.id === '9' && w.estado.conProveedor === false && w.llamadas.length === 0, w.llamadas)
  })

  await sinCaer('(f) proveedor solo de la DGII', async () => {
    const t = nuevoGasto()
    t.aplicador.aplicar(lecturaDeGasto(), archivo())
    t.busquedas[0].r({ tipo: 'dgii', rnc: '131234567', razonSocial: 'Ferretería Ejemplo, S.R.L.' })
    await asentar()
    chk('uno que solo está en la DGII no se agrega solo: el aviso ofrece «Agregar a mis proveedores»',
      t.estado.proveedor === null && t.estado.conProveedor === false && contenidoDelAvisoGasto(t.ultima()!).proveedor?.puedeAgregar === true)
    t.llamadas.length = 0
    const pendiente = t.aplicador.agregarProveedor()
    t.altas[0].r({ ...ACME, nombre: 'Ferretería Ejemplo, S.R.L.' })
    await pendiente
    chk('«Agregar a mis proveedores» lo crea, lo elige y enciende «Información del proveedor»',
      t.altas[0]?.rnc === '131234567' && t.estado.proveedor?.id === '7' && t.estado.conProveedor === true && t.llamadas.includes('proveedor=7') && t.llamadas.includes('conProveedor=true'), t.llamadas)
    chk('...y el aviso ya no ofrece agregarlo', t.ultima()?.proveedorElegido === true && contenidoDelAvisoGasto(t.ultima()!).proveedor === null)
    t.aplicador.deshacer()
    chk('«Deshacer lectura» también devuelve el proveedor agregado a elegir y «Información del proveedor»', t.estado.proveedor === null && t.estado.conProveedor === false)
  })

  await sinCaer('(g) el contenido del aviso', async () => {
    const t = nuevoGasto()
    const pocas = lecturaDeGasto()
    pocas.uso = { limite: 100, restantes: 7 }
    t.aplicador.aplicar(pocas, archivo())
    t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
    await asentar()
    const c = contenidoDelAvisoGasto(t.ultima()!)
    chk('título exacto', c.titulo === 'Leí el comprobante. Revisa cada dato contra el papel antes de registrar.', c.titulo)
    chk('el resumen, con el proveedor elegido', c.resumen === 'Rellené: proveedor, concepto, importe, servicio o bien.', c.resumen)
    chk('los montos salen de la función pura: el aviso del ITBIS impreso',
      c.montos === 'El papel trae ITBIS (RD$ 744.30). Un gasto menor va sin ITBIS: puse el total completo como importe.', c.montos)
    chk('«Te quedan 7 lecturas este mes.» con restantes 7 (uso del servidor)', c.quedan === 'Te quedan 7 lecturas este mes.', c.quedan)
    const muchas = nuevoGasto()
    muchas.aplicador.aplicar(lecturaDeGasto(), archivo())
    chk('con 87 lecturas por delante no se dice nada del cupo (solo cuando quedan 10 o menos)', contenidoDelAvisoGasto(muchas.ultima()!).quedan === null, contenidoDelAvisoGasto(muchas.ultima()!).quedan)
    chk('el nombre que dice el papel, aunque el proveedor esté elegido', c.nombreEnPapel === 'En el papel dice: «Ferretería Ejemplo SRL»', c.nombreEnPapel)
    chk('sin líneas respetadas no hay texto de líneas, y el encabezado de «sin seguridad» es el de siempre',
      c.lineas === null && c.encabezadoSinSeguridad === 'Sin seguridad (escríbelo tú):' && igual(c.sinSeguridad, []) && igual(c.avisos, []))
    chk('«Ver foto» trae la foto local', c.fotoUrl === 'blob:foto-1')
    chk('un gasto no cambia el comprobante: el contenido no tiene `cambioTipo`', !('cambioTipo' in c))
    const u = nuevoGasto()
    u.aplicador.aplicar(lecturaDeGasto(), archivo())
    const sin = contenidoDelAvisoGasto(u.ultima()!)
    chk('sin proveedor elegido (todavía buscando) el resumen no lo nombra y el bloque del proveedor dice que busca',
      sin.resumen === 'Rellené: concepto, importe, servicio o bien.' && sin.proveedor?.tipo === 'buscando' && sin.nombreEnPapel === 'En el papel dice: «Ferretería Ejemplo SRL»', sin)
    const nombreVacio = lecturaDeGasto()
    nombreVacio.nombre_proveedor = '  '
    const v = nuevoGasto()
    v.aplicador.aplicar(nombreVacio, archivo())
    chk('sin nombre en el papel no se dice nada', contenidoDelAvisoGasto(v.ultima()!).nombreEnPapel === null)
    const x = nuevoGasto()
    x.aplicador.aplicar(lecturaDeGasto(), archivo())
    x.busquedas[0].r({ tipo: 'dgii', rnc: '131234567', razonSocial: 'Ferretería Ejemplo, S.R.L.' })
    await asentar()
    chk('si el formulario muestra a un proveedor con otro RNC, se advierte (se calcula con el de ahora)',
      (contenidoDelAvisoGasto(x.ultima()!, OTRO).proveedorDistinto ?? '').includes('no es el de la factura (RNC 131234567)')
        && contenidoDelAvisoGasto(x.ultima()!, null).proveedorDistinto === null && contenidoDelAvisoGasto(x.ultima()!, { ...OTRO, rnc: '131-234-567' }).proveedorDistinto === null,
      contenidoDelAvisoGasto(x.ultima()!, OTRO).proveedorDistinto)
  })

  await sinCaer('(h) las marcas', async () => {
    const t = nuevoGasto()
    t.aplicador.aplicar(lecturaDeGasto(), archivo())
    const l = t.ultima()!
    chk('«leído de la foto» en el concepto y en el importe mientras la celda siga igual',
      marcaDeCampoGasto(l, 'concepto', 'Materiales de ferretería') === 'leido' && marcaDeCampoGasto(l, 'importe', 4879.3) === 'leido')
    chk('«Revísalo» en el tipo, que se leyó con confianza media', marcaDeCampoGasto(l, 'servicio o bien', 1) === 'revisar')
    chk('la marca se va en cuanto la persona cambia el valor', marcaDeCampoGasto(l, 'concepto', 'Otra cosa') === null && marcaDeCampoGasto(l, 'importe', 100) === null && marcaDeCampoGasto(l, 'servicio o bien', 2) === null)
    chk('sin lectura (tras deshacer o cerrar el aviso) no hay marcas', marcaDeCampoGasto(null, 'concepto', 'Materiales de ferretería') === null && marcaDeCampoGasto(null, 'proveedor', '7') === null)
    chk('sin proveedor elegido no hay marca de proveedor', marcaDeCampoGasto(l, 'proveedor', '7') === null)
    t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
    await asentar()
    const conProv = t.ultima()!
    chk('con el proveedor elegido por la lectura: «leído de la foto» mientras siga siendo ese, y se va si la persona elige a otro',
      marcaDeCampoGasto(conProv, 'proveedor', '7') === 'leido' && marcaDeCampoGasto(conProv, 'proveedor', '9') === null && marcaDeCampoGasto(conProv, 'proveedor', '') === null)

    // Lo que la lectura miró y no rellenó: «Escríbelo tú» mientras siga como estaba al leer.
    const noCuadra = lecturaDeGasto()
    noCuadra.cuadre = { estado: 'no_cuadra', subtotal: 4000, otros_cargos: 0, diferencia: 879.3 }
    const u = nuevoGasto()
    u.aplicador.aplicar(noCuadra, archivo())
    const lu = u.ultima()!
    chk('con las cifras que no cuadran el importe queda en blanco: «Escríbelo tú» mientras la celda siga en 0, y se va cuando la persona escribe',
      u.estado.lineas[0].amount === 0 && marcaDeCampoGasto(lu, 'importe', 0) === 'escribir' && marcaDeCampoGasto(lu, 'importe', 500) === null, u.estado.lineas)
    chk('...y el concepto, que sí se escribió, sigue con su marca', marcaDeCampoGasto(lu, 'concepto', 'Materiales de ferretería') === 'leido')

    const sinTipo = lecturaDeGasto()
    sinTipo.campos.bien_servicio = { valor: null, confianza: 'baja', valido: false, motivo: 'No se pudo leer.' }
    const w = nuevoGasto()
    w.aplicador.aplicar(sinTipo, archivo())
    chk('un tipo que no se pudo leer: «Escríbelo tú» mientras siga como estaba (servicio)', marcaDeCampoGasto(w.ultima()!, 'servicio o bien', 2) === 'escribir' && marcaDeCampoGasto(w.ultima()!, 'servicio o bien', 1) === null)

    // Un tipo ya elegido a mano en una línea vacía: la lectura lo conserva y lo deja para la persona.
    const conBien = nuevoGasto({ lineas: [{ ...lineaVacia(), bien_servicio: 1 }] })
    conBien.aplicador.aplicar(sinTipo, archivo())
    chk('sobre una línea vacía con «bien» ya elegido y un tipo ilegible: se conserva «bien» y lleva «Escríbelo tú» mientras siga así',
      conBien.estado.lineas[0].bien_servicio === 1 && marcaDeCampoGasto(conBien.ultima()!, 'servicio o bien', 1) === 'escribir' && marcaDeCampoGasto(conBien.ultima()!, 'servicio o bien', 2) === null,
      conBien.estado.lineas)

    // Con las líneas de la persona respetadas la lectura no marca nada en ellas.
    const x = nuevoGasto({ lineas: [{ ...lineaVacia(), description: 'Escrito a mano', amount: 10 }] })
    x.aplicador.aplicar(lecturaDeGasto(), archivo())
    const lx = x.ultima()!
    chk('si las líneas eran de la persona, no hay ninguna marca en ellas', marcaDeCampoGasto(lx, 'concepto', 'Escrito a mano') === null && marcaDeCampoGasto(lx, 'importe', 10) === null && marcaDeCampoGasto(lx, 'servicio o bien', 2) === null)
    chk('un campo que no es del gasto (la fecha) no se marca nunca', marcaDeCampoGasto(l, 'fecha' as never, '2026-12-01') === null && marcaDeCampoGasto(l, 'constructor' as never, 'x') === null)
  })

  await sinCaer('(i) una segunda foto que no confirma al proveedor de la primera no lo deja en silencio', async () => {
    const TEXTO = 'El proveedor elegido («Ferretería Ejemplo SRL», RNC 131234567) viene de una foto anterior y esta no lo confirma. Revisa que sea el de este comprobante.'
    const aviso = (t: { ultima: () => LecturaAplicadaGasto | null; estado: EstadoFormularioGasto }) => contenidoDelAvisoGasto(t.ultima()!, t.estado.proveedor).proveedorDistinto
    /** La primera foto elige a la ferretería. */
    const conPrimera = async () => {
      const t = nuevoGasto()
      t.aplicador.aplicar(lecturaDeGasto(), archivo())
      t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
      await asentar()
      return t
    }

    const t = await conPrimera()
    chk('tras la primera foto el proveedor está elegido y no hay advertencia', t.estado.proveedor?.id === '7' && aviso(t) === null, aviso(t))
    t.aplicador.aplicar(sinRnc(otraLectura()), archivo())
    chk('la segunda foto, sin RNC, no le quita el proveedor a la persona', t.estado.proveedor?.id === '7' && t.estado.conProveedor === true)
    chk('...pero el aviso dice que viene de una foto anterior y que esta no lo confirma', aviso(t) === TEXTO, aviso(t))
    chk('...la marca «leído de la foto» no se queda en el proveedor (esta lectura no lo eligió)', marcaDeCampoGasto(t.ultima(), 'proveedor', '7') === null)
    chk('si la persona elige a otro proveedor la advertencia se va, y si lo quita también (se calcula con el de ahora)',
      contenidoDelAvisoGasto(t.ultima()!, OTRO).proveedorDistinto === null && contenidoDelAvisoGasto(t.ultima()!, null).proveedorDistinto === null)
    chk('un proveedor sin RNC guardado se nombra sin RNC',
      contenidoDelAvisoGasto(t.ultima()!, { ...ACME, rnc: '' }).proveedorDistinto === 'El proveedor elegido («Ferretería Ejemplo SRL») viene de una foto anterior y esta no lo confirma. Revisa que sea el de este comprobante.')

    t.aplicador.aplicar(sinRnc(otraLectura()), archivo())
    chk('una tercera foto sin RNC, con el proveedor aún sin tocar, lo vuelve a advertir (la memoria sigue mientras sea ese proveedor)', aviso(t) === TEXTO, aviso(t))

    // Lo que NO debe advertir.
    const u = await conPrimera()
    u.aplicador.aplicar(otraLectura(), archivo())
    chk('mientras busca al proveedor de la segunda foto (mismo RNC) no advierte, para que no parpadee', u.ultima()?.buscando === true && aviso(u) === null, aviso(u))
    u.busquedas[1].r({ tipo: 'propio', proveedor: ACME })
    await asentar()
    chk('si la segunda foto confirma al mismo proveedor (lo elige de nuevo) no hay advertencia', u.ultima()?.proveedorElegido === true && aviso(u) === null, aviso(u))

    const v = await conPrimera()
    const otroRnc = otraLectura()
    otroRnc.campos.rnc_proveedor = { valor: '101010101', confianza: 'alta', valido: true }
    v.aplicador.aplicar(otroRnc, archivo())
    v.busquedas[1].r({ tipo: 'dgii', rnc: '101010101', razonSocial: 'Otro Proveedor, S.R.L.' })
    await asentar()
    chk('con un RNC distinto que no es de un proveedor propio, avisa lo de siempre («no es el de la factura») y no se repite con el nuevo texto',
      (aviso(v) ?? '').includes('no es el de la factura (RNC 101010101)') && !(aviso(v) ?? '').includes('foto anterior'), aviso(v))

    const w = await conPrimera()
    w.aplicador.aplicar(otraLectura(), archivo())
    w.busquedas[1].r({ tipo: 'sin-consulta', rnc: '131234567', motivo: 'No se pudo consultar la DGII ahora. Elige el proveedor a mano.' })
    await asentar()
    chk('con el mismo RNC que el del proveedor, aunque no se pueda consultar la DGII, no advierte nada', aviso(w) === null, aviso(w))

    const x = nuevoGasto()
    x.estado.proveedor = ACME
    x.estado.conProveedor = true
    x.aplicador.aplicar(sinRnc(lecturaDeGasto()), archivo())
    chk('un proveedor que eligió la persona (ninguna lectura lo eligió) no se advierte: es de ella', aviso(x) === null, aviso(x))

    // La memoria termina donde termina la de las líneas: cerrar el aviso, deshacer, salir.
    const y = await conPrimera()
    y.aplicador.descartar()
    y.aplicador.aplicar(sinRnc(otraLectura()), archivo())
    chk('tras cerrar el aviso, el proveedor ya es de la persona: una foto nueva sin RNC no lo advierte', aviso(y) === null, aviso(y))
    const z = await conPrimera()
    z.aplicador.aplicar(sinRnc(otraLectura()), archivo())
    z.aplicador.deshacer()
    z.aplicador.aplicar(sinRnc(otraLectura()), archivo())
    chk('tras «Deshacer lectura» también termina: la siguiente foto sin RNC no lo advierte', aviso(z) === null, aviso(z))

    // La persona se hace cargo del proveedor: cambiarlo termina esa memoria aunque después vuelva a elegir el mismo.
    const q = await conPrimera()
    q.estado.proveedor = OTRO
    q.aplicador.aplicar(sinRnc(otraLectura()), archivo())
    q.estado.proveedor = ACME
    q.aplicador.aplicar(sinRnc(otraLectura()), archivo())
    chk('si la persona cambió el proveedor y después volvió a elegir el de la primera foto, ya es suyo: no se advierte', aviso(q) === null, aviso(q))
  })
}

// =====================================================================================================================
console.log('7. cableado (texto de los archivos): lo que solo React puede ejecutar')
const panel = leer('../src/features/expenses/LecturaGastoPanel.tsx')
chk('el panel exporta LecturaGastoPanel({ onLeida })', /export function LecturaGastoPanel\(\{ onLeida \}: \{ onLeida: \(lectura: LecturaGastoData, archivo: Blob\) => void \}\)/.test(panel))
chk('es una tarjeta «Leer de una foto»', /<Card title="Leer de una foto"/.test(panel))
chk('el botón dice «Subir foto o PDF de la factura o ticket»', /Subir foto o PDF de la factura o ticket/.test(panel))
chk('el input es de tipo archivo, oculto, con los tipos que se leen y SIN capture (en el teléfono se elige cámara o galería)',
  /<input[^>]*type="file"/.test(panel) && /accept=\{TIPOS_FACTURA\.join\(','\)\}/.test(panel) && /\bhidden\b/.test(panel) && !/\bcapture\b/.test(panel))
chk('el aviso de privacidad, tal cual (el mismo de compras)', panel.includes('Para leerla, la imagen se envía a un servicio de inteligencia artificial de un tercero. FiscalPoint no la guarda.'))
chk('el panel no nombra a ningún proveedor de IA', !/Anthropic|Claude|OpenAI|Gemini|Google|NVIDIA/i.test(panel))
chk('leyendo: «Leyendo la factura… puede tardar hasta 30 segundos»', panel.includes('Leyendo la factura… puede tardar hasta 30 segundos'))
chk('«Cancelar» aparece solo mientras lee y cancela la lectura', /\{estado === 'leyendo' && \(\s*<Btn variant="ghost" size="sm" icon="x" onClick=\{\(\) => lector\.cancelar\(\)\}>Cancelar<\/Btn>\s*\)\}/.test(panel))
chk('preparando: «Preparando la imagen…»', panel.includes('Preparando la imagen…'))
chk('el botón se deshabilita fuera del reposo', /disabled=\{estado !== 'reposo'\}/.test(panel))
chk('el input se limpia tras cada elección (para poder repetir el mismo archivo)', /e\.target\.value = ''/.test(panel))
chk('el error sale como alerta del formulario, solo si lo hay, con su texto', /\{error && \(\s*<div[^>]*role="alert"/.test(panel) && /var\(--danger-soft\)/.test(panel) && /<span className="fw6 text-sm">\{error\}<\/span>/.test(panel))
chk('el lector se arma con las piezas del gasto: prepararFactura, leerGastoFoto con la señal y el texto de fallo del gasto',
  /crearLector<LecturaGastoData>\(\{/.test(panel) && /preparar: \(a\) => prepararFactura\(a\)/.test(panel) && /leer: \(a, signal\) => leerGastoFoto\(a, \{ signal \}\)/.test(panel)
  && /textoFallo: TEXTO_FALLO_LECTURA_GASTO,/.test(panel))
chk('...y no lee con la función de compras', !/leerFacturaFoto/.test(panel))
chk('el lector entrega la lectura al formulario (el onLeida de hoy), el estado al panel y el error a la alerta',
  /alCambiar: setEstado,/.test(panel) && /alLeer: \(lectura, archivo\) => alLeer\.current\(lectura, archivo\),/.test(panel) && /alFallar: setError,/.test(panel)
  && /useEffect\(\(\) => \{\s*alLeer\.current = onLeida\s*\}\)/.test(panel))
chk('al desmontarse cancela la lectura en curso', /useEffect\(\(\) => \(\) => lector\.cancelar\(\), \[lector\]\)/.test(panel))
chk('el progreso se anuncia a lectores de pantalla (aria-live)', /aria-live="polite"/.test(panel))

const aviso = leer('../src/features/expenses/LecturaGastoAviso.tsx')
chk('el aviso exporta LecturaGastoAviso y MarcaLecturaGasto', /export function LecturaGastoAviso\(/.test(aviso) && /export function MarcaLecturaGasto\(/.test(aviso))
chk('«Ver foto» abre la foto local en otra pestaña, sin dar acceso a esta', /href=\{c\.fotoUrl\}/.test(aviso) && /target="_blank"/.test(aviso) && /rel="noopener noreferrer"/.test(aviso))
chk('«Deshacer lectura» deshace y la X cierra el aviso (cada botón con su acción)',
  /<Btn variant="secondary" size="sm" icon="history" onClick=\{onDeshacer\}>Deshacer lectura<\/Btn>/.test(aviso) && /icon="x" onClick=\{onCerrar\}/.test(aviso))
chk('«Agregar a mis proveedores» solo si se puede, apagado mientras agrega y agrega',
  /\{c\.proveedor\.puedeAgregar && \(\s*<Btn[^>]*disabled=\{leida\.agregando\} onClick=\{onAgregar\}>/.test(aviso) && /Agregar a mis proveedores/.test(aviso))
chk('el fallo de agregar se ve con su texto', /\{leida\.errorAgregar && \(/.test(aviso) && /\{leida\.errorAgregar\}/.test(aviso))
chk('sin lectura el aviso no pinta nada', /if \(leida === null\) return null\s*\n\s*const c = contenidoDelAvisoGasto\(leida, proveedorActual\)/.test(aviso))
chk('la advertencia de proveedor distinto se pinta con su texto, solo si la hay', /\{c\.proveedorDistinto && \(/.test(aviso) && /<span>\{c\.proveedorDistinto\}<\/span>/.test(aviso))
chk('pinta el texto de las líneas respetadas, los montos y lo que dice el papel, solo si los hay',
  /\{c\.lineas && <div[^>]*>\{c\.lineas\}<\/div>\}/.test(aviso) && /\{c\.montos && <div[^>]*>\{c\.montos\}<\/div>\}/.test(aviso) && /\{c\.nombreEnPapel && <div[^>]*>\{c\.nombreEnPapel\}<\/div>\}/.test(aviso))
chk('el aviso recibe el proveedor de ahora del formulario', /proveedorActual: Proveedor \| null/.test(aviso))
chk('se anuncia a lectores de pantalla y se puede cerrar', /role="status"/.test(aviso) && /aria-label="Cerrar el aviso de la lectura"/.test(aviso))
chk('el texto sale del contenido calculado (no se arma a mano en el componente) y un gasto no habla de cambiar el comprobante',
  /contenidoDelAvisoGasto\(leida, proveedorActual\)/.test(aviso) && !/Rellené/.test(aviso) && !/cambioTipo/.test(aviso))
chk('las marcas usan sus textos: «leído de la foto» discreto; «Revísalo» y «Escríbelo tú» con insignia de aviso; en una celda van debajo del campo',
  /marcaDeCampoGasto\(leida, campo, actual\)/.test(aviso) && /TEXTO_MARCA\.leido/.test(aviso) && /className="badge badge-warning"/.test(aviso) && /TEXTO_MARCA\[marca\]/.test(aviso)
  && /enCelda \? <div style=\{\{ marginTop: 3 \}\}>\{marcaVista\}<\/div> : marcaVista/.test(aviso))
chk('...y el componente de las marcas recibe el campo del gasto (no un texto cualquiera)', /campo: CampoGasto/.test(aviso))

const hookGasto = leer('../src/features/expenses/useLecturaGasto.ts')
chk('la bandera sale de la misma consulta cacheada de branding que la de compras y se mira con lecturaGastoActiva',
  /useApiQuery\(\['branding'\], getBranding, \{\s*staleTime: Infinity,\s*refetchOnWindowFocus: false,\s*\}\)/.test(hookGasto) && /return lecturaGastoActiva\(data\)/.test(hookGasto)
  && /export function useLecturaGastoActiva\(\): boolean/.test(hookGasto))
chk('el hook arma el aplicador del gasto con las consultas reales de proveedores (las mismas de compras)',
  /export function useLecturaGastoEnFormulario\(superficie: SuperficieFormularioGasto\)/.test(hookGasto) && /crearAplicadorGasto\(depsReales\(queryClient\), setLeida, \(\) => vigente\.current\)/.test(hookGasto)
  && /import \{ depsReales \} from '\.\/useLecturaEnFormulario'/.test(hookGasto))
chk('mantiene la superficie al día tras cada render y al desmontarse libera la foto',
  /useEffect\(\(\) => \{\s*vigente\.current = superficie\s*\}\)/.test(hookGasto) && /useEffect\(\(\) => \(\) => aplicador\.liberar\(\), \[aplicador\]\)/.test(hookGasto))
chk('devuelve la lectura y sus cuatro acciones', /leida,\s*aplicar: aplicador\.aplicar,\s*deshacer: aplicador\.deshacer,\s*descartar: aplicador\.descartar,\s*agregarProveedor: aplicador\.agregarProveedor,/.test(hookGasto))
const hookCompra = leer('../src/features/expenses/useLecturaEnFormulario.ts')
chk('el hook de compras solo cambia en que `depsReales` se exporta (lo demás sigue igual)', /export function depsReales\(queryClient: QueryClient\): DepsAplicador/.test(hookCompra))

const form = leer('../src/features/expenses/GastoFormView.tsx')
chk('la lectura de compras sigue como estaba: su bandera, su bloque y su panel',
  /useLecturaFactura\(\) && esCompra/.test(form) && /\{lecturaDisponible && \(/.test(form) && /<LecturaFacturaPanel onLeida=\{lectura\.aplicar\} \/>/.test(form))
chk('el formulario lee la bandera del gasto y solo muestra el panel en un GASTO MENOR', /useLecturaGastoActiva\(\) && esGastoMenor/.test(form) && /\{lecturaGastoDisponible && \(/.test(form))
chk('la superficie que ve la lectura del gasto trae sus líneas, la casilla del proveedor y el proveedor', /useLecturaGastoEnFormulario\(\{/.test(form) && /estado: \{ lineas, conProveedor, proveedor \},/.test(form))
chk('cada cosa va a su setter de siempre; la línea leída es la única del formulario, con id nuevo (que se devuelve, para «Deshacer lectura») y sin producto',
  /escribirLinea: \(l\) => \{\s*const id = Date\.now\(\)\s*setLineas\(\[\{ \.\.\.l, id, prodId: '', sku: '' \}\]\)\s*return id\s*\},/.test(form) && /restaurarLineas: setLineas,/.test(form)
  && /conProveedor: setConProveedor,/.test(form))
chk('el panel y el aviso del gasto reciben lo suyo (lectura, proveedor de ahora, deshacer, agregar, cerrar)',
  /<LecturaGastoPanel onLeida=\{lecturaGasto\.aplicar\} \/>/.test(form)
  && /<LecturaGastoAviso\s+leida=\{lecturaGasto\.leida\}\s+proveedorActual=\{proveedor\}\s+onDeshacer=\{lecturaGasto\.deshacer\}\s+onAgregar=\{\(\) => void lecturaGasto\.agregarProveedor\(\)\}\s+onCerrar=\{lecturaGasto\.descartar\}\s+\/>/.test(form))
chk('el panel del gasto va después del de compras y antes de la tarjeta «Comprobante»',
  form.indexOf('<LecturaGastoPanel') > form.indexOf('<LecturaFacturaPanel') && form.indexOf('<LecturaGastoPanel') < form.indexOf('<Card title="Comprobante">'))
chk('limpiar errores borra los de campo y los de monto (igual que en compras)', (form.match(/limpiarErrores: \(\) => \{ setErrors\(emptyGastoErrors\(\)\); setErroresMonto\(\{\}\) \}/g) ?? []).length === 2)
{
  const abre = form.indexOf('useLecturaGastoEnFormulario({')
  const cierra = form.indexOf('\n  })', abre)
  const superficie = abre > 0 && cierra > abre ? form.slice(abre, cierra) : ''
  chk('NUNCA toca «Tipo de Costos y Gastos», el e-NCF, la fecha ni «Emitir a la DGII» (la superficie de la lectura no los menciona)',
    superficie !== '' && !/tipoBienes|TipoBienes|ncf|fecha|emitirADgii|EmitirADgii/i.test(superficie), superficie.length)
}
for (const [campo, patron] of [
  ['proveedor', /<MarcaLecturaGasto leida=\{lecturaGasto\.leida\} campo="proveedor" actual=\{proveedor\?\.id \?\? null\} \/>/],
  ['concepto', /<MarcaLecturaGasto leida=\{lecturaGasto\.leida\} campo="concepto" actual=\{l\.description\} enCelda \/>/],
  ['servicio o bien', /<MarcaLecturaGasto leida=\{lecturaGasto\.leida\} campo="servicio o bien" actual=\{l\.bien_servicio\} enCelda \/>/],
  ['importe', /<MarcaLecturaGasto leida=\{lecturaGasto\.leida\} campo="importe" actual=\{l\.amount\} enCelda \/>/],
] as const) {
  chk(`«${campo}» lleva su marca de lectura`, patron.test(form))
}
chk('las marcas de las celdas son solo de la PRIMERA línea (la que escribe la lectura)', (form.match(/l\.id === lineas\[0\]\?\.id && <MarcaLecturaGasto/g) ?? []).length === 3)
chk('el formulario conserva su tabla de líneas tal cual: el `.map` sigue siendo el de siempre', /\{lineas\.map\(\(l\) => \{/.test(form))

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
