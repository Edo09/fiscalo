# Tema de marca: hojas sobre un escritorio (2026-11)

La app sale del logo nuevo, que es una pila de hojas: contorno navy, hoja de atrás gris azulado,
una "P" turquesa, un punto dorado y un recibo con el borde rasgado. La interfaz usa las mismas piezas.

- El código está en `src/styles/brand.css`. Se importa en `main.tsx` **después de `bold.css` y antes
  de `responsive.css`**. Para volver al diseño anterior basta quitar ese import.
- El POS (`src/pos/main.tsx`) importa `brand.css` y, después de `pos.css`, su propia capa `src/pos/pos-brand.css`
  (ver "POS" más abajo). Para volver al POS anterior basta quitar esos dos imports.

## Piezas

| Pieza | Cómo es |
|---|---|
| Marco | Sidebar y barra superior en navy plano (`--frame`). El escritorio (`.content`, `--desk`) tiene la esquina superior izquierda redondeada. La barra superior invierte los tokens de color dentro de ella; los menús van en un portal y no se afectan. El logo del sidebar es un cuadro de 50 a 56px (`--brand-logo`, según el alto de la ventana) en un bloque más alto que la barra (`--brand-h`); antes seguía el alto de la barra y en una ventana baja se achicaba a 34px. |
| Pestaña activa | El ítem activo del menú es una pestaña del color del escritorio que sale del sidebar y se funde con él (dos esquinas cóncavas con `radial-gradient`). |
| Hojas | `.card`, `.modal`, `.menu`: blanco, contorno de 1.5px (`--outline`) y una hoja de atrás que asoma (`box-shadow` duro con `--slate`). Sin sombras difusas. |
| Recibos | `.kpi`: contorno arriba y a los lados, borde de abajo rasgado (un SVG en `::after`) y la hoja de atrás con `drop-shadow`, que sigue el contorno. |
| Teclas | `.btn`: contorno navy y un filo de 2px abajo que se hunde al pulsar. El primario es turquesa con texto navy, como la "P" del logo. |
| Libro contable | Tablas con cabecera en minúsculas y negrita, renglones finos y doble raya (`3px double`) sobre los totales. |
| Etiquetas | `.badge` como sellos: texto y contorno del mismo color. Pestañas con raya turquesa gruesa; segmentos y chips activos en turquesa. |
| Login | Panel navy plano; la lista de ventajas es un recibo con puntos guía y borde rasgado; el formulario es una hoja sobre el escritorio. |

No hay degradados, brillos ni animaciones de entrada. La única animación es la tecla que se hunde.

## Colores y letra

| Token | Claro | Oscuro | Para qué |
|---|---|---|---|
| `--frame` | `#16244a` | `#070c1f` | Sidebar y barra superior |
| `--desk` | `#e8eff2` | `#16244a` | Fondo (el tinte del logo; en oscuro, el navy del logo) |
| `--sheet` | `#ffffff` | `#1f2f60` | Hojas |
| `--outline` | `#16244a` | `rgba(232,237,251,.5)` | Contornos de hojas y teclas |
| `--slate` | `#a9c2ca` | `#04070f` | La hoja de atrás |
| `--cta` | `#19b3c0` | `#2ec4d0` | Teclas primarias, pestaña/segmento/chip activo, foco |
| `--point` | `#c89b33` | — | El punto dorado: aviso de notificaciones y el punto del login |

**Oscuro.** Tres escalones bien separados: el marco (casi negro), el escritorio (el navy del logo) y las hojas (un
navy más claro). La hoja de atrás es más oscura que el escritorio, para que su sombra dura se vea; el contorno pasa a
ser claro. Dos cuidados: `bold.css` le pone su propio fondo a `.navbar` en oscuro (con más peso que `.navbar`), y
`brand.css` lo vuelve a poner con `[data-theme="dark"] .navbar`; y el borde rasgado de los KPI (SVG en `::after`) lleva el
color de la hoja escrito a mano: si cambia `--sheet` en oscuro, cambiar también el `fill` y el `stroke` de ese SVG.
`color-scheme: dark` hace que los menús nativos (`<select>`), el selector de fecha y las barras vengan en oscuro.

Texto en navy (`--text #16244a`), secundario `#4b5878`, terciario `#66738f`. El acento de estado
(`--accent #09808b`, barras, progreso, checks de texto) sigue siendo el de `styles.css`.

