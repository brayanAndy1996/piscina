import { type MiClaseParticular, NOMBRE_DIA, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, ESTILO_BOTON, Insignia } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { diaDeLaSemanaDeFecha, formatearFechaCalendario } from '../../lib/fechas';
import { ETIQUETA_ESTADO } from '../clases-particulares/etiquetas';
import { textoDeEdad } from '../panel-alumno/etiquetas';
import { useAlPerderSesion } from '../sesion/hooks';
import { TEXTO_SIN_CLASES_PARTICULARES } from './etiquetas';
import { useMisClasesParticulares } from './hooks';

const COLOR_DE_ESTADO = { AUTORIZADA: 'azul', PAGADA: 'verde', REALIZADA: 'gris' } as const;

/**
 * «Mis clases particulares» (016b, criterio 40): las clases particulares del entrenador desde hoy, de solo lectura. Muestra el día, el horario,
 * el estado, y de la persona su nombre, edad y nivel con la marca «Aviso médico» (RN-21, DR-10). Sin precio, pago, contacto ni ficha: la
 * persona no tiene enlace porque su ficha solo se abre si es alumno suyo. Es independiente del horario semanal: se ve aunque no tenga clases
 * grupales.
 */
export function MisClasesParticulares() {
  const consulta = useMisClasesParticulares();
  useAlPerderSesion(consulta.error);
  const datos = consulta.data;

  return (
    <section aria-labelledby="titulo-mis-particulares" className="space-y-3">
      <h2 id="titulo-mis-particulares" className="text-xl font-semibold text-slate-900">
        Mis clases particulares
      </h2>
      {datos ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar tus clases particulares. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          {datos.clasesParticulares.length === 0 ? (
            <p className="rounded-xl bg-white p-4 text-slate-800 shadow-sm ring-1 ring-sky-100">
              {TEXTO_SIN_CLASES_PARTICULARES}
            </p>
          ) : (
            <ul aria-label="Mis clases particulares" className="space-y-3">
              {datos.clasesParticulares.map((clase) => (
                <ClaseParticularDelEntrenador key={clase.id} clase={clase} hoy={datos.hoy} />
              ))}
            </ul>
          )}
        </>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>No pudimos cargar tus clases particulares. {mensajeGeneral(consulta.error)}</Alerta>
            <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
              Volver a intentar
            </button>
          </div>
        )
      ) : (
        <p role="status" className="text-slate-700">
          Cargando tus clases particulares…
        </p>
      )}
    </section>
  );
}

function ClaseParticularDelEntrenador({ clase, hoy }: { clase: MiClaseParticular; hoy: string }) {
  const { alumno } = clase;
  return (
    <li className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-sky-100">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-slate-900">
            <span className="font-medium">
              {NOMBRE_DIA[diaDeLaSemanaDeFecha(clase.fecha)]} {formatearFechaCalendario(clase.fecha)}
            </span>
            , {clase.horaInicio} a {clase.horaFin}
          </p>
          <p className="break-words text-lg font-medium text-slate-900">
            {alumno.nombres} {alumno.apellidos}
          </p>
          <p className="text-sm text-slate-700">
            {textoDeEdad(alumno.edad)} · {NOMBRE_NIVEL[alumno.nivel]}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {clase.fecha === hoy ? <Insignia color="ambar">Hoy</Insignia> : null}
          <Insignia color={COLOR_DE_ESTADO[clase.estado]}>{ETIQUETA_ESTADO[clase.estado]}</Insignia>
          {alumno.avisoMedico ? <Insignia color="ambar">Aviso médico</Insignia> : null}
        </div>
      </div>
    </li>
  );
}
