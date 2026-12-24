import {
  BLOQUES,
  type Bloque,
  type Clase,
  DIAS_SEMANA,
  type DiaSemana,
  horaFinDe,
  type HorarioSinClase,
  type NivelNatacion,
  NOMBRE_DIA,
  NOMBRE_NIVEL,
  type OcupacionDeHora,
  type RespuestaOcupacion,
} from '@aquagestion/contratos';
import { useState } from 'react';
import { Link } from 'react-router';
import { estiloSegmento, Insignia } from '../../componentes/ui';
import { SIN_ENTRENADOR } from '../../lib/entrenador';
import { diaDeLaSemanaEnLima, formatearMes, mesActualEnLima } from '../../lib/fechas';
import { claveDeHorario } from '../horario/horario';
import { textosDeVigencia } from './campos';

/** Nombre y primer apellido: cabe en una celda de la grilla. */
function nombreCorto(entrenador: { nombres: string; apellidos: string }): string {
  return `${entrenador.nombres.split(' ')[0] ?? ''} ${entrenador.apellidos.split(' ')[0] ?? ''}`.trim();
}

/** Lo que la grilla muestra de la ocupación de la semana (038b, criterio 41): la de cada día y hora, los inscritos de cada clase y los grupos sin entrenador. */
export type OcupacionDeLaSemana = Pick<RespuestaOcupacion, 'horas' | 'clases' | 'sinClase'>;

/** Las personas de cada clase que muestra la vista por clase de la lista de alumnos (`total` de `GET /api/alumnos/clases`, 025b, P-3). */
export type AlumnosPorClase = ReadonlyMap<string, number>;

/** El día, la hora y el nivel de un grupo sin entrenador, para crear su clase. */
export interface ClaseNueva {
  nivel: NivelNatacion;
  diaSemana: DiaSemana;
  horaInicio: string;
}

interface Propiedades {
  clases: readonly Clase[];
  alElegir: (clase: Clase) => void;
  /** «Crear clase» de un grupo sin entrenador. */
  alCrear: (inicial: ClaseNueva) => void;
  /** La ocupación de la semana. Sin ella (todavía no llega o no se pudo pedir), se ven solo las clases. */
  ocupacion?: OcupacionDeLaSemana | undefined;
  /** Las personas de cada clase para «Ver alumnos (N)». Sin ella (todavía no llega o falló), el enlace dice «Ver alumnos» sin número. */
  alumnos?: AlumnosPorClase | undefined;
  /** El mes en curso en Lima (`AAAA-MM`), de la API, para decir «Terminó en…» o «Hasta…» (031a). Sin él, el de hoy en Lima según el reloj. */
  mesEnCurso?: string | undefined;
}

/**
 * La semana (HU-17, RN-09; 038b, criterio 41): los seis días con clases (de lunes a sábado) por los bloques de 1 hora de 06:00 a 21:00. Cada bloque dice
 * «{ocupados} de {cupo}» o «Cerrada», sus clases con entrenador e inscritos y los grupos «Sin entrenador asignado». En pantallas anchas se ven los seis días; en el celular, un día a la vez con un selector (RNF-01). Es la misma tabla: el
 * CSS solo oculta las columnas de los demás días. En domingo, que no tiene clases, el selector empieza en el lunes.
 */
