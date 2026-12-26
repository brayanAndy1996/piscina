import {
  cambiarNivelSchema,
  type DiaYHora,
  NIVELES,
  NOMBRE_NIVEL,
  type NivelNatacion,
  type OpcionesCambioDeNivel,
  type RespuestaCambiarNivel,
} from '@aquagestion/contratos';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  Aviso,
  CampoAreaTexto,
  CampoCasilla,
  CampoSelect,
  Cargando,
  ESTILO_BOTON,
  Modal,
} from '../../componentes/ui';
import { erroresPorCampo } from '../../lib/errores';
import { formatearListaDeMeses, formatearMes, mesActualEnLima } from '../../lib/fechas';
import {
  horarioCompleto,
  quitarHoras,
  type SeleccionDeHorario,
  seleccionDeHorario,
  SIN_SELECCION,
  sinHorasLlenas,
} from '../horario/horario';
import { horasSinCupo } from '../horario/mensajes';
import { SelectorDeHorario } from '../horario/SelectorDeHorario';
import { textoDeClase } from '../mensualidades/campos';
import { quedanMenosOcurrenciasQueClases } from '../mensualidades/DialogoCambiarHorario';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { useCambiarNivel, useOpcionesCambioDeNivel } from './hooks';
import { esCambioDeNivelSinSalida, mensajeDeCambioDeNivel, mensajeDeOpcionesDeNivel } from './mensajesCambioDeNivel';

interface Propiedades {
  alumnoId: string;
  nombre: string;
  /** El nivel general del alumno tal como lo vio quien abre el diálogo: va en el envío como control (`nivelActual`) y el nivel nuevo tiene que ser otro. */
  nivelActual: NivelNatacion;
  alCerrar: () => void;
  /** Se llama cuando la API aceptó el cambio (con el resultado a la vista); la lista de alumnos la usa para volver a pedirse y avisar. */
  alCambiar?: (respuesta: RespuestaCambiarNivel) => void;
  /** Si al terminar se vuelve a pedir la lista de alumnos. La fila de la lista lo apaga: al volver a pedirla, la fila (y este diálogo) podría desaparecer del filtro antes de leer el resultado; la fila la pide al cerrar. */
  refrescarLista?: boolean;
}

interface Campos {
  motivo: string;
}

interface Hecho {
  /** El nivel que tenía al abrir: el prop `nivelActual` cambia cuando la ficha o la lista se vuelven a pedir, y el resultado no debe leerlo. */
  nivelAnterior: NivelNatacion;
  respuesta: RespuestaCambiarNivel;
  hayRecomendacionPendiente: boolean;
  meses: MesesDelCambio;
}

/**
 * «Cambiar nivel» (lote 029, criterios 2.2 y 2.10; HU-03, HU-21, RN-11, RN-22): recepción cambia el nivel general de un alumno sin esperar una recomendación. Elige el nivel
 * nuevo y escribe el motivo (de 3 a 200 caracteres; queda en la auditoría). Con el nivel elegido pide a la API las opciones: para la primera mensualidad que se puede
 * cambiar, si su plan es para el nivel nuevo, ofrece cambiar también sus clases (con sus cupos, como «Cambiar horario»). Las del mes en curso no cambian solas; las de
 * los meses siguientes ya pagados pasan al nivel nuevo en sus mismos días y horas (039, criterio 43; 038, criterio 13), y el diálogo lo dice antes y después.
 * La API decide todo (qué plan aplica, qué cupos hay, si el nivel sigue siendo el que se vio) y lo cambia todo o nada; la web solo lo muestra. Mientras el envío va en camino
 * no se manda otro.
 */
