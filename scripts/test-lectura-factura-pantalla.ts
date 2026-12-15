// Lectura de una factura por foto (spec api-gratex docs/specs/lectura-factura-foto.md, entrega B): la lógica de la PANTALLA que
// no depende de React, probada en node con dependencias falsas:
//   · el lector (subir → preparar → leer → listo o error, «Cancelar», un clic activo a la vez y resultados tardíos descartados),
//   · el aplicador (volcar al formulario, «Deshacer lectura», buscar y agregar al proveedor, liberar la foto),
//   · el contenido del aviso (los textos que ve la persona) y las marcas «Revísalo» / «leído de la foto» por campo,
//   · y, por texto de los archivos, lo que solo React puede ejecutar (el panel, el aviso y el cableado del formulario).
//
// Uso (Node 22.18+ quita los tipos solo, sin compilar):
//   node scripts/test-lectura-factura-pantalla.ts
import { deepStrictEqual } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { CampoLeido, Confianza, LecturaFacturaData } from '../src/api/types.ts'
import type { Proveedor } from '../src/types/domain.ts'
import { crearLector, TEXTO_FALLO_LECTURA, type DepsLector } from '../src/features/expenses/lectorDeFacturas.ts'
import {
  contenidoDelAviso, crearAplicador, marcaDeCampo, TEXTO_FALLO_AGREGAR, TEXTO_MARCA, volcarCambios,
  type DepsAplicador, type EstadoFormulario, type LecturaAplicada, type PonerEnFormulario,
} from '../src/features/expenses/aplicadorDeLectura.ts'
import type { ProveedorLeido } from '../src/features/expenses/proveedorDeLectura.ts'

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
const diferido = <T>() => {
  let ok!: (v: T) => void
  let mal!: (e: unknown) => void
  const p = new Promise<T>((a, b) => { ok = a; mal = b })
  return { p, ok, mal }
}

// ---- Fixtures -------------------------------------------------------------------------------------------------------
const campo = <T>(valor: T | null, confianza: Confianza = 'alta'): CampoLeido<T> => ({ valor, confianza, valido: valor !== null })
const baja = <T>(posible: T): CampoLeido<T> => ({ valor: null, posible, confianza: 'baja', valido: true })
const limpia = (): LecturaFacturaData => ({
  tipo_comprobante: 'E31',
  moneda: 'DOP',
  nombre_proveedor: 'Acme Comercial S.R.L.',
  campos: {
    rnc_proveedor: campo('131234567'), ncf: campo('E310000000123'), fecha: campo('2026-12-10'),
    total: campo(1180), itbis: campo(180), bien_servicio: campo<1 | 2>(2),
  },
  cuadre: { estado: 'cuadra', subtotal: 1000, otros_cargos: 0, diferencia: 0 },
  avisos: [],
  uso: { limite: 100, restantes: 87 },
})
const con = (cambiar: (l: LecturaFacturaData) => void): LecturaFacturaData => { const l = limpia(); cambiar(l); return l }
const archivo = (tipo = 'image/jpeg', bytes = 10) => new File([new Uint8Array(bytes)], 'f', { type: tipo })
const proveedor = (id: string, nombre: string, rnc: string): Proveedor => ({ id, nombre, rnc, contacto: '', tel: '', balance: 0, compras: 0, activo: true })
const ACME = proveedor('7', 'Acme Comercial', '131234567')

// =====================================================================================================================
console.log('lector: subir → preparar → leer → listo')
function nuevoLector(over: Partial<DepsLector> = {}) {
  const eventos: string[] = []
  const lecturas: Array<{ data: LecturaFacturaData; blob: Blob }> = []
  const prep = { llamadas: [] as File[] }
  const serv = { llamadas: [] as Array<{ blob: Blob; signal: AbortSignal }> }
  const blobPreparado = new Blob([new Uint8Array(5)], { type: 'image/jpeg' })
  const deps: DepsLector = {
    preparar: async (a) => { prep.llamadas.push(a); return blobPreparado },
    leer: async (b, signal) => { serv.llamadas.push({ blob: b, signal }); return limpia() },
    alCambiar: (e) => eventos.push(`estado:${e}`),
    alLeer: (data, blob) => { eventos.push('leida'); lecturas.push({ data, blob }) },
    alFallar: (t) => eventos.push(`fallo:${t}`),
    ...over,
  }
  return { lector: crearLector(deps), eventos, lecturas, prep, serv, blobPreparado }
}
{
  const { lector, eventos, lecturas, prep, serv, blobPreparado } = nuevoLector()
  const f = archivo()
  await lector.leer(f)
  chk('estados: preparando, leyendo, reposo; luego la lectura; un fallo «null» al empezar limpia el error anterior',
    igual(eventos, ['fallo:null', 'estado:preparando', 'estado:leyendo', 'estado:reposo', 'leida']), eventos)
  chk('prepara el archivo elegido y manda al servidor lo preparado, con una señal sin cancelar',
    prep.llamadas[0] === f && serv.llamadas[0]?.blob === blobPreparado && serv.llamadas[0]?.signal.aborted === false)
  chk('entrega la lectura y el archivo que se mandó a leer (el de «Ver foto»)', lecturas.length === 1 && lecturas[0].blob === blobPreparado && lecturas[0].data.nombre_proveedor === 'Acme Comercial S.R.L.')
  chk('queda en reposo y se puede leer otra vez', lector.estado === 'reposo')
  await lector.leer(archivo())
  chk('una segunda lectura seguida funciona', lecturas.length === 2 && prep.llamadas.length === 2)
}

console.log('lector: un clic activo a la vez')
{
  const prepara = diferido<Blob>()
  let preparaciones = 0
  const { lector, eventos } = nuevoLector({ preparar: async () => { preparaciones += 1; return prepara.p } })
  const primera = lector.leer(archivo())
  chk('mientras prepara, el estado es «preparando»', lector.estado === 'preparando')
  await lector.leer(archivo())
  chk('un segundo archivo mientras prepara se ignora (ni siquiera se prepara)', preparaciones === 1 && eventos.filter((e) => e === 'estado:preparando').length === 1)
  prepara.ok(new Blob([]))
  await primera
}
{
  const lee = diferido<LecturaFacturaData>()
  const { lector, serv, eventos } = nuevoLector({ leer: async (b, signal) => { serv2.push(signal); void b; return lee.p } })
  const serv2: AbortSignal[] = []
  void serv
  const primera = lector.leer(archivo())
  await asentar()
  chk('mientras lee, el estado es «leyendo»', lector.estado === 'leyendo')
  await lector.leer(archivo())
  chk('un segundo archivo mientras lee se ignora', serv2.length === 1 && eventos.filter((e) => e === 'estado:leyendo').length === 1)
  lee.ok(limpia())
  await primera
  chk('al terminar vuelve a reposo', lector.estado === 'reposo')
}

