import {
  type Cotizacion,
  type DiaYHora,
  NOMBRE_NIVEL,
  type NivelNatacion,
  type PlanPublico,
  type TextosConsentimiento,
} from '@aquagestion/contratos';
import { enlaceTelefono } from '../../../componentes/Telefono';
import { CampoCasilla } from '../../../componentes/ui';
import { formatearSoles } from '../../../lib/dinero';
import { formatearPeriodo, formatearPeriodoDesde, nombreDelMes, rotuloDeMeses } from '../../../lib/fechas';
import { claveDeHorario, textoDeDiaYHora } from '../../horario/horario';
import { type FormularioInscripcion, mensajeDeError } from './comun';

/**
 * Lo que recibe quien paga: el mes completo y las clases del plan; con varios meses, las clases son de cada uno. Si en el primer mes ya quedan
 * menos fechas de su horario que clases, se dice cuántas (039, criterio 14).
 */
function textoDelMesCompleto({ periodo, clasesRestantes, clasesTotales }: Cotizacion): string {
  const clases = clasesTotales === 1 ? 'la clase' : `las ${clasesTotales} clases`;
  const base =
    periodo.cantidad > 1
      ? `Pagas los ${periodo.cantidad} meses completos y recibes ${clases} del plan en cada uno.`
      : `Pagas el mes completo y recibes ${clases} del plan.`;
  if (clasesRestantes >= clasesTotales) return base;
  const fechas = clasesRestantes === 1 ? 'queda 1 fecha' : `quedan ${clasesRestantes} fechas`;
  return `${base} En ${nombreDelMes(periodo.desde)} ${fechas} de tu horario; consulta con la academia cómo recuperar las demás.`;
}

/** El monto a pagar y por qué: el precio del mes completo, con el IGV incluido (D-03, D-43 punto 10). */
export function CuadroDeMonto({ cotizacion }: { cotizacion: Cotizacion }) {
  return (
    <section aria-label="Monto a pagar" className="tarjeta destacada p-4">
      <p className="text-sm text-pizarra">Monto a pagar por {formatearPeriodo(cotizacion.periodo)}</p>
      <p className="text-3xl font-bold tabular-nums text-noche">{formatearSoles(cotizacion.monto)}</p>
      <p className="mt-1 text-sm tabular-nums text-noche">{textoDelMesCompleto(cotizacion)}</p>
      <p className="mt-1 text-sm text-pizarra">El precio ya incluye IGV.</p>
    </section>
  );
}

interface Propiedades {
  form: FormularioInscripcion;
  nombreCompleto: string;
  nivel: NivelNatacion;
  plan: PlanPublico;
  horario: readonly DiaYHora[];
  cotizacion: Cotizacion;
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
  horario,
  cotizacion,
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
          <dt className="font-medium text-pizarra sm:text-noche">{rotuloDeMeses(cotizacion.periodo)}</dt>
          <dd className="mb-2 text-noche sm:mb-0">
            {formatearPeriodoDesde(cotizacion.periodo, cotizacion.fechaInicio)}
          </dd>
          <dt className="font-medium text-pizarra sm:text-noche">Horario</dt>
          <dd className="mb-2 text-noche sm:mb-0">
            <ul>
              {horario.map((fila) => (
                <li key={claveDeHorario(fila)}>{textoDeDiaYHora(fila)}</li>
              ))}
            </ul>
          </dd>
        </dl>
      </section>

      <CuadroDeMonto cotizacion={cotizacion} />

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
