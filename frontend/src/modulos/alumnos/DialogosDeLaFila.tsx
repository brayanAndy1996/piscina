import type { MatriculaDelHorario, NivelNatacion, OfertaRenovacion } from '@aquagestion/contratos';
import { NOMBRE_NIVEL } from '@aquagestion/contratos';
import { useMutationState, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { esErrorDeApi } from '../../api/cliente';
import { Alerta, Cargando, ESTILO_BOTON, Modal } from '../../componentes/ui';
import { BotonDescargarPdf } from '../carnet/BotonDescargarPdf';
import { useCarnetDelAlumno } from '../carnet/hooks';
import { mensajeDeCarnet } from '../carnet/mensajes';
import { VistaCarnet } from '../carnet/VistaCarnet';
import { DialogoFoto } from '../foto/DialogoFoto';
import { CLAVE_SUBIR_FOTO_DEL_PANEL } from '../foto/hooks';
import { DialogoCambiarHorario } from '../mensualidades/DialogoCambiarHorario';
import { DialogoRenovar } from '../mensualidades/DialogoRenovar';
import { HorarioDeLasMatriculas } from '../mensualidades/HorarioDeLasMatriculas';
import { useHorarioDelAlumno, useOfertaRenovacion } from '../mensualidades/hooks';
import { mensajeDeOferta } from '../mensualidades/mensajes';
import { useAlPerderSesion } from '../sesion/hooks';
import { DialogoCambiarNivel } from './DialogoCambiarNivel';
import { DialogoRegenerarQr } from './DialogoRegenerarQr';
import { CLAVE_REGENERAR_QR, useClavesListaAlumnos } from './hooks';

/** Las acciones de la fila que abren un diálogo (spec 025a, criterio 18; «Cambiar nivel», lote 029, criterio 2.10). */
export type AccionDeLaFila = 'carnet' | 'foto' | 'renovar' | 'horario' | 'nivel' | 'qr';

export const TEXTO_ALUMNO_NO_DISPONIBLE = 'Este alumno ya no está disponible.';

interface Propiedades {
  alumnoId: string;
  nombres: string;
  apellidos: string;
  tieneFoto: boolean;
  /** El nivel general que muestra la fila: «Cambiar nivel» lo manda como el nivel que vio quien cambia. */
  nivel: NivelNatacion;
  accion: AccionDeLaFila;
  /** Cierra el diálogo sin cambios. */
  alCerrar: () => void;
  /** Cierra el diálogo después de un cambio guardado: quien lo usa vuelve a pedir la lista y muestra el aviso. */
  alHecho: (aviso: string) => void;
  /** El alumno ya no existe o no es de la academia (404): quien lo usa cierra el diálogo, lo dice y vuelve a pedir la lista. */
  alNoDisponible: () => void;
}

/** El alumno al que pertenece una mutación de la foto (`destino`) o del QR (`alumnoId`), o `null` si no es de un alumno. */
function alumnoDeLaMutacion(accion: AccionDeLaFila, variables: unknown): string | null {
  if (typeof variables !== 'object' || variables === null) return null;
  if (accion === 'qr')
    return 'alumnoId' in variables && typeof variables.alumnoId === 'string' ? variables.alumnoId : null;
  if (!('destino' in variables)) return null;
  const { destino } = variables;
  if (typeof destino !== 'object' || destino === null) return null;
  return 'tipo' in destino && destino.tipo === 'alumno' && 'id' in destino && typeof destino.id === 'string'
    ? destino.id
    : null;
}

/** Avisa una sola vez cuando la consulta del diálogo responde 404. */
function useAlNoDisponible(error: unknown, alNoDisponible: () => void) {
  const no = esErrorDeApi(error, 404);
  const aviso = useRef(alNoDisponible);
  useEffect(() => {
    aviso.current = alNoDisponible;
  });
  useEffect(() => {
    if (no) aviso.current();
  }, [no]);
}

/**
 * Los diálogos de la fila (criterio 19; DT-13): cada acción abre el diálogo que ya existe, con las mismas reglas, y pide lo que necesita al abrirse
 * (el carnet, la oferta de renovación, el horario). Lo que ya se guardó se avisa al cerrar: así, aunque el cambio saque al alumno del filtro
 * activo, el resultado del diálogo se alcanza a leer.
 */
export function DialogosDeLaFila(propiedades: Propiedades) {
  const { alumnoId, accion, alCerrar, alHecho, alNoDisponible } = propiedades;
  const nombre = `${propiedades.nombres} ${propiedades.apellidos}`;
  // Lo que se guardó con el diálogo todavía abierto (renovar y cambiar horario muestran su resultado antes de cerrarse).
  const guardado = useRef<string | null>(null);
  const [abiertoEn] = useState(() => Date.now());
  const cliente = useQueryClient();
  const clavesLista = useClavesListaAlumnos();

  const cerrar = () => {
    const aviso = guardado.current;
    if (aviso === null) alCerrar();
    else alHecho(aviso);
  };
  const guardar = (aviso: string) => {
    guardado.current = aviso;
  };

  // Un 404 al guardar una foto o regenerar el QR (el diálogo ya lo dice con sus palabras): además se cierra y se vuelve a pedir la lista.
  // Solo cuentan las fallas de la foto o del QR de este alumno: otra mutación de la página (u otro alumno) no cierra el diálogo.
  const fallas = useMutationState({
    filters: { mutationKey: accion === 'qr' ? CLAVE_REGENERAR_QR : CLAVE_SUBIR_FOTO_DEL_PANEL, status: 'error' },
    select: (mutacion) => ({
      error: mutacion.state.error,
      en: mutacion.state.submittedAt,
      alumno: alumnoDeLaMutacion(accion, mutacion.state.variables),
    }),
  });
  const noDisponibleAlGuardar =
    (accion === 'foto' || accion === 'qr') &&
    fallas.some((falla) => falla.alumno === alumnoId && falla.en >= abiertoEn && esErrorDeApi(falla.error, 404));
  const avisar = useRef(alNoDisponible);
  useEffect(() => {
    avisar.current = alNoDisponible;
  });
  useEffect(() => {
    if (noDisponibleAlGuardar) avisar.current();
  }, [noDisponibleAlGuardar]);

  switch (accion) {
    case 'carnet':
      return <DialogoVerCarnet alumnoId={alumnoId} alCerrar={cerrar} alNoDisponible={alNoDisponible} />;
    case 'foto':
      return (
        <DialogoFoto
          titulo={propiedades.tieneFoto ? 'Cambiar foto' : 'Agregar foto'}
          destino={{ tipo: 'alumno', id: alumnoId }}
          nombre={nombre}
          alCerrar={cerrar}
          alGuardar={() => alHecho(`Se guardó la foto de ${nombre}.`)}
        />
      );
    case 'renovar':
      return (
        <DialogoRenovarDeLaFila
          alumnoId={alumnoId}
          nombre={nombre}
          alCerrar={cerrar}
          alRenovar={(enVerificacion) =>
            guardar(
              enVerificacion
                ? `La renovación de ${nombre} quedó pendiente de verificación.`
                : `Se renovó la mensualidad de ${nombre}.`,
            )
          }
          alNoDisponible={alNoDisponible}
        />
      );
    case 'horario':
      return (
        <DialogoHorarioDeLaFila
          alumnoId={alumnoId}
          alCerrar={cerrar}
          alCambiar={() => guardar(`Se cambió el horario de ${nombre}.`)}
          alNoDisponible={alNoDisponible}
        />
      );
    case 'nivel':
      return (
        <DialogoCambiarNivel
          alumnoId={alumnoId}
          nombre={nombre}
          nivelActual={propiedades.nivel}
          alCerrar={() => {
            // La lista no se volvió a pedir mientras el diálogo estaba abierto (`refrescarLista`): se pide al cerrarlo, con o sin cambios.
            void cliente.invalidateQueries({ queryKey: clavesLista.todas });
            cerrar();
          }}
          refrescarLista={false}
          alCambiar={(respuesta) =>
            guardar(`Se cambió el nivel de ${nombre} a ${NOMBRE_NIVEL[respuesta.alumno.nivel]}.`)
          }
        />
      );
    case 'qr':
      return (
        <DialogoRegenerarQr
          alumnoId={alumnoId}
          nombre={nombre}
          alCerrar={cerrar}
          alRegenerar={() =>
            alHecho(
              `Se generó un QR nuevo para ${nombre}. El anterior ya no sirve: imprime el carnet nuevo y entrégaselo al alumno.`,
            )
          }
        />
      );
  }
}

function BotonCerrar({ alCerrar }: { alCerrar: () => void }) {
  return (
    <div className="mt-4 flex justify-end">
      <button type="button" onClick={alCerrar} className={ESTILO_BOTON.secundario}>
        Cerrar
      </button>
    </div>
  );
}

/** «Ver carnet»: la misma tarjeta de la ficha con «Descargar PDF». El carnet se pide al abrir. */
function DialogoVerCarnet({
  alumnoId,
  alCerrar,
  alNoDisponible,
}: {
  alumnoId: string;
  alCerrar: () => void;
  alNoDisponible: () => void;
}) {
  const consulta = useCarnetDelAlumno(alumnoId);
  useAlPerderSesion(consulta.error);
  useAlNoDisponible(consulta.error, alNoDisponible);
  const carnet = consulta.data;
  return (
    <Modal titulo="Carnet del alumno" alCerrar={alCerrar}>
      <div className="mt-3 space-y-3">
        {carnet ? (
          <>
            {consulta.isError && !esErrorDeApi(consulta.error, 401) ? (
              <Alerta>No pudimos actualizar el carnet. Lo que ves puede estar desactualizado.</Alerta>
            ) : null}
            <VistaCarnet carnet={carnet} acciones={<BotonDescargarPdf alumnoId={carnet.alumno.id} />} />
          </>
        ) : consulta.isError ? (
          esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>{mensajeDeCarnet(consulta.error)}</Alerta>
          )
        ) : (
          <Cargando texto="Cargando el carnet…" />
        )}
      </div>
      <BotonCerrar alCerrar={alCerrar} />
    </Modal>
  );
}