console.log('lector: los errores se muestran tal cual y dejan el panel en reposo')
{
  const { lector, eventos, serv } = nuevoLector({ preparar: async () => { throw new Error('El PDF pesa más de 1.5 MB. Sube una foto de la factura, o un PDF más liviano.') } })
  await lector.leer(archivo('application/pdf'))
  chk('el error de preparar sale con su texto y no se llama al servidor',
    igual(eventos.filter((e) => e.startsWith('fallo:') && e !== 'fallo:null'), ['fallo:El PDF pesa más de 1.5 MB. Sube una foto de la factura, o un PDF más liviano.']) && serv.llamadas.length === 0)
  chk('...queda en reposo (el último estado) y no entrega ninguna lectura', lector.estado === 'reposo' && !eventos.includes('leida') && eventos.at(-2) === 'estado:reposo')
}
for (const texto of [
  'Se acabaron las lecturas por foto de este mes (100). Registra la compra a mano.',
  'No parece una factura con comprobante fiscal. Es un ticket de caja.',
  'La lectura por foto no está disponible ahora. Registra la compra a mano.',
]) {
  const { lector, eventos } = nuevoLector({ leer: async () => { throw Object.assign(new Error(texto), { status: 429 }) } })
  await lector.leer(archivo())
  chk(`el error del servidor «${texto.slice(0, 40)}…» sale tal cual`, eventos.includes(`fallo:${texto}`) && lector.estado === 'reposo' && !eventos.includes('leida'))
}
chk('el texto genérico del lector es un mensaje en español llano', TEXTO_FALLO_LECTURA === 'No se pudo leer la factura. Registra la compra a mano.')
for (const raro of [new Error(''), new Error('   '), 'texto', null, undefined, 42]) {
  const { lector, eventos } = nuevoLector({ leer: async () => { throw raro } })
  await lector.leer(archivo())
  chk(`un error sin texto útil (${JSON.stringify(String(raro))}) sale con el texto genérico`, eventos.includes(`fallo:${TEXTO_FALLO_LECTURA}`))
}
{
  const { lector, eventos } = nuevoLector({ leer: async () => { throw new Error('No pude leer este documento. Prueba con una foto más clara o regístralo a mano.') } })
  await lector.leer(archivo())
  await lector.leer(archivo())
  chk('tras un error se puede volver a intentar, y cada intento empieza limpiando el error', eventos.filter((e) => e === 'fallo:null').length === 2 && eventos.filter((e) => e.startsWith('fallo:No pude')).length === 2)
}

console.log('lector: «Cancelar» vuelve a reposo SIN error y lo que llegue tarde se descarta')
{
  const lee = diferido<LecturaFacturaData>()
  const senales: AbortSignal[] = []
  const { lector, eventos } = nuevoLector({ leer: async (_b, signal) => { senales.push(signal); return lee.p } })
  const p = lector.leer(archivo())
  await asentar()
  lector.cancelar()
  chk('cancelar mientras lee: reposo al instante y la señal queda cancelada', lector.estado === 'reposo' && senales[0].aborted === true && eventos.at(-1) === 'estado:reposo')
  lee.ok(limpia())
  await p
  chk('si el servidor contesta después, NO se entrega la lectura', !eventos.includes('leida'))
  chk('...ni se muestra ningún error', eventos.filter((e) => e.startsWith('fallo:') && e !== 'fallo:null').length === 0)
}
{
  const lee = diferido<LecturaFacturaData>()
  const { lector, eventos } = nuevoLector({ leer: async () => lee.p })
  const p = lector.leer(archivo())
  await asentar()
  lector.cancelar()
  lee.mal(new DOMException('cancelado', 'AbortError'))
  await p
  chk('el AbortError que provoca cancelar no se muestra como error', eventos.filter((e) => e.startsWith('fallo:') && e !== 'fallo:null').length === 0 && lector.estado === 'reposo')
}
{
  const prepara = diferido<Blob>()
  const { lector, serv, eventos } = nuevoLector({ preparar: async () => prepara.p })
  const p = lector.leer(archivo())
  lector.cancelar()
  prepara.ok(new Blob([]))
  await p
  chk('cancelar mientras prepara: cuando termina de preparar NO se manda al servidor', serv.llamadas.length === 0 && lector.estado === 'reposo' && !eventos.includes('estado:leyendo'))
}
{
  const vieja = diferido<LecturaFacturaData>()
  const nueva = diferido<LecturaFacturaData>()
  const cola = [vieja, nueva]
  const { lector, lecturas } = nuevoLector({ leer: async () => cola.shift()!.p })
  const p1 = lector.leer(archivo())
  await asentar()
  lector.cancelar()
  const p2 = lector.leer(archivo())
  await asentar()
  vieja.ok(con((l) => { l.nombre_proveedor = 'La vieja' }))
  await p1
  chk('la lectura de antes de cancelar llega tarde y se descarta', lecturas.length === 0)
  nueva.ok(con((l) => { l.nombre_proveedor = 'La nueva' }))
  await p2
  chk('la nueva sí se entrega', lecturas.length === 1 && lecturas[0].data.nombre_proveedor === 'La nueva')
}
{
  const vieja = diferido<LecturaFacturaData>()
  const nueva = diferido<LecturaFacturaData>()
  const cola = [vieja, nueva]
  const { lector, eventos, lecturas } = nuevoLector({ leer: async () => cola.shift()!.p })
  const p1 = lector.leer(archivo())
  await asentar()
  lector.cancelar()
  const p2 = lector.leer(archivo())
  await asentar()
  vieja.mal(new Error('Se acabaron las lecturas por foto de este mes (100). Registra la compra a mano.'))
  await p1
  chk('el error de una lectura cancelada que llega tarde tampoco se muestra (y no estropea la lectura nueva)',
    !eventos.some((e) => e.startsWith('fallo:Se acabaron')) && lector.estado === 'leyendo')
  nueva.ok(limpia())
  await p2
  chk('...y la lectura nueva termina bien', lecturas.length === 1 && lector.estado === 'reposo')
}
{
  const { lector, eventos } = nuevoLector()
  lector.cancelar()
  chk('cancelar en reposo no hace nada (ni estados ni errores)', eventos.length === 0 && lector.estado === 'reposo')
}
{
  const lee = diferido<LecturaFacturaData>()
  const senales: AbortSignal[] = []
  const { lector, lecturas } = nuevoLector({ leer: async (_b, s) => { senales.push(s); return lee.p } })
  const p = lector.leer(archivo())
  await asentar()
  lector.cancelar()
  lector.cancelar()
  lee.ok(limpia())
  await p
  chk('cancelar dos veces es inofensivo; sigue sin entregar nada', lecturas.length === 0 && senales[0].aborted === true)
}

// =====================================================================================================================
console.log('volcarCambios: cada dato leído va a SU campo y nada más')
function formularioFalso(inicial: Partial<EstadoFormulario> = {}) {
  const estado: EstadoFormulario = {
    tipo: 'E41', detallar: false, ncf: '', fecha: '2026-12-01', totalTxt: '', itbisTxt: '', bienServicio: 2, proveedor: null, ...inicial,
  }
  const llamadas: string[] = []
  const poner: PonerEnFormulario = {
    tipo: (t) => { estado.tipo = t; llamadas.push(`tipo=${t}`) },
    ncf: (s) => { estado.ncf = s; llamadas.push(`ncf=${s}`) },
    fecha: (s) => { estado.fecha = s; llamadas.push(`fecha=${s}`) },
    totalTxt: (s) => { estado.totalTxt = s; llamadas.push(`total=${s}`) },
    itbisTxt: (s) => { estado.itbisTxt = s; llamadas.push(`itbis=${s}`) },
    bienServicio: (v) => { estado.bienServicio = v; llamadas.push(`bien=${v}`) },
    proveedor: (p) => { estado.proveedor = p; llamadas.push(`proveedor=${p ? p.id : 'null'}`) },
    limpiarErrores: () => { llamadas.push('limpiarErrores') },
  }
  return { estado, poner, llamadas }
}
{
  const { poner, llamadas } = formularioFalso()
  volcarCambios({ tipo: 'E31', ncf: 'E310000000123', fecha: '2026-12-10', totalTxt: '1180.00', itbisTxt: '180.00', bienServicio: 1 }, poner)
  chk('los seis campos van a sus setters (tipo, e-NCF, fecha, total, ITBIS, bien o servicio)',
    igual(llamadas, ['tipo=E31', 'ncf=E310000000123', 'fecha=2026-12-10', 'total=1180.00', 'itbis=180.00', 'bien=1']), llamadas)
}
{
  const { poner, llamadas } = formularioFalso()
  volcarCambios({ totalTxt: '10.00' }, poner)
  chk('lo que no cambia no se toca (solo el total)', igual(llamadas, ['total=10.00']))
  volcarCambios({}, poner)
  chk('sin cambios no se llama a nada, ni al proveedor ni a limpiar errores', igual(llamadas, ['total=10.00']))
}
{
  const { poner, llamadas } = formularioFalso()
  volcarCambios({ ncf: '', itbisTxt: '' }, poner)
  chk('un texto vacío SÍ se vuelca (es lo que «Deshacer» devuelve a un campo que estaba en blanco)', igual(llamadas, ['ncf=', 'itbis=']))
}

