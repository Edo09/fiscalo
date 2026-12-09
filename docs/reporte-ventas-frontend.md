# Reportes › Ventas — la pantalla de fiscalo

La pantalla *Reportes › Ventas* (`src/features/reports/VentasView.tsx`) responde «cuánto vendí, a quién, quién vendió,
en qué caja, cuándo y qué». No es un formato DGII (esos son el [606](reporte-606-frontend.md) y el
[607](reporte-607-frontend.md)): es gestión.

El contrato del API está en `docs/modules/reporte-ventas.md` del repositorio `api-gratex`. Aquí solo está lo que
hace la pantalla con él.

---

## Qué hace

- **Doce vistas** (`agrupar`). Cinco pestañas: Detalle, Cliente, Vendedor, Producto y Categoría. Y «Más ▾» con las otras
  siete: Forma de pago, Tipo de comprobante, Caja, Usuario, Día, Mes y Hora del día. Si la vista activa es una de «Más»,
  el botón lleva su nombre. *Vendedor* es quien vendió; *Usuario* es quien digitó (en el POS, el administrador del equipo).
- **Cinco filtros**: cliente, vendedor, forma de pago, tipo de comprobante y caja, de a uno cada uno. Se eligen en el
  botón **Filtrar** (un panel con «Aplicar»; un cajón en pantallas de 560 px o menos) y quedan como chips bajo las fechas
  (el texto abre el panel, la ✕ lo quita). Valen para todas las vistas y para el PDF y el Excel. Cambiar de pestaña o de
  fechas no los quita.
- **Tocar una fila** en Cliente, Vendedor, Forma de pago, Tipo o Caja aplica ese valor como filtro y salta al Detalle. En
  Cliente, una fila sin id (consumidor final) aplica «Sin cliente (consumidor final)»: el Detalle muestra todos los
  documentos sin cliente, no solo los de ese nombre.
- **Totales**: Base, ITBIS, Total vendido, Devoluciones (ya restadas del total) y Descuentos (informativo; en el POS y en
  los precios con ITBIS incluido traen el ITBIS adentro).
- **Detalle**: Vendedor, con la caja debajo (salvo «Sin caja (fuera del POS)»), en lugar de Usuario.
- **Producto y Categoría**: columna Unidades (con signo y hasta tres decimales), el SKU en Producto y las cuatro filas de
  cuadre que agrega el API (línea libre, notas de crédito sin producto, documentos sin líneas, ajustes) en tono tenue.
- **Gráfico de barras** en Día, Mes y Hora cuando hay de 2 a 31 barras y alguna con ventas; con más de 14 se rotula una de
  cada varias para que el eje quepa. Un periodo con total negativo se dibuja sin barra, la tabla lo muestra en rojo y el aviso
  al pasar el cursor dice su total real.
- **PDF y Excel** con los mismos parámetros que la pantalla; el API imprime la línea «Filtros: …».

## Cómo se arma

- `src/lib/ventasReporte.ts` **decide** (módulo puro, lo prueba Node): parámetros y chips de los filtros, vistas y
  pestañas, qué filtro aplica una fila, las listas del panel, las filas de cuadre y los rótulos del gráfico.
- Cuatro archivos **pintan**: `VentasView` (estado, consulta y composición), `VentasPestanas`, `VentasFiltros` (botón, panel
  y chips) y `VentasTablas` (detalle, agrupadas y por línea).
- **Estado**: `desde`, `hasta`, `agrupar` y `filtros`. **Consulta**: `['reportes', 'ventas', params]` con
  `params = parametrosDeVentas(desde, hasta, agrupar, filtros)`: `desde, hasta, agrupar, cliente, vendedor, forma_pago,
  tipo, caja`, siempre en ese orden y solo los filtros con valor. La descarga usa los mismos `params`.
- **La tabla se elige por la vista de la respuesta, no por la pestaña** (`respuestaEsDeLaVista`). Con `keepPrevious`, al
  cambiar de pestaña sigue en pantalla la respuesta de la anterior hasta que llega la nueva: pintarla pondría filas de una
  vista bajo las columnas de otra. Mientras no coinciden se muestra la carga. Cambiar fechas o filtros dentro de la misma
  vista sigue sin parpadear.
- **Lo de antes bajo lo nuevo.** Al cambiar un filtro o una fecha se deja ver lo anterior hasta que llega lo nuevo, y si
  tarda más de unos 350 ms los totales, el gráfico y la tabla se atenúan (`aria-busy`): con los chips ya cambiados, las
  cifras de antes no deben leerse como las de ahora. Un «sin ventas» de antes se muestra como carga, no como el resultado de
  ahora («Quitar filtros» no debe decir «Sin ventas en el período» mientras llegan las ventas). Una petición que ya terminó o
  una recarga de lo mismo no atenúan. Todo esto lo decide `estadoDeLaPantalla` (`ventasReporte.ts`) y la pantalla solo
  pinta lo que dice.
- **Las listas del panel** (Cliente, Vendedor, Caja) salen de las vistas agrupadas de ese rango sin filtros, con la misma
  clave de caché que la pestaña: no piden permisos de otros módulos y la clave de cada fila *es* el valor del filtro. El
  filtro ya aplicado se queda en la lista aunque el rango nuevo no lo traiga, para poder quitarlo.

## Contrato que consume

