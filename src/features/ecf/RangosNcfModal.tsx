// FISCALO — Rangos e-NCF autorizados por DGII: la lista (un grupo por tipo, con lo agotado y vencido plegado
// aparte), el registro de un rango nuevo (cuando el activo se agota, se solicita a DGII y se registra aquí) y la
// corrección de uno ya registrado. Registrar y corregir son una pantalla propia dentro del diálogo, con sus
// botones en el pie: con una lista larga, un formulario debajo de ella quedaba fuera de la vista.
import { useLayoutEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Modal, Btn, Badge, Icon, Spinner, type BadgeTone } from '@/components/ui'
import { ApiError, listNcfRangos, registerNcfRango, updateNcfRango, formatApiDate, type NcfRango } from '@/api'
import { useApiQuery } from '@/hooks/useApiQuery'
import { ECF_TIPOS } from '@/config/ecf'
import {
  agruparPorTipo, cambiosDelFormulario, problemaConEdicion, problemaConExistentes,
  type FormularioEdicion, type GrupoRangos,
} from './rangosNcf'
import '@/styles/rangos.css'

const ESTADO_RANGO: Record<string, { label: string; tone: BadgeTone }> = {
  activo: { label: 'Activo', tone: 'success' },
  pendiente: { label: 'En cola', tone: 'info' },
  agotado: { label: 'Agotado', tone: 'danger' },
  vencido: { label: 'Vencido', tone: 'danger' },
  sin_limite: { label: 'Sin límite', tone: 'warning' },
}

/** «E31» → «Factura de Crédito Fiscal». Un tipo que el catálogo no conoce se muestra solo con su código. */
const NOMBRE_TIPO = new Map(ECF_TIPOS.map((t) => [`E${t.code}`, t.nombre]))

/** Columnas de la tabla: Rango, Usados, Restantes, Vence, Autorización, Estado y el lápiz. */
const COLUMNAS = 7

/** Una fila de la tabla. En el historial el estado va en gris: ahí «Agotado» y «Vencido» son lo normal, no una alarma. */
function FilaRango({ r, historial, onEditar }: { r: NcfRango; historial: boolean; onEditar: (r: NcfRango) => void }) {
  const est = ESTADO_RANGO[r.estado ?? ''] ?? { label: r.estado ?? '—', tone: 'neutral' as BadgeTone }
  const hasta = r.numero_hasta != null ? Number(r.numero_hasta) : '∞'
  return (
    <tr className={historial ? 'rg-hist' : undefined}>
      <td className="mono text-sm">{Number(r.numero_desde)}–{hasta}</td>
      <td className="num">{Number(r.usados ?? 0)}</td>
      <td className="num fw6">{r.restantes != null ? Number(r.restantes) : '—'}</td>
      <td className="text-sm muted">{r.fecha_vencimiento ? formatApiDate(r.fecha_vencimiento) : '—'}</td>
      <td className="mono text-xs muted">{r.no_autorizacion || '—'}</td>
      <td><Badge tone={historial ? 'neutral' : est.tone} dot>{est.label}</Badge></td>
      <td className="num">
        {/* Las filas «sin límite» no son un rango: se formalizan con «Registrar rango aprobado». */}
        {r.numero_hasta != null && (
          <Btn variant="ghost" size="sm" icon="edit-3" title="Editar rango" aria-label={`Editar rango ${r.type} ${Number(r.numero_desde)}–${hasta}`} onClick={() => onEditar(r)} />
        )}
      </td>
    </tr>
  )
}