// =====================================================================================================================
console.log('aplicador: volcar, deshacer, proveedor, foto')
function nuevoAplicador(inicial: Partial<EstadoFormulario> = {}, over: Partial<DepsAplicador> = {}) {
  const f = formularioFalso(inicial)
  const avisos: Array<LecturaAplicada | null> = []
  const urls = { creadas: [] as string[], revocadas: [] as string[] }
  const busquedas: Array<{ rnc: string; r: (p: ProveedorLeido) => void; x: (e: unknown) => void }> = []
  const altas: Array<{ nombre: string; rnc: string; r: (p: Proveedor) => void; x: (e: unknown) => void }> = []
  const deps: DepsAplicador = {
    resolverProveedor: (rnc) => new Promise<ProveedorLeido>((r, x) => { busquedas.push({ rnc, r, x }) }),
    crearProveedor: (nombre, rnc) => new Promise<Proveedor>((r, x) => { altas.push({ nombre, rnc, r, x }) }),
    crearUrl: () => { const u = `blob:foto-${urls.creadas.length + 1}`; urls.creadas.push(u); return u },
    revocarUrl: (u) => { urls.revocadas.push(u) },
    ...over,
  }
  const aplicador = crearAplicador(deps, (l) => avisos.push(l), () => ({ estado: f.estado, poner: f.poner }))
  const ultima = () => avisos.at(-1) ?? null
  return { ...f, aplicador, avisos, urls, busquedas, altas, ultima }
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  chk('una lectura limpia sobre un E41 cambia a E31 y rellena e-NCF, fecha, total, ITBIS y servicio',
    t.estado.tipo === 'E31' && t.estado.ncf === 'E310000000123' && t.estado.fecha === '2026-12-10' && t.estado.totalTxt === '1180.00' && t.estado.itbisTxt === '180.00' && t.estado.bienServicio === 2)
  chk('limpia los errores del formulario (una sola vez) y avisa a la pantalla', t.llamadas.filter((l) => l === 'limpiarErrores').length === 1 && t.ultima() !== null)
  chk('crea la foto local para «Ver foto» y la deja en el aviso', t.urls.creadas.length === 1 && t.ultima()?.fotoUrl === 'blob:foto-1')
  chk('mientras busca al proveedor lo dice (buscando) y todavía no hay proveedor', t.ultima()?.buscando === true && t.ultima()?.proveedor === null && t.busquedas[0]?.rnc === '131234567')
  chk('el resultado trae lo que se rellenó y el cambio de tipo', t.ultima()?.resultado.cambioTipo === true && t.ultima()?.resultado.rellenados.length === 5)
}
{
  const t = nuevoAplicador({ ncf: 'E310000000999', totalTxt: '5.00', fecha: '2026-11-30' })
  t.aplicador.aplicar(con((l) => { l.campos.fecha = baja('2026-12-10') }), archivo())
  chk('un dato dudoso (la fecha, confianza baja) deja el campo como estaba', t.estado.fecha === '2026-11-30')
  chk('lo que sí se leyó reemplaza lo que había (e-NCF, total)', t.estado.ncf === 'E310000000123' && t.estado.totalTxt === '1180.00')
  t.aplicador.deshacer()
  chk('«Deshacer lectura» devuelve el tipo y SOLO los campos tocados a como estaban',
    t.estado.tipo === 'E41' && t.estado.ncf === 'E310000000999' && t.estado.totalTxt === '5.00' && t.estado.fecha === '2026-11-30' && t.estado.itbisTxt === '')
  chk('...y oculta el aviso y libera la foto', t.ultima() === null && igual(t.urls.revocadas, ['blob:foto-1']))
  const n = t.llamadas.length
  const avisosAntes = t.avisos.length
  t.aplicador.deshacer()
  chk('deshacer otra vez (o sin lectura) no hace nada: ni toca el formulario, ni libera de nuevo, ni avisa a la pantalla',
    t.llamadas.length === n && t.urls.revocadas.length === 1 && t.avisos.length === avisosAntes)
}
{
  const t = nuevoAplicador()
  t.aplicador.descartar()
  t.aplicador.deshacer()
  chk('sin lectura, cerrar el aviso o deshacer no hace nada', t.llamadas.length === 0 && t.avisos.length === 0 && t.urls.revocadas.length === 0)
}
{
  const t = nuevoAplicador({ tipo: 'E31', detallar: true })
  t.aplicador.aplicar(limpia(), archivo())
  chk('con «Detallar líneas» encendido la lectura no rellena total ni ITBIS (son solo de referencia) y el aviso lo explica',
    t.estado.totalTxt === '' && t.estado.itbisTxt === '' && /solo de referencia/.test(contenidoDelAviso(t.ultima()!).montos ?? ''), contenidoDelAviso(t.ultima()!).montos)
}
{
  const t = nuevoAplicador({ tipo: 'E31', fecha: '2026-11-01' })
  t.aplicador.aplicar(con((l) => { l.campos.total = campo<number>(null); l.campos.itbis = campo<number>(null) }), archivo())
  t.estado.fecha = '2027-01-02'
  t.aplicador.deshacer()
  chk('un campo que la lectura rellenó y la persona luego editó también se devuelve (a lo de antes de la lectura)', t.estado.fecha === '2026-11-01', t.estado.fecha)
}
{
  const t = nuevoAplicador({ tipo: 'E31', fecha: '2026-11-01' })
  t.aplicador.aplicar(con((l) => { l.campos.fecha = baja('2026-12-10') }), archivo())
  t.estado.fecha = '2027-01-02'
  t.aplicador.deshacer()
  chk('un campo que la lectura NO tocó y la persona editó queda como lo dejó', t.estado.fecha === '2027-01-02')
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  const url1 = t.ultima()?.fotoUrl
  t.estado.ncf = 'E310000000123'
  t.aplicador.aplicar(con((l) => { l.campos.ncf = campo('E310000000456') }), archivo())
  chk('una lectura nueva reemplaza el aviso, revoca la foto anterior y crea otra', t.urls.creadas.length === 2 && igual(t.urls.revocadas, [url1]) && t.ultima()?.fotoUrl === 'blob:foto-2')
  t.aplicador.deshacer()
  chk('«Deshacer» de la segunda devuelve lo que había justo antes de ella (el e-NCF de la primera)', t.estado.ncf === 'E310000000123' && t.estado.tipo === 'E31')
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  t.aplicador.descartar()
  chk('cerrar el aviso lo oculta y libera la foto, pero deja lo rellenado', t.ultima() === null && t.estado.ncf === 'E310000000123' && igual(t.urls.revocadas, ['blob:foto-1']))
  t.aplicador.descartar()
  chk('cerrar dos veces no libera dos veces', t.urls.revocadas.length === 1)
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  const n = t.avisos.length
  t.aplicador.liberar()
  chk('al desmontarse se libera la foto y no se avisa a una pantalla que ya no está', igual(t.urls.revocadas, ['blob:foto-1']) && t.avisos.length === n)
  t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
  await asentar()
  chk('...y un proveedor que llega tarde no se elige', t.estado.proveedor === null && t.avisos.length === n)
  t.aplicador.liberar()
  chk('liberar dos veces no libera dos veces', t.urls.revocadas.length === 1)
}

