import {
  BLOQUES,
  type Bloque,
  type Clase,
  DIAS_SEMANA,
  type DiaSemana,
  horaFinDe,
  NOMBRE_DIA,
  NOMBRE_NIVEL,
} from '@aquagestion/contratos';
import { useState } from 'react';
import { Link } from 'react-router';
import { estiloSegmento, Insignia } from '../../componentes/ui';
import { diaDeLaSemanaEnLima, mesActualEnLima } from '../../lib/fechas';
import { textosDeVigencia } from './campos';

/** Nombre y primer apellido: cabe en una celda de la grilla. */
function nombreCorto(entrenador: { nombres: string; apellidos: string }): string {
  return `${entrenador.nombres.split(' ')[0] ?? ''} ${entrenador.apellidos.split(' ')[0] ?? ''}`.trim();
}

/** Lo que se ve de la ocupación de una clase: sus inscritos (criterio 40 de 005). */
export type OcupacionPorClase = ReadonlyMap<string, { inscritos: number; cuposRestantes: number }>;

/** Las personas de cada clase que muestra la vista por clase de la lista de alumnos (`total` de `GET /api/alumnos/clases`, 025b, P-3). */
export type AlumnosPorClase = ReadonlyMap<string, number>;

interface Propiedades {
  clases: readonly Clase[];
  alElegir: (clase: Clase) => void;
  /** Los inscritos de cada clase. Sin ella (todavía no llega o no se pudo pedir), se ve solo el aforo. */
  ocupacion?: OcupacionPorClase | undefined;
  /** Las personas de cada clase para «Ver alumnos (N)». Sin ella (todavía no llega o falló), el enlace dice «Ver alumnos» sin número. */
  alumnos?: AlumnosPorClase | undefined;
  /** El mes en curso en Lima (`AAAA-MM`), de la API, para decir «Terminó en…» o «Hasta…» (031a). Sin él, el de hoy en Lima según el reloj. */
  mesEnCurso?: string | undefined;
}

/**
 * La semana (HU-17, RN-09): los seis días con clases (de lunes a sábado) por los bloques de 1 hora de 06:00 a 21:00, con cada clase en su bloque (nivel, entrenador y
 * aforo). En pantallas anchas se ven los seis días; en el celular, un día a la vez con un selector (RNF-01). Es la misma tabla: el
 * CSS solo oculta las columnas de los demás días. En domingo, que no tiene clases, el selector empieza en el lunes.
 */
export function GrillaSemanal({ clases, alElegir, ocupacion, alumnos, mesEnCurso }: Propiedades) {
  const [diaMovil, setDiaMovil] = useState<number>(() => {
    const hoy = diaDeLaSemanaEnLima();
    return DIAS_SEMANA.find((dia) => dia === hoy) ?? 1;
  });
  const columna = (dia: number) => (dia === diaMovil ? '' : 'hidden md:table-cell');
  const mes = mesEnCurso ?? mesActualEnLima();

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
                    <CeldaDelBloque
                      clases={clases.filter((c) => c.diaSemana === dia && c.horaInicio === bloque)}
                      dia={dia}
                      bloque={bloque}
                      alElegir={alElegir}
                      ocupacion={ocupacion}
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

function CeldaDelBloque({
  clases,
  dia,
  bloque,
  alElegir,
  ocupacion,
  alumnos,
  mesEnCurso,
}: {
  clases: readonly Clase[];
  dia: DiaSemana;
  bloque: Bloque;
  alElegir: (clase: Clase) => void;
  ocupacion: OcupacionPorClase | undefined;
  alumnos: AlumnosPorClase | undefined;
  mesEnCurso: string;
}) {
  if (clases.length === 0) {
    return <span className="block px-1 py-2 text-sm text-pizarra md:hidden">Sin clases</span>;
  }
  return (
    <>
      {clases.map((clase) => {
        const inactiva = !clase.activo;
        const entrenadorInactivo = !clase.entrenador.activo;
        const nombre = nombreCorto(clase.entrenador);
        const inscritos = ocupacion?.get(clase.id)?.inscritos;
        const nivel = NOMBRE_NIVEL[clase.nivel];
        const lineaDeOcupacion =
          inscritos === undefined ? `Aforo ${clase.aforo}` : `Inscritos ${inscritos} / ${clase.aforo}`;
        const vigencia = textosDeVigencia(clase, mesEnCurso);
        // El nombre accesible empieza con la descripción completa y termina con el texto que se ve en el botón, para que lo contenga (WCAG 2.5.3; PQ-E1).
        const etiqueta = [
          `Editar la clase ${nivel} del ${NOMBRE_DIA[dia].toLowerCase()} de ${bloque} a ${horaFinDe(bloque)}`,
          `entrenador ${nombre}`,
          `aforo ${clase.aforo}`,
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
              <span
                className={`block tabular-nums ${inscritos !== undefined && inscritos > clase.aforo ? 'font-semibold text-atencion' : ''}`}
              >
                {lineaDeOcupacion}
              </span>{' '}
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
