import {
  type ActualizarClase,
  AFORO_MAXIMO,
  AFORO_MINIMO,
  BLOQUES,
  type Clase,
  DIAS_SEMANA,
  detallesChoqueDeLoteSchema,
  horaFinDe,
  NIVELES,
  NOMBRE_DIA,
  NOMBRE_NIVEL,
} from '@aquagestion/contratos';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { ErrorDeApi, esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  CampoCasilla,
  CampoSelect,
  CampoTexto,
  ESTILO_BOTON,
  GrupoCasillas,
  Modal,
} from '../../componentes/ui';
import { campoRaiz, useBaseDeLlenado } from '../../lib/base-de-llenado';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import type { EntrenadorElegible } from './api';
import {
  aCamposClase,
  cambiosDeClase,
  type CampoClase,
  type CamposClase,
  camposEditadosDeClase,
  type ErroresClase,
  esCampoClase,
  MENSAJE_SIN_CREAR,
  mensajeDeChoqueDeLote,
  mensajeVigenciaConInscritos,
  sonIgualesClases,
  validarCambiosDeClase,
  validarClasesNuevas,
} from './campos';
import { useActualizarClase, useCrearClasesEnLote, useEntrenadores } from './hooks';

export const MENSAJE_ENTRENADOR_NO_VALIDO = 'Elige un entrenador activo de tu academia.';
export const MENSAJE_ENTRENADOR_OCUPADO = 'Ese entrenador ya tiene otra clase activa a esa hora.';
export const MENSAJE_CLASE_DUPLICADA = 'Ya hay una clase activa de ese nivel el mismo día y a la misma hora.';

const OPCIONES_DIAS = DIAS_SEMANA.map((dia) => ({ valor: dia, etiqueta: NOMBRE_DIA[dia] }));

const detallesConInscritos = z.object({ inscritos: z.number().int().min(0) });

/** Cuántos inscritos trae un 409 de DR-5 (`detalles.inscritos`), o `null` si la respuesta no lo dice. */
function inscritosDe(error: unknown): number | null {
  if (!(error instanceof ErrorDeApi)) return null;
  const detalles = detallesConInscritos.safeParse(error.detalles);
  return detalles.success ? detalles.data.inscritos : null;
}

function frasePorInscritos(inscritos: number | null): string {
  if (inscritos === null) return 'La clase tiene inscritos';
  return `La clase tiene ${inscritos} ${inscritos === 1 ? 'inscrito' : 'inscritos'}`;
}

/** Lo que se explica ante `CLASE_CON_INSCRITOS`: primero hay que mover a los inscritos o cancelar sus solicitudes (DR-5 de 004). */
export function mensajeClaseConInscritos(inscritos: number | null): string {
  return `${frasePorInscritos(inscritos)}, así que no se puede desactivar. Primero hay que moverlos a otra clase o cancelar sus solicitudes.`;
}

/** El aforo que se quiere guardar y cuántos inscritos tiene la clase, a la espera de que la persona lo confirme. */
interface AforoPorConfirmar {
  cambios: ActualizarClase;
  inscritos: number | null;
}

export const AYUDA_VIGENCIA =
  'Déjalos vacíos si la clase se dicta todo el año. Si la clase sigue igual el mes siguiente, no le pongas fin: sus alumnos conservan la prioridad para renovar.';
const IDENTIFICADOR_AYUDA_VIGENCIA = 'ayuda-vigencia-de-la-clase';

const AVISO_BASE_NUEVA =
  'Otro administrador cambió esta clase mientras editabas. Actualizamos los campos que no tocaste; revisa los tuyos antes de guardar.';

/** "Crear clase" con uno o ningún día y "Crear N clases" con varios (criterio 17 de 024). */
function textoDelBotonCrear(dias: number): string {
  return dias > 1 ? `Crear ${dias} clases` : 'Crear clase';
}

export function nombreDeEntrenador(entrenador: { nombres: string; apellidos: string }): string {
  return `${entrenador.apellidos}, ${entrenador.nombres}`;
}