console.log('aplicador: el proveedor')
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
  await asentar()
  chk('un proveedor propio con ese RNC se elige solo', t.estado.proveedor === ACME && t.ultima()?.proveedorElegido === true && t.ultima()?.buscando === false)
  chk('...y el aviso lo cuenta («Rellené: proveedor, …»)', contenidoDelAviso(t.ultima()!).resumen?.startsWith('Rellené: proveedor, e-NCF') === true)
  t.aplicador.deshacer()
  chk('«Deshacer» lo quita (el proveedor de antes era ninguno)', t.estado.proveedor === null)
}
{
  const antes = proveedor('3', 'Otro S.R.L.', '999888777')
  const t = nuevoAplicador({ proveedor: antes })
  t.aplicador.aplicar(limpia(), archivo())
  t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
  await asentar()
  chk('reemplaza al proveedor que ya había elegido (la lectura manda sobre lo que rellena)', t.estado.proveedor === ACME)
  t.aplicador.deshacer()
  chk('«Deshacer» devuelve al proveedor de antes', t.estado.proveedor === antes)
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  const otro = proveedor('9', 'Elegido a mano', '555444333')
  t.estado.proveedor = otro
  t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
  await asentar()
  chk('si la persona eligió a otro mientras se buscaba, NO se le cambia', t.estado.proveedor === otro && t.ultima()?.proveedorElegido === false)
  chk('...pero el aviso sigue sabiendo quién es el de la factura (propio, no elegido)', t.ultima()?.proveedor?.tipo === 'propio')
  t.aplicador.deshacer()
  chk('...y «Deshacer» no toca al proveedor que eligió ella', t.estado.proveedor === otro)
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  t.busquedas[0].r({ tipo: 'dgii', rnc: '131234567', razonSocial: 'ACME SRL' })
  await asentar()
  chk('un RNC que solo conoce la DGII no elige a nadie', t.estado.proveedor === null && t.ultima()?.proveedor?.tipo === 'dgii' && t.ultima()?.proveedorElegido === false && t.ultima()?.buscando === false)
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  t.busquedas[0].r({ tipo: 'sin-consulta', rnc: '131234567', motivo: 'Ese RNC no aparece inscrito en la DGII. Elige el proveedor a mano.' })
  await asentar()
  chk('si la consulta falló no elige a nadie y el aviso lo sabe', t.estado.proveedor === null && t.ultima()?.proveedor?.tipo === 'sin-consulta')
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  t.busquedas[0].x(new Error('boom'))
  await asentar()
  chk('si la búsqueda se rompe (no debería) se trata como «sin consulta», no se queda «buscando» ni lanza', t.ultima()?.buscando === false && t.ultima()?.proveedor?.tipo === 'sin-consulta' && t.estado.proveedor === null)
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(con((l) => { l.campos.rnc_proveedor = baja('131234567') }), archivo())
  chk('sin RNC usable no se busca nada y no queda «buscando»', t.busquedas.length === 0 && t.ultima()?.buscando === false && t.ultima()?.proveedor === null)
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  t.aplicador.aplicar(con((l) => { l.campos.rnc_proveedor = campo('101010101') }), archivo())
  t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
  await asentar()
  chk('el proveedor de una lectura anterior que llega tarde se descarta', t.estado.proveedor === null)
  t.busquedas[1].r({ tipo: 'propio', proveedor: proveedor('11', 'Otro', '101010101') })
  await asentar()
  chk('...y el de la lectura vigente sí se elige', t.estado.proveedor?.id === '11')
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  t.aplicador.deshacer()
  t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
  await asentar()
  chk('un proveedor que llega después de «Deshacer lectura» no se elige', t.estado.proveedor === null)
}

console.log('aplicador: «Agregar a mis proveedores»')
async function conProveedorDgii() {
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  t.busquedas[0].r({ tipo: 'dgii', rnc: '131234567', razonSocial: 'ACME SRL' })
  await asentar()
  return t
}
{
  const t = await conProveedorDgii()
  const p = t.aplicador.agregarProveedor()
  chk('al agregar: pide crear con la razón social y el RNC de la DGII, y el botón queda ocupado', t.altas.length === 1 && t.altas[0].nombre === 'ACME SRL' && t.altas[0].rnc === '131234567' && t.ultima()?.agregando === true)
  const doble = t.aplicador.agregarProveedor()
  chk('un segundo clic mientras agrega no crea otro proveedor', t.altas.length === 1)
  const nuevo = proveedor('44', 'ACME SRL', '131234567')
  t.altas[0].r(nuevo)
  await p
  await doble
  chk('al terminar elige al nuevo proveedor y el aviso ya no ofrece agregarlo', t.estado.proveedor === nuevo && t.ultima()?.proveedor?.tipo === 'propio' && t.ultima()?.proveedorElegido === true && t.ultima()?.agregando === false && t.ultima()?.errorAgregar === null)
  t.aplicador.deshacer()
  chk('«Deshacer lectura» devuelve al proveedor de antes (el creado queda en la lista de proveedores)', t.estado.proveedor === null)
}
{
  const t = await conProveedorDgii()
  const p = t.aplicador.agregarProveedor()
  t.altas[0].x(Object.assign(new Error('Ya existe un proveedor con ese RNC.'), { status: 409 }))
  await p
  chk('si falla, el aviso muestra el texto del servidor tal cual y no elige a nadie', t.ultima()?.errorAgregar === 'Ya existe un proveedor con ese RNC.' && t.ultima()?.agregando === false && t.estado.proveedor === null && t.ultima()?.proveedor?.tipo === 'dgii')
  const q = t.aplicador.agregarProveedor()
  chk('...y se puede reintentar (limpia el error al empezar)', t.altas.length === 2 && t.ultima()?.errorAgregar === null && t.ultima()?.agregando === true)
  t.altas[1].r(proveedor('45', 'ACME SRL', '131234567'))
  await q
  chk('...y el reintento elige al proveedor', t.estado.proveedor?.id === '45')
}
{
  const t = await conProveedorDgii()
  const p = t.aplicador.agregarProveedor()
  t.altas[0].x('algo raro')
  await p
  chk('un fallo sin texto útil sale con el texto genérico', t.ultima()?.errorAgregar === TEXTO_FALLO_AGREGAR)
  chk('...y ese texto es un mensaje en español llano', TEXTO_FALLO_AGREGAR === 'No se pudo agregar el proveedor. Inténtalo de nuevo o créalo en Proveedores.')
}
{
  const t = await conProveedorDgii()
  const p = t.aplicador.agregarProveedor()
  t.aplicador.deshacer()
  t.altas[0].r(proveedor('46', 'ACME SRL', '131234567'))
  await p
  chk('si se deshace la lectura mientras se agrega, el proveedor nuevo no se elige', t.estado.proveedor === null && t.ultima() === null)
}
{
  const t = await conProveedorDgii()
  const p = t.aplicador.agregarProveedor()
  t.aplicador.aplicar(limpia(), archivo())
  t.altas[0].x(new Error('Falla tardía'))
  await p
  chk('el fallo de un alta de una lectura anterior no ensucia la lectura nueva', t.ultima()?.errorAgregar === null)
}
{
  const t = await conProveedorDgii()
  const p = t.aplicador.agregarProveedor()
  t.aplicador.aplicar(con((l) => { l.campos.rnc_proveedor = campo('101010101') }), archivo())
  t.altas[0].r(proveedor('47', 'ACME SRL', '131234567'))
  await p
  chk('el alta de una lectura anterior que termina bien después de leer otra foto no elige ese proveedor ni ensucia la nueva lectura',
    t.estado.proveedor === null && t.ultima()?.proveedor === null && t.ultima()?.proveedorElegido === false && t.ultima()?.agregando === false)
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  t.busquedas[0].r({ tipo: 'sin-consulta', rnc: '131234567', motivo: 'Ese RNC no aparece inscrito en la DGII. Elige el proveedor a mano.' })
  await asentar()
  await t.aplicador.agregarProveedor()
  chk('con una consulta fallida tampoco se agrega nada (no se sabe el nombre)', t.altas.length === 0)
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  await t.aplicador.agregarProveedor()
  chk('mientras todavía busca (aún no es «dgii»), «Agregar» no hace nada', t.altas.length === 0)
  t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
  await asentar()
  await t.aplicador.agregarProveedor()
  chk('con un proveedor propio ya elegido, «Agregar» tampoco hace nada', t.altas.length === 0)
  const sin = nuevoAplicador()
  await sin.aplicador.agregarProveedor()
  chk('sin lectura, tampoco', sin.altas.length === 0)
}

