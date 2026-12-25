import {
  type AplicarCambioA,
  cambiarHorarioSchema,
  type DiaYHora,
  type MatriculaDelHorario,
  type RespuestaCambioHorario,
} from '@aquagestion/contratos';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Aviso, CampoAreaTexto, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { formatearListaDeMeses, formatearMes } from '../../lib/fechas';
import {
  horarioCompleto,
  mismoHorario,
  quitarHoras,
  type SeleccionDeHorario,
  seleccionDeHorario,
  sinHorasLlenas,
} from '../horario/horario';
import { horasSinCupo } from '../horario/mensajes';
import { SelectorDeHorario } from '../horario/SelectorDeHorario';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { textoDeClase } from './campos';
import { useCambiarHorario, useHorarioDelAlumno } from './hooks';
import { esCambioDeHorarioSinSalida, mensajeDeCambioDeHorario } from './mensajes';

interface Propiedades {
  alumnoId: string;
  /** La matrícula tal como estaba al abrir; los cupos se leen de la lectura viva (`useHorarioDelAlumno`) si sigue en ella. */
  matricula: MatriculaDelHorario;
  alCerrar: () => void;
  /** Se llama cuando la API aceptó el cambio (con el resultado a la vista); la lista de alumnos la usa para volver a pedirse y avisar. */
  alCambiar?: (respuesta: RespuestaCambioHorario) => void;
}

interface Campos {
  motivo: string;
}

/** Las ocurrencias que quedan son menos que las clases que le quedan por usar al alumno: el aviso del criterio 42. */
export function quedanMenosOcurrenciasQueClases(respuesta: RespuestaCambioHorario): boolean {
  const { matricula } = respuesta;
  return matricula.ocurrenciasRestantes < matricula.clasesTotales - matricula.clasesUsadas;
}

/**
 * «Cambiar horario» de una matrícula (HU-03, RN-08; criterios 35, 36 y 42 de 010; 038b, criterios 27 y 42): parte del horario actual y se eligen los días y la
 * hora (o una por día) entre las `horasDelPlan` que da la API, y se pide el motivo (de 3 a 200 caracteres, queda en la auditoría). Lo que ya es su horario no
 * vuelve a pedir lugar, aunque la hora esté cerrada o llena. Los cupos, los estados y `ocurrenciasRestantes` los calcula la API: la web los muestra. No hay
 * clave de idempotencia (DT-16): repetir el mismo cambio no escribe nada; mientras el envío va en camino no se manda otro. No cambia el monto ni las clases
 * del mes: el aviso del final lo dice.
 */