interface Propiedades {
  /** La clase que se edita (lo último que llegó del servidor), o `null` para crear una nueva. */
  clase: Clase | null;
  alCerrar: () => void;
  /** Se llama con las clases nuevas (una por día, de lunes a domingo) apenas responde la creación. */
  alCrear?: (clases: Clase[]) => void;
}

/**
 * "Nueva clase" y "Editar clase" (HU-17). Una clase creada solo cambia de entrenador, de aforo y de estado: para moverla se desactiva y
 * se crea otra (DR-4 de 004). Valida con los esquemas compartidos y muestra junto a cada campo los errores 400 y 409
 * (`ENTRENADOR_NO_VALIDO`, `ENTRENADOR_OCUPADO` y `CLASE_DUPLICADA`).
 *
 * "Nueva clase" elige uno o más días con casillas y crea una clase por día con `POST /api/clases/lote`, también con un solo día (spec 024,
 * DT-4). Es todo o nada: ante el 409 de un choque se nombra el día que chocó y no se creó ninguna clase.
 */
export function FormularioClase({ clase, alCerrar, alCrear }: Propiedades) {
  const form = useForm<CamposClase>({ defaultValues: aCamposClase(clase) });
  const { register, handleSubmit, setValue, setError, clearErrors, reset, control, formState } = form;
  const valores = useWatch({ control });
  const [guardado, setGuardado] = useState(false);
  // DR-5: bajar el aforo por debajo de los inscritos pide una confirmación aparte, que reenvía el mismo cuerpo con `confirmarAforoMenor`.
  const [porConfirmar, setPorConfirmar] = useState<AforoPorConfirmar | null>(null);
  const entrenadores = useEntrenadores();

  const { baseDeLlenado, fijarBase, avisoBaseNueva } = useBaseDeLlenado<CamposClase, Clase | null>({
    base: clase,
    form,
    aCampos: aCamposClase,
    camposEditados: camposEditadosDeClase,
    sonIguales: sonIgualesClases,
  });
  const editando = baseDeLlenado !== null;

  const crear = useCrearClasesEnLote((nuevas) => alCrear?.(nuevas));
  const actualizar = useActualizarClase((guardadaAhora) => {
    fijarBase(guardadaAhora);
    reset(aCamposClase(guardadaAhora));
    setPorConfirmar(null);
    setGuardado(true);
  });
  const escritura = editando ? actualizar : crear;
  const pendiente = crear.isPending || actualizar.isPending;
  useAlPerderSesion(crear.error, actualizar.error, entrenadores.error);

  const actuales: CamposClase = { ...aCamposClase(baseDeLlenado), ...valores };
  const hayCambios = baseDeLlenado ? Object.keys(cambiosDeClase(actuales, baseDeLlenado)).length > 0 : true;

  // Los choques del bloque dependen del nivel, el día, la hora, el entrenador y el estado: al cambiar uno, el aviso de choque ya no vale.
  const alEditar = (campo: CampoClase) => {
    if (campo === 'vigenciaInicio' || campo === 'vigenciaFin') {
      // Los dos meses se juzgan juntos (fin ≥ inicio, y los meses con alumnos): al tocar uno, el aviso del otro ya no vale.
      clearErrors(['vigenciaInicio', 'vigenciaFin']);
    } else {
      clearErrors(campo === 'aforo' ? campo : ['nivel', 'entrenadorId', 'activo', 'diasSemana', campo]);
    }
    setGuardado(false);
  };

  const ponerErrores = (errores: ErroresClase) => {
    for (const [campo, mensaje] of Object.entries(errores)) {
      if (esCampoClase(campo)) setError(campo, { message: mensaje });
    }
  };

  const alFallar = (error: unknown, cambios?: ActualizarClase) => {
    if (esErrorDeApi(error, 409, 'AFORO_MENOR_QUE_INSCRITOS') && cambios) {
      setPorConfirmar({ cambios, inscritos: inscritosDe(error) });
      return;
    }
    // Cualquier otra respuesta que marca campos cierra la confirmación: los mensajes se ven en el formulario.
    if (esErrorDeApi(error, 409) || esErrorDeApi(error, 400)) setPorConfirmar(null);
    if (esErrorDeApi(error, 409, 'CLASE_CON_INSCRITOS')) {
      setError('activo', { message: mensajeClaseConInscritos(inscritosDe(error)) });
      return;
    }
    if (esErrorDeApi(error, 409, 'VIGENCIA_CON_INSCRITOS')) {
      // El aviso va en el campo que se tocó: en el fin si solo cambió el fin, y en el inicio en cualquier otro caso (criterio 12 de 031a).
      const soloElFin = cambios?.vigenciaFin !== undefined && cambios.vigenciaInicio === undefined;
      setError(soloElFin ? 'vigenciaFin' : 'vigenciaInicio', { message: mensajeVigenciaConInscritos(error.detalles) });
      return;
    }
    if (esErrorDeApi(error, 409, 'ENTRENADOR_NO_VALIDO')) {
      setError('entrenadorId', { message: MENSAJE_ENTRENADOR_NO_VALIDO });
      return;
    }
    for (const codigo of ['CLASE_DUPLICADA', 'ENTRENADOR_OCUPADO'] as const) {
      if (!esErrorDeApi(error, 409, codigo)) continue;
      if (!editando) {
        // El lote nombra el día que chocó y no creó ninguna clase (criterio 18 de 024). Sin un día válido, el mensaje de siempre.
        const detalles = detallesChoqueDeLoteSchema.safeParse(error.detalles);
        if (detalles.success) {
          setError('diasSemana', { message: mensajeDeChoqueDeLote(codigo, detalles.data.diaSemana) });
          return;
        }
      }
      const mensaje = codigo === 'CLASE_DUPLICADA' ? MENSAJE_CLASE_DUPLICADA : MENSAJE_ENTRENADOR_OCUPADO;
      const sufijo = editando ? '' : ` ${MENSAJE_SIN_CREAR}`;
      // Al crear, choca el nivel o el entrenador; al reactivar una clase, el estado.
      const campo = codigo === 'ENTRENADOR_OCUPADO' ? 'entrenadorId' : editando ? 'activo' : 'nivel';
      setError(campo, { message: `${mensaje}${sufijo}` });
      return;
    }
    for (const { campo, mensaje } of erroresPorCampo(error)) {
      const raiz = campoRaiz(campo);
      if (esCampoClase(raiz)) setError(raiz, { message: mensaje });
    }
  };

  const enviar = handleSubmit((enviados) => {
    setGuardado(false);
    const campos: CamposClase = { ...aCamposClase(baseDeLlenado), ...enviados };
    if (baseDeLlenado === null) {
      const validado = validarClasesNuevas(campos);
      if (!validado.correcto) return ponerErrores(validado.errores);
      // Un doble clic o un reintento mientras se guarda no envía otra petición (la guarda está en el hook).
      crear.mutate(validado.datos, { onError: alFallar });
      return;
    }
    const validado = validarCambiosDeClase(campos, baseDeLlenado);
    if (!validado.correcto) return ponerErrores(validado.errores);
    actualizar.mutate(
      { id: baseDeLlenado.id, cambios: validado.datos },
      { onError: (falla) => alFallar(falla, validado.datos) },
    );
  });

  const confirmarAforoMenor = () => {
    if (!porConfirmar || !baseDeLlenado || actualizar.isPending) return;
    // El mismo cuerpo, con la confirmación.
    actualizar.mutate(
      { id: baseDeLlenado.id, cambios: { ...porConfirmar.cambios, confirmarAforoMenor: true } },
      { onError: (falla) => alFallar(falla, porConfirmar.cambios) },
    );
  };

  const errorGeneral =
    escritura.isError &&
    !esErrorDeApi(escritura.error, 401) &&
    !esErrorDeCambioDeSesion(escritura.error) &&
    !esErrorDeApi(escritura.error, 409) &&
    erroresPorCampo(escritura.error).length === 0;

  const error = (campo: CampoClase) => formState.errors[campo]?.message;
  const cerrar = () => {
    if (!pendiente) alCerrar();
  };

  // Los entrenadores activos y, al editar, también el actual aunque esté inactivo (se muestra marcado).
  const elegibles: EntrenadorElegible[] = [...(entrenadores.data ?? [])].filter(
    (entrenador) => entrenador.activo || entrenador.id === baseDeLlenado?.entrenador.id,
  );
  if (baseDeLlenado && !elegibles.some((entrenador) => entrenador.id === baseDeLlenado.entrenador.id)) {
    elegibles.push(baseDeLlenado.entrenador);
  }
  elegibles.sort((a, b) => nombreDeEntrenador(a).localeCompare(nombreDeEntrenador(b), 'es'));

  if (porConfirmar && baseDeLlenado) {
    const { inscritos, cambios } = porConfirmar;
    const falloDeLaConfirmacion =
      actualizar.isError &&
      !esErrorDeApi(actualizar.error, 401) &&
      !esErrorDeCambioDeSesion(actualizar.error) &&
      !esErrorDeApi(actualizar.error, 409, 'AFORO_MENOR_QUE_INSCRITOS');
    return (
      <Modal titulo="El aforo es menor que los inscritos" alCerrar={() => !pendiente && setPorConfirmar(null)}>
        <div className="mt-2 space-y-2 text-pizarra">
          <p>
            {frasePorInscritos(inscritos)} y quieres bajar su aforo a {cambios.aforo}.
          </p>
          <p>
            Nadie pierde su lugar, pero la clase no recibirá inscripciones nuevas hasta que sus inscritos bajen del
            aforo.
          </p>
        </div>
        {falloDeLaConfirmacion ? (
          <div className="mt-4">
            <Alerta>{mensajeGeneral(actualizar.error)}</Alerta>
          </div>
        ) : null}
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => setPorConfirmar(null)}
            disabled={pendiente}
            className={ESTILO_BOTON.secundario}
          >
            Volver
          </button>
          <button type="button" onClick={confirmarAforoMenor} disabled={pendiente} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Guardando…' : 'Confirmar'}
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal titulo={editando ? 'Editar clase' : 'Nueva clase'} alCerrar={cerrar}>
      <form onSubmit={(evento) => void enviar(evento)} noValidate className="mt-4 space-y-4">
        <fieldset disabled={pendiente} className="min-w-0 space-y-4">
          <legend className="sr-only">Datos de la clase</legend>
          {baseDeLlenado ? (
            <div className="hundido p-3 text-noche">
              <p className="font-medium">
                {NOMBRE_NIVEL[baseDeLlenado.nivel]} · {NOMBRE_DIA[baseDeLlenado.diaSemana]} de{' '}
                {baseDeLlenado.horaInicio} a {baseDeLlenado.horaFin}
              </p>
              <p className="text-sm text-pizarra">
                El nivel, el día y la hora no se cambian. Para mover la clase, desactívala y crea otra.
              </p>
            </div>
          ) : (
            <>
              <CampoSelect
                etiqueta="Nivel"
                error={error('nivel')}
                {...register('nivel', { onChange: () => alEditar('nivel') })}
              >
                <option value="">Elige un nivel</option>
                {NIVELES.map((nivel) => (
                  <option key={nivel} value={nivel}>
                    {NOMBRE_NIVEL[nivel]}
                  </option>
                ))}
              </CampoSelect>
              <GrupoCasillas
                leyenda="Días"
                ayuda="Se crea una clase por cada día, con el mismo nivel, hora, entrenador y aforo."
                error={error('diasSemana')}
                opciones={OPCIONES_DIAS}
                seleccionados={actuales.diasSemana}
                alCambiar={(nuevos) => {
                  setValue('diasSemana', nuevos, { shouldDirty: true });
                  alEditar('diasSemana');
                }}
              />
              <CampoSelect
                etiqueta="Bloque"
                error={error('horaInicio')}
                {...register('horaInicio', { onChange: () => alEditar('horaInicio') })}
              >
                <option value="">Elige un bloque</option>
                {BLOQUES.map((bloque) => (
                  <option key={bloque} value={bloque}>
                    {bloque} a {horaFinDe(bloque)}
                  </option>
                ))}
              </CampoSelect>
            </>
          )}

          {entrenadores.isError && !esErrorDeApi(entrenadores.error, 401) ? (
            <div className="space-y-2">
              <Alerta>No se pudo cargar la lista de entrenadores. {mensajeGeneral(entrenadores.error)}</Alerta>
              <button type="button" onClick={() => void entrenadores.refetch()} className={ESTILO_BOTON.secundario}>
                Reintentar
              </button>
            </div>
          ) : null}
          <CampoSelect
            etiqueta="Entrenador"
            error={error('entrenadorId')}
            {...register('entrenadorId', { onChange: () => alEditar('entrenadorId') })}
          >
            <option value="">{entrenadores.isPending ? 'Cargando entrenadores…' : 'Elige un entrenador'}</option>
            {elegibles.map((entrenador) => (
              <option key={entrenador.id} value={entrenador.id}>
                {nombreDeEntrenador(entrenador)}
                {entrenador.activo ? '' : ' (inactivo)'}
              </option>
            ))}
          </CampoSelect>
          {entrenadores.isSuccess && !elegibles.some((entrenador) => entrenador.activo) ? (
            <p className="text-sm text-pizarra">
              No hay entrenadores activos. Crea uno en «Usuarios» para poder armar clases.
            </p>
          ) : null}

          <CampoTexto
            etiqueta="Aforo (alumnos)"
            inputMode="numeric"
            autoComplete="off"
            ayuda={`De ${AFORO_MINIMO} a ${AFORO_MAXIMO} alumnos.`}
            error={error('aforo')}
            {...register('aforo', { onChange: () => alEditar('aforo') })}
          />
          <fieldset aria-describedby={IDENTIFICADOR_AYUDA_VIGENCIA} className="min-w-0 space-y-3">
            <legend className="text-etiqueta font-semibold text-noche">Vigencia de la clase</legend>
            <p id={IDENTIFICADOR_AYUDA_VIGENCIA} className="text-etiqueta text-pizarra">
              {AYUDA_VIGENCIA}
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <CampoTexto
                etiqueta="Se dicta desde"
                type="month"
                error={error('vigenciaInicio')}
                {...register('vigenciaInicio', { onChange: () => alEditar('vigenciaInicio') })}
              />
              <CampoTexto
                etiqueta="Hasta"
                type="month"
                error={error('vigenciaFin')}
                {...register('vigenciaFin', { onChange: () => alEditar('vigenciaFin') })}
              />
            </div>
          </fieldset>
          {editando ? (
            <CampoCasilla
              etiqueta="Clase activa"
              ayuda="Una clase inactiva se conserva en la grilla, pero ya no cuenta para los choques de horario."
              error={error('activo')}
              {...register('activo', { onChange: () => alEditar('activo') })}
            />
          ) : null}
        </fieldset>

        {avisoBaseNueva && hayCambios ? (
          <p
            role="status"
            className="rounded-tarjeta border border-atencion/30 bg-atencion-fondo p-4 font-medium text-atencion"
          >
            {AVISO_BASE_NUEVA}
          </p>
        ) : null}
        {guardado ? (
          <p role="status" className="rounded-tarjeta border border-exito/30 bg-exito-fondo p-4 font-medium text-exito">
            Clase guardada.
          </p>
        ) : null}
        {errorGeneral ? <Alerta>{mensajeGeneral(escritura.error)}</Alerta> : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={cerrar} disabled={pendiente} className={ESTILO_BOTON.secundario}>
            {editando ? 'Cerrar' : 'Cancelar'}
          </button>
          <button type="submit" disabled={!hayCambios || pendiente} className={ESTILO_BOTON.primario}>
            {pendiente ? 'Guardando…' : editando ? 'Guardar cambios' : textoDelBotonCrear(actuales.diasSemana.length)}
          </button>
        </div>
      </form>
    </Modal>
  );
}