/** Un tipo: su cabecera, lo vigente a la vista y, plegado, su historial (agotados y vencidos). */
function GrupoTipo({ g, abierto, onAlternar, onEditar, onRegistrar }: {
  g: GrupoRangos
  abierto: boolean
  onAlternar: (tipo: string) => void
  onEditar: (r: NcfRango) => void
  onRegistrar: (tipo: string) => void
}) {
  const nombre = NOMBRE_TIPO.get(g.type)
  const n = g.historial.length
  return (
    <tbody className="rg-grupo">
      <tr className="rg-cab">
        <th scope="rowgroup" colSpan={COLUMNAS}>
          <div className={g.vigentes.length === 0 ? 'rg-cab-in rg-cab-in--alerta' : 'rg-cab-in'}>
            <span className="ecf-tag">{g.type}</span>
            {nombre && <span className="rg-nombre">{nombre}</span>}
            {/* Un tipo sin nada vigente no puede emitir: es lo único que la lista grita, y el paso siguiente queda a un toque. */}
            {g.vigentes.length === 0 && (
              <span className="rg-alerta">
                <Badge tone="danger" dot>Sin rango vigente</Badge>
                <Btn variant="secondary" size="sm" icon="plus" onClick={() => onRegistrar(g.type)}>Registrar rango</Btn>
              </span>
            )}
          </div>
        </th>
      </tr>
      {g.vigentes.map((r) => <FilaRango key={r.id} r={r} historial={false} onEditar={onEditar} />)}
      {n > 0 && (
        <tr className="rg-plegar">
          <td colSpan={COLUMNAS}>
            <button type="button" className="rg-plegar-btn" aria-expanded={abierto} onClick={() => onAlternar(g.type)}>
              <Icon name={abierto ? 'chevron-down' : 'chevron-right'} size={14} />
              Historial <span className="rg-cuenta">({n})</span>
            </button>
          </td>
        </tr>
      )}
      {abierto && g.historial.map((r) => <FilaRango key={r.id} r={r} historial onEditar={onEditar} />)}
    </tbody>
  )
}