export function GrillaSemanal({ clases, alElegir, alCrear, ocupacion, alumnos, mesEnCurso }: Propiedades) {
  const [diaMovil, setDiaMovil] = useState<number>(() => {
    const hoy = diaDeLaSemanaEnLima();
    return DIAS_SEMANA.find((dia) => dia === hoy) ?? 1;
  });
  const columna = (dia: number) => (dia === diaMovil ? '' : 'hidden md:table-cell');
  const mes = mesEnCurso ?? mesActualEnLima();
  const horas = ocupacion ? new Map(ocupacion.horas.map((hora) => [claveDeHorario(hora), hora])) : undefined;
  const inscritos = ocupacion ? new Map(ocupacion.clases.map((fila) => [fila.claseId, fila.inscritos])) : undefined;

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Día de la semana" className="hundido grid grid-cols-3 gap-1.5 p-1.5 md:hidden">
        {DIAS_SEMANA.map((dia) => (
          <button
            key={dia}
            type="button"
            onClick={() => setDiaMovil(dia)}
            aria-pressed={dia === diaMovil}
            className={estiloSegmento(dia === diaMovil, true)}
          >
            {NOMBRE_DIA[dia]}
          </button>
        ))}
      </div>

      <div className="tarjeta overflow-x-auto p-0">
        <table className="w-full table-fixed border-collapse text-left">
          <caption className="sr-only">Clases de la semana, por día y bloque de una hora</caption>
          <thead>
            <tr className="border-b border-separador bg-suave text-sm text-noche">
              <th scope="col" className="w-24 px-2 py-2 font-medium md:w-20">
                Hora
              </th>
              {DIAS_SEMANA.map((dia) => (
                <th key={dia} scope="col" className={`px-2 py-2 font-medium ${columna(dia)}`}>
                  {NOMBRE_DIA[dia]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {BLOQUES.map((bloque) => (
              <tr key={bloque} className="border-b border-separador align-top last:border-b-0">
                <th scope="row" className="px-2 py-2 text-xs font-medium tabular-nums text-pizarra sm:text-sm">
                  {bloque} a {horaFinDe(bloque)}
                </th>
                {DIAS_SEMANA.map((dia) => (
                  <td key={dia} className={`min-w-0 space-y-1 p-1.5 ${columna(dia)}`}>
                    {horas ? (
                      <CupoDelBloque hora={horas.get(claveDeHorario({ diaSemana: dia, horaInicio: bloque }))} />
                    ) : null}
                    <CeldaDelBloque
                      conCupo={horas !== undefined}
                      clases={clases.filter((c) => c.diaSemana === dia && c.horaInicio === bloque)}
                      sinClase={(ocupacion?.sinClase ?? []).filter(
                        (grupo) => grupo.diaSemana === dia && grupo.horaInicio === bloque,
                      )}
                      dia={dia}
                      bloque={bloque}
                      alElegir={alElegir}
                      alCrear={alCrear}
                      inscritos={inscritos}
                      alumnos={alumnos}
                      mesEnCurso={mes}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** «{ocupados} de {cupo}» o «Cerrada» de un día y una hora (criterio 41); la API solo manda las horas abiertas y las cerradas con gente. */
function CupoDelBloque({ hora }: { hora: OcupacionDeHora | undefined }) {
  if (!hora || hora.cupo === null) {
    return (
      <p className="px-1 text-xs tabular-nums text-pizarra sm:text-sm">
        Cerrada{hora && hora.ocupados > 0 ? ` · ${hora.ocupados} ${hora.ocupados === 1 ? 'ocupado' : 'ocupados'}` : ''}
      </p>
    );
  }
  return (
    <p
      className={`px-1 text-xs tabular-nums sm:text-sm ${hora.ocupados >= hora.cupo ? 'font-semibold text-atencion' : 'text-noche'}`}
    >
      {hora.ocupados} de {hora.cupo}
      <span className="sr-only"> ocupados</span>
    </p>
  );
}

function CeldaDelBloque({
  conCupo,
  clases,
  sinClase,
  dia,
  bloque,
  alElegir,
  alCrear,
  inscritos: inscritosPorClase,
  alumnos,
  mesEnCurso,
}: {
  /** El bloque ya dice su cupo o «Cerrada»: un bloque vacío no necesita decir además «Sin clases». */
  conCupo: boolean;
  clases: readonly Clase[];
  sinClase: readonly HorarioSinClase[];
  dia: DiaSemana;
  bloque: Bloque;
  alElegir: (clase: Clase) => void;
  alCrear: (inicial: ClaseNueva) => void;
  inscritos: ReadonlyMap<string, number> | undefined;
  alumnos: AlumnosPorClase | undefined;
  mesEnCurso: string;
}) {
  if (clases.length === 0 && sinClase.length === 0) {
    return conCupo ? null : <span className="block px-1 py-2 text-sm text-pizarra md:hidden">Sin clases</span>;
  }
  return (
    <>
      {sinClase.map((grupo) => (
        <GrupoSinEntrenador key={grupo.nivel} grupo={grupo} mesEnCurso={mesEnCurso} alCrear={alCrear} />
      ))}
      {clases.map((clase) => {
        const inactiva = !clase.activo;
        const entrenadorInactivo = !clase.entrenador.activo;
        const nombre = nombreCorto(clase.entrenador);
        const inscritos = inscritosPorClase?.get(clase.id);
        const nivel = NOMBRE_NIVEL[clase.nivel];
        const lineaDeOcupacion = inscritos === undefined ? null : `Inscritos ${inscritos}`;
        const vigencia = textosDeVigencia(clase, mesEnCurso);
        // El nombre accesible empieza con la descripción completa y termina con el texto que se ve en el botón, para que lo contenga (WCAG 2.5.3; PQ-E1).
        const etiqueta = [
          `Editar la clase ${nivel} del ${NOMBRE_DIA[dia].toLowerCase()} de ${bloque} a ${horaFinDe(bloque)}`,
          `entrenador ${nombre}`,
          inscritos === undefined ? null : `${inscritos} inscritos`,
          inactiva ? 'inactiva' : null,
          entrenadorInactivo ? 'entrenador inactivo' : null,
          nivel,
          nombre,
          lineaDeOcupacion,
          ...vigencia,
          inactiva ? 'Inactiva' : null,
          entrenadorInactivo ? 'Entrenador inactivo' : null,
        ]
          .filter(Boolean)
          .join(', ');
        const total = alumnos?.get(clase.id);
        return (
          <div key={clase.id} className="min-w-0">
            <button
              type="button"
              onClick={() => alElegir(clase)}
              aria-label={etiqueta}
              className={`elevar block min-h-11 w-full min-w-0 space-y-0.5 rounded-control border p-2 text-left text-xs sm:text-sm ${
                inactiva ? 'border-desactivado bg-suave text-pizarra' : 'border-borde-suave bg-superficie text-noche'
              }`}
            >
              {/* Un espacio real entre piezas: axe une el texto de los bloques sin separador y el nombre accesible no lo contendría (PQ-E1, DT-82). */}
              <span className="block font-semibold">{nivel}</span> <span className="block break-words">{nombre}</span>{' '}
              {lineaDeOcupacion === null ? null : (
                <>
                  <span className="block tabular-nums">{lineaDeOcupacion}</span>{' '}
                </>
              )}
              {vigencia.map((texto) => (
                <span key={texto}>
                  <span className="block text-pizarra">{texto}</span>{' '}
                </span>
              ))}
              {inactiva || entrenadorInactivo ? (
                <span className="flex flex-wrap gap-1 pt-0.5">
                  {inactiva ? <Insignia color="gris">Inactiva</Insignia> : null}
                  {inactiva && entrenadorInactivo ? ' ' : null}
                  {entrenadorInactivo ? <Insignia color="ambar">Entrenador inactivo</Insignia> : null}
                </span>
              ) : null}
            </button>
            {/* Fuera del botón de editar (un enlace no va dentro de un botón): el enlace a la vista por clase de la lista de alumnos (025b, criterio 31). Se ve «Ver
                alumnos (N)»; el resto del nombre accesible va en un texto solo para lectores, así el nombre contiene lo que se ve (WCAG 2.5.3) sin un `aria-label`. */}
            {inactiva ? null : (
              <Link
                to={`/panel/alumnos?clase=${encodeURIComponent(clase.id)}`}
                className="inline-flex min-h-11 items-center rounded-control px-1 text-xs font-medium text-aqua-profundo underline underline-offset-2 hover:text-aqua-oscuro focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo sm:text-sm"
              >
                <span>
                  Ver alumnos{' '}
                  <span className="sr-only">{`de la clase ${nivel} del ${NOMBRE_DIA[dia].toLowerCase()} de ${bloque} a ${horaFinDe(bloque)}`}</span>
                  {total === undefined ? '' : ` (${total})`}
                </span>
              </Link>
            )}
          </div>
        );
      })}
    </>
  );
}

/** El enlace a la lista de alumnos de un grupo sin entrenador: por día, hora y nivel (criterio 39), y en el mes siguiente si el grupo es solo de ese mes. */
function rutaDelGrupo(grupo: HorarioSinClase, mesEnCurso: string): string {
  const parametros = new URLSearchParams({
    dia: String(grupo.diaSemana),
    hora: grupo.horaInicio,
    grupo: grupo.nivel,
    ...(grupo.meses.includes(mesEnCurso) ? {} : { mes: 'siguiente' }),
  });
  return `/panel/alumnos?${parametros.toString()}`;
}

/** «{Nivel} · Sin entrenador asignado · {n} alumnos», con «Crear clase» (criterio 41; P4: el alumno se une solo cuando se crea). */
function GrupoSinEntrenador({
  grupo,
  mesEnCurso,
  alCrear,
}: {
  grupo: HorarioSinClase;
  mesEnCurso: string;
  alCrear: (inicial: ClaseNueva) => void;
}) {
  const nivel = NOMBRE_NIVEL[grupo.nivel];
  const donde = `${nivel} del ${NOMBRE_DIA[grupo.diaSemana].toLowerCase()} de ${grupo.horaInicio} a ${grupo.horaFin}`;
  const enlace =
    'inline-flex min-h-11 items-center rounded-control px-1 text-xs font-medium text-aqua-profundo underline underline-offset-2 hover:text-aqua-oscuro focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo sm:text-sm';
  return (
    <div className="min-w-0 rounded-control border border-dashed border-atencion/50 bg-atencion-fondo p-2 text-xs text-atencion sm:text-sm">
      <p className="break-words font-semibold">
        {nivel} · {SIN_ENTRENADOR} · {grupo.alumnos} {grupo.alumnos === 1 ? 'alumno' : 'alumnos'}
      </p>
      {grupo.meses.includes(mesEnCurso) ? null : (
        <p className="break-words">En {formatearMes(grupo.meses[0] ?? mesEnCurso)}</p>
      )}
      <button type="button" onClick={() => alCrear(grupo)} className={enlace}>
        Crear clase <span className="sr-only">de {donde}</span>
      </button>{' '}
      <Link to={rutaDelGrupo(grupo, mesEnCurso)} className={enlace}>
        Ver alumnos <span className="sr-only">de {donde}</span>
      </Link>
    </div>
  );
}
