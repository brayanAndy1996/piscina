import {
  type ClasePublica,
  type Cotizacion,
  type DescuentoAplicado,
  NOMBRE_DIA,
  NOMBRE_NIVEL,
  type NivelNatacion,
  type PlanPublico,
  type TextosConsentimiento,
} from '@aquagestion/contratos';
import { enlaceTelefono } from '../../../componentes/Telefono';
import { CampoCasilla } from '../../../componentes/ui';
import { formatearSoles } from '../../../lib/dinero';
import { formatearFechaCalendario, formatearMes, formatearMesDesde } from '../../../lib/fechas';
import { CampoCodigoDescuento } from '../../descuentos/CampoCodigoDescuento';
import { LineasDeDescuento } from '../../descuentos/LineasDeDescuento';
import { type FormularioInscripcion, mensajeDeError } from './comun';

/**
 * El monto a pagar y por qué: proporcional "N de M clases" si entra a mitad de mes, y que el precio ya incluye IGV (D-03, HU-34). Con un código aplicado,
 * el monto grande es el total con descuento y se ven las líneas «Precio · Descuento · Total» que dio la API (015, criterio 34).
 */
export function CuadroDeMonto({
  cotizacion,
  descuento = null,
}: {
  cotizacion: Cotizacion;
  descuento?: DescuentoAplicado | null;
}) {
  return (
    <section aria-label="Monto a pagar" className="tarjeta destacada p-4">
      <p className="text-sm text-pizarra">Monto a pagar por {formatearMes(cotizacion.mes)}</p>
      <p className="text-3xl font-bold tabular-nums text-noche">
        {formatearSoles(descuento ? descuento.total : cotizacion.monto)}
      </p>
      {descuento ? <LineasDeDescuento descuento={descuento} className="mt-2" /> : null}
      {cotizacion.esProporcional ? (
        <p className="mt-1 text-sm tabular-nums text-noche">
          Proporcional: {cotizacion.clasesTotales} de {cotizacion.clasesPorMes} clases (del{' '}
          {formatearFechaCalendario(cotizacion.fechaInicio)} al {formatearFechaCalendario(cotizacion.fechaFin)}). El
          plan completo cuesta {formatearSoles(cotizacion.precioPlan)}.
        </p>
      ) : (
        <p className="mt-1 text-sm tabular-nums text-noche">
          Mes completo: {cotizacion.clasesTotales} clases (del {formatearFechaCalendario(cotizacion.fechaInicio)} al{' '}
          {formatearFechaCalendario(cotizacion.fechaFin)}).
        </p>
      )}
      <p className="mt-1 text-sm text-pizarra">El precio ya incluye IGV.</p>
    </section>
  );
}

interface Propiedades {
  form: FormularioInscripcion;
  nombreCompleto: string;
  nivel: NivelNatacion;
  plan: PlanPublico;
  clases: readonly ClasePublica[];
  cotizacion: Cotizacion;
  /** El descuento del código aplicado, si hay uno (015, criterio 34). */
  descuento: DescuentoAplicado | null;
  codigo: {
    ocupado: boolean;
    error: string | null;
    alAplicar: (texto: string) => void;
    alQuitar: () => void;
  };
  menor: boolean;
  textos: TextosConsentimiento;
  /** El teléfono de la academia, para consultar el descuento por hermanos (lote 037, criterio 3.1). */
  telefono: string | null;
}

/**
 * Paso final: el resumen de lo elegido, la cotización y las casillas de los consentimientos con sus textos (HU-01, D-07, RNF-05). Los dos
 * primeros son obligatorios; el de imagen es opcional y no impide inscribirse.
 */
export function PasoResumen({
  form,
  nombreCompleto,
  nivel,
  plan,
  clases,
  cotizacion,
  descuento,
  codigo,
  menor,
  textos,
  telefono,
}: Propiedades) {
  const errores = form.formState.errors;
  const alCambiar = (ruta: 'consentimientos.datosPersonales' | 'consentimientos.deslinde' | 'consentimientos.imagen') =>
    form.register(ruta, { onChange: () => form.clearErrors(ruta) });
  const quien = menor ? 'Acepto, como padre, madre o apoderado,' : 'Acepto';
  return (
    <div className="space-y-5">
      <section aria-label="Lo que elegiste" className="tarjeta p-4">
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="font-medium text-pizarra sm:text-noche">Persona que se inscribe</dt>
          <dd className="mb-2 break-words text-noche sm:mb-0">{nombreCompleto}</dd>
          <dt className="font-medium text-pizarra sm:text-noche">Nivel</dt>
          <dd className="mb-2 text-noche sm:mb-0">{NOMBRE_NIVEL[nivel]}</dd>
          <dt className="font-medium text-pizarra sm:text-noche">Plan</dt>
          <dd className="mb-2 break-words text-noche sm:mb-0">{plan.nombre}</dd>
          <dt className="font-medium text-pizarra sm:text-noche">Mes</dt>
          <dd className="mb-2 text-noche sm:mb-0">{formatearMesDesde(cotizacion.mes, cotizacion.fechaInicio)}</dd>
          <dt className="font-medium text-pizarra sm:text-noche">Clases</dt>
          <dd className="mb-2 text-noche sm:mb-0">
            <ul>
              {clases.map((clase) => (
                <li key={clase.id}>
                  {NOMBRE_DIA[clase.diaSemana]} de {clase.horaInicio} a {clase.horaFin}
                </li>
              ))}
            </ul>
          </dd>
        </dl>
      </section>

      <CampoCodigoDescuento
        aplicado={descuento?.codigo ?? null}
        ocupado={codigo.ocupado}
        error={codigo.error}
        alAplicar={codigo.alAplicar}
        alQuitar={codigo.alQuitar}
      />

      <CuadroDeMonto cotizacion={cotizacion} descuento={descuento} />

      <p className="break-words text-sm text-pizarra">
        ¿Inscribes a hermanos? Para el descuento por hermanos,{' '}
        {telefono ? (
          <>
            comunícate con la academia al{' '}
            <a
              href={enlaceTelefono(telefono)}
              className="font-medium text-aqua-profundo underline hover:text-aqua-oscuro"
            >
              {telefono}
            </a>{' '}
            o acércate a ella.
          </>
        ) : (
          'acércate a la academia.'
        )}
      </p>

      <fieldset className="min-w-0 space-y-4">
        <legend className="titulo-tarjeta">Consentimientos</legend>
        <div>
          <p className="text-sm text-noche">{textos.DATOS_PERSONALES}</p>
          <CampoCasilla
            etiqueta={`${quien} el tratamiento de datos personales`}
            error={mensajeDeError(errores, 'consentimientos.datosPersonales')}
            {...alCambiar('consentimientos.datosPersonales')}
          />
        </div>
        <div>
          <p className="text-sm text-noche">{textos.DESLINDE}</p>
          <CampoCasilla
            etiqueta={`${quien} el deslinde de responsabilidad`}
            error={mensajeDeError(errores, 'consentimientos.deslinde')}
            {...alCambiar('consentimientos.deslinde')}
          />
        </div>
        <div>
          <p className="text-sm text-noche">{textos.IMAGEN}</p>
          <CampoCasilla etiqueta="Autorizo el uso de imagen (opcional)" {...alCambiar('consentimientos.imagen')} />
        </div>
      </fieldset>
    </div>
  );
}