// =====================================================================================================================
console.log('contenidoDelAviso: lo que lee la persona')
const aplicada = (data: LecturaFacturaData, resolver?: ProveedorLeido, inicial: Partial<EstadoFormulario> = {}): LecturaAplicada => {
  const t = nuevoAplicador(inicial)
  t.aplicador.aplicar(data, archivo())
  if (resolver) {
    t.busquedas[0].r(resolver)
  }
  return t.ultima()!
}
const aplicadaAsync = async (data: LecturaFacturaData, resolver?: ProveedorLeido, inicial: Partial<EstadoFormulario> = {}): Promise<LecturaAplicada> => {
  const t = nuevoAplicador(inicial)
  t.aplicador.aplicar(data, archivo())
  if (resolver) { t.busquedas[0].r(resolver); await asentar() }
  return t.ultima()!
}
{
  const c = contenidoDelAviso(await aplicadaAsync(limpia(), { tipo: 'propio', proveedor: ACME }))
  chk('título: «Leí la factura. Revisa cada dato contra el papel antes de registrar.»', c.titulo === 'Leí la factura. Revisa cada dato contra el papel antes de registrar.')
  chk('lo rellenado, en una frase', c.resumen === 'Rellené: proveedor, e-NCF, fecha, total, ITBIS, servicio o bien.')
  chk('el cambio de tipo se anuncia con su razón', c.cambioTipo === 'Cambié el comprobante a E31 porque el e-NCF leído es E31.')
  chk('limpia y con proveedor propio: nada sin seguridad, sin avisos, sin explicar montos', igual(c.sinSeguridad, []) && igual(c.avisos, []) && c.montos === null)
  chk('siempre muestra el nombre que dice la factura', c.nombreEnFactura === 'En la factura dice: «Acme Comercial S.R.L.»')
  chk('con un proveedor propio ya elegido no hay bloque de proveedor (el resumen ya lo dice)', c.proveedor === null)
  chk('87 lecturas restantes: no se menciona el cupo', c.quedan === null)
  chk('el botón «Ver foto» apunta a la foto local', c.fotoUrl === 'blob:foto-1')
}
{
  const c = contenidoDelAviso(await aplicadaAsync(con((l) => { l.campos.ncf = campo('E330000000123') })))
  chk('el cambio de tipo nombra el tipo que corresponde (E33)', c.cambioTipo === 'Cambié el comprobante a E33 porque el e-NCF leído es E33.', c.cambioTipo)
}
{
  const c = contenidoDelAviso(await aplicadaAsync(limpia(), { tipo: 'dgii', rnc: '131234567', razonSocial: 'ACME SRL' }))
  chk('sin proveedor propio, el resumen no dice «proveedor»', c.resumen === 'Rellené: e-NCF, fecha, total, ITBIS, servicio o bien.')
  chk('RNC de la DGII: «RNC … · razón social (DGII). No está en tus proveedores.» y se puede agregar',
    c.proveedor?.tipo === 'dgii' && c.proveedor.linea === 'RNC 131234567 · ACME SRL (DGII). No está en tus proveedores.' && c.proveedor.puedeAgregar === true)
}
{
  const c = contenidoDelAviso(await aplicadaAsync(limpia(), { tipo: 'sin-consulta', rnc: '131234567', motivo: 'Ese RNC no aparece inscrito en la DGII. Elige el proveedor a mano.' }))
  chk('consulta fallida: «RNC …: motivo» y no se puede agregar', c.proveedor?.tipo === 'sin-consulta' && c.proveedor.linea === 'RNC 131234567: Ese RNC no aparece inscrito en la DGII. Elige el proveedor a mano.' && c.proveedor.puedeAgregar === false)
}
{
  const c = contenidoDelAviso(await aplicadaAsync(limpia()))
  chk('mientras busca: «Buscando el proveedor (RNC …)…»', c.proveedor?.tipo === 'buscando' && c.proveedor.linea === 'Buscando el proveedor (RNC 131234567)…' && c.proveedor.puedeAgregar === false)
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  t.estado.proveedor = proveedor('9', 'Elegido a mano', '555444333')
  t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
  await asentar()
  const c = contenidoDelAviso(t.ultima()!)
  chk('un proveedor propio que no se eligió porque la persona ya había elegido otro: lo dice',
    c.proveedor?.tipo === 'propio-no-elegido' && c.proveedor.linea === 'El RNC 131234567 es de tu proveedor «Acme Comercial». Dejé el que elegiste.' && c.proveedor.puedeAgregar === false)
  chk('...y el resumen no afirma haber rellenado el proveedor', c.resumen?.startsWith('Rellené: e-NCF') === true)
}
console.log('contenidoDelAviso: el proveedor que muestra el formulario frente al de la factura')
{
  const otro = proveedor('9', 'Elegido antes', '555.444.333')
  const dgii = await aplicadaAsync(limpia(), { tipo: 'dgii', rnc: '131234567', razonSocial: 'ACME SRL' })
  chk('el RNC leído no es de mis proveedores y el formulario muestra a otro: lo advierte con su nombre y los dos RNC',
    contenidoDelAviso(dgii, otro).proveedorDistinto === 'El proveedor elegido («Elegido antes», RNC 555.444.333) no es el de la factura (RNC 131234567).',
    contenidoDelAviso(dgii, otro).proveedorDistinto)
  chk('...con el mismo RNC (aunque venga con otra puntuación) no hay advertencia', contenidoDelAviso(dgii, proveedor('9', 'Acme 2', '131-23456-7')).proveedorDistinto === null)
  chk('...sin proveedor en el formulario no hay advertencia', contenidoDelAviso(dgii, null).proveedorDistinto === null)
  chk('...sin segundo argumento tampoco (aviso sin formulario)', contenidoDelAviso(dgii).proveedorDistinto === null)
  chk('...un proveedor sin RNC guardado no se puede comparar: no hay advertencia', contenidoDelAviso(dgii, proveedor('9', 'Sin RNC', '')).proveedorDistinto === null)
  const sinConsulta = await aplicadaAsync(limpia(), { tipo: 'sin-consulta', rnc: '131234567', motivo: 'No se pudo consultar la DGII ahora. Elige el proveedor a mano.' })
  chk('con la consulta a la DGII fallida también lo advierte', contenidoDelAviso(sinConsulta, otro).proveedorDistinto?.startsWith('El proveedor elegido («Elegido antes»') === true)
  chk('mientras busca no advierte (la búsqueda aún puede reemplazarlo)', contenidoDelAviso(await aplicadaAsync(limpia()), otro).proveedorDistinto === null)
  const propio = await aplicadaAsync(limpia(), { tipo: 'propio', proveedor: ACME })
  chk('si la lectura eligió al proveedor de la factura no advierte', contenidoDelAviso(propio, ACME).proveedorDistinto === null)
  chk('...ni aunque la persona lo cambie después: lo suyo es suyo', contenidoDelAviso(propio, otro).proveedorDistinto === null)
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  t.estado.proveedor = otro
  t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
  await asentar()
  chk('si ya dice «Dejé el que elegiste» no se repite', contenidoDelAviso(t.ultima()!, otro).proveedorDistinto === null)
  const sinRnc = await aplicadaAsync(con((l) => { l.campos.rnc_proveedor = campo<string>(null) }))
  chk('una factura sin RNC leído no advierte: no hay con qué comparar', contenidoDelAviso(sinRnc, otro).proveedorDistinto === null)
}
{
  const c = contenidoDelAviso(await aplicadaAsync(con((l) => { l.campos.fecha = baja('2026-12-10'); l.campos.itbis = baja(180) })))
  chk('lo que quedó sin seguridad, con su «Posible»', igual(c.sinSeguridad, ['fecha. Posible: 2026-12-10', 'ITBIS. Posible: 180.00']), c.sinSeguridad)
  chk('...con su encabezado', c.encabezadoSinSeguridad === 'Sin seguridad (escríbelo tú):')
}
{
  const c = contenidoDelAviso(await aplicadaAsync(con((l) => { l.cuadre.otros_cargos = 100; l.cuadre.subtotal = 900 })))
  chk('con propina, el aviso explica por qué no se rellenaron total e ITBIS y qué se leyó', /otros cargos de RD\$ 100\.00/.test(c.montos ?? '') && /Total leído: RD\$ 1,180\.00/.test(c.montos ?? ''), c.montos)
  chk('...y el resumen no los incluye', c.resumen === 'Rellené: e-NCF, fecha, servicio o bien.', c.resumen)
}
{
  const c = contenidoDelAviso(await aplicadaAsync(con((l) => { l.campos.ncf = campo('E310000000123', 'media'); l.avisos = ['La fecha parece de otro mes.'] })))
  chk('los avisos del servidor van tal cual', igual(c.avisos, ['La fecha parece de otro mes.']))
}
{
  const c = contenidoDelAviso(await aplicadaAsync(con((l) => { l.nombre_proveedor = null })))
  chk('sin nombre en la factura no hay línea «En la factura dice»', c.nombreEnFactura === null)
  const c2 = contenidoDelAviso(await aplicadaAsync(con((l) => { l.nombre_proveedor = '   ' })))
  chk('un nombre en blanco tampoco', c2.nombreEnFactura === null)
}
{
  const cupo = async (restantes: unknown) => contenidoDelAviso(await aplicadaAsync(con((l) => { (l.uso as { restantes: unknown }).restantes = restantes }))).quedan
  chk('11 lecturas restantes: nada', (await cupo(11)) === null)
  chk('10: «Te quedan 10 lecturas este mes.»', (await cupo(10)) === 'Te quedan 10 lecturas este mes.')
  chk('2: «Te quedan 2 lecturas este mes.»', (await cupo(2)) === 'Te quedan 2 lecturas este mes.')
  chk('1: «Te queda 1 lectura este mes.»', (await cupo(1)) === 'Te queda 1 lectura este mes.')
  chk('0: «Esta fue tu última lectura de este mes.»', (await cupo(0)) === 'Esta fue tu última lectura de este mes.')
  for (const raro of [undefined, null, 'diez', Number.NaN, -3, Number.POSITIVE_INFINITY]) {
    chk(`un cupo que no es un número usable (${String(raro)}) no se menciona`, (await cupo(raro)) === null)
  }
}
{
  const c = contenidoDelAviso(await aplicadaAsync(con((l) => { (l as { uso?: unknown }).uso = undefined })))
  chk('una respuesta sin `uso` (un API anterior) no rompe el aviso', c.quedan === null && c.titulo.length > 0)
}
{
  const c = contenidoDelAviso(await aplicadaAsync(limpia(), undefined, { tipo: 'E31' }))
  chk('si el formulario ya estaba en E31 no se anuncia un cambio de tipo', c.cambioTipo === null)
}
{
  const c = contenidoDelAviso(await aplicadaAsync(con((l) => { l.campos.ncf = baja('E310000000123') }), undefined, { tipo: 'E41' }))
  chk('en un E41 sin e-NCF usable, el aviso dice por qué no se cambió de tipo', c.avisos.some((a) => a.startsWith('No usé el e-NCF de la foto')), c.avisos)
}

