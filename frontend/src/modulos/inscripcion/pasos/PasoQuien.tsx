import type { FormularioInscripcion } from './comun';
import { mensajeDeError } from './comun';

interface Propiedades {
  form: FormularioInscripcion;
  /** Con sesión de recepción se inscribe a otra persona: no dice «A mí» (038c, criterio 45). */
  esRecepcion: boolean;
}

/**
 * El primer paso (038c, criterio 45): a quién se inscribe. Solo ordena los pasos (para un menor, primero el apoderado); la respuesta no se envía y
 * la edad la sigue decidiendo la fecha de nacimiento.
 */
export function PasoQuien({ form, esRecepcion }: Propiedades) {
  const error = mensajeDeError(form.formState.errors, 'quien');
  const opciones = [
    { valor: 'MENOR', texto: 'A un menor de edad' },
    { valor: 'MAYOR', texto: esRecepcion ? 'A una persona mayor de edad' : 'A mí (soy mayor de edad)' },
  ];
  return (
    <div role="radiogroup" aria-label="¿A quién inscribes?" aria-describedby={error ? 'error-quien' : undefined}>
      <div className="grid gap-2 sm:grid-cols-2">
        {opciones.map((opcion) => (
          <label
            key={opcion.valor}
            className="flex min-h-14 cursor-pointer items-center gap-3 rounded-control border border-borde-suave bg-superficie p-3 text-base font-semibold text-noche has-[:checked]:border-aqua-profundo has-[:checked]:bg-estado-aqua-fondo has-[:checked]:ring-1 has-[:checked]:ring-aqua-profundo"
          >
            <input
              type="radio"
              value={opcion.valor}
              className="size-5 shrink-0 accent-aqua-profundo"
              {...form.register('quien', { onChange: () => form.clearErrors('quien') })}
            />
            <span className="min-w-0 break-words">{opcion.texto}</span>
          </label>
        ))}
      </div>
      {error ? (
        <p id="error-quien" role="alert" className="mt-1 text-etiqueta font-medium text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
