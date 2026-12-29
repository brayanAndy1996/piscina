import {
  type DatosDelAlumno,
  DUENOS_DE_UN_DNI,
  type EditarDatosAlumnoEntrada,
  GRADOS_COLEGIO,
  NOMBRE_GRADO_COLEGIO,
  NOMBRE_PARENTESCO,
  NOMBRE_TIPO_SANGRE,
  PARENTESCOS,
  textosConsentimiento,
  TIPOS_SANGRE,
  VERSION_CONSENTIMIENTOS,
} from '@aquagestion/contratos';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { type Path, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { esErrorDeApi } from '../../api/cliente';
import {
  Alerta,
  Aviso,
  BarraDeAcciones,
  CampoAreaTexto,
  CampoCasilla,
  CampoSelect,
  CampoTexto,
  ESTILO_BOTON,
  ESTILO_ENLACE,
  Modal,
} from '../../componentes/ui';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { useSalirConCambios } from '../../lib/salir-con-cambios';
import { contactoDelApoderado, type Errores } from '../inscripcion/campos';
import { textosActualizadosDe } from '../inscripcion/errores';
import { useUsuario } from '../sesion/contexto';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { obtenerDatosDelAlumno } from './api';
import { type CamposDatos, camposDe, cuerpoDe, situacionDe, validarDatos } from './campos-datos';
import { type AvisoDeDatos, useEditarDatosDelAlumno } from './hooks';

const ESTILO_BLOQUE = 'tarjeta space-y-4 p-4 sm:p-6';

/** De quién es el DNI que ya está en uso (criterio 33). Nunca se dice quién. */
const MENSAJE_DNI_DE: Readonly<Record<(typeof DUENOS_DE_UN_DNI)[number], string>> = {
  ALUMNO: 'Ese DNI ya es de otro alumno.',
  INSCRIPCION: 'Ese DNI ya es de una inscripción que no se pagó.',
  PERSONAL: 'Ese DNI ya es de una persona del personal.',
};
const detallesDniEnUso = z.object({ en: z.enum(DUENOS_DE_UN_DNI) });

function mensajeDeDniEnUso(detalles: unknown, respaldo: string): string {
  const leido = detallesDniEnUso.safeParse(detalles);
  return leido.success ? MENSAJE_DNI_DE[leido.data.en] : respaldo;
}

const MENSAJE_DATOS_CAMBIARON = 'Otra persona cambió estos datos mientras los editabas.';

/** El campo de la página al que pertenece un error de la API (`apoderado.dni`), o `null` si no tiene uno. */
function campoDeError(ruta: string, campos: CamposDatos): string | null {
  if (ruta.startsWith('confirmacionDelApoderado')) return 'confirmacion';
  if (ruta === 'apoderado') return 'apoderado';
  if (ruta === 'fichaMedica.contactoEmergencia') return ruta;
  return ruta
    .split('.')
    .reduce<unknown>(
      (actual, parte) =>
        typeof actual === 'object' && actual !== null ? (actual as Record<string, unknown>)[parte] : undefined,
      campos,
    ) === undefined
    ? null
    : ruta;
}

interface Propiedades {
  /** Lo guardado cuando se abrió la página. El formulario arranca con esto y no cambia solo. */
  datos: DatosDelAlumno;
  /** «Ver los datos de ahora»: vuelve a pedirlos y arranca el formulario con ellos. Si no llegan, devuelve el error. */
  alRecargar: () => Promise<Error | null>;
  /** Vuelve a la ficha (al guardar o al cancelar). */
  alSalir: () => void;
  alGuardar: (aviso: AvisoDeDatos) => void;
}

/**
 * El formulario de «Editar datos» (spec 042, criterios 31 a 33): tres bloques en una columna en el celular, con «Guardar cambios» y «Cancelar»
 * siempre a la vista. Nada de lo escrito va a la dirección ni al almacenamiento del navegador.
 */
export function FormularioDatosAlumno({ datos, alRecargar, alSalir, alGuardar }: Propiedades) {
  const usuario = useUsuario();
  const form = useForm<CamposDatos>({ defaultValues: camposDe(datos) });
  const valores = useWatch({ control: form.control }) as CamposDatos;
  const { isDirty } = form.formState;
  const guardar = useEditarDatosDelAlumno(datos.alumno.id);
  const salida = useSalirConCambios(isDirty);
  useAlPerderSesion(guardar.error);
  const [errores, setErrores] = useState<Errores>({});
  const [intento, setIntento] = useState(0);
  const [porConfirmarDni, setPorConfirmarDni] = useState<EditarDatosAlumnoEntrada | null>(null);
  const [textosNuevos, setTextosNuevos] = useState<ReturnType<typeof textosActualizadosDe>>(null);
  const [recargando, setRecargando] = useState(false);
  const [falloAlRecargar, setFalloAlRecargar] = useState<Error | null>(null);
  const formulario = useRef<HTMLFormElement>(null);
  // La fecha de hoy la dice la API. Si la página quedó abierta pasada la medianoche, se vuelve a pedir solo eso: lo escrito se conserva.
  const [hoy, setHoy] = useState(datos.hoy);
  const vigentes = { ...datos, hoy };

  const situacion = situacionDe(valores, vigentes);
  const version = textosNuevos?.version ?? VERSION_CONSENTIMIENTOS;
  const textos = textosNuevos?.textos ?? textosConsentimiento(usuario.academia.nombre, { menor: true });

  // Tras un intento que no se envía, se lleva a la persona al primer campo con error.
  useEffect(() => {
    if (intento === 0) return;
    const marcado = formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-con-error="true"]');
    marcado?.focus();
    marcado?.scrollIntoView?.({ block: 'center' });
  }, [intento]);

  const olvidar = (...rutas: string[]) =>
    setErrores((actuales) =>
      rutas.some((ruta) => ruta in actuales)
        ? Object.fromEntries(Object.entries(actuales).filter(([ruta]) => !rutas.includes(ruta)))
        : actuales,
    );

  /** Registro de un campo de texto o de selección, con su error; al escribir, se borra. */
  const campo = (ruta: Path<CamposDatos>, ...tambien: string[]) => ({
    ...form.register(ruta, { onChange: () => olvidar(ruta, ...tambien) }),
    error: errores[ruta],
  });

  /** Trae la `hoy` de la API. Si no llega, se sigue con la anterior: el siguiente intento la vuelve a pedir. */
  const actualizarHoy = async () => {
    try {
      setHoy((await obtenerDatosDelAlumno(datos.alumno.id)).hoy);
    } catch {
      // El error de la API que la pidió ya se muestra.
    }
  };

  const enviar = (cuerpo: EditarDatosAlumnoEntrada) => {
    guardar.mutate(cuerpo, {
      onSuccess: ({ datos: guardados }) => {
        // Contra lo leído al abrir, no contra `cambios`: al repetir un guardado cuya respuesta se perdió, `cambios` llega vacío.
        const cambio = (campo: 'dni' | 'nombres' | 'apellidos') => guardados.alumno[campo] !== datos.alumno[campo];
        const dniCambio = cambio('dni');
        salida.permitir();
        alGuardar({
          // Sin cuenta no hay usuario de ingreso que avisarle.
          dni: dniCambio && guardados.cuenta ? guardados.alumno.dni : null,
          claveInicial: dniCambio && datos.cuenta?.debeCambiarClave === true,
          carnet: dniCambio || cambio('nombres') || cambio('apellidos'),
        });
      },
      onError: (error) => {
        if (esErrorDeApi(error, 409, 'DNI_EN_USO')) {
          setErrores({ 'alumno.dni': mensajeDeDniEnUso(error.detalles, error.message) });
          setIntento((n) => n + 1);
        } else if (esErrorDeApi(error, 409, 'TEXTOS_ACTUALIZADOS')) {
          setTextosNuevos(textosActualizadosDe(error.detalles));
          form.setValue('confirmacion', false);
        } else {
          const porCampo = erroresPorCampo(error).flatMap(({ campo: ruta, mensaje }) => {
            const destino = campoDeError(ruta, form.getValues());
            return destino ? [[destino, mensaje] as const] : [];
          });
          if (porCampo.length === 0) return;
          const marcar = () => {
            setErrores(Object.fromEntries(porCampo));
            setIntento((n) => n + 1);
          };
          // La API y la página no coinciden en si la persona pasa a ser menor: la casilla depende de la fecha de hoy.
          if (porCampo.some(([ruta]) => ruta === 'confirmacion')) void actualizarHoy().then(marcar);
          else marcar();
        }
      },
    });
  };

  const alEnviar = (evento: FormEvent) => {
    evento.preventDefault();
    if (guardar.isPending) return;
    const campos = form.getValues();
    const nuevos = validarDatos(campos, vigentes);
    setErrores(nuevos);
    setFalloAlRecargar(null);
    guardar.reset();
    if (Object.keys(nuevos).length > 0) {
      setIntento((n) => n + 1);
      return;
    }
    const cuerpo = cuerpoDe(campos, vigentes, version) as EditarDatosAlumnoEntrada;
    if (datos.cuenta && cuerpo.alumno.dni.trim() !== datos.alumno.dni) setPorConfirmarDni(cuerpo);
    else enviar(cuerpo);
  };

  const verLosDeAhora = async () => {
    setRecargando(true);
    setFalloAlRecargar(null);
    const fallo = await alRecargar();
    // Si se recargó, este formulario ya no existe: el nuevo arranca con lo de ahora.
    if (!fallo) return;
    setFalloAlRecargar(fallo);
    setRecargando(false);
  };

  const cambiaron = esErrorDeApi(guardar.error, 409, 'DATOS_CAMBIARON');
  const general =
    guardar.isError &&
    !cambiaron &&
    !esErrorDeApi(guardar.error, 409, 'DNI_EN_USO') &&
    !esErrorDeApi(guardar.error, 401) &&
    !esErrorDeCambioDeSesion(guardar.error)
      ? esErrorDeApi(guardar.error, 404)
        ? 'No encontramos la ficha de este alumno.'
        : mensajeGeneral(guardar.error)
      : null;
  // Un 401 no se muestra: la sesión se cierra sola.
  const sinLosDeAhora =
    falloAlRecargar && !esErrorDeApi(falloAlRecargar, 401)
      ? esErrorDeApi(falloAlRecargar, 404)
        ? 'No encontramos la ficha de este alumno.'
        : mensajeGeneral(falloAlRecargar)
      : null;
  // «Revisa los campos marcados» solo si hay alguno a la vista; el error de un campo que no está se dice con su mensaje.
  const aLaVista = (ruta: string) => {
    if (ruta === 'confirmacion') return situacion.pasaASerMenor;
    if (ruta === 'apoderado') return situacion.muestraApoderado;
    return ruta.startsWith('apoderado.') ? situacion.enviaApoderado : true;
  };
  const hayErrores = Object.keys(errores).some(aLaVista);
  const sinCampo = Object.entries(errores).flatMap(([ruta, mensaje]) => (aLaVista(ruta) ? [] : [mensaje]));

  const nombreApoderado = contactoDelApoderado(valores.apoderado);
  const datosDelApoderado = [nombreApoderado.nombre, nombreApoderado.telefono.trim()].filter(Boolean).join(', ');
  const usaApoderado = situacion.menor && valores.fichaMedica.contactoEsApoderado;
  const delContacto = [
    'fichaMedica.contactoEmergencia',
    'fichaMedica.contactoEmergencia.nombre',
    'fichaMedica.contactoEmergencia.telefono',
  ];

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={() => salida.pedirSalir(alSalir)} className={ESTILO_ENLACE}>
        ← Volver a la ficha
      </button>
      <div>
        <h1 className="titulo-pagina">Editar datos</h1>
        <p className="break-words text-pizarra">
          {datos.alumno.nombres} {datos.alumno.apellidos}
        </p>
      </div>

      <form ref={formulario} onSubmit={alEnviar} noValidate autoComplete="off" className="flex flex-col gap-4">
        <Bloque titulo="Datos personales">
          <div className="grid gap-4 md:grid-cols-2">
            <CampoTexto etiqueta="Nombres" autoComplete="off" {...campo('alumno.nombres')} />
            <CampoTexto etiqueta="Apellidos" autoComplete="off" {...campo('alumno.apellidos')} />
            <CampoTexto
              etiqueta="DNI"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              ayuda="8 dígitos. Es su usuario para entrar."
              {...campo('alumno.dni', 'apoderado.dni')}
            />
            <CampoTexto
              etiqueta="Fecha de nacimiento"
              type="date"
              {...form.register('alumno.fechaNacimiento', {
                onChange: () => {
                  olvidar('alumno.fechaNacimiento', 'apoderado', 'confirmacion', ...delContacto);
                  // Quien confirma lo hace para una fecha concreta: si cambia, se vuelve a marcar.
                  form.setValue('confirmacion', false);
                },
              })}
              error={errores['alumno.fechaNacimiento']}
            />
            <CampoTexto
              etiqueta="Celular"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              ayuda="9 dígitos, empieza con 9."
              {...campo('alumno.telefono')}
            />
            <CampoTexto
              etiqueta="Correo (opcional)"
              type="email"
              inputMode="email"
              autoComplete="off"
              {...campo('alumno.correo')}
            />
          </div>
          <CampoTexto etiqueta="Dirección (opcional)" autoComplete="off" {...campo('alumno.direccion')} />
          <CampoSelect etiqueta="Grado de estudios (opcional)" {...campo('alumno.gradoColegio')}>
            <option value="">Sin indicar</option>
            {GRADOS_COLEGIO.map((grado) => (
              <option key={grado} value={grado}>
                {NOMBRE_GRADO_COLEGIO[grado]}
              </option>
            ))}
          </CampoSelect>
        </Bloque>

        <Bloque titulo="Ficha médica">
          <p className="text-sm text-pizarra">
            Estos datos son de salud: solo los ve el personal autorizado de la academia.
          </p>
          <CampoSelect etiqueta="Tipo de sangre (opcional)" {...campo('fichaMedica.tipoSangre')}>
            <option value="">Sin indicar</option>
            {TIPOS_SANGRE.map((tipo) => (
              <option key={tipo} value={tipo}>
                {NOMBRE_TIPO_SANGRE[tipo]}
              </option>
            ))}
          </CampoSelect>
          <CampoAreaTexto etiqueta="Enfermedades (opcional)" {...campo('fichaMedica.enfermedades')} />
          <CampoAreaTexto etiqueta="Alergias (opcional)" {...campo('fichaMedica.alergias')} />
          <CampoAreaTexto etiqueta="Medicamentos (opcional)" {...campo('fichaMedica.medicamentos')} />
          <CampoTexto etiqueta="Seguro de salud (opcional)" autoComplete="off" {...campo('fichaMedica.seguro')} />
          <Grupo
            leyenda={situacion.menor ? 'Contacto de emergencia' : 'Contacto de emergencia (opcional)'}
            error={errores['fichaMedica.contactoEmergencia']}
          >
            {situacion.menor ? (
              <CampoCasilla
                etiqueta={datosDelApoderado ? `Es el apoderado (${datosDelApoderado})` : 'Es el apoderado'}
                {...form.register('fichaMedica.contactoEsApoderado', { onChange: () => olvidar(...delContacto) })}
              />
            ) : null}
            <div className="grid gap-4 md:grid-cols-2">
              {usaApoderado ? (
                // Con la casilla marcada se ven, sin poder editarlos, los datos que se enviarán.
                <div className="contents [&_input]:bg-hundido [&_input]:text-pizarra">
                  <CampoTexto
                    key="nombre-del-apoderado"
                    etiqueta="Nombre del contacto"
                    value={nombreApoderado.nombre}
                    disabled
                    readOnly
                    error={errores['fichaMedica.contactoEmergencia.nombre']}
                  />
                  <CampoTexto
                    key="celular-del-apoderado"
                    etiqueta="Celular del contacto"
                    value={nombreApoderado.telefono}
                    disabled
                    readOnly
                    error={errores['fichaMedica.contactoEmergencia.telefono']}
                  />
                </div>
              ) : (
                <>
                  <CampoTexto
                    key="nombre-del-contacto"
                    etiqueta="Nombre del contacto"
                    autoComplete="off"
                    {...campo('fichaMedica.contactoEmergencia.nombre', 'fichaMedica.contactoEmergencia')}
                  />
                  <CampoTexto
                    key="celular-del-contacto"
                    etiqueta="Celular del contacto"
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    ayuda="9 dígitos, empieza con 9."
                    {...campo('fichaMedica.contactoEmergencia.telefono', 'fichaMedica.contactoEmergencia')}
                  />
                </>
              )}
            </div>
          </Grupo>
        </Bloque>

        {situacion.muestraApoderado ? (
          <Bloque titulo="Apoderado">
            {errores['apoderado'] ? (
              <p role="alert" data-con-error="true" tabIndex={-1} className="text-etiqueta font-medium text-error">
                {errores['apoderado']}
              </p>
            ) : null}
            {situacion.enviaApoderado ? (
              <>
                {situacion.menor ? (
                  <p className="text-sm text-pizarra">
                    Es menor de 18 años: los datos de su padre, madre o apoderado son obligatorios.
                  </p>
                ) : null}
                <div className="grid gap-4 md:grid-cols-2">
                  <CampoTexto etiqueta="Nombres del apoderado" autoComplete="off" {...campo('apoderado.nombres')} />
                  <CampoTexto etiqueta="Apellidos del apoderado" autoComplete="off" {...campo('apoderado.apellidos')} />
                  <CampoTexto
                    etiqueta="DNI del apoderado"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={8}
                    ayuda="8 dígitos."
                    {...campo('apoderado.dni')}
                  />
                  <CampoTexto
                    etiqueta="Celular del apoderado"
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    ayuda="9 dígitos, empieza con 9."
                    {...campo('apoderado.telefono')}
                  />
                  <CampoSelect etiqueta="Parentesco" {...campo('apoderado.parentesco')}>
                    <option value="">Elige una opción</option>
                    {PARENTESCOS.map((parentesco) => (
                      <option key={parentesco} value={parentesco}>
                        {NOMBRE_PARENTESCO[parentesco]}
                      </option>
                    ))}
                  </CampoSelect>
                  <CampoTexto
                    etiqueta="Correo del apoderado (opcional)"
                    type="email"
                    inputMode="email"
                    autoComplete="off"
                    {...campo('apoderado.correo')}
                  />
                </div>
                {situacion.menor ? null : (
                  <button
                    type="button"
                    onClick={() => {
                      form.setValue('quitarApoderado', true, { shouldDirty: true });
                      setErrores((actuales) =>
                        Object.fromEntries(Object.entries(actuales).filter(([ruta]) => !ruta.startsWith('apoderado'))),
                      );
                    }}
                    className={ESTILO_BOTON.peligro}
                  >
                    Quitar apoderado
                  </button>
                )}
              </>
            ) : (
              <>
                <p role="status" className="text-noche">
                  El apoderado se quitará cuando guardes los cambios.
                </p>
                <button
                  type="button"
                  onClick={() => form.setValue('quitarApoderado', false, { shouldDirty: true })}
                  className={ESTILO_BOTON.secundario}
                >
                  No quitarlo
                </button>
              </>
            )}

            {situacion.pasaASerMenor ? (
              <Grupo leyenda="Consentimientos del apoderado">
                <p className="text-sm text-pizarra">
                  Con la fecha nueva es menor de edad. El apoderado debe leer estos textos y aceptarlos.
                </p>
                {textosNuevos ? (
                  <Aviso>Los textos se actualizaron. El apoderado debe leerlos y aceptarlos otra vez.</Aviso>
                ) : null}
                <p className="text-sm text-noche">{textos.DATOS_PERSONALES}</p>
                <p className="text-sm text-noche">{textos.DESLINDE}</p>
                <p className="text-sm text-pizarra">
                  Si el uso de imagen ya está autorizado, también queda aceptado a nombre del apoderado:
                </p>
                <p className="text-sm text-noche">{textos.IMAGEN}</p>
                <CampoCasilla
                  etiqueta="El apoderado los leyó y los aceptó"
                  error={errores['confirmacion']}
                  {...form.register('confirmacion', { onChange: () => olvidar('confirmacion') })}
                />
              </Grupo>
            ) : null}
          </Bloque>
        ) : null}

        <BarraDeAcciones siempre>
          {cambiaron ? (
            <div className="w-full space-y-2">
              <Alerta>{MENSAJE_DATOS_CAMBIARON}</Alerta>
              {sinLosDeAhora ? <Alerta>{sinLosDeAhora}</Alerta> : null}
              <button
                type="button"
                onClick={() => void verLosDeAhora()}
                disabled={recargando}
                className={ESTILO_BOTON.secundario}
              >
                Ver los datos de ahora
              </button>
            </div>
          ) : null}
          {general ? (
            <div className="w-full">
              <Alerta>{general}</Alerta>
            </div>
          ) : null}
          {sinCampo.length > 0 ? (
            <div className="w-full">
              <Alerta>{sinCampo.join(' ')}</Alerta>
            </div>
          ) : null}
          {hayErrores ? (
            <p className="w-full text-etiqueta font-medium text-error">Revisa los campos marcados.</p>
          ) : null}
          <button type="submit" disabled={guardar.isPending} className={`${ESTILO_BOTON.primario} grow sm:grow-0`}>
            {guardar.isPending ? 'Guardando…' : 'Guardar cambios'}
          </button>
          <button
            type="button"
            onClick={() => salida.pedirSalir(alSalir)}
            disabled={guardar.isPending}
            className={ESTILO_BOTON.secundario}
          >
            Cancelar
          </button>
        </BarraDeAcciones>
      </form>

      {porConfirmarDni ? (
        <Modal titulo="Cambiar el DNI" alCerrar={() => setPorConfirmarDni(null)}>
          <p className="mt-3 text-noche">
            Su usuario de ingreso pasará a ser {porConfirmarDni.alumno.dni.trim()}. Se cerrarán sus sesiones y su
            contraseña no cambia.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                const cuerpo = porConfirmarDni;
                setPorConfirmarDni(null);
                enviar(cuerpo);
              }}
              className={ESTILO_BOTON.primario}
            >
              Cambiar el DNI
            </button>
            <button type="button" onClick={() => setPorConfirmarDni(null)} className={ESTILO_BOTON.secundario}>
              Volver
            </button>
          </div>
        </Modal>
      ) : null}

      {salida.preguntando ? (
        <Modal titulo="¿Salir sin guardar?" alCerrar={salida.quedarse}>
          <p className="mt-3 text-noche">Los cambios que escribiste se perderán.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" onClick={salida.quedarse} className={ESTILO_BOTON.primario}>
              Seguir editando
            </button>
            <button type="button" onClick={salida.confirmar} className={ESTILO_BOTON.peligro}>
              Salir sin guardar
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function Bloque({ titulo, children }: { titulo: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={ESTILO_BLOQUE}>
      <h2 id={id} className="titulo-tarjeta">
        {titulo}
      </h2>
      {children}
    </section>
  );
}

/** Un grupo de campos con su leyenda y, si hace falta, un error del conjunto. */
function Grupo({ leyenda, error, children }: { leyenda: string; error?: string | undefined; children: ReactNode }) {
  const idError = useId();
  return (
    <fieldset aria-describedby={error ? idError : undefined} className="min-w-0 space-y-4 border-0 p-0">
      <legend className="titulo-tarjeta">{leyenda}</legend>
      {error ? (
        <p
          id={idError}
          role="alert"
          data-con-error="true"
          tabIndex={-1}
          className="text-etiqueta font-medium text-error"
        >
          {error}
        </p>
      ) : null}
      {children}
    </fieldset>
  );
}
