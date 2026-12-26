import { useEffect, useRef, useState } from 'react';
import { ESTILO_BOTON } from '../../../componentes/ui';
import { formatearFechaCalendario, mesActualEnLima, ultimoDiaDelMes } from '../../../lib/fechas';
import { useCuentaDelAlumno } from '../../cuenta/hooks';
import { DialogoPermisoSinPago, DialogoQuitarPermiso } from './DialogoPermisoSinPago';
import { textoDeCantidadDeClases } from './mensajes';

type Dialogo = 'PERMITIR' | 'CAMBIAR' | 'QUITAR';

/**
 * «Asistir sin pago» en «Mensualidad» de la ficha (043b, criterio 38): con el mes sin pagar, «Permitir asistir sin pago»; con un permiso, «Usó 1 de 4»,
 * «Cambiar» y «Quitar». El permiso sale de la cuenta del alumno. `disponible` es `false` si el mes está pagado o el alumno está inactivo; si cambia
 * con un diálogo abierto, el diálogo sigue para mostrar lo que respondió la API.
 */
export function PermisoSinPagoEnLaFicha({ alumnoId, disponible }: { alumnoId: string; disponible: boolean }) {
  const consulta = useCuentaDelAlumno(alumnoId);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const zonaDeHecho = useRef<HTMLParagraphElement>(null);
  const cuenta = consulta.data;
  const permiso = cuenta?.permiso;
  const hasta = formatearFechaCalendario(ultimoDiaDelMes(mesActualEnLima()));

  // Si el botón que abrió el diálogo ya no existe (el permiso cambió lo que se ve), el foco va al resultado y no se pierde.
  useEffect(() => {
    if (hecho !== null && (document.activeElement === null || document.activeElement === document.body)) {
      zonaDeHecho.current?.focus();
    }
  }, [hecho]);

  const abrir = (cual: Dialogo) => {
    setHecho(null);
    setDialogo(cual);
  };

  if (!cuenta || (!disponible && dialogo === null && hecho === null)) return null;

  return (
    <div className="space-y-2">
      <p className="text-etiqueta font-semibold text-pizarra">Asistir sin pago</p>
      {hecho ? (
        <p
          ref={zonaDeHecho}
          role="status"
          tabIndex={-1}
          className="rounded-control border border-exito/30 bg-exito-fondo px-3 py-2 text-sm font-semibold text-exito"
        >
          {hecho}
        </p>
      ) : null}
      {!disponible ? null : permiso ? (
        <div className="space-y-2">
          <p className="text-noche">
            <strong className="tabular-nums">
              Usó {permiso.usadas} de {permiso.tope}
            </strong>
            . Permiso vigente hasta el {hasta}.
          </p>
          {permiso.usadas >= permiso.tope ? (
            <p className="text-sm text-atencion">Ya usó todas: súbelo con «Cambiar» si puede seguir viniendo.</p>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              aria-label="Cambiar el permiso para asistir sin pago"
              onClick={() => abrir('CAMBIAR')}
              className={ESTILO_BOTON.secundario}
            >
              Cambiar
            </button>
            <button
              type="button"
              aria-label="Quitar el permiso para asistir sin pago"
              onClick={() => abrir('QUITAR')}
              className={ESTILO_BOTON.peligro}
            >
              Quitar
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-pizarra">
            Puede venir sin haber pagado este mes, con un número de clases y hasta el {hasta}.
          </p>
          <button
            type="button"
            onClick={() => abrir('PERMITIR')}
            className={`${ESTILO_BOTON.secundario} w-full sm:w-auto`}
          >
            Permitir asistir sin pago
          </button>
        </div>
      )}

      {dialogo === 'PERMITIR' || dialogo === 'CAMBIAR' ? (
        <DialogoPermisoSinPago
          alumnoId={alumnoId}
          topeActual={dialogo === 'CAMBIAR' ? (permiso?.tope ?? null) : null}
          bloqueada={cuenta.estado === 'BLOQUEADA'}
          alCerrar={() => setDialogo(null)}
          alGuardar={(guardado) => {
            setDialogo(null);
            setHecho(
              `Puede asistir sin pago hasta ${textoDeCantidadDeClases(guardado.tope)} y hasta el ${formatearFechaCalendario(guardado.vigenteHasta)}.`,
            );
          }}
        />
      ) : null}
      {dialogo === 'QUITAR' ? (
        <DialogoQuitarPermiso
          alumnoId={alumnoId}
          alCerrar={() => setDialogo(null)}
          alQuitar={(retirado) => {
            setDialogo(null);
            setHecho(retirado ? 'Se quitó el permiso.' : 'No había un permiso que quitar.');
          }}
        />
      ) : null}
    </div>
  );
}
