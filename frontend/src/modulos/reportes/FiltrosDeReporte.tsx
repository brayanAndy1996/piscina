import type { Alcance, RespuestaOpcionesDeReportes } from '@aquagestion/contratos';
import { useForm } from 'react-hook-form';
import { CampoSelect, CampoTexto, ESTILO_BOTON } from '../../componentes/ui';
import { ETIQUETA_METODO } from '../caja/montos';
import { CATALOGO, type ReporteDeLaPantalla } from './catalogo';
import {
  CAMPOS_POR_REPORTE,
  camposPorOmision,
  type CamposDeFiltros,
  consultaDeCampos,
  type ConsultaDeReporte,
} from './consulta';
import { ETIQUETA_DE_CONCEPTO, ETIQUETA_DE_ESTADO_DE_PAGO } from './formato';

interface PropiedadesFiltros {
  reporte: ReporteDeLaPantalla;
  opciones: RespuestaOpcionesDeReportes;
  /** `TODO` (el administrador) o `SU_CAJA` (la secretaria): la secretaria no elige persona y escribe el código en vez de elegirlo. */
  alcance: Alcance | undefined;
  /** Hoy en Lima, `AAAA-MM-DD`. */
  hoy: string;
  /** Los mensajes de un 400 de la API junto a su campo (una validación que la web no vio). */
  erroresDelServidor: Partial<Record<keyof CamposDeFiltros, string>>;
  alVer: (consulta: ConsultaDeReporte) => void;
}

/**
 * El formulario de filtros de un reporte (spec 033, criterio 41): las fechas con sus valores por omisión (criterio 10 a), los filtros del reporte con
 * las opciones que dio la API y el botón «Ver reporte». Lo escrito se valida con los esquemas del contrato antes de pedir nada.
 */
export function FiltrosDeReporte({ reporte, opciones, alcance, hoy, erroresDelServidor, alVer }: PropiedadesFiltros) {
  const form = useForm<CamposDeFiltros>({ defaultValues: camposPorOmision(reporte, hoy) });
  const { register, handleSubmit, setError, clearErrors, formState } = form;
  const esAdministrador = alcance === 'TODO';
  const porMeses = CATALOGO[reporte].porMeses === true;
  const tiene = (nombre: keyof CamposDeFiltros) => CAMPOS_POR_REPORTE[reporte].includes(nombre);
  const error = (campo: keyof CamposDeFiltros) => formState.errors[campo]?.message ?? erroresDelServidor[campo];
  const campo = (nombre: keyof CamposDeFiltros) => register(nombre, { onChange: () => clearErrors(nombre) });

  const ver = handleSubmit((campos) => {
    const resultado = consultaDeCampos(reporte, campos, hoy);
    if (resultado.ok) {
      alVer(resultado.consulta);
      return;
    }
    for (const [nombre, mensaje] of Object.entries(resultado.errores)) {
      setError(nombre as keyof CamposDeFiltros, { message: mensaje });
    }
  });

  return (
    <form
      onSubmit={(evento) => void ver(evento)}
      noValidate
      aria-label={`Filtros de ${CATALOGO[reporte].titulo}`}
      className="seccion space-y-4 p-4 sm:p-6"
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {porMeses ? (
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
        ) : (
          <>
            <CampoTexto etiqueta="Desde" type="date" max={hoy} error={error('desde')} {...campo('desde')} />
            <CampoTexto etiqueta="Hasta" type="date" max={hoy} error={error('hasta')} {...campo('hasta')} />
          </>
        )}

        {reporte === 'PAGOS_YAPE_TRANSFERENCIA' ? (
          <CampoSelect etiqueta="Estado del pago" error={error('estado')} {...campo('estado')}>
            <option value="">Pendientes y rechazados</option>
            {Object.entries(ETIQUETA_DE_ESTADO_DE_PAGO).map(([valor, texto]) => (
              <option key={valor} value={valor}>
                {texto}
              </option>
            ))}
          </CampoSelect>
        ) : null}

        {reporte === 'PAGOS_ENTRENADORES' ? (
          <CampoSelect etiqueta="Entrenador" error={error('entrenadorId')} {...campo('entrenadorId')}>
            <option value="">Todos los entrenadores</option>
            {opciones.entrenadores.map((entrenador) => (
              <option key={entrenador.id} value={entrenador.id}>
                {entrenador.nombres} {entrenador.apellidos}
              </option>
            ))}
          </CampoSelect>
        ) : null}

        {reporte === 'INGRESOS' ? (
          <>
            <CampoSelect etiqueta="Método de pago" error={error('metodo')} {...campo('metodo')}>
              <option value="">Todos los métodos</option>
              {Object.entries(ETIQUETA_METODO).map(([valor, texto]) => (
                <option key={valor} value={valor}>
                  {texto}
                </option>
              ))}
            </CampoSelect>
            <CampoSelect etiqueta="Concepto" error={error('concepto')} {...campo('concepto')}>
              <option value="">Todos los conceptos</option>
              {Object.entries(ETIQUETA_DE_CONCEPTO).map(([valor, texto]) => (
                <option key={valor} value={valor}>
                  {texto}
                </option>
              ))}
            </CampoSelect>
            <CampoSelect etiqueta="Plan" error={error('planId')} {...campo('planId')}>
              <option value="">Todos los planes</option>
              {opciones.planes.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.activo ? plan.nombre : `${plan.nombre} (inactivo)`}
                </option>
              ))}
            </CampoSelect>
          </>
        ) : null}

        {esAdministrador && tiene('personaId') ? (
          <CampoSelect etiqueta="Persona de la caja" error={error('personaId')} {...campo('personaId')}>
            <option value="">Todas las personas</option>
            {opciones.personas.map((persona) => (
              <option key={persona.id} value={persona.id}>
                {persona.nombres} {persona.apellidos}
              </option>
            ))}
          </CampoSelect>
        ) : null}

        {tiene('codigo') ? (
          esAdministrador ? (
            <CampoSelect etiqueta="Código de descuento" error={error('codigo')} {...campo('codigo')}>
              <option value="">Todos los códigos</option>
              {opciones.codigos.map((codigo) => (
                <option key={codigo} value={codigo}>
                  {codigo}
                </option>
              ))}
            </CampoSelect>
          ) : (
            <CampoTexto
              etiqueta="Código de descuento"
              type="text"
              autoComplete="off"
              maxLength={40}
              ayuda="Déjalo vacío para ver todos."
              error={error('codigo')}
              {...campo('codigo')}
            />
          )
        ) : null}
      </div>
      <p className="text-sm text-pizarra">
        {porMeses
          ? 'Si dejas los meses vacíos, se muestra el mes de hoy.'
          : CATALOGO[reporte].unSoloDia
            ? 'Si dejas las fechas vacías, se muestra el día de hoy.'
            : 'Si dejas las fechas vacías, se muestra desde el día 1 del mes hasta hoy.'}{' '}
        Puedes pedir hasta 12 meses.
      </p>
      <div className="flex sm:justify-end">
        <button type="submit" className={`${ESTILO_BOTON.primario} max-sm:flex-1`}>
          Ver reporte
        </button>
      </div>
    </form>
  );
}
