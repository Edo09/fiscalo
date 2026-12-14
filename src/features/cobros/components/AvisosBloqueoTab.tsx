// La pestaña "Avisos y bloqueo" de Cobros de tenants (solo la plataforma): los ajustes del banner que ven las empresas tipo app dentro de la app cuando su
// mensualidad está por vencer o vencida, los del BLOQUEO de la emisión de comprobantes cuando no pagan, y el nivel de pago de cada una con su excepción.
// El aviso es solo un banner: no se envía correo ni WhatsApp. Reglas y contrato: api-gratex docs/modules/cobros.md ("Aviso de vencimiento" y "Bloqueo de la
// emisión"). La pantalla de una empresa no tiene esta pestaña.
import { useState } from 'react'
import { toast } from 'sonner'
import { Badge, Btn, Card, EmptyState, ErrorState, LoadingState, Switch, TblWrap } from '@/components/ui'
import { ApiError, type PoliticaGeneral } from '@/api'
import { useAccionUnica } from '@/hooks/useAccionUnica'
import { etiquetaAmbiente } from '../../auth/accesoGlobal'
import {
  DIAS_ANTES_MAX, DIAS_ANTES_MIN, GRACIA_MAX, GRACIA_MIN, MARCADORES_AVISO, MAX_TEXTO_AVISO, MAX_TEXTO_BLOQUEO, TEXTO_AVISO_POR_DEFECTO, TEXTO_BLOQUEO_POR_DEFECTO,
  borradorDeGeneral, detalleNivel, empresasQueSeBloquean, estadoDelBorrador, etiquetaNivel, fechaCorta, graciaDe, requiereConfirmarBloqueo, resumenExcepcion,
  textoSeBloquearia, tonoNivel,
} from '../formatPolitica'
import { useGuardarPolitica, usePoliticaCobros, useSimularBloqueo } from '../hooks'
import { Aviso } from './Aviso'
import { ConfirmarBloqueoModal } from './ConfirmarBloqueoModal'
import { ExcepcionPoliticaModal } from './ExcepcionPoliticaModal'