/** Hay meses que renovar si la oferta los permite y el alumno no está inactivo (como la sección «Mensualidad»). */
function sePuedeRenovar(oferta: OfertaRenovacion): boolean {
  return oferta.mesesPermitidos.length > 0 && oferta.alumno.estado !== 'INACTIVO';
}

/**
 * «Renovar»: pide la oferta al abrir. Con meses por renovar abre `DialogoRenovar` con esa oferta; si no, lo dice. La oferta se queda como llegó: después de
 * renovar se vuelve a pedir y ya no habría meses, pero el diálogo debe seguir mostrando su resultado.
 */
function DialogoRenovarDeLaFila({
  alumnoId,
  nombre,
  alCerrar,
  alRenovar,
  alNoDisponible,
}: {
  alumnoId: string;
  nombre: string;
  alCerrar: () => void;
  alRenovar: (enVerificacion: boolean) => void;
  alNoDisponible: () => void;
}) {
  const consulta = useOfertaRenovacion(alumnoId, null);
  useAlPerderSesion(consulta.error);
  useAlNoDisponible(consulta.error, alNoDisponible);
  const [congelada, setCongelada] = useState<OfertaRenovacion | null>(null);
  if (congelada === null && consulta.data && sePuedeRenovar(consulta.data)) setCongelada(consulta.data);
  const oferta = congelada ?? consulta.data;

  if (congelada) {
    return (
      <DialogoRenovar
        alumnoId={alumnoId}
        ofertaInicial={congelada}
        alCerrar={alCerrar}
        alRenovar={(respuesta) => alRenovar(respuesta.renovacion.estado === 'EN_VERIFICACION')}
      />
    );
  }
  return (
    <Modal titulo="Renovar la mensualidad" alCerrar={alCerrar}>
      <div className="mt-3 space-y-3">
        <p className="text-pizarra">
          Alumno: <strong className="break-words text-noche">{nombre}</strong>
        </p>
        {oferta ? (
          <p className="text-noche">No hay meses para renovar ahora.</p>
        ) : consulta.isError ? (
          esErrorDeApi(consulta.error, 401) ? null : (
            <Alerta>{mensajeDeOferta(consulta.error)}</Alerta>
          )
        ) : (
          <Cargando texto="Cargando los planes y las clases…" />
        )}
      </div>
      <BotonCerrar alCerrar={alCerrar} />
    </Modal>
  );
}

