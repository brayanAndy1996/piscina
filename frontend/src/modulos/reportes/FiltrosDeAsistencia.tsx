import {
  type AlcanceDeReporteDeAsistencia,
  type AlumnoEncontrado,
  BLOQUES,
  DIAS_SEMANA,
  ESTADOS_CLASE_PARTICULAR,
  ESTADOS_MENSUALIDAD,
  NIVELES,
  type NivelNatacion,
  NOMBRE_DIA,
  NOMBRE_NIVEL,
  type RespuestaOpcionesDeAsistencia,
  TIPOS_DE_EXCEPCION,
  ultimoDiaDelPeriodo,
} from '@aquagestion/contratos';
import { useEffect, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { CampoSelect, CampoTexto, ESTILO_BOTON } from '../../componentes/ui';
import { BuscadorDeAlumnos } from '../alumnos/BuscadorDeAlumnos';
import { ETIQUETA_ESTADO as ETIQUETA_ESTADO_CLASE_PARTICULAR } from '../clases-particulares/etiquetas';
import { ETIQUETA_ESTADO_MENSUALIDAD } from '../mensualidades/etiquetas';
import { CATALOGO, type ReporteDeAsistencia } from './catalogo';
import {
  CAMPOS_POR_REPORTE,
  camposPorOmision,
  type CamposDeFiltros,
  consultaDeCampos,
  type ConsultaDeReporte,
} from './consulta';
import { ETIQUETA_DE_TIPO_DE_EXCEPCION, nombreCompleto } from './formato';

/** Del alumno encontrado solo se guarda lo que se muestra y su id: ni el DNI ni nada más (criterio 37). */
interface AlumnoElegido {
  id: string;
  nombres: string;
  apellidos: string;
  nivel: NivelNatacion;
}

type OpcionDeClase = RespuestaOpcionesDeAsistencia['clases'][number];

/** Una clase para elegirla: «Lunes 18:00 a 19:00 · Básico · Jorge Salazar Ruiz (inactiva)». Quien ve solo sus clases no necesita su propio nombre. */
function textoDeLaOpcionDeClase(clase: OpcionDeClase, conEntrenador: boolean): string {
  const partes = [`${NOMBRE_DIA[clase.diaSemana]} ${clase.horaInicio} a ${clase.horaFin}`, NOMBRE_NIVEL[clase.nivel]];
  if (conEntrenador) partes.push(nombreCompleto(clase.entrenador));
  return `${partes.join(' · ')}${clase.activa ? '' : ' (inactiva)'}`;
}

interface PropiedadesFiltros {
  reporte: ReporteDeAsistencia;
  opciones: RespuestaOpcionesDeAsistencia;
  /** `TODO` (administrador y secretaria) o `SUS_CLASES` (el entrenador, solo en R4: fechas y clase). */
  alcance: AlcanceDeReporteDeAsistencia;
  /** Hoy en Lima, `AAAA-MM-DD`. */
  hoy: string;
  /** Los mensajes de un 400 de la API junto a su campo (una validación que la web no vio). */
  erroresDelServidor: Partial<Record<keyof CamposDeFiltros, string>>;
  /** R7: el estado con el que se está viendo el reporte; los filtros rápidos de los totales lo cambian y el formulario lo sigue. */
  estadoDelReporte?: string | undefined;
  alVer: (consulta: ConsultaDeReporte) => void;
}

/**
 * El formulario de filtros de R4, R5, R6 (035b), R7, R10, R11, R13 y R15 (spec 034, criterios 35, 37 y 38): las fechas, los meses o el mes con sus valores por omisión (criterio 11), los
 * filtros de cada reporte con las opciones que dio la API y «Ver reporte». En R5 el alumno se busca con la búsqueda de alumnos que ya existe. Lo escrito se
 * valida con los esquemas del contrato antes de pedir nada.
 */
export function FiltrosDeAsistencia({
  reporte,
  opciones,
  alcance,
  hoy,
  erroresDelServidor,
  estadoDelReporte,
  alVer,
}: PropiedadesFiltros) {
  const form = useForm<CamposDeFiltros>({ defaultValues: camposPorOmision(reporte, hoy) });
  const { register, handleSubmit, setError, clearErrors, setValue, formState } = form;
  const [alumno, setAlumno] = useState<AlumnoElegido | null>(null);
  const soloSusClases = alcance === 'SUS_CLASES';
  const conEntrenadores = !soloSusClases;
  const porMeses = CATALOGO[reporte].porMeses === true;
  const conFuturo = CATALOGO[reporte].conFuturo === true;
  const sinPeriodo = CATALOGO[reporte].sinPeriodo === true;
  const tiene = (nombre: keyof CamposDeFiltros) => CAMPOS_POR_REPORTE[reporte].includes(nombre);
  const error = (campo: keyof CamposDeFiltros) => formState.errors[campo]?.message ?? erroresDelServidor[campo];
  const campo = (nombre: keyof CamposDeFiltros) => register(nombre, { onChange: () => clearErrors(nombre) });

  useEffect(() => {
    if (estadoDelReporte !== undefined) setValue('estado', estadoDelReporte);
  }, [estadoDelReporte, setValue]);

  // R4 y R11 ofrecen todas las horas: también hay sesiones y gente en horas sin clase (038a, criterio 12). Los demás, las de las clases.
  const horasDeInicio: readonly string[] =
    reporte === 'ASISTENCIA_GENERAL' || reporte === 'OCUPACION_AFORO'
      ? BLOQUES
      : [...new Set(opciones.clases.map((clase) => clase.horaInicio))].sort();

  const ver = handleSubmit((campos) => {
    const resultado = consultaDeCampos(reporte, { ...campos, alumnoId: alumno?.id ?? '' }, hoy);
    if (resultado.ok) {
      alVer(resultado.consulta);
      return;
    }
    for (const [nombre, mensaje] of Object.entries(resultado.errores)) {
      setError(nombre as keyof CamposDeFiltros, { message: mensaje });
    }
  });

  const elegirAlumno = (elegido: AlumnoEncontrado | null) => {
    setAlumno(
      elegido === null
        ? null
        : { id: elegido.id, nombres: elegido.nombres, apellidos: elegido.apellidos, nivel: elegido.nivel },
    );
    clearErrors('alumnoId');
  };

  return (
    <>
      {reporte === 'ASISTENCIA_ALUMNO' ? (
        <ElegirAlumno alumno={alumno} alElegir={elegirAlumno} error={error('alumnoId')} />
      ) : null}
      <form
        onSubmit={(evento) => void ver(evento)}
        noValidate
        aria-label={`Filtros de ${CATALOGO[reporte].titulo}`}
        className="seccion space-y-4 p-4 sm:p-6"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tiene('mes') ? (
            <CampoTexto
              etiqueta="Mes"
              type="month"
              placeholder="AAAA-MM"
              max={hoy.slice(0, 7)}
              error={error('mes')}
              {...campo('mes')}
            />
          ) : porMeses ? (
            <>
              <CampoTexto
                etiqueta="Desde el mes"
                type="month"
                placeholder="AAAA-MM"
                max={hoy.slice(0, 7)}
                error={error('desde')}
                {...campo('desde')}
              />
              <CampoTexto
                etiqueta="Hasta el mes"
                type="month"
                placeholder="AAAA-MM"
                max={hoy.slice(0, 7)}
                error={error('hasta')}
                {...campo('hasta')}
              />
            </>
          ) : tiene('desde') ? (
            <>
              <CampoTexto
                etiqueta="Desde"
                type="date"
                max={conFuturo ? ultimoDiaDelPeriodo(hoy) : hoy}
                error={error('desde')}
                {...campo('desde')}
              />
              <CampoTexto
                etiqueta="Hasta"
                type="date"
                max={conFuturo ? ultimoDiaDelPeriodo(hoy) : hoy}
                error={error('hasta')}
                {...campo('hasta')}
              />
            </>
          ) : null}

          {reporte === 'MENSUALIDADES' ? (
            <CampoSelect etiqueta="Estado de la mensualidad" error={error('estado')} {...campo('estado')}>
              <option value="">Todos los estados</option>
              {ESTADOS_MENSUALIDAD.map((estado) => (
                <option key={estado} value={estado}>
                  {ETIQUETA_ESTADO_MENSUALIDAD[estado]}
                </option>
              ))}
            </CampoSelect>
          ) : null}

          {reporte === 'CLASES_PARTICULARES' ? (
            <CampoSelect etiqueta="Estado de la clase" error={error('estado')} {...campo('estado')}>
              <option value="">Todos los estados</option>
              {ESTADOS_CLASE_PARTICULAR.map((estado) => (
                <option key={estado} value={estado}>
                  {ETIQUETA_ESTADO_CLASE_PARTICULAR[estado]}
                </option>
              ))}
            </CampoSelect>
          ) : null}

          {reporte === 'EXCEPCIONES' ? (
            <CampoSelect etiqueta="Tipo de excepción" error={error('tipo')} {...campo('tipo')}>
              <option value="">Todos los tipos</option>
              {TIPOS_DE_EXCEPCION.map((tipo) => (
                <option key={tipo} value={tipo}>
                  {ETIQUETA_DE_TIPO_DE_EXCEPCION[tipo]}
                </option>
              ))}
            </CampoSelect>
          ) : null}

          {reporte === 'MENSUALIDADES' ? (
            <CampoSelect etiqueta="Plan" error={error('planId')} {...campo('planId')}>
              <option value="">Todos los planes</option>
              {opciones.planes.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.activo ? plan.nombre : `${plan.nombre} (inactivo)`}
                </option>
              ))}
            </CampoSelect>
          ) : null}

          {tiene('nivel') && !soloSusClases ? (
            <CampoSelect etiqueta="Nivel" error={error('nivel')} {...campo('nivel')}>
              <option value="">Todos los niveles</option>
              {NIVELES.map((nivel) => (
                <option key={nivel} value={nivel}>
                  {NOMBRE_NIVEL[nivel]}
                </option>
              ))}
            </CampoSelect>
          ) : null}

          {tiene('claseId') ? (
            <CampoSelect
              etiqueta={reporte === 'MENSUALIDADES' ? 'Horario' : 'Clase'}
              error={error('claseId')}
              {...campo('claseId')}
            >
              <option value="">{soloSusClases ? 'Todas mis clases' : 'Todas las clases'}</option>
              {opciones.clases.map((clase) => (
                <option key={clase.id} value={clase.id}>
                  {textoDeLaOpcionDeClase(clase, conEntrenadores)}
                </option>
              ))}
            </CampoSelect>
          ) : null}

          {tiene('diaSemana') ? (
            <CampoSelect etiqueta="Día" error={error('diaSemana')} {...campo('diaSemana')}>
              <option value="">Todos los días</option>
              {DIAS_SEMANA.map((dia) => (
                <option key={dia} value={dia}>
                  {NOMBRE_DIA[dia]}
                </option>
              ))}
            </CampoSelect>
          ) : null}

          {tiene('horaInicio') && !soloSusClases ? (
            <CampoSelect etiqueta="Hora de inicio" error={error('horaInicio')} {...campo('horaInicio')}>
              <option value="">Todas las horas</option>
              {horasDeInicio.map((hora) => (
                <option key={hora} value={hora}>
                  {hora}
                </option>
              ))}
            </CampoSelect>
          ) : null}

          {tiene('entrenadorId') && !soloSusClases ? (
            <CampoSelect etiqueta="Entrenador" error={error('entrenadorId')} {...campo('entrenadorId')}>
              <option value="">Todos los entrenadores</option>
              {opciones.entrenadores.map((entrenador) => (
                <option key={entrenador.id} value={entrenador.id}>
                  {nombreCompleto(entrenador)}
                </option>
              ))}
            </CampoSelect>
          ) : null}
        </div>
        <p className="text-sm text-pizarra">
          {tiene('mes')
            ? 'Si dejas el mes vacío, se muestra el mes de hoy.'
            : porMeses
              ? 'Si dejas los meses vacíos, se muestra el mes de hoy. Puedes pedir hasta 12 meses.'
              : sinPeriodo
                ? 'La ocupación es la del mes de hoy, la misma que ves en el inicio.'
                : conFuturo
                  ? 'Si dejas las fechas vacías, se muestra el mes de hoy completo. Puedes pedir fechas por venir y hasta 12 meses.'
                  : 'Si dejas las fechas vacías, se muestra desde el día 1 del mes hasta hoy. Puedes pedir hasta 12 meses.'}
        </p>
        <div className="flex sm:justify-end">
          <button type="submit" className={`${ESTILO_BOTON.primario} max-sm:flex-1`}>
            Ver reporte
          </button>
        </div>
      </form>
    </>
  );
}