export function AvisosBloqueoTab() {
  const { data, error, loading, reload } = usePoliticaCobros()
  // Solo el id de la empresa que se edita: el modal recibe su fila de AHORA (con la excepción recién guardada), no una copia vieja.
  const [empresaId, setEmpresaId] = useState<number | null>(null)

  if (loading) return <Card noPad><LoadingState rows={4} /></Card>
  if (!data) return <ErrorState title="No se pudieron cargar los ajustes del aviso y del bloqueo" onRetry={reload}>{error}</ErrorState>
  const empresa = data.empresas.find((e) => e.id === empresaId) ?? null

  return (
    <>
      {/* La clave es lo guardado: al llegar lo recién guardado (o lo que cambió otra persona) el formulario vuelve a empezar desde ahí. */}
      <AjustesGenerales key={JSON.stringify(data.general)} general={data.general} />

      <Card
        title={`Empresas (hoy ${fechaCorta(data.hoy)})`} noPad
        sub="El nivel de pago de cada empresa tipo app, desde cuándo se la bloquearía y, si la tiene, su excepción. Una excepción cambia lo general solo para esa empresa."
      >
        {data.empresas.length === 0 ? (
          <EmptyState icon="inbox" title="Todavía no hay empresas tipo app">Aquí salen las empresas tipo app; las de integración no llevan aviso ni bloqueo.</EmptyState>
        ) : (
          <TblWrap>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Empresa</th><th className="pl-1">Ambiente</th><th>Vence</th><th>Nivel</th><th>Se bloquearía</th><th>Excepción</th><th style={{ width: 130 }}></th>
                </tr>
              </thead>
              <tbody>
                {data.empresas.map((e) => {
                  const detalle = detalleNivel(e)
                  return (
                    <tr key={e.id}>
                      <td>
                        <span className="cell-main celda-texto" title={e.nombre}>{e.nombre}</span>
                        {!e.activo && <div className="cell-sub">Inactiva</div>}
                      </td>
                      <td className="pl-1">{etiquetaAmbiente(e.ambiente) ?? 'Producción'}</td>
                      <td>{fechaCorta(e.vence, data.hoy)}</td>
                      <td>
                        <Badge tone={tonoNivel(e.nivel)} dot>{etiquetaNivel(e.nivel)}</Badge>
                        {detalle && <div className="cell-sub">{detalle}</div>}
                      </td>
                      <td>{textoSeBloquearia(e, data.hoy)}</td>
                      <td>
                        {resumenExcepcion(e.excepcion, data.hoy)}
                        {e.excepcion?.motivo && (
                          <div className="cell-sub"><span className="celda-texto" title={e.excepcion.motivo}>{e.excepcion.motivo}</span></div>
                        )}
                      </td>
                      <td>
                        <span className="row" style={{ justifyContent: 'flex-end' }}>
                          <Btn variant="secondary" size="sm" onClick={() => setEmpresaId(e.id)}>Excepción…</Btn>
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </TblWrap>
        )}
      </Card>

      {empresa && <ExcepcionPoliticaModal key={empresa.id} empresa={empresa} hoy={data.hoy} onCerrar={() => setEmpresaId(null)} />}
    </>
  )
}

/**
 * Lo general: el aviso (el banner) y el bloqueo de la emisión, en UN formulario con UN Guardar, para que lo que se escribe en una tarjeta no se pierda al
 * guardar la otra. Solo se manda lo que cambió. Encender el bloqueo (o acortar sus días de gracia) pide antes una confirmación que dice a quién dejaría
 * sin poder emitir ahora mismo: el servidor lo calcula con una simulación que no guarda nada, y el PUT espera a que se confirme.
 */
function AjustesGenerales({ general }: { general: PoliticaGeneral }) {
  const guardar = useGuardarPolitica()
  const simular = useSimularBloqueo()
  const [borrador, setBorrador] = useState(() => borradorDeGeneral(general))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // Los nombres de las empresas que quedarían sin poder emitir, mientras se espera la confirmación; null si no se está confirmando nada.
  const [porConfirmar, setPorConfirmar] = useState<string[] | null>(null)
  const estado = estadoDelBorrador(general, borrador)

  // El único lugar donde se guarda: Guardar, si no hace falta confirmar nada, o Confirmar en el modal.
  const guardarAhora = useAccionUnica(async () => {
    setError(null)
    setSaving(true)
    try {
      await guardar.mutateAsync(estado.cambios)
      toast.success('Ajustes guardados. Las empresas ven el cambio en unos minutos.')
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudieron guardar los ajustes.')
    } finally {
      setSaving(false)
      setPorConfirmar(null)
    }
  })

  const enviar = useAccionUnica(async () => {
    if (!estado.puedeGuardar) return
    const gracia = graciaDe(borrador.gracia) ?? general.bloqueo_dias_gracia
    if (!requiereConfirmarBloqueo(general, { bloqueo_activo: borrador.bloqueoActivo, bloqueo_dias_gracia: gracia })) {
      await guardarAhora()
      return
    }
    // El bloqueo va a empezar (o a adelantarse): a quién dejaría sin emitir ahora mismo con estos números. Es una lectura; no guarda nada.
    setError(null)
    try {
      const simulado = await simular.mutateAsync({ bloqueo_activo: true, dias_gracia: gracia })
      setPorConfirmar(empresasQueSeBloquean(simulado.empresas).map((e) => e.nombre))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo comprobar a quién dejaría sin emitir. El bloqueo no se guardó.')
    }
  })

  return (
    <>
      <Card
        title="Aviso de vencimiento"
        sub="Un banner dentro de la app de cada empresa tipo app mientras su suscripción esté por vencer o vencida. No se envía correo ni WhatsApp."
      >
        <div className="form-grid">
          <div className="field full">
            <div className="row gap-sm">
              <Switch on={borrador.activo} onChange={(activo) => setBorrador({ ...borrador, activo })} label="Mostrar el banner" />
              <span className="text-sm">Mostrar el banner</span>
            </div>
            {!borrador.activo && <div className="hint">Apagado, solo ven el banner las empresas con la excepción «Sí avisar».</div>}
          </div>
          <div className={'field' + (estado.errorDias ? ' field-error' : '')}>
            <label className="label" htmlFor="aviso-dias">Días antes del vencimiento</label>
            <input
              id="aviso-dias" className="input" inputMode="numeric" maxLength={2} value={borrador.dias}
              onChange={(e) => setBorrador({ ...borrador, dias: e.target.value })}
            />
            {estado.errorDias
              ? <div className="err-msg">{estado.errorDias}</div>
              : <div className="hint">De {DIAS_ANTES_MIN} a {DIAS_ANTES_MAX}. El banner empieza a verse esos días antes de que venza; una suscripción vencida se sigue mostrando hasta que se pague.</div>}
          </div>
          <div className="field full">
            <label className="label" htmlFor="aviso-texto">Texto del aviso <span className="opt">(opcional)</span></label>
            <textarea
              id="aviso-texto" className="textarea" rows={3} value={borrador.texto} maxLength={MAX_TEXTO_AVISO}
              placeholder={TEXTO_AVISO_POR_DEFECTO} onChange={(e) => setBorrador({ ...borrador, texto: e.target.value })}
            />
            <div className="hint">Vacío usa el texto por defecto: «{TEXTO_AVISO_POR_DEFECTO}». Estos marcadores se sustituyen:</div>
            <ul className="text-xs muted-3" style={{ margin: '4px 0 0', paddingLeft: 18 }}>
              {MARCADORES_AVISO.map((m) => <li key={m.marcador}><code>{m.marcador}</code>: {m.significa}.</li>)}
            </ul>
          </div>
        </div>
      </Card>

      <Card
        title="Bloqueo de la emisión"
        sub="Si una empresa tipo app no paga, deja de poder emitir comprobantes electrónicos nuevos. Viene apagado: antes de encenderlo se te dice a quién bloquearía."
      >
        <div className="form-grid">
          <div className="field full">
            <div className="row gap-sm">
              <Switch on={borrador.bloqueoActivo} onChange={(bloqueoActivo) => setBorrador({ ...borrador, bloqueoActivo })} label="Bloquear la emisión si no se paga" />
              <span className="text-sm">Bloquear la emisión si no se paga</span>
            </div>
            {!borrador.bloqueoActivo && <div className="hint">Apagado, solo se bloquea a las empresas con «Siempre» en Bloquear (en su excepción).</div>}
          </div>
          <div className={'field' + (estado.errorGracia ? ' field-error' : '')}>
            <label className="label" htmlFor="bloqueo-gracia">Días de gracia</label>
            <input
              id="bloqueo-gracia" className="input" inputMode="numeric" maxLength={2} value={borrador.gracia}
              onChange={(e) => setBorrador({ ...borrador, gracia: e.target.value })}
            />
            {estado.errorGracia
              ? <div className="err-msg">{estado.errorGracia}</div>
              : <div className="hint">De {GRACIA_MIN} a {GRACIA_MAX}. El bloqueo empieza al día siguiente del último día de gracia. Solo en producción (ecf): las empresas en pruebas o certificación nunca se bloquean.</div>}
          </div>
          <div className="field full">
            <label className="label" htmlFor="bloqueo-texto">Mensaje de bloqueo <span className="opt">(opcional)</span></label>
            <textarea
              id="bloqueo-texto" className="textarea" rows={3} value={borrador.textoBloqueo} maxLength={MAX_TEXTO_BLOQUEO}
              placeholder={TEXTO_BLOQUEO_POR_DEFECTO} onChange={(e) => setBorrador({ ...borrador, textoBloqueo: e.target.value })}
            />
            <div className="hint">
              Es lo que lee quien intenta emitir y no puede, y lo que dice el banner rojo. Vacío usa el texto por defecto: «{TEXTO_BLOQUEO_POR_DEFECTO}». Se sustituyen los mismos marcadores que en el texto del aviso.
            </div>
          </div>
        </div>
      </Card>

      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <Btn variant="primary" icon="save" onClick={() => void enviar()} disabled={!estado.puedeGuardar || saving || simular.isPending}>
          {saving ? 'Guardando…' : simular.isPending ? 'Comprobando…' : 'Guardar'}
        </Btn>
      </div>

      {porConfirmar !== null && (
        <ConfirmarBloqueoModal
          nombres={porConfirmar}
          guardando={saving}
          onConfirmar={() => void guardarAhora()}
          onCerrar={() => setPorConfirmar(null)}
        />
      )}
    </>
  )
}
