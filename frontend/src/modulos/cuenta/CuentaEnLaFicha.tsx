import type { CuentaDelAlumno } from '@aquagestion/contratos';
import { esErrorDeApi } from '../../api/cliente';
import { Cargando, Insignia } from '../../componentes/ui';
import { formatearFechaCalendario } from '../../lib/fechas';
import { useAlPerderSesion } from '../sesion/hooks';
import { useCuentaDelAlumno } from './hooks';
import { ReactivarCuenta } from './ReactivarCuenta';

/** El estado de la cuenta en una palabra y lo que significa, para recepción. Las fechas las da la API. */
function Resumen({ cuenta }: { cuenta: CuentaDelAlumno }) {
  const { estado, bloqueaEl, bloqueadaDesde, diasParaBloqueo, puedeReactivar } = cuenta;
  const seBloqueara = bloqueaEl ? ` Se bloqueará el ${formatearFechaCalendario(bloqueaEl)} si no paga.` : '';

  if (estado === 'BLOQUEADA') {
    return (
      <>
        <p>
          <Insignia color="rojo">Bloqueada por falta de pago</Insignia>
        </p>
        <p className="text-noche">
          {bloqueadaDesde ? `Bloqueada desde el ${formatearFechaCalendario(bloqueadaDesde)}. ` : ''}
          {puedeReactivar
            ? 'Ya pagó: puedes reactivar su cuenta.'
            : 'Se podrá reactivar cuando tenga un pago confirmado.'}
        </p>
      </>
    );
  }
  if (estado === 'EN_REVISION') {
    return (
      <>
        <p>
          <Insignia color="azul">Pago en revisión</Insignia>
        </p>
        <p className="text-noche">La cuenta sigue abierta mientras se revisa su pago.</p>
      </>
    );
  }
  if (estado === 'RENUEVA' || estado === 'POR_BLOQUEAR') {
    return (
      <>
        <p>
          <Insignia color={estado === 'RENUEVA' ? 'ambar' : 'rojo'}>
            {estado === 'RENUEVA'
              ? 'Con aviso de renovación'
              : diasParaBloqueo === 1
                ? 'Se bloquea mañana'
                : `Se bloquea en ${diasParaBloqueo} días`}
          </Insignia>
        </p>
        <p className="text-noche">La cuenta está abierta.{seBloqueara}</p>
      </>
    );
  }
  return (
    <p>
      <Insignia color="verde">Sin avisos</Insignia>
    </p>
  );
}

/** «Estado de la cuenta» en la sección «Mensualidad» de la ficha, con «Reactivar cuenta» cuando se puede (043a, criterio 20 b). */
export function CuentaEnLaFicha({ alumnoId }: { alumnoId: string }) {
  const consulta = useCuentaDelAlumno(alumnoId);
  useAlPerderSesion(consulta.error);
  const cuenta = consulta.data;

  return (
    <div className="space-y-1">
      <p className="text-etiqueta font-semibold text-pizarra">Estado de la cuenta</p>
      {cuenta ? (
        <div className="space-y-2">
          <Resumen cuenta={cuenta} />
          <ReactivarCuenta alumnoId={alumnoId} puedeReactivar={cuenta.puedeReactivar} />
        </div>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <p className="text-pizarra">No pudimos consultar el estado de la cuenta.</p>
        )
      ) : (
        <Cargando texto="Consultando la cuenta…" variante="linea" textoVisible />
      )}
    </div>
  );
}