export function DialogoCambiarNivel({
  alumnoId,
  nombre,
  nivelActual: nivelAlAbrir,
  alCerrar,
  alCambiar,
  refrescarLista = true,
}: Propiedades) {
  // Se congela al abrir: es el control optimista del envío y lo que dice el resultado, aunque la ficha o la lista se vuelvan a pedir con otro nivel.
  const [nivelActual] = useState(nivelAlAbrir);
  const [nivel, setNivel] = useState<NivelNatacion | ''>('');
  const [cambiarClases, setCambiarClases] = useState(false);
  const [elegida, setElegida] = useState<SeleccionDeHorario>(SIN_SELECCION);
  const [sinCupo, setSinCupo] = useState<DiaYHora[]>([]);
  const [hecho, setHecho] = useState<Hecho | null>(null);
  const [errorDeNivel, setErrorDeNivel] = useState<string | null>(null);
  const enCurso = useRef(false);
  const opciones = useOpcionesCambioDeNivel(alumnoId, hecho || nivel === '' ? null : nivel);
  const cambiar = useCambiarNivel(alumnoId, { refrescarLista });
  useAlPerderSesion(cambiar.error, opciones.error);
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<Campos>({
    defaultValues: { motivo: '' },
  });
  const pendiente = cambiar.isPending;
  const sinSalida = cambiar.isError && esCambioDeNivelSinSalida(cambiar.error);

  // Solo se usa la lectura del nivel que está elegido: la de otro nivel (o la de antes de elegirlo) no cuenta.
  const lectura: OpcionesCambioDeNivel | undefined = opciones.data?.nivel === nivel ? opciones.data : undefined;
  const primera = lectura?.matriculas[0];
  const otras = lectura?.matriculas.slice(1) ?? [];
  const ofreceClases = primera?.planAplica === true;
  // Si una hora dejó de tener lugar al volver a leer, no cuenta como elegida.
  const seleccion = primera
    ? sinHorasLlenas(elegida, primera.plan, primera.horasDelPlan, horarioActual(primera)).seleccion
    : elegida;
  const nuevo = primera ? horarioCompleto(seleccion, primera.plan.vecesPorSemana) : null;
  const conClases = cambiarClases && ofreceClases;
  const completa = !conClases || nuevo !== null;
  const textoDeLasClases = textoDeClasesTrasElCambio({
    meses: mesesDelCambio(lectura?.matriculas ?? []),
    nivel,
    mesElegido: conClases ? (primera?.mes ?? null) : null,
    hecho: false,
  });

  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  const elegirNivel = (valor: string) => {
    setNivel(NIVELES.find((candidato) => candidato === valor) ?? '');
    setCambiarClases(false);
    setElegida(SIN_SELECCION);
    setSinCupo([]);
    setErrorDeNivel(null);
    cambiar.reset();
  };

  const elegirHorario = (nueva: SeleccionDeHorario) => {
    setElegida(nueva);
    setSinCupo([]);
    cambiar.reset();
  };

  const alEnviar = (campos: Campos) => {
    // Dos envíos en el mismo paso, antes de que el botón se pinte desactivado: el segundo no envía nada.
    if (enCurso.current || pendiente || nivel === '' || !lectura || !completa) return;
    const validado = cambiarNivelSchema.safeParse({
      nivelActual,
      nivel,
      motivo: campos.motivo,
      ...(conClases && primera && nuevo ? { horario: { matriculaId: primera.id, horario: nuevo } } : {}),
    });
    if (!validado.success) {
      for (const problema of validado.error.issues) {
        if (problema.path[0] === 'motivo') setError('motivo', { message: problema.message });
        if (problema.path[0] === 'nivel') setErrorDeNivel(problema.message);
      }
      return;
    }
    enCurso.current = true;
    setSinCupo([]);
    const hayRecomendacionPendiente = lectura.recomendacionPendiente !== null;
    const meses = mesesDelCambio(lectura.matriculas);
    cambiar.mutate(validado.data, {
      onSuccess: (respuesta) => {
        setHecho({ respuesta, hayRecomendacionPendiente, meses, nivelAnterior: nivelActual });
        alCambiar?.(respuesta);
      },
      onError: (falla) => {
        // Las horas que se llenaron se marcan y se quitan de lo elegido: la lectura ya se volvió a pedir.
        const llenas = horasSinCupo(falla);
        if (llenas.length > 0) {
          setSinCupo(llenas);
          setElegida((anterior) => quitarHoras(anterior, llenas));
        }
        // Lo que se vio de las mensualidades ya no es lo que hay: se vuelve a elegir con la lectura nueva.
        if (
          esErrorDeApi(falla, 409, 'MATRICULA_NO_MODIFICABLE') ||
          esErrorDeApi(falla, 409, 'PLAN_NO_APLICA_AL_NIVEL')
        ) {
          setCambiarClases(false);
          setElegida(SIN_SELECCION);
        }
        for (const { campo, mensaje } of erroresPorCampo(falla)) {
          if (campo === 'motivo') setError('motivo', { message: mensaje });
        }
      },
      onSettled: () => {
        enCurso.current = false;
      },
    });
  };

  if (hecho) {
    return <ResultadoDelCambio nombre={nombre} hecho={hecho} alCerrar={alCerrar} />;
  }

  const errorGeneral =
    cambiar.isError &&
    !esErrorDeApi(cambiar.error, 401) &&
    !esErrorDeCambioDeSesion(cambiar.error) &&
    erroresPorCampo(cambiar.error).length === 0;

  return (
    <Modal titulo="Cambiar nivel" alCerrar={cerrar} ancho="amplio">
      <form onSubmit={(evento) => void handleSubmit(alEnviar)(evento)} noValidate className="mt-2 space-y-4">
        <p className="text-pizarra">
          Alumno: <strong className="break-words text-noche">{nombre}</strong> · Nivel actual:{' '}
          <strong className="text-noche">{NOMBRE_NIVEL[nivelActual]}</strong>
        </p>

        <fieldset disabled={pendiente || sinSalida} className="min-w-0 space-y-4">
          <CampoSelect
            etiqueta="Nivel nuevo"
            value={nivel}
            onChange={(evento) => elegirNivel(evento.target.value)}
            error={errorDeNivel ?? undefined}
          >
            <option value="">Elige un nivel</option>
            {NIVELES.filter((candidato) => candidato !== nivelActual).map((candidato) => (
              <option key={candidato} value={candidato}>
                {NOMBRE_NIVEL[candidato]}
              </option>
            ))}
          </CampoSelect>

          <CampoAreaTexto
            etiqueta="Motivo"
            ayuda="De 3 a 200 caracteres. Queda en la auditoría. Por ejemplo: «Aprobó la evaluación de nivel»."
            error={formState.errors.motivo?.message}
            {...register('motivo', { onChange: () => clearErrors('motivo') })}
          />

          {nivel === '' ? null : opciones.isError && !lectura ? (
            esErrorDeApi(opciones.error, 401) ? null : (
              <div className="space-y-2">
                <Alerta>{mensajeDeOpcionesDeNivel(opciones.error)}</Alerta>
                {esErrorDeApi(opciones.error, 409, 'NIVEL_IGUAL_AL_ACTUAL') ? null : (
                  <button type="button" onClick={() => void opciones.refetch()} className={ESTILO_BOTON.secundario}>
                    Volver a intentar
                  </button>
                )}
              </div>
            )
          ) : !lectura ? (
            <Cargando texto="Cargando las clases del nivel…" />
          ) : (
            <section aria-label="Clases del nivel nuevo" className="min-w-0 space-y-3">
              {lectura.recomendacionPendiente ? (
                <Aviso>
                  Este alumno tiene una recomendación de cambio de nivel pendiente (a{' '}
                  {NOMBRE_NIVEL[lectura.recomendacionPendiente.nivelPropuesto]}). Este cambio no la resuelve: sigue en
                  «Aprobaciones» hasta que la rechaces; si la apruebas después, el sistema avisará que el nivel ya
                  cambió.
                </Aviso>
              ) : null}
              {primera ? (
                <MatriculaPrimera
                  matricula={primera}
                  nivel={nivel}
                  cambiarClases={cambiarClases}
                  alAlternar={(valor) => {
                    setCambiarClases(valor);
                    // Se parte del horario actual (criterio 42).
                    setElegida(valor ? seleccionDeHorario(horarioActual(primera), primera.plan) : SIN_SELECCION);
                    setSinCupo([]);
                    cambiar.reset();
                  }}
                  seleccion={seleccion}
                  sinCupo={sinCupo}
                  alElegirHorario={elegirHorario}
                />
              ) : (
                <p className="text-sm text-pizarra">
                  No tiene una mensualidad cuyo horario se pueda cambiar: solo cambia el nivel.
                </p>
              )}
              {otras.length > 0 ? (
                <p className="text-sm tabular-nums text-pizarra">{textoDeOtrasMensualidades(otras)}</p>
              ) : null}
              {textoDeLasClases ? <p className="text-sm tabular-nums text-pizarra">{textoDeLasClases}</p> : null}
            </section>
          )}
        </fieldset>

        {opciones.isError && lectura && !esErrorDeApi(opciones.error, 401) ? (
          <Alerta>No pudimos actualizar los cupos. Lo que ves puede estar desactualizado.</Alerta>
        ) : null}
        {errorGeneral ? <Alerta>{mensajeDeCambioDeNivel(cambiar.error)}</Alerta> : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {sinSalida ? 'Cerrar' : 'Volver'}
          </button>
          <button
            type="submit"
            disabled={pendiente || sinSalida || nivel === '' || !lectura || !completa}
            className={ESTILO_BOTON.primario}
          >
            {pendiente ? 'Guardando…' : 'Cambiar nivel'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Las mensualidades que no son la primera, en una sola frase. Con una se dice su plan; con varias, solo los meses (pueden tener planes distintos). */
function textoDeOtrasMensualidades(otras: OpcionesCambioDeNivel['matriculas']): string {
  const [unica] = otras;
  if (unica && otras.length === 1) {
    return `También tiene la mensualidad de ${formatearMes(unica.mes)} (${unica.plan.nombre}): su horario se cambia después con «Cambiar horario».`;
  }
  const meses = formatearListaDeMeses(otras.map(({ mes }) => mes));
  return `También tiene las mensualidades de ${meses}: sus horarios se cambian después con «Cambiar horario».`;
}

interface MesesDelCambio {
  /** El mes en curso de Lima, si tiene una mensualidad en él. */
  enCurso: string | null;
  /** Los meses posteriores, en orden. */
  siguientes: string[];
}

function mesesDelCambio(matriculas: OpcionesCambioDeNivel['matriculas']): MesesDelCambio {
  const hoy = mesActualEnLima();
  return {
    enCurso: matriculas.some(({ mes }) => mes === hoy) ? hoy : null,
    siguientes: matriculas.filter(({ mes }) => mes > hoy).map(({ mes }) => mes),
  };
}

/**
 * Qué pasa con las clases que no se eligen aquí (039, criterio 43): las del mes en curso no cambian; las de los meses siguientes pasan al nivel
 * nuevo y conservan sus días y horas. `mesElegido` es el mes cuyo horario se cambia en este mismo envío, o `null`. `null` si no hay nada que decir.
 */
function textoDeClasesTrasElCambio({
  meses: { enCurso, siguientes },
  nivel,
  mesElegido,
  hecho,
}: {
  meses: MesesDelCambio;
  nivel: NivelNatacion | '';
  mesElegido: string | null;
  hecho: boolean;
}): string | null {
  if (nivel === '') return null;
  const frases: string[] = [];
  if (enCurso !== null && enCurso !== mesElegido) {
    // Con meses ya pagados después, renovar no es la salida: esos pasan solos.
    const hasta = siguientes.length > 0 ? '' : ' o renueve con clases del nivel nuevo';
    frases.push(
      `Las clases de ${formatearMes(enCurso)} ${hecho ? 'no cambiaron' : 'no cambian solas'}: el alumno sigue marcando asistencia en ellas hasta que cambies su horario${hasta}.`,
    );
  }
  const pasan = siguientes.filter((mes) => mes !== mesElegido);
  if (pasan.length > 0) {
    frases.push(
      `Las clases ya pagadas de ${formatearListaDeMeses(pasan)} ${hecho ? 'pasaron' : 'pasan'} a ${NOMBRE_NIVEL[nivel]} y conservan sus días y horas.`,
    );
  }
  return frases.length > 0 ? frases.join(' ') : null;
}

/** El horario que tiene hoy la matrícula, como días y horas. */
function horarioActual(matricula: OpcionesCambioDeNivel['matriculas'][number]): DiaYHora[] {
  return matricula.clases.map(({ diaSemana, horaInicio }) => ({ diaSemana, horaInicio }));
}

function MatriculaPrimera({
  matricula,
  nivel,
  cambiarClases,
  alAlternar,
  seleccion,
  sinCupo,
  alElegirHorario,
}: {
  matricula: OpcionesCambioDeNivel['matriculas'][number];
  nivel: NivelNatacion;
  cambiarClases: boolean;
  alAlternar: (valor: boolean) => void;
  seleccion: SeleccionDeHorario;
  sinCupo: DiaYHora[];
  alElegirHorario: (seleccion: SeleccionDeHorario) => void;
}) {
  const { plan } = matricula;
  const mes = formatearMes(matricula.mes);
  const esPosterior = matricula.mes > mesActualEnLima();
  if (!matricula.planAplica) {
    return (
      <p className="text-sm text-pizarra">
        Mensualidad de <span className="tabular-nums">{mes}</span>: el plan {plan.nombre} no es para{' '}
        {NOMBRE_NIVEL[nivel]}
        {esPosterior ? ', así que aquí no se eligen otros días ni horas.' : ': sus clases se cambian al renovar.'}
      </p>
    );
  }
  return (
    <div className="min-w-0 space-y-3">
      <CampoCasilla
        etiqueta={`Cambiar también sus clases de ${mes}`}
        ayuda={`${plan.nombre}. Es opcional: sin esto, ${
          esPosterior
            ? 'ese mes conserva sus días y horas.'
            : 'el alumno conserva sus clases actuales. Puede conservar los mismos días y hora.'
        }`}
        checked={cambiarClases}
        onChange={(evento) => alAlternar(evento.target.checked)}
      />
      {cambiarClases ? (
        <SelectorDeHorario
          plan={plan}
          horas={matricula.horasDelPlan}
          seleccion={seleccion}
          alCambiar={alElegirHorario}
          permiteDistintas
          actuales={horarioActual(matricula)}
          sinCupo={sinCupo}
        />
      ) : null}
    </div>
  );
}

function ResultadoDelCambio({ nombre, hecho, alCerrar }: { nombre: string; hecho: Hecho; alCerrar: () => void }) {
  const { alumno, matricula } = hecho.respuesta;
  const { nivelAnterior } = hecho;
  const textoDeLasClases = textoDeClasesTrasElCambio({
    meses: hecho.meses,
    nivel: alumno.nivel,
    mesElegido: matricula?.mes ?? null,
    hecho: true,
  });
  return (
    <Modal titulo="Nivel cambiado" alCerrar={alCerrar}>
      <div className="mt-2 space-y-4">
        <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
          Se cambió el nivel de {nombre}: de {NOMBRE_NIVEL[nivelAnterior]} a {NOMBRE_NIVEL[alumno.nivel]}.
        </p>
        {matricula ? (
          <>
            <p className="tabular-nums text-noche">
              Horario nuevo de {formatearMes(matricula.mes)}:{' '}
              {matricula.clases.map((clase) => textoDeClase(clase)).join(' · ')}.
            </p>
            {quedanMenosOcurrenciasQueClases({ matricula }) ? (
              <Aviso>
                Con el nuevo horario solo quedan {matricula.ocurrenciasRestantes}{' '}
                {matricula.ocurrenciasRestantes === 1 ? 'clase' : 'clases'} en {formatearMes(matricula.mes)}, y al
                alumno le quedan {matricula.clasesTotales - matricula.clasesUsadas} por usar. Las que no alcance a usar
                se pierden al cerrar el mes.
              </Aviso>
            ) : null}
          </>
        ) : null}
        {textoDeLasClases ? <p className="text-sm tabular-nums text-pizarra">{textoDeLasClases}</p> : null}
        {hecho.hayRecomendacionPendiente ? (
          <Aviso>
            Quedó pendiente una recomendación de cambio de nivel de un entrenador. Revísala en «Aprobaciones»: si la
            apruebas, el sistema avisará que el nivel ya cambió.
          </Aviso>
        ) : null}
        <div className="flex justify-end">
          <button type="button" onClick={alCerrar} className={ESTILO_BOTON.primario}>
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  );
}