export function DialogoCambiarHorario({ alumnoId, matricula: inicial, alCerrar, alCambiar }: Propiedades) {
  const horario = useHorarioDelAlumno(alumnoId);
  const viva = horario.data?.matriculas.find((candidata) => candidata.id === inicial.id) ?? inicial;
  const { plan, horasDelPlan } = viva;
  const actuales: DiaYHora[] = viva.clases.map(({ diaSemana, horaInicio }) => ({ diaSemana, horaInicio }));
  const [elegida, setElegida] = useState<SeleccionDeHorario>(() => seleccionDeHorario(inicial.clases, inicial.plan));
  const [sinCupo, setSinCupo] = useState<DiaYHora[]>([]);
  // «Solo este mes» o «Este mes y los siguientes» (039, criterio 42; P-5).
  const [aplicarA, setAplicarA] = useState<AplicarCambioA>('SOLO_ESTE_MES');
  const [hecho, setHecho] = useState<RespuestaCambioHorario | null>(null);
  const enCurso = useRef(false);
  const cambiar = useCambiarHorario(alumnoId);
  useAlPerderSesion(cambiar.error, horario.error);
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<Campos>({
    defaultValues: { motivo: '' },
  });
  const pendiente = cambiar.isPending;
  const sinSalida = cambiar.isError && esCambioDeHorarioSinSalida(cambiar.error);
  // Si una hora dejó de tener lugar al volver a leer, no cuenta como elegida.
  const seleccion = sinHorasLlenas(elegida, plan, horasDelPlan, actuales).seleccion;
  const nuevo = horarioCompleto(seleccion, plan.vecesPorSemana);
  const siguientes = (horario.data?.matriculas ?? []).filter((otra) => otra.mes > inicial.mes);
  const enAdelante = aplicarA === 'DESDE_ESTE_MES' && siguientes.length > 0;
  // Con «los siguientes», basta que alguno de esos meses tenga otro horario para que haya algo que cambiar.
  const igualAlActual =
    nuevo !== null &&
    mismoHorario(nuevo, inicial.clases) &&
    (!enAdelante || siguientes.every((otra) => mismoHorario(nuevo, otra.clases)));
  // Días u horas del horario actual que el plan de hoy ya no permite: no se pueden conservar.
  const fueraDelPlan = inicial.clases.some(
    (fila) => !plan.diasPermitidos.includes(fila.diaSemana) || !plan.franjasPermitidas.includes(fila.horaInicio),
  );

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const elegir = (nueva: SeleccionDeHorario) => {
    setElegida(nueva);
    setSinCupo([]);
    cambiar.reset();
  };

  const alEnviar = (campos: Campos) => {
    // Dos envíos en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || pendiente || nuevo === null) return;
    const validado = cambiarHorarioSchema.safeParse({
      horario: nuevo,
      motivo: campos.motivo,
      ...(enAdelante ? { aplicarA: 'DESDE_ESTE_MES' } : {}),
    });
    if (!validado.success) {
      for (const problema of validado.error.issues) {
        if (problema.path[0] === 'motivo') {
          setError('motivo', { message: problema.message });
          return;
        }
      }
      return;
    }
    enCurso.current = true;
    setSinCupo([]);
    cambiar.mutate(
      { matriculaId: inicial.id, datos: validado.data },
      {
        onSuccess: (respuesta) => {
          setHecho(respuesta);
          alCambiar?.(respuesta);
        },
        onError: (falla) => {
          // Las horas que se llenaron se marcan y se quitan de lo elegido: la lectura ya se volvió a pedir.
          const llenas = horasSinCupo(falla);
          if (llenas.length > 0) {
            setSinCupo(llenas);
            setElegida((anterior) => quitarHoras(anterior, llenas));
          }
          for (const { campo, mensaje } of erroresPorCampo(falla)) {
            if (campo === 'motivo') setError('motivo', { message: mensaje });
          }
        },
        onSettled: () => {
          enCurso.current = false;
        },
      },
    );
  };

  if (hecho) return <ResultadoDelCambio respuesta={hecho} alCerrar={alCerrar} />;

  const errorGeneral =
    cambiar.isError &&
    !esErrorDeApi(cambiar.error, 401) &&
    !esErrorDeCambioDeSesion(cambiar.error) &&
    erroresPorCampo(cambiar.error).length === 0;

  return (
    <Modal titulo="Cambiar horario" alCerrar={cerrar} ancho="amplio">
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="tabular-nums text-pizarra">
          Mensualidad de <strong className="text-noche">{formatearMes(inicial.mes)}</strong> · {plan.nombre}
        </p>
        <p className="text-sm tabular-nums text-pizarra">
          Horario actual: {inicial.clases.map((clase) => textoDeClase(clase)).join(' · ')}.
        </p>
        <Aviso>
          El cambio rige desde ahora: no cambia el monto cobrado ni las clases de la mensualidad. Una clase nueva de hoy
          solo cuenta si todavía no empezó.
        </Aviso>
        {fueraDelPlan ? (
          <p className="text-sm font-medium text-atencion">
            Su horario actual tiene días u horas que este plan ya no permite: elige otros.
          </p>
        ) : null}

        <fieldset disabled={pendiente || sinSalida} className="min-w-0 space-y-4">
          <SelectorDeHorario
            plan={plan}
            horas={horasDelPlan}
            seleccion={seleccion}
            alCambiar={elegir}
            permiteDistintas
            actuales={actuales}
            sinCupo={sinCupo}
          />

          {siguientes.length > 0 ? (
            <fieldset className="min-w-0 space-y-2">
              <legend className="text-etiqueta font-semibold text-noche">¿Para qué meses?</legend>
              {(
                [
                  ['SOLO_ESTE_MES', 'Solo este mes'],
                  ['DESDE_ESTE_MES', 'Este mes y los siguientes ya pagados'],
                ] as const
              ).map(([valor, texto]) => (
                <label
                  key={valor}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control border border-borde-suave bg-superficie p-3 text-base text-noche has-[:checked]:border-aqua-profundo has-[:checked]:bg-estado-aqua-fondo"
                >
                  <input
                    type="radio"
                    name="aplicar-a"
                    value={valor}
                    checked={aplicarA === valor}
                    onChange={() => {
                      setAplicarA(valor);
                      cambiar.reset();
                    }}
                    className="size-5 shrink-0 accent-aqua-profundo"
                  />
                  <span>{texto}</span>
                </label>
              ))}
              {enAdelante ? (
                <p className="text-sm tabular-nums text-pizarra">
                  También cambia {formatearListaDeMeses(siguientes.map((otra) => otra.mes).sort())}. Si en alguno no hay
                  lugar, no cambia ninguno.
                </p>
              ) : null}
            </fieldset>
          ) : null}

          <CampoAreaTexto
            etiqueta="Motivo"
            ayuda="De 3 a 200 caracteres. Queda en la auditoría. Por ejemplo: «El alumno cambió de turno en el colegio»."
            error={formState.errors.motivo?.message}
            {...register('motivo', { onChange: () => clearErrors('motivo') })}
          />
        </fieldset>

        {horario.isError && !esErrorDeApi(horario.error, 401) ? (
          <Alerta>No pudimos actualizar los cupos. Lo que ves puede estar desactualizado.</Alerta>
        ) : null}
        {errorGeneral ? <Alerta>{mensajeDeCambioDeHorario(cambiar.error)}</Alerta> : null}
        {igualAlActual ? (
          <p className="text-sm text-pizarra">Elige otros días u otra hora para cambiar el horario.</p>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button
            type="submit"
            disabled={pendiente || sinSalida || nuevo === null || igualAlActual}
            className={ESTILO_BOTON.primario}
          >
            {pendiente ? 'Guardando…' : 'Cambiar horario'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ResultadoDelCambio({ respuesta, alCerrar }: { respuesta: RespuestaCambioHorario; alCerrar: () => void }) {
  const { matricula } = respuesta;
  const restantes = matricula.clasesTotales - matricula.clasesUsadas;
  return (
    <Modal titulo="Horario cambiado" alCerrar={alCerrar}>
      <div className="mt-2 space-y-4">
        <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
          {(respuesta.mesesCambiados?.length ?? 0) > 1
            ? `Se cambió el horario de ${formatearListaDeMeses(respuesta.mesesCambiados ?? [])}.`
            : `Se cambió el horario de la mensualidad de ${formatearMes(matricula.mes)}.`}
        </p>
        <p className="tabular-nums text-noche">
          Horario nuevo: {matricula.clases.map((clase) => textoDeClase(clase)).join(' · ')}.
        </p>
        {quedanMenosOcurrenciasQueClases(respuesta) ? (
          <Aviso>
            Con el nuevo horario solo quedan {matricula.ocurrenciasRestantes}{' '}
            {matricula.ocurrenciasRestantes === 1 ? 'clase' : 'clases'} en {formatearMes(matricula.mes)}, y al alumno le
            quedan {restantes} por usar. Las que no alcance a usar se pierden al cerrar el mes.
          </Aviso>
        ) : (
          <p className="text-sm tabular-nums text-pizarra">
            Quedan {matricula.ocurrenciasRestantes} {matricula.ocurrenciasRestantes === 1 ? 'clase' : 'clases'} del
            nuevo horario en {formatearMes(matricula.mes)}; al alumno le quedan {restantes} por usar.
          </p>
        )}
        <div className="flex justify-end">
          <button type="button" onClick={alCerrar} className={ESTILO_BOTON.primario}>
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  );
}