console.log('marcaDeCampo: «Revísalo» y «leído de la foto», solo mientras el campo sigue como lo dejó la lectura')
{
  const l = await aplicadaAsync(con((x) => { x.campos.itbis = campo(180, 'media') }), { tipo: 'propio', proveedor: ACME })
  chk('e-NCF con confianza alta y sin tocar: «leído de la foto»', marcaDeCampo(l, 'e-NCF', 'E310000000123') === 'leido')
  chk('ITBIS con confianza media: «Revísalo»', marcaDeCampo(l, 'ITBIS', '180.00') === 'revisar')
  chk('si la persona cambia el campo, la marca desaparece (ya no es lo que leyó la foto)', marcaDeCampo(l, 'e-NCF', 'E310000000124') === null && marcaDeCampo(l, 'ITBIS', '181.00') === null)
  chk('fecha, total y servicio o bien también tienen marca', marcaDeCampo(l, 'fecha', '2026-12-10') === 'leido' && marcaDeCampo(l, 'total', '1180.00') === 'leido' && marcaDeCampo(l, 'servicio o bien', 2) === 'leido')
  chk('el proveedor elegido por la lectura: «leído de la foto» mientras siga siendo ese', marcaDeCampo(l, 'proveedor', '7') === 'leido' && marcaDeCampo(l, 'proveedor', '8') === null && marcaDeCampo(l, 'proveedor', null) === null)
  chk('un campo que la lectura no rellenó, ni leyó con seguridad, no lleva «leído» ni «Revísalo» (lleva «Escríbelo tú»)',
    marcaDeCampo(aplicada(con((x) => { x.campos.fecha = baja('2026-12-10') })), 'fecha', '2026-12-01') === 'escribir')
  chk('sin lectura no hay marcas', marcaDeCampo(null, 'ITBIS', '180.00') === null)
  chk('un nombre de campo que no existe no tiene marca', marcaDeCampo(l, 'tipo de costos y gastos', '02') === null)
}
{
  const sinComprobar = aplicada(con((x) => { x.cuadre.estado = 'sin_subtotal'; x.cuadre.subtotal = null; x.cuadre.diferencia = null }))
  chk('montos sin subtotal con qué comprobarlos: total e ITBIS llevan «Revísalo»', marcaDeCampo(sinComprobar, 'total', '1180.00') === 'revisar' && marcaDeCampo(sinComprobar, 'ITBIS', '180.00') === 'revisar')
}
{
  const dgii = await aplicadaAsync(limpia(), { tipo: 'dgii', rnc: '131234567', razonSocial: 'ACME SRL' })
  chk('un proveedor que la lectura no eligió no se marca como leído', marcaDeCampo(dgii, 'proveedor', '7') === null)
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(limpia(), archivo())
  t.estado.proveedor = ACME // la persona eligió a mano al mismo proveedor mientras se buscaba
  t.busquedas[0].r({ tipo: 'propio', proveedor: ACME })
  await asentar()
  chk('si la persona eligió a mano al mismo proveedor, no lleva «leído de la foto» (lo eligió ella)', marcaDeCampo(t.ultima(), 'proveedor', ACME.id) === null && t.ultima()?.proveedorElegido === false)
}
console.log('marcaDeCampo: «Escríbelo tú» en lo que la lectura dejó para la persona, mientras siga como estaba al leer')
{
  // La fecha se leyó con poca seguridad (el formulario sigue con la de antes) y el ITBIS no se leyó (queda en blanco, que en el
  // 606 vale 0): sin una marca junto al campo, el banner de arriba es lo único que lo dice.
  const l = aplicada(con((x) => {
    x.campos.fecha = baja('2026-12-10')
    x.campos.itbis = { valor: null, confianza: 'baja', valido: false, motivo: 'No se pudo leer.' }
    x.cuadre = { estado: 'sin_subtotal', subtotal: 1000, otros_cargos: 0, diferencia: null }
  }))
  chk('la fecha que quedó como estaba lleva «Escríbelo tú»', marcaDeCampo(l, 'fecha', '2026-12-01') === 'escribir')
  chk('el ITBIS que quedó en blanco lleva «Escríbelo tú»', marcaDeCampo(l, 'ITBIS', '') === 'escribir')
  chk('en cuanto la persona escribe algo, la marca desaparece', marcaDeCampo(l, 'fecha', '2026-12-05') === null && marcaDeCampo(l, 'ITBIS', '180.00') === null)
  chk('lo rellenado conserva su marca de siempre', marcaDeCampo(l, 'e-NCF', 'E310000000123') === 'leido' && marcaDeCampo(l, 'total', '1180.00') === 'revisar')
  chk('un campo que la lectura no menciona no lleva marca (ni «Escríbelo tú»)', marcaDeCampo(l, 'tipo de costos y gastos', '') === null)
}
{
  const cifra = aplicada(con((x) => {
    x.campos.itbis = { valor: null, confianza: 'alta', valido: false, motivo: 'El ITBIS es demasiado alto para ese total (máximo 18/118 del total).' }
    x.cuadre = { estado: 'cifra_invalida', subtotal: 1000, otros_cargos: 0, diferencia: null }
  }))
  chk('con una cifra imposible no se rellena ni el total ni el ITBIS: los dos llevan «Escríbelo tú»',
    marcaDeCampo(cifra, 'total', '') === 'escribir' && marcaDeCampo(cifra, 'ITBIS', '') === 'escribir')
  const propina = aplicada(con((x) => { x.campos.total = campo(1280); x.cuadre = { estado: 'cuadra', subtotal: 1000, otros_cargos: 100, diferencia: 0 } }))
  chk('con propina u otros cargos pasa lo mismo: total e ITBIS para la persona', marcaDeCampo(propina, 'total', '') === 'escribir' && marcaDeCampo(propina, 'ITBIS', '') === 'escribir')
  const propio = aplicada(con((x) => { x.campos.ncf = baja('E310000000123') }), undefined, { tipo: 'E41' })
  chk('en un comprobante propio (E41) la lectura no maneja e-NCF ni fecha: sin marca',
    marcaDeCampo(propio, 'e-NCF', '') === null && marcaDeCampo(propio, 'fecha', '2026-12-01') === null)
}
{
  const t = nuevoAplicador()
  t.aplicador.aplicar(con((x) => { x.campos.fecha = baja('2026-12-10') }), archivo())
  chk('la fecha como estaba al leer: «Escríbelo tú»', marcaDeCampo(t.ultima(), 'fecha', t.estado.fecha) === 'escribir')
  t.estado.fecha = '2026-12-05' // la persona escribió la fecha
  chk('la persona la escribió: ya no lleva marca', marcaDeCampo(t.ultima(), 'fecha', t.estado.fecha) === null)
  t.aplicador.aplicar(con((x) => { x.campos.fecha = baja('2026-12-11') }), archivo())
  chk('una lectura nueva compara contra cómo estaba el formulario en ese momento, no contra el de la anterior',
    marcaDeCampo(t.ultima(), 'fecha', '2026-12-05') === 'escribir' && marcaDeCampo(t.ultima(), 'fecha', '2026-12-01') === null)
  t.aplicador.deshacer()
  chk('al deshacer ya no hay lectura y no queda ninguna marca', t.ultima() === null && marcaDeCampo(t.ultima(), 'fecha', t.estado.fecha) === null)
}
chk('los textos de las marcas', TEXTO_MARCA.revisar === 'Revísalo' && TEXTO_MARCA.leido === 'leído de la foto' && TEXTO_MARCA.escribir === 'Escríbelo tú')

