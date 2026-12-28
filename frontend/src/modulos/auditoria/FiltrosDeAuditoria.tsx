import {
  ACTORES_SIN_PERSONA,
  type ActorSinPersona,
  type AlumnoEncontrado,
  type RespuestaOpcionesDeAuditoria,
  TIPOS_DE_AUDITORIA,
} from '@aquagestion/contratos';
import { useEffect, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { CampoSelect, CampoTexto, ESTILO_BOTON } from '../../componentes/ui';
import { type AlumnoElegido, ElegirAlumno } from '../reportes/ElegirAlumno';
import {
  type CamposDeAuditoria,
  camposPorOmision,
  type ConsultaDeAuditoria,
  consultaDeCampos,
  type ErroresDeAuditoria,
} from './consulta';

const NOMBRE_SIN_PERSONA: Readonly<Record<ActorSinPersona, string>> = {
  WEB: 'Persona desde la web',
  AQUAGESTION: 'AquaGestión',
  SISTEMA: 'Sistema',
};

export interface FiltrosAplicados {
  campos: CamposDeAuditoria;
  alumno: AlumnoElegido | null;
  consulta: ConsultaDeAuditoria;
}

interface PropiedadesFiltros {
  /** Las opciones que dio la API; mientras no estén, se puede filtrar igual por fechas, tipo y alumno. */
  opciones: RespuestaOpcionesDeAuditoria | undefined;
  /** Con lo que se abre la pantalla (lo aplicado antes, si se vuelve a ella). */
  inicial: { campos: CamposDeAuditoria; alumno: AlumnoElegido | null };
  /** Hoy en Lima, `AAAA-MM-DD`. */
  hoy: string;
  /** Los mensajes de un 400 de la API junto a su campo. */
  erroresDelServidor: ErroresDeAuditoria;
  alAplicar: (filtros: FiltrosAplicados) => void;
}

/**
 * Los filtros de «Auditoría» (spec 036, criterio 19 a): fechas, tipo, quién y alumno, con «Ver operaciones» y «Limpiar». El alumno se busca con el buscador de los
 * reportes, que tiene su propio formulario: por eso los dos botones quedan fuera del de los filtros.
 */
export function FiltrosDeAuditoria({ opciones, inicial, hoy, erroresDelServidor, alAplicar }: PropiedadesFiltros) {
  const idFormulario = useId();
  const form = useForm<CamposDeAuditoria>({ defaultValues: inicial.campos });
  const { register, handleSubmit, setError, clearErrors, reset, setValue, getValues, formState } = form;
  const [alumno, setAlumno] = useState<AlumnoElegido | null>(inicial.alumno);
  const error = (campo: keyof CamposDeAuditoria) => formState.errors[campo]?.message ?? erroresDelServidor[campo];
  const campo = (nombre: keyof CamposDeAuditoria) => register(nombre, { onChange: () => clearErrors(nombre) });

  // Un valor restaurado de «Quién» no se podía marcar mientras no llegaban las personas: se vuelve a poner cuando llegan.
  useEffect(() => {
    if (opciones) setValue('quien', getValues('quien'));
  }, [opciones, setValue, getValues]);

  const aplicar = (campos: CamposDeAuditoria, elegido: AlumnoElegido | null) => {
    const resultado = consultaDeCampos(campos, elegido?.id, hoy);
    if (resultado.ok) {
      alAplicar({ campos, alumno: elegido, consulta: resultado.consulta });
      return;
    }
    for (const [nombre, mensaje] of Object.entries(resultado.errores)) {
      setError(nombre as keyof CamposDeAuditoria, { message: mensaje });
    }
  };

  const elegirAlumno = (elegido: AlumnoEncontrado | null) =>
    setAlumno(
      elegido === null
        ? null
        : { id: elegido.id, nombres: elegido.nombres, apellidos: elegido.apellidos, nivel: elegido.nivel },
    );

  const limpiar = () => {
    const vacios = camposPorOmision(hoy);
    reset(vacios);
    setAlumno(null);
    aplicar(vacios, null);
  };

  return (
    <div className="flex flex-col gap-4">
      <form
        id={idFormulario}
        onSubmit={(evento) => void handleSubmit((campos) => aplicar(campos, alumno))(evento)}
        noValidate
        aria-label="Filtros de la auditoría"
        className="seccion space-y-3 p-4 sm:p-6"
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <CampoTexto etiqueta="Desde" type="date" max={hoy} error={error('desde')} {...campo('desde')} />
          <CampoTexto etiqueta="Hasta" type="date" max={hoy} error={error('hasta')} {...campo('hasta')} />
          <CampoSelect etiqueta="Tipo" error={error('tipo')} {...campo('tipo')}>
            <option value="">Todos los tipos</option>
            {(opciones?.tipos ?? TIPOS_DE_AUDITORIA).map((tipo) => (
              <option key={tipo.valor} value={tipo.valor}>
                {tipo.nombre}
              </option>
            ))}
          </CampoSelect>
          <CampoSelect etiqueta="Quién" error={error('quien')} {...campo('quien')}>
            <option value="">Todos</option>
            {opciones ? (
              <optgroup label="Personal">
                {opciones.personas.map((persona) => (
                  <option key={persona.id} value={persona.id}>
                    {persona.nombres} {persona.apellidos} · {persona.rol}
                    {persona.activo ? '' : ' (inactivo)'}
                  </option>
                ))}
              </optgroup>
            ) : null}
            <optgroup label="Otros">
              {ACTORES_SIN_PERSONA.map((actor) => (
                <option key={actor} value={actor}>
                  {NOMBRE_SIN_PERSONA[actor]}
                </option>
              ))}
            </optgroup>
          </CampoSelect>
        </div>
        <p className="text-sm text-pizarra">
          Si dejas las fechas vacías, se muestra desde el día 1 del mes hasta hoy. Puedes pedir hasta 12 meses.
        </p>
      </form>

      <ElegirAlumno alumno={alumno} alElegir={elegirAlumno} error={erroresDelServidor.alumnoId} />

      {/* En el celular, uno debajo del otro y con «Ver operaciones» arriba: en una sola fila su texto no cabe. */}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button type="button" onClick={limpiar} className={ESTILO_BOTON.secundario}>
          Limpiar
        </button>
        <button type="submit" form={idFormulario} className={ESTILO_BOTON.primario}>
          Ver operaciones
        </button>
      </div>
    </div>
  );
}
