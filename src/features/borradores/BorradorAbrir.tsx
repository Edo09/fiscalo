// Abre un borrador guardado en este equipo en el formulario de su documento. Lo lee UNA vez, al montarse: los formularios
// toman su borrador solo al montarse (después sus líneas son estado propio) y App monta cada borrador con su propia `key`
// (claveBorrador). Si el borrador ya no está (lo eliminaron en otra pestaña, o ya se creó el documento) lo dice y vuelve.
import { useState, type ReactNode } from 'react'
import { Btn, Card, EmptyState, PageHead } from '@/components/ui'
import { TITLES, type Nav, type ViewId } from '@/config/navigation'
import { claveSesion, leerBorrador, type BorradorKind, type ContenidoDe } from '@/lib/borradores'
import { useSession } from '@/stores/auth'
import { almacenLocal, type BorradorAbierto } from './useBorradores'

export function BorradorAbrir<K extends BorradorKind>({ kind, id, nav, listado, children }: {
  kind: K
  id: string
  nav: Nav
  /** La lista del documento: adonde se vuelve si el borrador ya no existe. */
  listado: ViewId
  children: (abierto: BorradorAbierto<ContenidoDe<K>>) => ReactNode
}) {
  const { user } = useSession()
  const [abierto] = useState(() => {
    const b = leerBorrador(almacenLocal(), claveSesion(user), kind, id)
    return b === null ? null : { id: b.id, guardadoEn: b.guardadoEn, dia: b.dia, contenido: b.contenido }
  })

  if (abierto === null) {
    return (
      <div className="page">
        <PageHead title="Borrador" crumbs={[{ label: TITLES[listado], onClick: () => nav(listado) }]} />
        <Card>
          <EmptyState
            icon="file-text"
            title="Ese borrador ya no existe"
            action={
              <Btn type="button" variant="secondary" icon="arrow-left" onClick={() => nav(listado, null, { replace: true })}>
                Volver al listado
              </Btn>
            }
          >
            Puede que lo hayas eliminado en otra pestaña o que ya se haya creado el documento.
          </EmptyState>
        </Card>
      </div>
    )
  }
  return <>{children(abierto)}</>
}
