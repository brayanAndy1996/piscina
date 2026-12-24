import {
  type ActualizarConfiguracion,
  actualizarConfiguracionSchema,
  type CampoConfiguracion,
  type CampoDatoDePago,
  CAMPOS_CONFIGURACION,
  CAMPOS_DATOS_DE_PAGO,
  CAMPOS_ENTEROS_CONFIGURACION,
  CLAVES_CONFIGURACION,
  type ConfiguracionAcademia,
  CONFIGURACION_POR_DEFECTO,
  LIMITES_CONFIGURACION,
  puede,
} from '@aquagestion/contratos';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link } from 'react-router';
import { Alerta, BarraDeAcciones, Cargando, CampoTexto, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { erroresPorCampo, mensajeGeneral } from '../../lib/errores';
import { esErrorDeApi } from '../../api/cliente';
import { useUsuario } from '../sesion/contexto';
import { esErrorDeCambioDeSesion, useAlPerderSesion } from '../sesion/hooks';
import { RequierePermiso } from '../sesion/RequierePermiso';
import { AvisoSinCupos } from './AvisoSinCupos';
import { useActualizarConfiguracion, useConfiguracion } from './hooks';
import { SeccionCuposPorHora } from './SeccionCuposPorHora';
import { SeccionLogo } from './SeccionLogo';
import { SeccionQrYape } from './SeccionQrYape';

/** Todo lo que el formulario edita: los seis valores de siempre y, desde la 007b, los datos de pago de la academia (criterio 53). */
type CampoDelFormulario = CampoConfiguracion | CampoDatoDePago;
const CAMPOS_DEL_FORMULARIO: readonly CampoDelFormulario[] = [...CAMPOS_CONFIGURACION, ...CAMPOS_DATOS_DE_PAGO];

/** Lo que el formulario guarda de cada campo: el texto de la entrada. Se convierte al enviar. */
type Campos = Record<CampoDelFormulario, string>;

const GRUPOS: readonly { titulo: string; descripcion: string; campos: readonly CampoDelFormulario[] }[] = [
  {
    titulo: 'Asistencia y mensualidades',
    descripcion: 'Cuándo se marca una asistencia como tarde y cuándo se avisa que una mensualidad está por vencer.',
    campos: ['toleranciaTardanzaMinutos', 'diasPorVencer', 'diasPrioridadRenovacion'],
  },
  {
    titulo: 'Seguridad del inicio de sesión',
    descripcion: 'Cuántos intentos fallidos se permiten y cuánto dura el bloqueo de la cuenta.',
    campos: ['intentosInicioSesion', 'minutosBloqueo'],
  },
  {
    titulo: 'Datos de pago',
    descripcion:
      'A dónde envían su Yape o su transferencia quienes se inscriben desde el enlace. Se muestran al terminar la inscripción y junto al formulario del comprobante; los que dejes vacíos no se muestran.',
    campos: [
      'yapeNumero',
      'yapeTitular',
      'transferenciaBanco',
      'transferenciaCuenta',
      'transferenciaCci',
      'transferenciaTitular',
      'whatsappComprobantes',
    ],
  },
];

function aTextos(configuracion: ConfiguracionAcademia): Campos {
  return {
    toleranciaTardanzaMinutos: String(configuracion.toleranciaTardanzaMinutos),
    diasPorVencer: String(configuracion.diasPorVencer),
    diasPrioridadRenovacion: String(configuracion.diasPrioridadRenovacion),
    intentosInicioSesion: String(configuracion.intentosInicioSesion),
    minutosBloqueo: String(configuracion.minutosBloqueo),
    telefono: configuracion.telefono ?? '',
    yapeNumero: configuracion.yapeNumero ?? '',
    yapeTitular: configuracion.yapeTitular ?? '',
    transferenciaBanco: configuracion.transferenciaBanco ?? '',
    transferenciaCuenta: configuracion.transferenciaCuenta ?? '',
    transferenciaCci: configuracion.transferenciaCci ?? '',
    transferenciaTitular: configuracion.transferenciaTitular ?? '',
    whatsappComprobantes: configuracion.whatsappComprobantes ?? '',
  };
}

/**
 * Solo los campos que cambiaron respecto de lo cargado (criterio 23). Un texto que no es un entero se deja tal cual: el esquema
 * compartido lo rechaza con su mensaje. Un teléfono vacío es `null` (quita el teléfono).
 */
function cambiosDe(textos: Campos, base: ConfiguracionAcademia): Record<string, unknown> {
  const cambios: Record<string, unknown> = {};
  for (const campo of CAMPOS_ENTEROS_CONFIGURACION) {
    const texto = textos[campo].trim();
    const valor = /^-?\d+$/.test(texto) ? Number(texto) : texto;
    if (valor !== base[campo]) cambios[campo] = valor;
  }
  const telefono = textos.telefono.trim() === '' ? null : textos.telefono.trim();
  if (telefono !== base.telefono) cambios.telefono = telefono;
  // Un dato de pago vacío es `null` (lo quita); la API no trae los que no tienen valor.
  for (const campo of CAMPOS_DATOS_DE_PAGO) {
    const valor = textos[campo].trim() === '' ? null : textos[campo].trim();
    if (valor !== (base[campo] ?? null)) cambios[campo] = valor;
  }
  return cambios;
}

/** Si las dos configuraciones valen lo mismo en todos los campos. */
function sonIguales(a: ConfiguracionAcademia, b: ConfiguracionAcademia): boolean {
  return (
    CAMPOS_CONFIGURACION.every((campo) => a[campo] === b[campo]) &&
    CAMPOS_DATOS_DE_PAGO.every((campo) => (a[campo] ?? null) === (b[campo] ?? null))
  );
}

const AVISO_BASE_NUEVA =
  'Otro administrador cambió la configuración mientras editabas. Actualizamos los campos que no tocaste; revisa los tuyos antes de guardar.';

const AVISO_SIN_COMPROBAR =
  'No pudimos comprobar si la configuración cambió. Tus cambios siguen aquí y puedes guardarlos.';

function esCampo(nombre: unknown): nombre is CampoDelFormulario {
  return CAMPOS_DEL_FORMULARIO.some((campo) => campo === nombre);
}

function esDatoDePago(campo: CampoDelFormulario): campo is CampoDatoDePago {
  return CAMPOS_DATOS_DE_PAGO.some((dato) => dato === campo);
}

/** El texto de ayuda de un campo: qué hace, su rango y su valor por defecto (criterio 23). */
function ayudaDe(campo: CampoDelFormulario): string {
  if (esDatoDePago(campo)) return CLAVES_CONFIGURACION[campo].ayuda;
  if (campo === 'telefono') return `${CLAVES_CONFIGURACION.telefono.ayuda} Por defecto: sin teléfono.`;
  const definicion = CLAVES_CONFIGURACION[campo];
  const { minimo, maximo } = LIMITES_CONFIGURACION[campo];
  const unidad = definicion.unidad;
  return `${definicion.ayuda} Rango: de ${minimo} a ${maximo} ${unidad}. Por defecto: ${definicion.porDefecto} ${unidad}.`;
}

/** `/panel/configuracion`: los valores que cada academia ajusta sin tocar el código (D-07, D-11, D-22; criterios 22 y 23). */
export function PaginaConfiguracion() {
  return (
    <RequierePermiso permiso="CONFIGURAR_ACADEMIA">
      <ContenidoConfiguracion />
    </RequierePermiso>
  );
}

function ContenidoConfiguracion() {
  const consulta = useConfiguracion();
  useAlPerderSesion(consulta.error);
  // El formulario se muestra solo con la respuesta pedida al entrar, nunca con la caché sola (criterio 27 a). Una vez a la vista,
  // sigue a la vista aunque un `GET` en segundo plano falle: no se pierden las ediciones (criterio 30).
  const recienPedida = consulta.isFetchedAfterMount && !consulta.isError && consulta.data !== undefined;
  const [yaMostrado, setYaMostrado] = useState(false);
  if (recienPedida && !yaMostrado) setYaMostrado(true);
  const verFormulario = recienPedida || (yaMostrado && consulta.data !== undefined);
  // El cupo por hora es de quien configura los horarios (criterio 18): hoy, el mismo administrador.
  const verCupos = puede(useUsuario().rol, 'CONFIGURAR_PLANES_HORARIOS_AFORO');

  return (
    <div className="flex flex-col gap-4">
      <Link to="/panel" className={ESTILO_ENLACE}>
        ← Volver al inicio
      </Link>
      <h1 className="titulo-pagina">Configuración</h1>
      <p className="text-pizarra">
        Ajusta los valores de tu academia. Los cambios valen desde que los guardas y no modifican lo que ya se registró.
      </p>
      {verFormulario && consulta.data ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? <Alerta>{AVISO_SIN_COMPROBAR}</Alerta> : null}
          {verCupos ? <AvisoSinCupos /> : null}
          <FormularioConfiguracion base={consulta.data} />
          {verCupos ? <SeccionCuposPorHora /> : null}
          <SeccionQrYape />
          <SeccionLogo />
        </>
      ) : consulta.isError ? (
        <div className="space-y-3">
          {esErrorDeApi(consulta.error, 401) ? null : <Alerta>{mensajeGeneral(consulta.error)}</Alerta>}
          <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
            Reintentar
          </button>
        </div>
      ) : (
        <Cargando texto="Cargando…" />
      )}
    </div>
  );
}

