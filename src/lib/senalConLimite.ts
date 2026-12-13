// Una señal de cancelación que se cierra cuando la persona cancela O se cumple el límite de tiempo, lo que pase primero.
//
// `request` (src/api/http.ts) solo pone su propio límite cuando NO le pasan una señal: con la de un botón «Cancelar» el pedido
// quedaría sin tope, y una conexión colgada dejaría el panel «Leyendo…» para siempre. `AbortSignal.any` haría esto en una línea,
// pero es de Safari 17.4 en adelante; esta versión funciona donde ya existe `AbortSignal.timeout` (el que usa http.ts).
//
// La razón de cierre se conserva: una cancelación es un `AbortError` y el límite un `TimeoutError`, que es lo que
// `networkError` (src/api/errores.ts) distingue.
export function senalConLimite(cancelar: AbortSignal | undefined, ms: number): AbortSignal {
  const limite = AbortSignal.timeout(ms)
  if (!cancelar) return limite
  const control = new AbortController()
  const cerrarCon = (origen: AbortSignal) => control.abort(origen.reason)
  if (cancelar.aborted) {
    cerrarCon(cancelar)
  } else {
    cancelar.addEventListener('abort', () => cerrarCon(cancelar), { once: true })
    limite.addEventListener('abort', () => cerrarCon(limite), { once: true })
  }
  return control.signal
}
