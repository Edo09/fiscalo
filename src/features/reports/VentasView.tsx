import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import {
  Icon, Btn, Money, Card, PageHead, RefreshButton, BarChart,
  LoadingState, ErrorState, EmptyState, type IconName,
} from '@/components/ui'
import { useApiQuery } from '@/hooks/useApiQuery'
import { getReporteVentas, downloadReporteVentas, ApiError } from '@/api'
import type { AgrupacionVentas, FiltrosVentas, FormatoExportacion, VentaDocumento, VentaGrupo } from '@/api'
import { downloadBlob } from '@/lib/file'
import { hoyLocal } from '@/lib/date'
import {
  SIN_FILTROS, conFiltro, contarFiltros, datosGrafico, estadoDeLaPantalla, filtroDeFila, fmtFecha, parametrosDeVentas,
  vistaDe,
} from '@/lib/ventasReporte'
import type { Nav } from '@/config/navigation'
import { ChipsVentas, VentasFiltros } from './VentasFiltros'
import { VentasPestanas } from './VentasPestanas'
import { TablaDetalle, TablaGrupos, TablaLineas } from './VentasTablas'

/* FISCALO — Reportes > Ventas (gestión, no fiscal). Las doce vistas y los cinco filtros del API. Lo que se decide
   sin pantalla vive en `@/lib/ventasReporte` (lo prueba scripts/test-ventas-reporte.ts); las pestañas, el panel de
   filtros y las tablas, en los archivos de al lado. Ver docs/reporte-ventas-frontend.md. */

