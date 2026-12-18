// ¿Esta empresa captura «Cargos y abonos» en la factura simple? (GET /api/branding →
// factura_simple_ajustes: las empresas de tipo app con la hoja de cotización «Ferretería».)
// Decide si la factura simple muestra el grupo, manda `ajustes` al guardar y suma los
// cargos al total. null mientras branding no responde o si falló: lo que depende de esto
// ni se muestra ni se manda (mismo criterio que useInventarioEstricto y usePosActivo).
//
// Misma consulta que el resto de la app (['branding']). La bandera sale de la hoja de
// cotización de la empresa, que solo se cambia por SQL, así que con la frescura normal
// basta; el API tiene la última palabra: a una empresa sin la hoja le responde 422 si
// recibe algún monto, y a una con la hoja no le importa si la pantalla lo ofrece o no.
import { getBranding } from '@/api'
import { FRESCURA } from '@/config/cache'
import { useApiQuery } from '@/hooks/useApiQuery'

export function useFacturaSimpleAjustes(): boolean | null {
  const { data } = useApiQuery(['branding'], getBranding, {
    staleTime: FRESCURA.NORMAL,
    refetchOnWindowFocus: true,
  })
  return data != null ? data.factura_simple_ajustes === true : null
}
