import { NOMBRE_GRADO_COLEGIO, NOMBRE_NIVEL, NOMBRE_PARENTESCO, puede } from '@aquagestion/contratos';
import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { esErrorDeApi } from '../../api/cliente';
import { enlaceTelefono } from '../../componentes/Telefono';
import { Alerta, Cargando, ESTILO_BOTON, ESTILO_ENLACE } from '../../componentes/ui';
import { mensajeGeneral } from '../../lib/errores';
import { formatearFechaCalendario } from '../../lib/fechas';
import { ETIQUETA_ESTADO_ALUMNO } from '../carnet/etiquetas';
import { textoDeEdad } from '../panel-alumno/etiquetas';
import { useUsuario } from '../sesion/contexto';
import { useAlPerderSesion } from '../sesion/hooks';
import { AvisoDeDatosGuardados } from './AvisoDeDatosGuardados';
import { DialogoCambiarNivel } from './DialogoCambiarNivel';
import { DatosMedicos, TEXTO_SIN_DATOS } from './DatosMedicos';
import { useAvisoDeDatos, useFichaDelPersonal } from './hooks';

const ESTILO_SECCION = 'tarjeta space-y-3 p-4 sm:p-6';

function Telefono({ numero }: { numero: string }) {
  return (
    <a
      href={enlaceTelefono(numero)}
      className="inline-flex min-h-11 items-center rounded-control font-semibold text-aqua-profundo underline hover:text-aqua-oscuro"
    >
      {numero}
    </a>
  );
}

function Lista({ titulo, children }: { titulo: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={ESTILO_SECCION}>
      <h3 id={id} className="titulo-tarjeta">
        {titulo}
      </h3>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-[auto_1fr]">{children}</dl>
    </section>
  );
}

function Fila({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-etiqueta font-semibold text-pizarra">{etiqueta}</dt>
      <dd className="min-w-0 break-words text-noche">{children}</dd>
    </>
  );
}

/**
 * La sección «Ficha» de `/panel/alumnos/{id}` para quien tiene `VER_FICHA_ALUMNO` con alcance `TODO` (spec 012, criterio 26; DR-6): los datos
 * médicos destacados primero, los datos personales y el apoderado. Solo lectura, con «Editar datos» para quien registra inscripciones (spec 042,
 * criterio 31). Un error de la ficha no afecta al resto de la página.
 */
