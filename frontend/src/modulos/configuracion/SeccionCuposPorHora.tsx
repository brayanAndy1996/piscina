import {
  type CupoDeHora,
  type CuposPorHora,
  detallesCupoMenorSchema,
  type DetallesCupoMenor,
  type GuardarCuposPorHora,
  guardarCuposPorHoraSchema,
  horaBloqueSchema,
} from '@aquagestion/contratos';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { numeroODeTexto } from '../../lib/numeros';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useCuposPorHora, useGuardarCuposPorHora } from './hooks';

export const AYUDA_DE_LOS_CUPOS =
  'El cupo es de toda la piscina en esa hora, igual de lunes a sábado, para todos los niveles y planes. Una hora sin cupo está cerrada.';

/** La dirección que lleva a esta sección desde los avisos de «falta escribir los cupos». */
export const ANCLA_DE_CUPOS = 'cupos-por-hora';

/**
 * «Cupos por hora» (038b, criterio 40; D-43 punto 9): una fila por hora de 06:00 a 21:00 con su cupo (vacío = cerrada) y sus inscritos. Se guardan solo
 * las horas que cambiaron. Si el cupo nuevo es menor que los inscritos, la API responde `CUPO_MENOR_QUE_INSCRITOS` y se pide confirmar.
 */
export function SeccionCuposPorHora() {
  const consulta = useCuposPorHora();
  useAlPerderSesion(consulta.error);
  const { hash } = useLocation();
  const seccion = useRef<HTMLElement>(null);
  const lista = consulta.data !== undefined;
  useEffect(() => {
    if (hash === `#${ANCLA_DE_CUPOS}` && lista) seccion.current?.scrollIntoView?.({ block: 'start' });
  }, [hash, lista]);

  return (
    <section
      ref={seccion}
      id={ANCLA_DE_CUPOS}
      aria-labelledby="titulo-de-cupos"
      className="seccion scroll-mt-4 space-y-4 p-4 sm:p-6"
    >
      <div>
        <h2 id="titulo-de-cupos" className="titulo-seccion">
          Cupos por hora
        </h2>
        <p className="text-sm text-pizarra">{AYUDA_DE_LOS_CUPOS}</p>
      </div>
      {consulta.data ? (
        <TablaDeCupos cupos={consulta.data} />
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-2">
            <Alerta>No pudimos cargar los cupos. {mensajeGeneral(consulta.error)}</Alerta>
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
              Reintentar
            </button>
          </div>
        )
      ) : (
        <Cargando texto="Cargando los cupos…" variante="linea" textoVisible />
      )}
    </section>
  );
}

function textoDelCupo(cupo: number | null): string {
  return cupo === null ? '' : String(cupo);
}

interface PorConfirmar {
  cuerpo: GuardarCuposPorHora;
  horas: DetallesCupoMenor['horas'];
}

