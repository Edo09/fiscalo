// Tema guardado, aplicado antes del primer pintado. Claro por omisión (sin valor, con el storage bloqueado o con otro valor); `dark` es oscuro y `auto` sigue al sistema.
var t
try {
  t = localStorage.getItem('express.theme')
} catch (e) {}
if (t !== 'auto') document.documentElement.setAttribute('data-theme', t === 'dark' ? 'dark' : 'light')