export function RangosNcfModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient()
  const rangos = useApiQuery(['ncf', 'rangos'], () => listNcfRangos())
  const grupos = useMemo(() => agruparPorTipo(rangos.data ?? []), [rangos.data])

  // Los tipos con el historial desplegado. Cada uno se abre por su cuenta: abrir el de E31 no abre el resto.
  const [abiertos, setAbiertos] = useState<ReadonlySet<string>>(() => new Set())
  const alternar = (t: string) => setAbiertos((s) => {
    const n = new Set(s)
    if (n.has(t)) n.delete(t); else n.add(t)
    return n
  })

  const [formOpen, setFormOpen] = useState(false)
  const [tipo, setTipo] = useState('E31')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [venc, setVenc] = useState('')
  const [solicitud, setSolicitud] = useState('')
  const [autorizacion, setAutorizacion] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Corrección de un rango ya registrado (PUT /api/ncf/rangos/{id}): el rango abierto y su formulario.
  const [editando, setEditando] = useState<NcfRango | null>(null)
  const [form, setForm] = useState<FormularioEdicion>({
    fecha_vencimiento: '', numero_desde: '', numero_hasta: '', no_solicitud: '', no_autorizacion: '',
  })
  const campo = (k: keyof FormularioEdicion) => (e: ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))
  // «Desde» no se cambia con números usados; sin cambios no hay nada que guardar.
  const desdeBloqueado = editando != null && Number(editando.usados ?? 0) > 0
  const sinCambios = editando != null && Object.keys(cambiosDelFormulario(editando, form)).length === 0

  // Registrar y corregir reemplazan la lista por su formulario. La lista vuelve donde estaba (con scroll) y el
  // formulario se abre desde su primera línea, aunque la lista estuviera a medio recorrer.
  const enFormulario = formOpen || editando != null
  const contenido = useRef<HTMLDivElement>(null)
  const scrollDeLaLista = useRef(0)
  const cuerpo = () => contenido.current?.closest<HTMLElement>('.modal-body') ?? null
  const recordarScroll = () => { scrollDeLaLista.current = cuerpo()?.scrollTop ?? 0 }
  useLayoutEffect(() => {
    cuerpo()?.scrollTo({ top: enFormulario ? 0 : scrollDeLaLista.current })
  }, [enFormulario])

  // El próximo e-NCF y los restantes cambian: invalidar rangos y stats.
  const refrescar = () => {
    void queryClient.invalidateQueries({ queryKey: ['ncf'] })
    void queryClient.invalidateQueries({ queryKey: ['facturas', 'stats'] })
    void queryClient.invalidateQueries({ queryKey: ['facturas', 'avisos'] })
    void queryClient.invalidateQueries({ queryKey: ['gastos', 'stats'] })
  }

  // Con un tipo (el botón de un tipo sin rango vigente) el formulario ya lo trae elegido.
  const abrirRegistro = (tipoElegido?: string) => {
    recordarScroll()
    setError(null)
    if (tipoElegido) setTipo(tipoElegido)
    setFormOpen(true)
  }
  const cerrarRegistro = () => { setFormOpen(false); setError(null) }

  const registrar = async () => {
    setError(null)
    const d = Number(desde)
    const h = Number(hasta)
    if (!Number.isInteger(d) || d < 1) { setError('El número «Desde» tiene que ser un número entero de 1 o más.'); return }
    if (!Number.isInteger(h) || h < d) { setError('El número «Hasta» no puede ser menor que «Desde».'); return }
    if (!venc) { setError('Pon la fecha de vencimiento del rango.'); return }
    // Con la tabla cargada se sabe si choca con lo que ya hay; si no cargó,
    // decide el servidor.
    const choque = rangos.data ? problemaConExistentes(rangos.data, tipo, d, h) : null
    if (choque) { setError(choque); return }
    setSaving(true)
    try {
      await registerNcfRango({
        type: tipo,
        numero_desde: d,
        numero_hasta: h,
        fecha_vencimiento: venc,
        no_solicitud: solicitud.trim() || undefined,
        no_autorizacion: autorizacion.trim() || undefined,
      })
      toast.success(`Rango ${tipo} ${d}–${h} registrado.`)
      refrescar()
      setFormOpen(false)
      setDesde(''); setHasta(''); setVenc(''); setSolicitud(''); setAutorizacion('')
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo registrar el rango.')
    } finally {
      setSaving(false)
    }
  }

  const abrirEdicion = (r: NcfRango) => {
    recordarScroll()
    setFormOpen(false)
    setError(null)
    setEditando(r)
    // Con las cadenas crudas del API: la fecha nunca pasa por formatApiDate (cambiaría lo que se compara y se envía).
    setForm({
      fecha_vencimiento: r.fecha_vencimiento ?? '',
      numero_desde: String(r.numero_desde),
      numero_hasta: String(r.numero_hasta ?? ''),
      no_solicitud: r.no_solicitud ?? '',
      no_autorizacion: r.no_autorizacion ?? '',
    })
  }
  const cerrarEdicion = () => { setEditando(null); setError(null) }

  const guardarEdicion = async () => {
    if (!editando) return
    setError(null)
    if (!form.fecha_vencimiento) { setError('Pon la fecha de vencimiento del rango.'); return }
    const cambios = cambiosDelFormulario(editando, form)
    // Con la tabla cargada se avisa antes de enviar; el servidor, que además ve las facturas, decide.
    const problema = problemaConEdicion(rangos.data ?? [], editando, cambios)
    if (problema) { setError(problema); return }
    setSaving(true)
    try {
      await updateNcfRango(editando.id, cambios)
      toast.success(`Rango ${editando.type} actualizado.`)
      refrescar()
      setEditando(null)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo guardar el cambio del rango.')
    } finally {
      setSaving(false)
    }
  }

  const avisoDeError = error && (
    <div className="row gap-sm" style={{ color: 'var(--danger)', fontSize: 12.5, marginBottom: 10 }}>
      <Icon name="alert-circle" size={14} /><span>{error}</span>
    </div>
  )

  // El pie siempre está a la vista (es del diálogo, no de lo que hace scroll): «Registrar rango aprobado» no se pierde
  // debajo de una lista larga, y cada formulario tiene aquí sus botones.
  const pie = editando ? (
    <>
      <Btn variant="ghost" onClick={cerrarEdicion}>Cancelar</Btn>
      <Btn variant="primary" icon="check" onClick={guardarEdicion} disabled={saving || sinCambios}>
        {saving ? 'Guardando…' : 'Guardar cambios'}
      </Btn>
    </>
  ) : formOpen ? (
    <>
      <Btn variant="ghost" onClick={cerrarRegistro}>Cancelar</Btn>
      <Btn variant="primary" icon="check" onClick={registrar} disabled={saving}>
        {saving ? 'Registrando…' : 'Registrar rango'}
      </Btn>
    </>
  ) : (
    <>
      <Btn variant="ghost" onClick={onClose}>Cerrar</Btn>
      <Btn variant="primary" icon="plus" onClick={() => abrirRegistro()}>Registrar rango aprobado</Btn>
    </>
  )

  return (
    <Modal
      title="Rangos e-NCF autorizados"
      sub={editando ? 'Corregir un rango ya registrado' : formOpen ? 'Registrar un rango aprobado por la DGII' : 'Secuencias aprobadas por la DGII para el ambiente activo'}
      icon="hash"
      width={720}
      onClose={onClose}
      footer={pie}
    >
      <div ref={contenido}>
        {editando ? (
          <>
            <div className="fw6 text-sm mb-sm">Editar rango {editando.type} {Number(editando.numero_desde)}–{Number(editando.numero_hasta)}</div>
            {avisoDeError}
            <div className="form-grid">
              <div className="field">
                <label className="label">Tipo e-CF</label>
                <input className="input mono" value={editando.type} disabled />
              </div>
              <div className="field">
                <label className="label">Fecha vencimiento <span className="req">*</span></label>
                <input className="input" type="date" value={form.fecha_vencimiento} onChange={campo('fecha_vencimiento')} autoFocus />
                <div className="text-xs muted-3 mt-sm">Es la fecha que se envía a la DGII: debe coincidir con tu autorización.</div>
              </div>
              <div className="field">
                <label className="label">Número desde <span className="req">*</span></label>
                <input className="input num" type="number" min="1" value={form.numero_desde} onChange={campo('numero_desde')} disabled={desdeBloqueado} />
                {desdeBloqueado && <div className="text-xs muted-3 mt-sm">Ya hay {Number(editando.usados)} usados: no se puede cambiar.</div>}
              </div>
              <div className="field">
                <label className="label">Número hasta <span className="req">*</span></label>
                <input className="input num" type="number" min="1" value={form.numero_hasta} onChange={campo('numero_hasta')} />
              </div>
              <div className="field">
                <label className="label">No. Solicitud <span className="opt">(opcional)</span></label>
                <input className="input mono" value={form.no_solicitud} onChange={campo('no_solicitud')} placeholder="6009804999" />
              </div>
              <div className="field">
                <label className="label">No. Autorización <span className="opt">(opcional)</span></label>
                <input className="input mono" value={form.no_autorizacion} onChange={campo('no_autorizacion')} placeholder="6005308087" />
              </div>
            </div>
          </>
        ) : formOpen ? (
          <>
            <div className="fw6 text-sm mb-sm">Nuevo rango (aprobado por DGII)</div>
            <div className="text-xs muted-3 mb-sm">
              El rango se solicita en la Oficina Virtual de la DGII; al aprobarse, regístralo aquí con su Número Desde/Hasta, vencimiento y autorización.
            </div>
            {avisoDeError}
            <div className="form-grid">
              <div className="field">
                <label className="label">Tipo e-CF</label>
                <select className="select" value={tipo} onChange={(e) => setTipo(e.target.value)} autoFocus>
                  {ECF_TIPOS.map((t) => <option key={t.code} value={`E${t.code}`}>E{t.code} · {t.nombre}</option>)}
                </select>
              </div>
              <div className="field">
                <label className="label">Fecha vencimiento <span className="req">*</span></label>
                <input className="input" type="date" value={venc} onChange={(e) => setVenc(e.target.value)} />
              </div>
              <div className="field">
                <label className="label">Número desde <span className="req">*</span></label>
                <input className="input num" type="number" min="1" value={desde} onChange={(e) => setDesde(e.target.value)} placeholder="101" />
              </div>
              <div className="field">
                <label className="label">Número hasta <span className="req">*</span></label>
                <input className="input num" type="number" min="1" value={hasta} onChange={(e) => setHasta(e.target.value)} placeholder="200" />
              </div>
              <div className="field">
                <label className="label">No. Solicitud <span className="opt">(opcional)</span></label>
                <input className="input mono" value={solicitud} onChange={(e) => setSolicitud(e.target.value)} placeholder="6009804999" />
              </div>
              <div className="field">
                <label className="label">No. Autorización <span className="opt">(opcional)</span></label>
                <input className="input mono" value={autorizacion} onChange={(e) => setAutorizacion(e.target.value)} placeholder="6005308087" />
              </div>
            </div>
          </>
        ) : rangos.loading ? (
          <div className="row" style={{ justifyContent: 'center', padding: 24 }}><Spinner /></div>
        ) : rangos.error ? (
          <div className="text-sm" style={{ color: 'var(--danger)' }}>{rangos.error}</div>
        ) : grupos.length === 0 ? (
          <div className="state rg-vacio" style={{ padding: 20 }}>
            <span className="text-sm muted">Sin rangos en este ambiente.</span>
            <span className="text-xs muted-3">
              El rango se solicita en la Oficina Virtual de la DGII; al aprobarse, regístralo aquí con «Registrar rango aprobado».
            </span>
          </div>
        ) : (
          <div className="tbl-wrap rg-wrap">
            <table className="tbl rg-tbl">
              <thead>
                <tr>
                  <th>Rango</th><th className="num">Usados</th><th className="num">Restantes</th>
                  <th>Vence</th><th>Autorización</th><th>Estado</th><th />
                </tr>
              </thead>
              {grupos.map((g) => (
                <GrupoTipo key={g.type} g={g} abierto={abiertos.has(g.type)} onAlternar={alternar} onEditar={abrirEdicion} onRegistrar={abrirRegistro} />
              ))}
            </table>
          </div>
        )}
      </div>
    </Modal>
  )
}