/**
 * El formulario se llena con la configuración que llega, pero compara siempre contra su propia base de llenado: la
 * configuración con la que se llenaron los campos por última vez (criterio 27). Así nunca envía como cambio un valor
 * viejo que el administrador no tocó.
 */
function FormularioConfiguracion({ base }: { base: ConfiguracionAcademia }) {
  const usuario = useUsuario();
  const [guardado, setGuardado] = useState(false);
  const [avisoBaseNueva, setAvisoBaseNueva] = useState(false);
  const [baseDeLlenado, setBaseDeLlenado] = useState(base);
  // La misma base en una referencia: el efecto que recibe una base nueva la lee sin depender de ella.
  const baseDeLlenadoRef = useRef(base);
  const { register, handleSubmit, setValue, getValues, setError, clearErrors, reset, control, formState } =
    useForm<Campos>({ defaultValues: aTextos(base) });
  const textos = useWatch({ control });

  const fijarBase = (nueva: ConfiguracionAcademia) => {
    baseDeLlenadoRef.current = nueva;
    setBaseDeLlenado(nueva);
  };

  const actualizar = useActualizarConfiguracion((configuracion) => {
    // La respuesta del PATCH es la nueva base (criterio 27 e).
    fijarBase(configuracion);
    reset(aTextos(configuracion));
    setAvisoBaseNueva(false);
    setGuardado(true);
  });
  useAlPerderSesion(actualizar.error);

  // Llega una base distinta de la de llenado (criterio 27 a y d).
  useEffect(() => {
    const anterior = baseDeLlenadoRef.current;
    if (sonIguales(base, anterior)) return;
    const editados = Object.keys(cambiosDe(getValues(), anterior));
    baseDeLlenadoRef.current = base;
    setBaseDeLlenado(base);
    if (editados.length === 0) {
      reset(aTextos(base));
      setAvisoBaseNueva(false);
      return;
    }
    const nuevos = aTextos(base);
    for (const nombre of CAMPOS_DEL_FORMULARIO) {
      if (!editados.includes(nombre)) setValue(nombre, nuevos[nombre]);
    }
    setAvisoBaseNueva(true);
  }, [base, getValues, reset, setValue]);

  const cambios = cambiosDe({ ...aTextos(baseDeLlenado), ...textos }, baseDeLlenado);
  const hayCambios = Object.keys(cambios).length > 0;

  const alEditar = (campo: CampoDelFormulario) => {
    clearErrors(campo);
    setGuardado(false);
  };

  const enviar = handleSubmit((valores) => {
    setGuardado(false);
    const pedido = actualizarConfiguracionSchema.safeParse(cambiosDe(valores, baseDeLlenado));
    if (!pedido.success) {
      const conError = new Set<string>();
      for (const problema of pedido.error.issues) {
        const campo = problema.path[0];
        // Un solo mensaje por campo: el primero es el más claro.
        if (esCampo(campo) && !conError.has(campo)) {
          conError.add(campo);
          setError(campo, { message: problema.message });
        }
      }
      return;
    }
    const datos: ActualizarConfiguracion = pedido.data;
    actualizar.mutate(datos, {
      onError: (error) => {
        for (const { campo, mensaje } of erroresPorCampo(error)) {
          if (esCampo(campo)) setError(campo, { message: mensaje });
        }
      },
    });
  });

  const errorGeneral =
    actualizar.isError &&
    !esErrorDeApi(actualizar.error, 401) &&
    !esErrorDeCambioDeSesion(actualizar.error) &&
    erroresPorCampo(actualizar.error).length === 0;

  function campo(nombre: CampoDelFormulario): ReactNode {
    const definicion = CLAVES_CONFIGURACION[nombre];
    const etiqueta = definicion.unidad ? `${definicion.etiqueta} (${definicion.unidad})` : definicion.etiqueta;
    const datoDePago = esDatoDePago(nombre);
    const porDefecto = datoDePago ? null : CONFIGURACION_POR_DEFECTO[nombre];
    return (
      <div key={nombre} className="space-y-2">
        <CampoTexto
          etiqueta={etiqueta}
          ayuda={ayudaDe(nombre)}
          error={formState.errors[nombre]?.message}
          autoComplete="off"
          {...(nombre === 'telefono' || nombre === 'yapeNumero' || nombre === 'whatsappComprobantes'
            ? { type: 'tel', inputMode: 'tel' as const }
            : datoDePago
              ? { inputMode: 'text' as const }
              : { inputMode: 'numeric' as const })}
          {...register(nombre, { onChange: () => alEditar(nombre) })}
        />
        <button
          type="button"
          onClick={() => {
            setValue(nombre, porDefecto === null ? '' : String(porDefecto), { shouldDirty: true });
            alEditar(nombre);
          }}
          className={ESTILO_BOTON.secundario}
        >
          {datoDePago ? 'Quitar este dato' : 'Usar el valor por defecto'}{' '}
          <span className="sr-only">de {definicion.etiqueta}</span>
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={(evento) => void enviar(evento)} noValidate className="space-y-4">
      {GRUPOS.map((grupo) => (
        <fieldset key={grupo.titulo} disabled={actualizar.isPending} className="seccion min-w-0 space-y-5 p-4 sm:p-6">
          <legend className="sr-only">{grupo.titulo}</legend>
          <div>
            <h2 className="titulo-seccion">{grupo.titulo}</h2>
            <p className="text-sm text-pizarra">{grupo.descripcion}</p>
          </div>
          <div className="grid gap-5 md:grid-cols-2">{grupo.campos.map(campo)}</div>
        </fieldset>
      ))}

      <fieldset disabled={actualizar.isPending} className="seccion min-w-0 space-y-5 p-4 sm:p-6">
        <legend className="sr-only">Identidad</legend>
        <div>
          <h2 className="titulo-seccion">Identidad</h2>
          <p className="text-sm text-pizarra">Cómo se presenta tu academia dentro del sistema.</p>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <CampoTexto
            etiqueta="Nombre de la academia"
            value={usuario.academia.nombre}
            readOnly
            ayuda="El nombre no se cambia desde aquí."
          />
          {campo('telefono')}
        </div>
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
          Configuración guardada.
        </p>
      ) : null}
      {errorGeneral ? <Alerta>{mensajeGeneral(actualizar.error)}</Alerta> : null}

      <BarraDeAcciones className="sm:justify-end">
        <button
          type="submit"
          disabled={!hayCambios || actualizar.isPending}
          className={`${ESTILO_BOTON.primario} w-full sm:w-auto`}
        >
          {actualizar.isPending ? 'Guardando…' : 'Guardar cambios'}
        </button>
      </BarraDeAcciones>
    </form>
  );
}
