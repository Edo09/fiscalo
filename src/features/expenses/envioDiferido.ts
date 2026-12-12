// Envío diferido a la DGII de los gastos y compras que emite la empresa (E41, E43, E47): qué se ofrece y qué se le dice a
// quien registra (spec api-gratex docs/specs/compras-gastos-pagina.md, entrega C). Un e-NCF gastado no se deshace, así que
// el botón de envío solo aparece donde el API deja enviar y el cuerpo solo cambia si se apagó el interruptor.
//
// Lógica pura, sin React ni red: `scripts/test-gasto-envio-diferido.ts` la prueba en node. Por eso los imports de valor van
// relativos con .ts (aquí no hay ninguno) y los tipos con `import type`.
import type { GastoRow } from '@/api'

/** Comprobantes que emite la empresa. Los recibidos (E31, E33, E34) ya los emitió el proveedor: solo se registran. */
const TIPOS_QUE_EMITE_LA_EMPRESA: readonly string[] = ['E41', 'E43', 'E47']

/** Lo único que se envía a la DGII desde un botón: el comprobante guardado «Por emitir». */
const ESTADO_POR_EMITIR = 'PENDIENTE_EMISION'

/** ¿Es un comprobante de los que se pueden guardar sin enviar y enviar después? */
export function admiteEnvioDiferido(tipo: string | null | undefined): boolean {
  return tipo != null && TIPOS_QUE_EMITE_LA_EMPRESA.includes(tipo)
}

/**
 * ¿El API sabe guardar «Por emitir» y enviar después? Solo el booleano `true` de `gastos_envio_diferido` (GET /api/branding)
 * lo dice. Contra un API anterior no se ofrece nada: ignoraría `emitir: false` y enviaría a la DGII un comprobante que la
 * persona quiso dejar sin enviar.
 */
export function envioDiferidoActivo(b: { gastos_envio_diferido?: boolean } | null | undefined): boolean {
  return b?.gastos_envio_diferido === true
}

/**
 * ¿Se muestra el botón verde «Enviar a la DGII» en esta fila? Solo un comprobante propio guardado «Por emitir», sin e-NCF ni
 * número de seguimiento. Un gasto en `ERROR` no: esa marca también es la de un envío en curso o dudoso, que pudo llegar a la
 * DGII, y se concilia con soporte en vez de repetirse a ciegas. (La bandera del API se mira aparte: `useEnvioDiferido`.)
 */
export function puedeEnviarDesdeListado(g: Pick<GastoRow, 'tipo_gasto' | 'estado_dgii' | 'ncf' | 'track_id'>): boolean {
  return admiteEnvioDiferido(g.tipo_gasto) && g.estado_dgii === ESTADO_POR_EMITIR && !g.ncf && !g.track_id
}

/** Texto del botón principal del registro: dice lo que va a pasar. */
export function etiquetaRegistrar(o: { admite: boolean; emitirADgii: boolean }): string {
  if (!o.admite) return 'Registrar'
  return o.emitirADgii ? 'Registrar y enviar' : 'Registrar sin enviar'
}

/**
 * Lo que el interruptor añade al cuerpo de `POST /api/gastos`: `{ emitir: false }` solo si el tipo lo admite y se apagó. En
 * cualquier otro caso `{}`, y el cuerpo queda idéntico al de antes (el API envía a la DGII cuando `emitir` no viene).
 */
export function cuerpoEmitir(o: { admite: boolean; emitirADgii: boolean }): { emitir?: false } {
  return o.admite && !o.emitirADgii ? { emitir: false } : {}
}

/** Aviso de éxito tras registrar sin enviar: no es un fallo, quedó listo para enviarse desde la lista. */
export function avisoGuardadoSinEnviar(esCompra: boolean): string {
  return esCompra
    ? 'Compra registrada sin enviar a la DGII. Quedó pendiente de envío: puedes enviarla desde la lista.'
    : 'Gasto registrado sin enviar a la DGII. Quedó pendiente de envío: puedes enviarlo desde la lista.'
}

/** Cuánto dura en pantalla un aviso que dice qué hacer (o qué no hacer) con un comprobante: más que uno común. */
export const AVISO_LARGO_MS = 12_000

/**
 * Tras «Registrar sin enviar»: ¿el API lo dejó de verdad «Por emitir»? Un API anterior a esta función (o subido a medias) ignora
 * `emitir: false` y envía el comprobante a la DGII de todos modos, y decir «sin enviar» sería mentir sobre algo que no se
 * deshace. null = quedó «Por emitir», sin e-NCF ni seguimiento; si no, el aviso fuerte para quien lo registró.
 */
export function avisoSiNoQuedoSinEnviar(g: Pick<GastoRow, 'estado_dgii' | 'ncf' | 'track_id'>): string | null {
  if (g.estado_dgii === ESTADO_POR_EMITIR && !g.ncf && !g.track_id) return null
  const pedido = 'Atención: pediste registrarlo sin enviar'
  if (g.ncf) {
    return `${pedido}, pero el comprobante ${g.ncf} sí se envió a la DGII. No se puede deshacer: avisa a soporte.`
  }
  return `${pedido}, pero no quedó «Por emitir»: el sistema intentó enviarlo a la DGII. Revisa su estado en la lista y avisa a soporte.`
}

/** Estados con los que se cierra un envío que la DGII recibió sin rechazarlo (los de `mapEstado` del API que no son error). */
const ESTADOS_ENVIO_CONFORME: readonly string[] = ['ACEPTADO', 'ACEPTADO_CONDICIONAL', 'EN_PROCESO', 'ENVIADO']

/** Qué se le dice a quien envió: `exito` = en verde; `error` = la DGII rechazó; `aviso` = la DGII no dio un veredicto claro. */
export interface AvisoEnvio {
  tipo: 'exito' | 'error' | 'aviso'
  texto: string
}

/**
 * Lo que se dice tras `POST /api/gastos/{id}/emitir`. El API responde 200 cuando el comprobante llegó a la DGII y quedó
 * guardado, también si la DGII contestó «rechazado» o no dio un veredicto (estado ERROR): el e-NCF ya está gastado y la fila
 * ya no se puede reenviar. Anunciar «Enviado» en esos dos casos le diría a la persona que todo salió bien.
 */
export function avisoTrasEnviar(g: Pick<GastoRow, 'estado_dgii' | 'ncf'>): AvisoEnvio {
  const estado = g.estado_dgii ?? ''
  if (ESTADOS_ENVIO_CONFORME.includes(estado)) {
    return { tipo: 'exito', texto: `Enviado a la DGII${g.ncf ? ` · ${g.ncf}` : ''}.` }
  }
  if (estado === 'RECHAZADO') {
    return {
      tipo: 'error',
      texto: `La DGII rechazó el comprobante${g.ncf ? ` ${g.ncf}` : ''}. No se puede enviar de nuevo: revisa el detalle y registra uno corregido.`,
    }
  }
  return {
    tipo: 'aviso',
    texto: `El comprobante${g.ncf ? ` ${g.ncf}` : ''} se envió, pero la DGII no dio una respuesta clara. No lo envíes de nuevo: avisa a soporte.`,
  }
}
