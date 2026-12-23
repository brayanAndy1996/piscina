import { BUSQUEDA_MAXIMO, buscarMisAlumnosSchema, NOMBRE_NIVEL } from '@aquagestion/contratos';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, CampoTexto, ESTILO_BOTON, retrasoEscalonado } from '../../componentes/ui';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { textoDeEdad } from '../panel-alumno/etiquetas';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { DESDE_MIS_ALUMNOS, TEXTO_HAY_MAS_ALUMNOS, TEXTO_SIN_RESULTADOS } from './etiquetas';
import { useBuscarMisAlumnos } from './hooks';

interface Campos {
  texto: string;
}

const AYUDA = 'Escribe al menos 3 letras del nombre.';

/**
 * El buscador de alumnos del entrenador (spec 041a, criterios 6, 7 y 32): por nombre, con como mucho 20 resultados y sin páginas. El texto va en el cuerpo de un
 * `POST` y solo vive en el estado de la pantalla: nunca en la dirección ni en el almacenamiento del navegador.
 */
export function BuscadorDeMisAlumnos() {
  const { register, handleSubmit, setError, clearErrors, formState } = useForm<Campos>({
    defaultValues: { texto: '' },
  });
  const busqueda = useBuscarMisAlumnos();
  useAlPerderSesion(busqueda.error);
  const buscando = busqueda.isPending;
  const resultado = busqueda.data;

  const alEnviar = (campos: Campos) => {
    if (buscando) return;
    const validado = buscarMisAlumnosSchema.safeParse({ texto: campos.texto });
    if (!validado.success) {
      setError('texto', { message: AYUDA });
      return;
    }
    busqueda.mutate(validado.data, {
      onError: (falla) => {
        for (const { campo, mensaje } of erroresPorCampo(falla)) {
          if (campo === 'texto') setError('texto', { message: mensaje });
        }
      },
    });
  };

  const errorGeneral =
    busqueda.isError &&
    !esErrorDeApi(busqueda.error, 401) &&
    !esErrorDeCambioDeSesion(busqueda.error) &&
    erroresPorCampo(busqueda.error).length === 0;

  return (
    <div className="flex flex-col gap-4">
      <form
        role="search"
        aria-label="Buscar alumnos"
        onSubmit={(evento) => void handleSubmit(alEnviar)(evento)}
        noValidate
        className="seccion flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:p-6"
      >
        <div className="sm:flex-1">
          <CampoTexto
            etiqueta="Buscar por nombre"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            maxLength={BUSQUEDA_MAXIMO}
            ayuda={AYUDA}
            error={formState.errors.texto?.message}
            {...register('texto', { onChange: () => clearErrors('texto') })}
          />
        </div>
        <button type="submit" disabled={buscando} className={`${ESTILO_BOTON.primario} sm:mt-6`}>
          {buscando ? 'Buscando…' : 'Buscar'}
        </button>
      </form>

      {errorGeneral ? <Alerta>{mensajeGeneral(busqueda.error)}</Alerta> : null}

      {resultado ? (
        resultado.alumnos.length === 0 ? (
          <p role="status" className="tarjeta p-6 text-center text-pizarra">
            {TEXTO_SIN_RESULTADOS}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <ul aria-label="Alumnos encontrados" className="grid gap-3 sm:grid-cols-2">
              {resultado.alumnos.map((alumno, indice) => (
                <li key={alumno.id} className="animate-entrar" style={retrasoEscalonado(indice)}>
                  <Link
                    to={`/panel/mis-alumnos/${encodeURIComponent(alumno.id)}`}
                    state={DESDE_MIS_ALUMNOS}
                    className="tarjeta block h-full min-h-11 p-4 transition duration-120 hover:bg-menu-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
                  >
                    <span className="block font-semibold break-words text-aqua-profundo underline underline-offset-2">
                      {alumno.nombres} {alumno.apellidos}
                    </span>
                    <span className="block text-sm text-pizarra">
                      {textoDeEdad(alumno.edad)} · {NOMBRE_NIVEL[alumno.nivel]}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {resultado.hayMas ? (
              <p
                role="status"
                className="rounded-control border border-informacion/30 bg-informacion-fondo p-3 text-informacion"
              >
                {TEXTO_HAY_MAS_ALUMNOS}
              </p>
            ) : null}
          </div>
        )
      ) : null}
    </div>
  );
}