/** Primer día del mes en curso, en AAAA-MM-DD. */
function inicioDeMes(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

export function VentasView({ nav }: { nav: Nav }) {
  const [desde, setDesde] = useState(inicioDeMes)
  const [hasta, setHasta] = useState(hoyLocal)
  const [agrupar, setAgrupar] = useState<AgrupacionVentas>('documento')
  // Los filtros no se tocan al cambiar de pestaña ni de rango; los chips dicen que el reporte está filtrado.
  const [filtros, setFiltros] = useState<FiltrosVentas>(SIN_FILTROS)
  const [panelAbierto, setPanelAbierto] = useState(false)
  // Guarda QUÉ formato se está generando: con un booleano los dos botones
  // decían "Generando…" a la vez.
  const [descargando, setDescargando] = useState<FormatoExportacion | null>(null)

  // El rango se arrastra en vez de poder quedar invertido: mover "desde" más
  // allá de "hasta" empuja el otro extremo. Así nunca hay un estado de error
  // que mostrar ni una consulta que el API vaya a rechazar con un 400.
  const cambiarDesde = (v: string) => { setDesde(v); if (v > hasta) setHasta(v) }
  const cambiarHasta = (v: string) => { setHasta(v); if (v < desde) setDesde(v) }

  // Los mismos parámetros piden la pantalla y las dos descargas: lo que se ve es lo que sale en el PDF y el Excel.
  const params = useMemo(() => parametrosDeVentas(desde, hasta, agrupar, filtros), [desde, hasta, agrupar, filtros])
  const q = useApiQuery(
    ['reportes', 'ventas', params],
    () => getReporteVentas(params),
    { keepPrevious: true },
  )
  const data = q.data
  const vista = vistaDe(agrupar)
  // Con `keepPrevious`, al cambiar de pestaña, de filtro o de fecha `data` sigue siendo la respuesta anterior hasta que
  // llega la nueva. Qué pintar entonces se decide en `estadoDeLaPantalla` (lo prueba scripts/test-ventas-reporte.ts):
  // la tabla se elige por la vista de la respuesta, un «sin ventas» de antes no se da por el de ahora, y lo que es de
  // otra consulta se atenúa mientras la nueva tarda.
  const { cuerpo, atenuada } = estadoDeLaPantalla({
    error: q.error, consultando: q.fetching, agrupar, params, respuesta: data,
  })
  const vacio = !!data && data.totales.cantidad === 0
  const hayFiltros = contarFiltros(filtros) > 0
  // Un gráfico sobre la tabla en las vistas por periodo (día, mes y hora), cuando hay barras que comparar.
  const barras = cuerpo === 'grupos' && data ? datosGrafico(agrupar, data.filas as VentaGrupo[]) : null

  // Tocar una fila de un reporte agrupado la aplica como filtro y pasa al detalle de esos documentos.
  const alTocarFila = (fila: VentaGrupo) => {
    const r = filtroDeFila(agrupar, fila)
    if (!r) return
    setFiltros((f) => conFiltro(f, r.nombre, r.valor))
    setAgrupar('documento')
  }

  // Lo que va dentro de la tarjeta de la tabla; `estadoDeLaPantalla` ya decidió cuál.
  const tabla = () => {
    if (cuerpo === 'error') return <ErrorState title="No se pudo cargar el reporte" onRetry={q.reload}>{q.error}</ErrorState>
    // `carga` cubre `loading`, cualquier hueco sin dato ni error y la respuesta de otra pestaña; el `!data` solo le dice
    // a TypeScript que de aquí en adelante hay respuesta.
    if (!data || cuerpo === 'carga') return <LoadingState rows={7} />
    if (cuerpo === 'vacio') {
      return (
        <EmptyState
          icon="inbox"
          title={hayFiltros ? 'Sin ventas con estos filtros' : 'Sin ventas en el período'}
          action={hayFiltros ? <Btn variant="secondary" onClick={() => setFiltros(SIN_FILTROS)}>Quitar filtros</Btn> : undefined}
        >
          No hay documentos de venta entre {fmtFecha(desde)} y {fmtFecha(hasta)}{hayFiltros ? ' con los filtros aplicados' : ''}.
        </EmptyState>
      )
    }
    if (cuerpo === 'detalle') return <TablaDetalle filas={data.filas as VentaDocumento[]} totales={data.totales} />
    if (cuerpo === 'lineas') return <TablaLineas filas={data.filas as VentaGrupo[]} totales={data.totales} vista={vista} />
    return (
      <TablaGrupos
        filas={data.filas as VentaGrupo[]}
        totales={data.totales}
        vista={vista}
        onFila={vista.filtro ? alTocarFila : undefined}
      />
    )
  }

  const descargar = async (formato: FormatoExportacion) => {
    setDescargando(formato)
    const tid = toast.loading(formato === 'pdf' ? 'Generando PDF…' : 'Generando Excel…')
    try {
      const { blob, filename } = await downloadReporteVentas(params, formato)
      downloadBlob(blob, filename)
      toast.success(`Descargado ${filename}`, { id: tid })
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'No se pudo descargar el reporte.', { id: tid })
    } finally {
      setDescargando(null)
    }
  }

  return (
    <div className="page page-wide">
      <PageHead
        title={vista.titulo}
        sub="Lo que vendiste en el período"
        crumbs={[{ label: 'Reportes', onClick: () => nav('reportes') }, { label: 'Ventas' }]}
        actions={
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <RefreshButton onRefresh={q.reload} />
            <Btn
              variant="secondary" icon="file-text" onClick={() => void descargar('pdf')}
              disabled={!data || vacio || descargando != null}
            >
              {descargando === 'pdf' ? 'Generando…' : 'PDF'}
            </Btn>
            <Btn
              variant="primary" icon="sheet" onClick={() => void descargar('xlsx')}
              disabled={!data || vacio || descargando != null}
            >
              {descargando === 'xlsx' ? 'Generando…' : 'Excel'}
            </Btn>
          </div>
        }
      />

      {/* Rango de fechas, filtros y, debajo, lo que está filtrado */}
      <div className="card mb-lg">
        <div className="card-pad">
          <div className="row" style={{ gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="rv-desde">Desde</label>
              <input id="rv-desde" type="date" className="input" value={desde}
                onChange={(e) => cambiarDesde(e.target.value)} style={{ width: 'auto' }} />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="rv-hasta">Hasta</label>
              <input id="rv-hasta" type="date" className="input" value={hasta}
                onChange={(e) => cambiarHasta(e.target.value)} style={{ width: 'auto' }} />
            </div>
            <div className="text-sm muted" style={{ paddingBottom: 8 }}>
              {data && <>{data.totales.cantidad} documento{data.totales.cantidad === 1 ? '' : 's'}</>}
            </div>
            <span className="toolbar-spacer" />
            <VentasFiltros
              desde={desde} hasta={hasta} filtros={filtros} onAplicar={setFiltros}
              abierto={panelAbierto} onAbierto={setPanelAbierto}
            />
          </div>
        </div>
        <ChipsVentas
          filtros={filtros} onCambiar={setFiltros}
          onAbrir={() => setPanelAbierto(true)} onLimpiar={() => setFiltros(SIN_FILTROS)}
        />
      </div>

      <div className="mb-lg">
        <VentasPestanas activa={agrupar} onCambiar={setAgrupar} />
      </div>

      {data && data.advertencias.length > 0 && (
        <div className="card card-pad mb-lg" style={{ borderLeft: '3px solid var(--warning)' }}>
          <div className="row" style={{ gap: 8, alignItems: 'center', marginBottom: 8 }}>
            <Icon name="alert-triangle" size={16} style={{ color: 'var(--warning)' }} />
            <span className="fw6">Advertencias ({data.advertencias.length})</span>
          </div>
          <ul className="text-sm muted" style={{ margin: 0, paddingLeft: 18 }}>
            {data.advertencias.map((a, i) => <li key={i} style={{ marginBottom: 4 }}>{a}</li>)}
          </ul>
        </div>
      )}

      {/* Lo de antes, mientras llega lo que se acaba de pedir (cambió un filtro o una fecha): se atenúa, con un
          instante de espera para que una respuesta rápida no parpadee, y `aria-busy` lo dice a quien no lo ve. */}
      <div className={atenuada ? 'rv-atenuada' : undefined} aria-busy={atenuada}>
        {data && !vacio && (
          <div className="kpi-grid mb-lg">
            <Total label="Base" value={data.totales.base} icon="receipt" color="var(--accent)" soft="var(--accent-soft)" />
            <Total label="ITBIS" value={data.totales.itbis} icon="landmark" color="var(--warning)" soft="var(--warning-soft)" />
            <Total label="Total vendido" value={data.totales.total} icon="trending-up" color="var(--success)" soft="var(--success-soft)" />
            <Total
              label="Devoluciones" value={data.totales.devoluciones} icon="file-minus"
              color="var(--danger)" soft="var(--danger-soft)" nota="Ya restadas del total"
            />
            <Total
              label="Descuentos" value={data.totales.descuentos} icon="percent"
              color="var(--text-2)" soft="var(--surface-2)" nota="Informativo: ya descontados"
            />
          </div>
        )}

        {barras && (
          <div className="card card-pad mb-lg">
            <BarChart data={barras} valueScale={1} legend={{ primary: 'Ventas' }} />
          </div>
        )}

        <Card noPad>{tabla()}</Card>
      </div>

      <p className="text-xs muted" style={{ marginTop: 12 }}>
        Incluye facturas de venta (E31, E32, E44, E45, E46) y facturas simples. Las notas de crédito
        (E34) restan y las de débito (E33) suman. No entran compras ni gastos (E41, E43, E47) ni los
        comprobantes rechazados por la DGII. Los descuentos se suman tal como los muestra cada documento:
        en el POS y en las facturas con precios con ITBIS incluido traen el ITBIS adentro.
      </p>
      {vista.clase === 'linea' && (
        <p className="text-xs muted" style={{ marginTop: 6 }}>
          La columna Documentos cuenta cada documento una vez por fila: una factura con varios productos cuenta
          en cada uno, así que puede sumar más que el total de documentos. Las filas en tono tenue no son
          productos, son lo que hace falta para que todo sume el total: líneas libres (sin producto del
          catálogo), notas de crédito sin producto, documentos sin líneas guardadas y ajustes y otros cargos
          (redondeos y lo que el total lleva y las líneas no). Los nombres de producto y de categoría son los
          de hoy, no los de la fecha de la venta.
        </p>
      )}
      {agrupar === 'hora' && (
        <p className="text-xs muted" style={{ marginTop: 6 }}>
          Las ventas se agrupan por la hora del documento. «Sin hora registrada» reúne los documentos guardados
          solo con la fecha, como las facturas simples digitadas en la app.
        </p>
      )}
    </div>
  )
}

function Total({
  label, value, icon, color, soft, nota,
}: {
  label: string
  value: number
  icon: IconName
  color: string
  soft: string
  nota?: ReactNode
}) {
  return (
    <div className="card card-pad" style={{ borderTop: `3px solid ${color}` }}>
      <div className="row between" style={{ alignItems: 'center', marginBottom: 10 }}>
        <span className="text-xs muted">{label}</span>
        <span className="kpi-ic" style={{ background: soft, color, width: 30, height: 30 }}>
          <Icon name={icon} size={15} />
        </span>
      </div>
      <div className="fw6" style={{ fontSize: 19, color }}><Money value={value} /></div>
      {nota && <div className="text-xs muted" style={{ marginTop: 6 }}>{nota}</div>}
    </div>
  )
}