// =====================================================================================================================
console.log('cableado (texto de los archivos): lo que solo React puede ejecutar')
const leer = (ruta: string): string => {
  try { return readFileSync(fileURLToPath(new URL(ruta, import.meta.url)), 'utf8').replace(/\r\n/g, '\n') } catch { return '' }
}
const panel = leer('../src/features/expenses/LecturaFacturaPanel.tsx')
chk('el panel exporta LecturaFacturaPanel({ onLeida })', /export function LecturaFacturaPanel\(\{ onLeida \}: \{ onLeida: \(lectura: LecturaFacturaData, archivo: Blob\) => void \}\)/.test(panel))
chk('es una tarjeta «Leer de una foto»', /<Card title="Leer de una foto"/.test(panel))
chk('el botón dice «Subir foto o PDF de la factura»', /Subir foto o PDF de la factura/.test(panel))
chk('el input es de tipo archivo, oculto, con los tipos que se leen y SIN capture (en el teléfono se elige cámara o galería)',
  /<input[^>]*type="file"/.test(panel) && /accept=\{TIPOS_FACTURA\.join\(','\)\}/.test(panel) && /\bhidden\b/.test(panel) && !/\bcapture\b/.test(panel))
chk('el aviso de privacidad, tal cual', panel.includes('Para leerla, la imagen se envía a un servicio de inteligencia artificial de un tercero. FiscalPoint no la guarda.'))
chk('el panel no nombra a ningún proveedor de IA (el servidor puede leer con varios y cambiarlos sin tocar la pantalla)', !/Anthropic|Claude|OpenAI|Gemini|Google|NVIDIA/i.test(panel))
chk('leyendo: «Leyendo la factura… puede tardar hasta 30 segundos»', panel.includes('Leyendo la factura… puede tardar hasta 30 segundos'))
chk('«Cancelar» aparece solo mientras lee y cancela la lectura', /\{estado === 'leyendo' && \(\s*<Btn variant="ghost" size="sm" icon="x" onClick=\{\(\) => lector\.cancelar\(\)\}>Cancelar<\/Btn>\s*\)\}/.test(panel))
chk('preparando: «Preparando la imagen…»', panel.includes('Preparando la imagen…'))
chk('el botón se deshabilita fuera del reposo', /disabled=\{estado !== 'reposo'\}/.test(panel))
chk('el input se limpia tras cada elección (para poder repetir el mismo archivo)', /e\.target\.value = ''/.test(panel))
chk('el error sale como alerta del formulario, solo si lo hay, con su texto', /\{error && \(\s*<div[^>]*role="alert"/.test(panel) && /var\(--danger-soft\)/.test(panel) && /<span className="fw6 text-sm">\{error\}<\/span>/.test(panel))
chk('el lector se arma con las piezas reales: prepararFactura y leerFacturaFoto con la señal', /preparar: \(a\) => prepararFactura\(a\)/.test(panel) && /leer: \(a, signal\) => leerFacturaFoto\(a, \{ signal \}\)/.test(panel))
chk('el lector entrega la lectura al formulario (el onLeida de hoy), el estado al panel y el error a la alerta',
  /alCambiar: setEstado,/.test(panel) && /alLeer: \(lectura, archivo\) => alLeer\.current\(lectura, archivo\),/.test(panel) && /alFallar: setError,/.test(panel)
  && /useEffect\(\(\) => \{\s*alLeer\.current = onLeida\s*\}\)/.test(panel))
chk('al desmontarse cancela la lectura en curso', /useEffect\(\(\) => \(\) => lector\.cancelar\(\), \[lector\]\)/.test(panel))
chk('el progreso se anuncia a lectores de pantalla (aria-live)', /aria-live="polite"/.test(panel))

const aviso = leer('../src/features/expenses/LecturaFacturaAviso.tsx')
chk('el aviso exporta LecturaFacturaAviso y MarcaLectura', /export function LecturaFacturaAviso\(/.test(aviso) && /export function MarcaLectura\(/.test(aviso))
chk('«Ver foto» abre la foto local en otra pestaña, sin dar acceso a esta', /href=\{c\.fotoUrl\}/.test(aviso) && /target="_blank"/.test(aviso) && /rel="noopener noreferrer"/.test(aviso))
chk('«Deshacer lectura» deshace y la X cierra el aviso (cada botón con su acción)',
  /<Btn variant="secondary" size="sm" icon="history" onClick=\{onDeshacer\}>Deshacer lectura<\/Btn>/.test(aviso) && /icon="x" onClick=\{onCerrar\}/.test(aviso))
chk('«Agregar a mis proveedores» solo si se puede, apagado mientras agrega y agrega',
  /\{c\.proveedor\.puedeAgregar && \(\s*<Btn[^>]*disabled=\{leida\.agregando\} onClick=\{onAgregar\}>/.test(aviso) && /Agregar a mis proveedores/.test(aviso))
chk('el fallo de agregar se ve con su texto', /\{leida\.errorAgregar && \(/.test(aviso) && /\{leida\.errorAgregar\}/.test(aviso))
chk('sin lectura el aviso no pinta nada', /if \(leida === null\) return null\s*\n\s*const c = contenidoDelAviso\(leida, proveedorActual\)/.test(aviso))
chk('la advertencia de proveedor distinto se pinta con su texto, solo si la hay',
  /\{c\.proveedorDistinto && \(/.test(aviso) && /<span>\{c\.proveedorDistinto\}<\/span>/.test(aviso))
chk('el aviso recibe el proveedor de ahora del formulario', /proveedorActual: Proveedor \| null/.test(aviso))
chk('se anuncia a lectores de pantalla y se puede cerrar', /role="status"/.test(aviso) && /aria-label="Cerrar el aviso de la lectura"/.test(aviso))
chk('el texto sale del contenido calculado (no se arma a mano en el componente)', /contenidoDelAviso\(leida, proveedorActual\)/.test(aviso) && !/Rellené/.test(aviso))
chk('las marcas usan sus textos: «leído de la foto» discreto; «Revísalo» y «Escríbelo tú» con insignia de aviso',
  /if \(marca === 'leido'\) return <span className="text-xs muted-3"[^>]*>\{TEXTO_MARCA\.leido\}<\/span>\s*\n\s*return <span className="badge badge-warning"[^>]*>\{TEXTO_MARCA\[marca\]\}<\/span>/.test(aviso))

const hook = leer('../src/features/expenses/useLecturaEnFormulario.ts')
chk('el hook arma el aplicador con la búsqueda y el alta reales de proveedores', /crearAplicador\(/.test(hook) && /listProveedores\(\{ query: rnc, pageSize: 5 \}\)/.test(hook) && /consultar: consultarRnc\b/.test(hook) && /createProveedor\(\{ nombre, rnc, activo: true \}\)/.test(hook))
chk('el hook elige al proveedor por RNC exacto y mantiene la superficie al día tras cada render',
  /elegirPorRnc\(res\.items, rnc\)/.test(hook) && /useEffect\(\(\) => \{\s*vigente\.current = superficie\s*\}\)/.test(hook) && /\(\) => vigente\.current\)/.test(hook))
chk('la foto local se crea con createObjectURL y se revoca', /URL\.createObjectURL\(/.test(hook) && /URL\.revokeObjectURL\(/.test(hook))
chk('al desmontarse libera la foto', /useEffect\(\(\) => \(\) => aplicador\.liberar\(\), \[aplicador\]\)/.test(hook))
chk('tras agregar un proveedor refresca la lista de proveedores', /invalidateQueries\(\{ queryKey: \['proveedores'\] \}\)/.test(hook))

const formulario = leer('../src/features/expenses/GastoFormView.tsx')
chk('el formulario lee la bandera y solo muestra el panel en una COMPRA', /useLecturaFactura\(\) && esCompra/.test(formulario) && /\{lecturaDisponible && \(/.test(formulario))
chk('el panel y el aviso van antes de la tarjeta «Comprobante»', formulario.indexOf('<LecturaFacturaPanel') > 0 && formulario.indexOf('<LecturaFacturaPanel') < formulario.indexOf('<Card title="Comprobante">'))
chk('el tipo cambia por el MISMO setter que el selector a mano', /poner: \{[\s\S]*?tipo: setTipo,/.test(formulario) && /onChange=\{\(e\) => setTipo\(e\.target\.value as GastoTipo\)\}/.test(formulario))
chk('el estado que ve la lectura trae todo lo que decide (tipo, detallar, e-NCF, fecha, montos, servicio o bien y proveedor)',
  /estado: \{ tipo, detallar, ncf, fecha, totalTxt, itbisTxt, bienServicio, proveedor \},/.test(formulario))
chk('el panel recibe la lectura y el aviso sus cinco cosas (lectura, proveedor de ahora, deshacer, agregar, cerrar)',
  /<LecturaFacturaPanel onLeida=\{lectura\.aplicar\} \/>/.test(formulario)
  && /<LecturaFacturaAviso\s+leida=\{lectura\.leida\}\s+proveedorActual=\{proveedor\}\s+onDeshacer=\{lectura\.deshacer\}\s+onAgregar=\{\(\) => void lectura\.agregarProveedor\(\)\}\s+onCerrar=\{lectura\.descartar\}\s+\/>/.test(formulario))
chk('los demás campos van a sus setters de siempre', /ncf: setNcf,/.test(formulario) && /fecha: setFecha,/.test(formulario) && /totalTxt: setTotalTxt,/.test(formulario) && /itbisTxt: setItbisTxt,/.test(formulario)
  && /bienServicio: setBienServicio,/.test(formulario) && /proveedor: setProveedor,/.test(formulario))
chk('limpiar errores borra los de campo y los de monto', /limpiarErrores: \(\) => \{ setErrors\(emptyGastoErrors\(\)\); setErroresMonto\(\{\}\) \}/.test(formulario))
{
  const abre = formulario.indexOf('useLecturaEnFormulario({')
  const cierra = formulario.indexOf('\n  })', abre)
  chk('NUNCA toca «Tipo de Costos y Gastos» (la superficie de la lectura no menciona tipoBienes)',
    abre > 0 && cierra > abre && !/tipoBienes|TipoBienes/.test(formulario.slice(abre, cierra)))
}
for (const [clave, patron] of [
  ['e-NCF', /<MarcaLectura leida=\{lectura\.leida\} campo="e-NCF" actual=\{ncf\} \/>/],
  ['fecha', /<MarcaLectura leida=\{lectura\.leida\} campo="fecha" actual=\{fecha\} \/>/],
  ['total', /<MarcaLectura leida=\{lectura\.leida\} campo="total" actual=\{totalTxt\} \/>/],
  ['ITBIS', /<MarcaLectura leida=\{lectura\.leida\} campo="ITBIS" actual=\{itbisTxt\} \/>/],
  ['servicio o bien', /<MarcaLectura leida=\{lectura\.leida\} campo="servicio o bien" actual=\{bienServicio\} \/>/],
  ['proveedor', /<MarcaLectura leida=\{lectura\.leida\} campo="proveedor" actual=\{proveedor\?\.id \?\? null\} \/>/],
] as const) {
  chk(`la etiqueta de «${clave}» lleva su marca de lectura`, patron.test(formulario))
}
chk('un gasto menor no muestra el panel (el panel depende de esCompra, que es la categoría de facturas de proveedores)', /const esCompra = categoria === 'facturas_proveedores'/.test(formulario))

console.log(`\n${total - fallos}/${total} OK`)
if (fallos > 0) process.exit(1)