Letra: **Libre Franklin** (variable, autoalojada con `@fontsource-variable/libre-franklin`; se importa
desde `brand.css`), la misma de la landing. Títulos en 800, números tabulares. El
`<link>` de Google Fonts (Space Grotesk) salió de `index.html` y de `pos.html`.

## POS

Mismo lenguaje, en `src/pos/pos-brand.css` (se carga después de `pos.css` y solo cambia lo que se ve: el
comportamiento y el movimiento de "caja registradora" son los de `pos.css`).

| Pieza | Cómo es |
|---|---|
| Marco | El fondo de la página es navy (`--frame`): la barra de la caja y, en las pantallas centradas (PIN, habilitar equipo), el campo sobre el que flota la hoja. Con la barra justo encima, el escritorio (`.pos-venta`) redondea sus dos esquinas de arriba; con una franja de aviso en medio, queda recto. |
| Barra | Navy plano con los tokens invertidos. Las teclas de la barra son translúcidas; Turno va en dorado (el punto del logo) y Bloquear en rojo suave. |
| Teclas | PIN, chips de categoría, formas de pago, billetes, cantidad de la línea, selectores: contorno navy y un filo abajo (`--edge`, 3px; 2px en las chicas) que se hunde al pulsar, sin escala. La elegida va en turquesa con texto navy. |
| Productos | Hojas con su hoja de atrás (`3px 3px 0 --slate`). Con el producto en la venta, la hoja de atrás es turquesa. Los botones de las esquinas (−, quitar, estrella, contador) son pegatinas con contorno. |
| El carrito es el recibo | Hoja con contorno y borde de abajo rasgado (SVG en `::after`; la hoja de atrás es un `drop-shadow`, que sigue el borde). Renglones punteados entre líneas, subtotal e ITBIS con puntos guía, doble raya (`3px double`) sobre el total y **Cobrar** como la tecla grande (filo de 4px). |
| Ventas abiertas | Pestañas colgando de una raya, como las hojas de una planilla: la activa es blanca con una barra turquesa; las demás, del color de la hoja de atrás. |
| Visores | El monto recibido y la cantidad son pantallas navy con las cifras en blanco. |
| Diálogos | Hojas con contorno y hoja de atrás (`7px 7px 0`) sobre un velo navy. La devuelta, un sello del color de su estado. |

El **tema oscuro** del POS es el de la app: usa los tokens oscuros de `brand.css` (marco, escritorio, hojas, hoja de
atrás, contornos y "suaves"), sin paleta propia; si cambian allí, cambian en el POS. Se quitó de `pos.css` el bloque del
gris propio (`data-pos-tema="gris"`): era el mismo gris que `styles.css` ya traía y, con la capa de marca, chocaba con
el navy. `tema.ts` sigue poniendo ese atributo y unas pocas reglas lo usan (franjas rojas, velo de los diálogos). Una
excepción: en las pantallas centradas (PIN, habilitar equipo) la hoja flota sobre el marco, ya casi negro, y su hoja de
atrás no sería `--slate` (más oscura aún, invisible) sino el escritorio. El borde rasgado del carrito, como el de los KPI,
lleva escrito a mano el color de la hoja: si cambia `--sheet` en oscuro, cambiarlo también allí.

También cambiaron: `pos.html` (sin Google Fonts: Libre Franklin sale de `brand.css`; `theme-color` navy) y
`public/pos.webmanifest` (`background_color` del escritorio, `theme_color` navy).

Rendimiento: el carrito usa `filter: drop-shadow` (sombra dura, sin desenfoque) para que la hoja de atrás siga el borde
rasgado. Si en un equipo viejo el desplazamiento de las líneas se entrecorta, se cambia por un `box-shadow` normal y se
pierde solo el contorno de la sombra en el borde rasgado (una regla en `.pos-carrito`).

## Pantallas de baja resolución

Los clientes trabajan en monitores de poca resolución, así que el tema se revisó (con la app y el POS reales, con datos
de prueba) en: 1366×768 (la ventana mide ~650px de alto), 1280×720 (~600px), 1024×768 (~600px), 800×600 (POS), la escala
de Windows al 125 % y al 150 % (~1100×540 y ~910×450) y el tamaño del POS en 80 % y 120 % (A−/A+).

