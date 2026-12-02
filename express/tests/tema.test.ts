// lib/tema.ts: el tema de Express. Claro por omisión; Oscuro y Auto (el tema del sistema) son elecciones guardadas bajo `express.theme` (`dark` y `auto`), la clave que lee
// public/theme-init.js antes del primer pintado. Aplicar un tema pone el atributo de la raíz (el que lee tokens.css) y el color de la barra del navegador (theme-color).
// El localStorage es el de memoria que define _loader.mjs; la página y el tema del sistema son dobles que anotan lo que se les hace.
import assert from 'node:assert/strict'
import test from 'node:test'
import { aplicarTema, CLAVE_TEMA, COLOR_DE_BARRA, iniciarTema, leerTema } from '~/lib/tema'
import type { Pagina } from '~/lib/tema'

/** Una página de mentira: anota cada llamada en `llamadas` (`raiz data-theme=light`, `raiz -data-theme`, `meta content=#ffffff`). Con `conEtiqueta` en false no hay theme-color. */
function paginaFalsa(conEtiqueta = true): { pagina: Pagina; llamadas: string[] } {
  const llamadas: string[] = []
  const etiqueta = { setAttribute: (nombre: string, valor: string): void => void llamadas.push(`meta ${nombre}=${valor}`) }
  const pagina: Pagina = {
    documentElement: {
      setAttribute: (nombre, valor) => void llamadas.push(`raiz ${nombre}=${valor}`),
      removeAttribute: (nombre) => void llamadas.push(`raiz -${nombre}`),
    },
    querySelector: (selector) => (conEtiqueta && selector === 'meta[name="theme-color"]' ? etiqueta : null),
  }
  return { pagina, llamadas }
}

/** Lo que hay guardado como tema: `null` es que no hay nada. */
function guardar(valor: string | null): void {
  if (valor === null) localStorage.removeItem(CLAVE_TEMA)
  else localStorage.setItem(CLAVE_TEMA, valor)
}

test('la clave es la que lee theme-init.js y los colores de la barra son los de la hoja', () => {
  assert.equal(CLAVE_TEMA, 'express.theme')
  assert.deepEqual(COLOR_DE_BARRA, { claro: '#ffffff', oscuro: '#262f43' })
})

test('leerTema: Claro por omisión; dark es Oscuro y auto es Auto', () => {
  const casos = [[null, 'claro'], ['light', 'claro'], ['dark', 'oscuro'], ['auto', 'auto'], ['', 'claro'], ['Dark', 'claro'], ['oscuro', 'claro']] as const
  for (const [guardado, esperado] of casos) {
    guardar(guardado)
    assert.equal(leerTema(), esperado, String(guardado))
  }
})

test('aplicarTema claro: guarda light, pone data-theme light y la barra blanca, aunque el sistema sea oscuro', () => {
  const { pagina, llamadas } = paginaFalsa()
  aplicarTema('claro', pagina, true)
  assert.equal(localStorage.getItem(CLAVE_TEMA), 'light')
  assert.deepEqual(llamadas, ['raiz data-theme=light', `meta content=${COLOR_DE_BARRA.claro}`])
})

test('aplicarTema oscuro: guarda dark, pone data-theme dark y la barra oscura, aunque el sistema sea claro', () => {
  const { pagina, llamadas } = paginaFalsa()
  aplicarTema('oscuro', pagina, false)
  assert.equal(localStorage.getItem(CLAVE_TEMA), 'dark')
  assert.deepEqual(llamadas, ['raiz data-theme=dark', `meta content=${COLOR_DE_BARRA.oscuro}`])
})

test('aplicarTema auto: guarda auto, quita data-theme y la barra sigue al tema del sistema', () => {
  for (const [sistemaOscuro, barra] of [[true, COLOR_DE_BARRA.oscuro], [false, COLOR_DE_BARRA.claro]] as const) {
    const { pagina, llamadas } = paginaFalsa()
    aplicarTema('auto', pagina, sistemaOscuro)
    assert.equal(localStorage.getItem(CLAVE_TEMA), 'auto')
    assert.deepEqual(llamadas, ['raiz -data-theme', `meta content=${barra}`], `sistema oscuro: ${sistemaOscuro}`)
  }
})

test('iniciarTema: pone la barra del tema guardado y no toca la raíz (theme-init.js ya puso el atributo)', () => {
  const casos = [
    // [guardado, el sistema es oscuro, la barra]
    [null, false, COLOR_DE_BARRA.claro],
    [null, true, COLOR_DE_BARRA.claro], // sin nada guardado manda Claro, aunque el sistema sea oscuro
    ['light', true, COLOR_DE_BARRA.claro],
    ['dark', false, COLOR_DE_BARRA.oscuro],
    ['auto', true, COLOR_DE_BARRA.oscuro],
    ['auto', false, COLOR_DE_BARRA.claro],
  ] as const
  for (const [guardado, sistemaOscuro, barra] of casos) {
    guardar(guardado)
    const { pagina, llamadas } = paginaFalsa()
    iniciarTema(pagina, sistemaOscuro)
    assert.deepEqual(llamadas, [`meta content=${barra}`], `guardado ${String(guardado)}, sistema oscuro ${sistemaOscuro}`)
  }
})

test('sin etiqueta theme-color no lanza', () => {
  const { pagina, llamadas } = paginaFalsa(false)
  assert.doesNotThrow(() => aplicarTema('oscuro', pagina, false))
  assert.doesNotThrow(() => iniciarTema(pagina, false))
  assert.deepEqual(llamadas, ['raiz data-theme=dark'])
})