`GET /api/reportes/ventas?desde&hasta&agrupar[&cliente&vendedor&forma_pago&tipo&caja][&format=pdf|xlsx]`. La respuesta es
`data: { desde, hasta, agrupar, filtros, totales, advertencias, filas }`, con
`totales = { cantidad, base, itbis, total, devoluciones, descuentos }`. Un filtro mal formado da un 400 con el mensaje en
español, que sale en el `ErrorState` (los chips siguen ahí para quitarlo). Los tipos están en `src/api/types.ts`
(`ReporteVentas`, `VentaDocumento`, `VentaGrupo`, `TotalesVentas`, `FiltrosVentas`) y los parámetros en `src/api/reportes.ts`.

## Archivos

| Archivo | Qué |
|---|---|
| `src/api/types.ts`, `src/api/reportes.ts` | el contrato: 12 vistas, filtros, totales y campos nuevos |
| `src/lib/ventasReporte.ts` | todo lo que se decide sin pantalla |
| `scripts/test-ventas-reporte.ts` | sus pruebas |
| `src/features/reports/VentasView.tsx` | estado, consulta y composición |
| `src/features/reports/VentasPestanas.tsx` | las cinco pestañas y «Más ▾» |
| `src/features/reports/VentasFiltros.tsx` | el botón Filtrar, su panel y los chips |
| `src/features/reports/VentasTablas.tsx` | las tablas |
| `src/components/ui/charts.tsx` | `corto` y `valor` opcionales en `BarDatum` (el rótulo del eje X y el total real del aviso) |
| `src/components/ui/Dropdown.tsx` | un menú anclado a la izquierda ya no se sale por la derecha de la ventana («Más» en un teléfono); se mide ya fijo, antes de colocarlo |
| `src/lib/menuPosicion.ts`, `scripts/test-menu-posicion.ts` | la cuenta de esa posición, el estilo del menú sin colocar y su prueba |
| `src/styles/styles.css` | `.tab-mas`, `.rv-fila-btn`, `.rv-cuadre` y `.rv-atenuada` |

## Pruebas

```powershell
node scripts/test-ventas-reporte.ts
node scripts/test-menu-posicion.ts
npm run typecheck
npx eslint src/lib/ventasReporte.ts src/lib/menuPosicion.ts src/api/types.ts src/api/reportes.ts src/components/ui/charts.tsx src/components/ui/Dropdown.tsx src/features/reports scripts/test-ventas-reporte.ts scripts/test-menu-posicion.ts
```

`npm run lint` completo no sirve de puerta: lo ensucia `.superpowers/` (no versionado). `scripts/test-instalable.ts` falla
desde antes de esta pantalla (el HTML de `app` y `pos` sin `theme-color` ni service worker). **No hay prueba de pantalla**:
las pestañas, los filtros, las descargas y la vista móvil se comprueban a mano (abajo).

## Antes de empujar

1. **Primero el API.** Se sube a cPanel (`src/Models/ReporteVentasModel.php`, `src/Controllers/reporteVentasController.php`,
   `src/Utils/ReporteVentasSalida.php` y `src/Utils/Pdf/ReporteVentasPdf.php`, juntos) con las migraciones **030** y **040**
   en `APLICADA` en **todas** las bases de tenant (`tools/verificar_migraciones_tenant.sql`). Con el front antes, las
   pestañas nuevas reciben un 400 del API viejo.
2. **Después `fiscalo`** a `main` (Vercel).
3. **Con el API nuevo, abrir Reportes › Ventas y comprobar:**
   - El Detalle se ve como antes (con Vendedor y caja en lugar de Usuario).
   - Cada pestaña y cada vista de «Más» carga, sin mostrar un instante las filas de la anterior.
   - Filtrar por vendedor y caja deja sus chips y cambia los totales y la tabla.
   - Tocar una fila de Vendedor salta al Detalle ya filtrado; en Cliente, una fila de consumidor final filtra por «Sin cliente».
   - El PDF y el Excel traen la línea «Filtros: …» y las mismas cifras que la pantalla.
   - Con un rango sin ventas y filtros puestos sale «Sin ventas con estos filtros», y «Quitar filtros» los quita.
   - En una ventana angosta el panel de filtros es un cajón.
   - En Día, Mes y Hora sale el gráfico (con un mes de días, el eje no se sale de la tarjeta).
   - En Producto y Categoría sale la columna Unidades (el SKU, solo en Producto), y las filas de cuadre se ven tenues.
   - **En escritorio**: «Más ▾» se abre justo debajo de su botón, no en el borde izquierdo de la ventana. Lo mismo el menú
     de la barra de Productos, el otro que se ancla a la izquierda.
   - **En un teléfono** (ventana de 375 px): «Más ▾» se abre entero dentro de la pantalla (se llega desplazando la fila de
     pestañas), su subrayado queda a la altura de las otras pestañas, y el eje del gráfico de Día y de Hora se lee sin que
     los rótulos se encimen.
   - **Con la red lenta** (herramientas del navegador): poner un filtro deja las cifras de antes atenuadas y, al llegar, las
     nuevas; «Quitar filtros» desde un reporte vacío no dice «Sin ventas en el período» mientras carga.
   - En el panel de filtros, Enter con un selector enfocado: si no aplica, sobra «o Enter» en el comentario de
     `VentasFiltros.tsx`.