**App.** La capa de marca respeta la densidad de `responsive.css` (por ancho y por alto) y no fija medidas verticales a
mano: los renglones del menú y de sus títulos salen de `--nav-item-py` y `--nav-label-pt`, así que en una ventana baja el
menú es más compacto (antes quedaba ~170px más largo). El resto:
- El logo del sidebar vale 56px y baja con el alto de la ventana (54, 50 y 44px), sin pasar de ahí (`--brand-logo`, `--brand-h`).
- Con ≤760px de alto, el borde rasgado de los KPI y su hueco son más chicos.
- Entre 1024 y 1180px de ancho, cinco indicadores (Facturación) caben en una fila; la rejilla normal dejaba uno solo abajo.
- El login, con ≤700px de alto, achica el logo, el titular y los espacios del panel de marca.
- Las listas se ajustan solas al ancho que tienen. La de Facturación mide ~766px con la ventana en 1024px y sus ocho
  columnas, en una línea, piden ~825: el navegador partía la fecha en tres renglones y cada fila pasaba de 53 a 71px.
  Ahora el texto no se parte (se corta con "…") y `TblWrap` (`components/ui/TblWrap.tsx`) MIDE la tabla: mientras se pasa
  del ancho sube de nivel (1: textos más cortos · 2 a 5: pliega las columnas `pl-1`, `pl-2`, `pl-3`, `pl-4`, y el 5 acorta
  aún más los textos). Lo marca con `data-compacto` / `data-plegado` y las reglas están en `responsive.css` ("Tablas que
  se ajustan"). Como mide en vez de usar anchos de ventana fijos, sirve con cualquier dato, letra o escala de Windows.
- Para que una lista nueva haga lo mismo: envolver la tabla en `<TblWrap>` (en vez de `<div className="tbl-wrap">`), poner
  `pl-N` en el `<th>` y en todas las celdas de cada columna secundaria (N=1 es la primera en irse: chevron, correo, tipo…) y
  meter el texto libre en `<span className="celda-texto" title="…">`. En el `<tfoot>` va una celda por columna que se
  pliega: un `colSpan` que cruce una de ellas descuadra el pie. Las columnas se ocultan con `display: none`; con
  `visibility: collapse` en la `<col>` la tabla se encogía en vez de repartir el espacio.
- Ya las usan: facturas, facturas simples, cotizaciones, conduces, clientes, productos, gastos y compras, proveedores,
  usuarios, categorías, almacenes, ajustes de inventario, bitácora, aprobar e-CF, bandeja DGII, tipo e-CF y cobros. Se
  dejaron como estaban los reportes (606, 607, Ventas), las tablas dentro de paneles, diálogos y formularios (detalle de
  factura, ajuste, auditoría, historial de cobros) y el directorio de Cobros de tenants.

**POS.** Con una ventana de ~650px el diseño de 800px no entraba: el diálogo de cobro se salía por abajo (el botón de cobrar
quedaba fuera de la pantalla) y el recibo dejaba una o dos líneas visibles. En `pos-brand.css`, "Alturas bajas", dos tramos
(≤760 y ≤640px) achican barra, buscador, categorías, pestañas, recibo y diálogos (el de cobro pasa de 675px a ~560 y ~495px)
y, en el último, esconden los atajos F9/F2/F3. Solo cambian tamaños; nada se mueve. Dos decisiones:
- Se miden con `@container venta` (la pantalla de venta, `.pos-root.en-venta`, que ya tiene el alto dividido por el zoom) y
  no con `@media`: con A+ en 120 % la pantalla efectiva es más baja y los tramos lo tienen en cuenta solos.
- Con ≤900px de ancho y ≤700px de alto en horizontal (800×600) el recibo va al lado de los productos, a 320px. Apilado
  dejaba 35px a los productos y ninguna línea a la venta; apilado queda solo en vertical.

Quien agregue algo a estas pantallas: en la app, usar los tokens de densidad en vez de px verticales; en el POS, si es alto
(botones, filas, tarjetas), añadirlo a los dos tramos.

## Pendiente

- `ds-bundle/` es una copia compilada del sistema de diseño anterior; hay que recompilarla.
- `public/assets/logos/fiscalpoint-logo*.png` siguen siendo los lockups del logo anterior (el código no los usa).
- `public/app.webmanifest` conserva el `background_color` anterior (`#f7f8fa`).
