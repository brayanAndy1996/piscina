import { cambiarPermisoSinPagoSchema, type PermisoSinPago } from '@aquagestion/contratos';
import { type FormEvent, useRef, useState } from 'react';
import { esErrorDeApi } from '../../../api/cliente';
import { Alerta, CampoTexto, ESTILO_BOTON, Modal } from '../../../componentes/ui';
import { formatearFechaCalendario, mesActualEnLima, ultimoDiaDelMes } from '../../../lib/fechas';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../../sesion/hooks';
import { useCambiarPermisoSinPago, useQuitarPermisoSinPago } from './hooks';
import { mensajeDePermiso, usadasDeTopeMenor } from './mensajes';

/** Errores que ya se dicen en otro lado: la sesión que se perdió lleva a ingresar. */
function seMuestra(error: unknown): boolean {
  return !esErrorDeApi(error, 401) && !esErrorDeCambioDeSesion(error);
}

/**
 * «¿Cuántas clases?» (043b, criterios 23 y 38): crea o cambia el permiso del mes en curso. Dice hasta cuándo vale. La API decide si se puede; aquí
 * solo se comprueba que sea un número de 1 a 31.
 */
export function DialogoPermisoSinPago({
  alumnoId,
  topeActual,
  bloqueada,
  alCerrar,
  alGuardar,
}: {
  alumnoId: string;
  /** El tope del permiso que se cambia, o `null` si se crea. */
  topeActual: number | null;
  bloqueada: boolean;
  alCerrar: () => void;
  alGuardar: (permiso: PermisoSinPago) => void;
}) {
  const cambiar = useCambiarPermisoSinPago(alumnoId);
  useAlPerderSesion(cambiar.error);
  const [texto, setTexto] = useState(topeActual === null ? '' : String(topeActual));
  const [errorDeCampo, setErrorDeCampo] = useState<string | undefined>(undefined);
  const enCurso = useRef(false);
  const pendiente = cambiar.isPending;
  const hasta = formatearFechaCalendario(ultimoDiaDelMes(mesActualEnLima()));

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const enviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (enCurso.current) return;
    const limpio = texto.trim();
    const datos = cambiarPermisoSinPagoSchema.safeParse({ tope: /^[0-9]+$/.test(limpio) ? Number(limpio) : NaN });
    if (!datos.success) {
      setErrorDeCampo(datos.error.issues[0]?.message);
      return;
    }
    setErrorDeCampo(undefined);
    enCurso.current = true;
    cambiar.mutate(datos.data.tope, {
      onSuccess: alGuardar,
      onSettled: () => {
        enCurso.current = false;
      },
    });
  };

  const falloDeTope = cambiar.isError && usadasDeTopeMenor(cambiar.error) !== null;
  const errorGeneral = cambiar.isError && !falloDeTope && seMuestra(cambiar.error);

  return (
    <Modal titulo={topeActual === null ? 'Permitir asistir sin pago' : 'Cambiar el permiso'} alCerrar={cerrar}>
      <form onSubmit={enviar} noValidate className="mt-2 space-y-4">
        <p className="text-pizarra">
          Vale hasta el <strong className="tabular-nums text-noche">{hasta}</strong>. Puede venir en su horario de
          siempre si queda lugar, y las clases se descuentan de este mes si lo paga.
        </p>
        {bloqueada ? (
          <p className="text-sm font-semibold text-atencion">
            Su cuenta está bloqueada: se abre mientras dure el permiso.
          </p>
        ) : null}
        <CampoTexto
          etiqueta="¿Cuántas clases?"
          type="number"
          inputMode="numeric"
          min={1}
          max={31}
          value={texto}
          onChange={(evento) => {
            setTexto(evento.target.value);
            setErrorDeCampo(undefined);
            cambiar.reset();
          }}
          error={errorDeCampo ?? (falloDeTope ? mensajeDePermiso(cambiar.error) : undefined)}
        />
        {errorGeneral ? <Alerta>{mensajeDePermiso(cambiar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            Volver
          </button>
          <button type="submit" disabled={pendiente} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Guardando…' : topeActual === null ? 'Permitir' : 'Guardar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** «Quitar» (043b, criterio 24): pide confirmación, porque deja de valer al instante y la cuenta puede volver a bloquearse. */
export function DialogoQuitarPermiso({
  alumnoId,
  alCerrar,
  alQuitar,
}: {
  alumnoId: string;
  alCerrar: () => void;
  alQuitar: (retirado: boolean) => void;
}) {
  const quitar = useQuitarPermisoSinPago(alumnoId);
  useAlPerderSesion(quitar.error);
  const enCurso = useRef(false);
  const pendiente = quitar.isPending;

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const confirmar = () => {
    if (enCurso.current) return;
    enCurso.current = true;
    quitar.mutate(undefined, {
      onSuccess: ({ retirado }) => alQuitar(retirado),
      onSettled: () => {
        enCurso.current = false;
      },
    });
  };

  return (
    <Modal titulo="¿Quitar el permiso?" alCerrar={cerrar}>
      <div className="mt-2 space-y-4">
        <p className="text-pizarra">
          Deja de valer desde ahora y lo que ya asistió se conserva. Si ya venció su plazo para pagar, su cuenta vuelve
          a bloquearse.
        </p>
        {quitar.isError && seMuestra(quitar.error) ? <Alerta>{mensajeDePermiso(quitar.error)}</Alerta> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            Volver
          </button>
          <button type="button" onClick={confirmar} disabled={pendiente} className={ESTILO_BOTON.peligro}>
            {pendiente ? 'Quitando…' : 'Quitar el permiso'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