function TablaDeCupos({ cupos }: { cupos: CuposPorHora }) {
  // Solo lo que la persona escribió: lo demás se ve con lo último que llegó del servidor, así nunca se envía un valor viejo que no tocó.
  const [escritos, setEscritos] = useState<Record<string, string>>({});
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [porConfirmar, setPorConfirmar] = useState<PorConfirmar | null>(null);
  const [guardado, setGuardado] = useState(false);
  const enCurso = useRef(false);
  const guardar = useGuardarCuposPorHora();
  useAlPerderSesion(guardar.error);
  const pendiente = guardar.isPending;

  const valorDe = (fila: CupoDeHora) => escritos[fila.horaInicio] ?? textoDelCupo(fila.cupo);
  const cambiadas = cupos.cupos.filter((fila) => valorDe(fila).trim() !== textoDelCupo(fila.cupo));

  const escribir = (hora: string, texto: string) => {
    setEscritos((antes) => ({ ...antes, [hora]: texto }));
    setErrores((antes) => Object.fromEntries(Object.entries(antes).filter(([clave]) => clave !== hora)));
    setGuardado(false);
    guardar.reset();
  };

  const enviar = (cuerpo: GuardarCuposPorHora) => {
    if (enCurso.current || pendiente) return;
    enCurso.current = true;
    guardar.mutate(cuerpo, {
      onSuccess: () => {
        setEscritos({});
        setPorConfirmar(null);
        setGuardado(true);
      },
      onError: (error) => {
        if (esErrorDeApi(error, 409, 'CUPO_MENOR_QUE_INSCRITOS')) {
          const detalles = detallesCupoMenorSchema.safeParse(error.detalles);
          if (detalles.success) {
            setPorConfirmar({ cuerpo, horas: detalles.data.horas });
            return;
          }
        }
        setPorConfirmar(null);
        const delServidor: Record<string, string> = {};
        for (const { campo, mensaje } of erroresPorCampo(error)) {
          const posicion = /^cupos\.(\d+)\./.exec(campo)?.[1];
          const hora = posicion === undefined ? undefined : cuerpo.cupos[Number(posicion)]?.horaInicio;
          if (hora) delServidor[hora] = mensaje;
        }
        setErrores(delServidor);
      },
      onSettled: () => {
        enCurso.current = false;
      },
    });
  };

  const alEnviar = (evento: FormEvent) => {
    evento.preventDefault();
    if (cambiadas.length === 0) return;
    setGuardado(false);
    const filas = cambiadas.map((fila) => ({
      horaInicio: horaBloqueSchema.parse(fila.horaInicio),
      cupo: valorDe(fila).trim() === '' ? null : numeroODeTexto(valorDe(fila)),
    }));
    const validado = guardarCuposPorHoraSchema.safeParse({ cupos: filas });
    if (!validado.success) {
      const nuevos: Record<string, string> = {};
      for (const problema of validado.error.issues) {
        const posicion = problema.path[1];
        const hora = typeof posicion === 'number' ? filas[posicion]?.horaInicio : undefined;
        if (hora) nuevos[hora] ??= problema.message;
      }
      setErrores(nuevos);
      return;
    }
    setErrores({});
    enviar(validado.data);
  };

  const errorGeneral =
    guardar.isError &&
    !esErrorDeApi(guardar.error, 401) &&
    !esErrorDeCambioDeSesion(guardar.error) &&
    !esErrorDeApi(guardar.error, 409, 'CUPO_MENOR_QUE_INSCRITOS') &&
    Object.keys(errores).length === 0;

  return (
    <form noValidate onSubmit={alEnviar} className="space-y-4">
      <table className="w-full table-fixed border-collapse text-left">
        <caption className="sr-only">Cupo de la piscina en cada hora y cuántos inscritos tiene</caption>
        <thead>
          <tr className="border-b border-separador text-etiqueta text-pizarra">
            <th scope="col" className="w-[38%] py-2 pr-2 font-semibold">
              Hora
            </th>
            <th scope="col" className="w-[40%] px-2 py-2 font-semibold">
              Cupo
            </th>
            <th scope="col" className="py-2 pl-2 text-right font-semibold">
              Inscritos
            </th>
          </tr>
        </thead>
        <tbody>
          {cupos.cupos.map((fila) => {
            const valor = valorDe(fila);
            const error = errores[fila.horaInicio];
            const idDelCampo = `cupo-${fila.horaInicio}`;
            return (
              <tr key={fila.horaInicio} className="border-b border-separador align-top last:border-b-0">
                <th scope="row" className="py-3.5 pr-2 text-sm font-medium tabular-nums text-noche">
                  <label htmlFor={idDelCampo}>
                    <span className="sr-only">Cupo de </span>
                    {fila.horaInicio} a {fila.horaFin}
                  </label>
                </th>
                <td className="px-2 py-1.5">
                  <input
                    id={idDelCampo}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="Cerrada"
                    disabled={pendiente}
                    value={valor}
                    onChange={(evento) => escribir(fila.horaInicio, evento.target.value)}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${idDelCampo}-error` : undefined}
                    className={`min-h-11 w-full min-w-0 rounded-control border bg-superficie px-3 text-base tabular-nums text-noche focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo ${error ? 'border-error' : 'border-borde-suave'}`}
                  />
                  {error ? (
                    <p id={`${idDelCampo}-error`} role="alert" className="mt-1 text-etiqueta font-medium text-error">
                      {error}
                    </p>
                  ) : null}
                </td>
                <td className="py-3.5 pl-2 text-right text-sm tabular-nums text-noche">{fila.inscritos}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {guardado ? (
        <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
          Cupos guardados.
        </p>
      ) : null}
      {errorGeneral ? <Alerta>{mensajeGeneral(guardar.error)}</Alerta> : null}
      <div className="flex sm:justify-end">
        <button
          type="submit"
          disabled={cambiadas.length === 0 || pendiente}
          className={`${ESTILO_BOTON.primario} w-full sm:w-auto`}
        >
          {pendiente && porConfirmar === null ? 'Guardando…' : 'Guardar cupos'}
        </button>
      </div>

      {porConfirmar ? (
        <Modal titulo="El cupo es menor que los inscritos" alCerrar={() => !pendiente && setPorConfirmar(null)}>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-noche">
            {porConfirmar.horas.map((hora) => {
              const nuevo = porConfirmar.cuerpo.cupos.find((fila) => fila.horaInicio === hora.horaInicio)?.cupo;
              return (
                <li key={hora.horaInicio} className="tabular-nums">
                  {hora.horaInicio}: {hora.inscritos} {hora.inscritos === 1 ? 'inscrito' : 'inscritos'} y{' '}
                  {nuevo === null || nuevo === undefined ? 'la quieres cerrar' : `quieres dejar ${nuevo}`}.
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-pizarra">Nadie pierde su lugar; no entrarán nuevos hasta que se libere cupo.</p>
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setPorConfirmar(null)}
              disabled={pendiente}
              className={ESTILO_BOTON.secundario}
            >
              Volver
            </button>
            <button
              type="button"
              onClick={() => enviar({ ...porConfirmar.cuerpo, confirmarCupoMenor: true })}
              disabled={pendiente}
              className={ESTILO_BOTON.primario}
            >
              {pendiente ? 'Guardando…' : 'Confirmar'}
            </button>
          </div>
        </Modal>
      ) : null}
    </form>
  );
}