/**
 * El alumno de R5 (criterio 37): se busca por DNI o nombre con la búsqueda que ya existe y se elige por sus nombres, apellidos y nivel. El DNI escrito va solo en
 * el cuerpo de la búsqueda: no se guarda en la dirección, ni en el pedido del reporte, ni en el nombre del archivo; el reporte lleva solo el id del alumno.
 */
function ElegirAlumno({
  alumno,
  alElegir,
  error,
}: {
  alumno: AlumnoElegido | null;
  alElegir: (alumno: AlumnoEncontrado | null) => void;
  error: string | undefined;
}) {
  const idTitulo = useId();
  return (
    <section aria-labelledby={idTitulo} className="seccion space-y-3 p-4 sm:p-6">
      <h2 id={idTitulo} className="titulo-seccion">
        Alumno
      </h2>
      {alumno === null ? (
        <>
          <p className="text-pizarra">Busca al alumno por su DNI o su nombre y elígelo.</p>
          <BuscadorDeAlumnos
            renderAlumno={(encontrado) => (
              <button
                type="button"
                onClick={() => alElegir(encontrado)}
                className="tarjeta flex min-h-11 w-full flex-col gap-0.5 p-4 text-left hover:bg-menu-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
              >
                <span className="titulo-tarjeta break-words">{nombreCompleto(encontrado)}</span>
                <span className="text-pizarra">Nivel {NOMBRE_NIVEL[encontrado.nivel]}</span>
              </button>
            )}
          />
          {error ? (
            <p role="alert" className="text-etiqueta font-medium text-error">
              {error}
            </p>
          ) : null}
        </>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0">
            <span className="titulo-tarjeta block break-words">{nombreCompleto(alumno)}</span>
            <span className="text-pizarra">Nivel {NOMBRE_NIVEL[alumno.nivel]}</span>
          </p>
          <button
            type="button"
            onClick={() => alElegir(null)}
            aria-label={`Cambiar de alumno (ahora ${nombreCompleto(alumno)})`}
            className={ESTILO_BOTON.secundario}
          >
            Cambiar de alumno
          </button>
        </div>
      )}
    </section>
  );
}