/**
 * «Cambiar horario»: las matrículas de este mes y del siguiente con «Cambiar horario de {mes}». Al elegir una, esta ventana se reemplaza por
 * `DialogoCambiarHorario` (no hay un diálogo dentro de otro: cada uno atrapa el foco y se cierra con Escape).
 */
function DialogoHorarioDeLaFila({
  alumnoId,
  alCerrar,
  alCambiar,
  alNoDisponible,
}: {
  alumnoId: string;
  alCerrar: () => void;
  alCambiar: () => void;
  alNoDisponible: () => void;
}) {
  const consulta = useHorarioDelAlumno(alumnoId);
  useAlNoDisponible(consulta.error, alNoDisponible);
  const [elegida, setElegida] = useState<MatriculaDelHorario | null>(null);
  if (elegida) {
    return <DialogoCambiarHorario alumnoId={alumnoId} matricula={elegida} alCerrar={alCerrar} alCambiar={alCambiar} />;
  }
  return (
    <Modal titulo="Cambiar horario" alCerrar={alCerrar} ancho="amplio">
      <div className="mt-3">
        <HorarioDeLasMatriculas
          alumnoId={alumnoId}
          textoSinMatriculas="Este alumno no tiene una mensualidad cuyo horario se pueda cambiar."
          alElegir={setElegida}
        />
      </div>
      <BotonCerrar alCerrar={alCerrar} />
    </Modal>
  );
}