export function SeccionFicha({ alumnoId }: { alumnoId: string }) {
  const idTitulo = useId();
  const consulta = useFichaDelPersonal(alumnoId);
  useAlPerderSesion(consulta.error);
  const ficha = consulta.data;
  const { rol } = useUsuario();
  // «Cambiar nivel» es de `MODIFICAR_HORARIO_ALUMNO` (administrador y secretaria; lote 029, criterio 2.10): esconderlo es comodidad, la API lo vuelve a comprobar.
  const puedeCambiarNivel = puede(rol, 'MODIFICAR_HORARIO_ALUMNO');
  const [cambiandoNivel, setCambiandoNivel] = useState(false);
  // La ficha nunca es de un `CLIENTE` (P-1); el permiso lo vuelve a comprobar la API.
  const puedeEditar = puede(rol, 'REGISTRAR_INSCRIPCION_Y_COBRO') && ficha !== undefined;
  const aviso = useAvisoDeDatos(alumnoId);

  return (
    <section aria-labelledby={idTitulo} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h2 id={idTitulo} className="titulo-seccion">
          Ficha
        </h2>
        {puedeEditar ? (
          <Link
            to={`/panel/alumnos/${encodeURIComponent(alumnoId)}/editar`}
            state={{ desdeFicha: true }}
            className={ESTILO_ENLACE}
          >
            Editar datos
          </Link>
        ) : null}
      </div>
      {aviso ? <AvisoDeDatosGuardados aviso={aviso} /> : null}
      {ficha ? (
        <>
          {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
            <Alerta>No pudimos actualizar la ficha. Lo que ves puede estar desactualizado.</Alerta>
          ) : null}
          <DatosMedicos ficha={ficha.fichaMedica} />
          <div className={ficha.apoderado ? 'grid gap-4 lg:grid-cols-2 lg:items-start' : 'grid gap-4'}>
            <Lista titulo="Datos personales">
              <Fila etiqueta="DNI">{ficha.alumno.dni}</Fila>
              <Fila etiqueta="Fecha de nacimiento">{formatearFechaCalendario(ficha.alumno.fechaNacimiento)}</Fila>
              <Fila etiqueta="Edad">
                {textoDeEdad(ficha.alumno.edad)}
                {ficha.alumno.esMenor ? ' · Menor de edad' : ''}
              </Fila>
              <Fila etiqueta="Teléfono">
                <Telefono numero={ficha.alumno.telefono} />
              </Fila>
              <Fila etiqueta="Correo">{ficha.alumno.correo ?? TEXTO_SIN_DATOS}</Fila>
              <Fila etiqueta="Dirección">{ficha.alumno.direccion ?? TEXTO_SIN_DATOS}</Fila>
              <Fila etiqueta="Grado de estudios">
                {ficha.alumno.gradoColegio ? NOMBRE_GRADO_COLEGIO[ficha.alumno.gradoColegio] : TEXTO_SIN_DATOS}
              </Fila>
              <Fila etiqueta="Nivel">
                <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  {NOMBRE_NIVEL[ficha.alumno.nivel]}
                  {puedeCambiarNivel ? (
                    <button
                      type="button"
                      onClick={() => setCambiandoNivel(true)}
                      className="inline-flex min-h-11 items-center rounded-control font-semibold text-aqua-profundo underline underline-offset-2 hover:text-aqua-oscuro focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-aqua-profundo"
                    >
                      Cambiar nivel
                    </button>
                  ) : null}
                </span>
              </Fila>
              <Fila etiqueta="Estado">{ETIQUETA_ESTADO_ALUMNO[ficha.alumno.estado]}</Fila>
            </Lista>
            {ficha.apoderado ? (
              <Lista titulo="Apoderado">
                <Fila etiqueta="Nombre">
                  {ficha.apoderado.nombres} {ficha.apoderado.apellidos}
                </Fila>
                <Fila etiqueta="Parentesco">{NOMBRE_PARENTESCO[ficha.apoderado.parentesco]}</Fila>
                <Fila etiqueta="DNI">{ficha.apoderado.dni}</Fila>
                <Fila etiqueta="Teléfono">
                  <Telefono numero={ficha.apoderado.telefono} />
                </Fila>
                <Fila etiqueta="Correo">{ficha.apoderado.correo ?? TEXTO_SIN_DATOS}</Fila>
              </Lista>
            ) : null}
          </div>
          {cambiandoNivel ? (
            <DialogoCambiarNivel
              alumnoId={ficha.alumno.id}
              nombre={`${ficha.alumno.nombres} ${ficha.alumno.apellidos}`}
              nivelActual={ficha.alumno.nivel}
              alCerrar={() => setCambiandoNivel(false)}
            />
          ) : null}
        </>
      ) : consulta.isError ? (
        esErrorDeApi(consulta.error, 401) ? null : (
          <div className="space-y-3">
            <Alerta>
              {esErrorDeApi(consulta.error, 404)
                ? 'No encontramos la ficha de este alumno.'
                : mensajeGeneral(consulta.error)}
            </Alerta>
            {esErrorDeApi(consulta.error, 404) ? null : (
              <button type="button" onClick={() => void consulta.refetch()} className={ESTILO_BOTON.secundario}>
                Volver a intentar
              </button>
            )}
          </div>
        )
      ) : (
        <Cargando texto="Cargando la ficha…" />
      )}
    </section>
  );
}
