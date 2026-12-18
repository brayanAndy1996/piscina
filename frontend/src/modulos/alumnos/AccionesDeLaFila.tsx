import { type AlumnoDeLaLista, puede } from '@aquagestion/contratos';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { MenuDeAcciones, type OpcionDeMenu } from '../../componentes/MenuDeAcciones';
import { alcanceDe } from '../../lib/permisos';
import { veFotosDelAlumno } from '../multimedia/permisos';
import { useUsuario } from '../sesion/contexto';
import { type AccionDeLaFila, DialogosDeLaFila, TEXTO_ALUMNO_NO_DISPONIBLE } from './DialogosDeLaFila';
import { useClavesListaAlumnos } from './hooks';

/** Lo que la fila le dice a la página cuando una acción termina: un aviso de éxito o de error que se queda a la vista. */
export interface AvisoDeLaLista {
  tipo: 'exito' | 'error';
  texto: string;
}

interface Propiedades {
  alumno: AlumnoDeLaLista;
  alAvisar: (aviso: AvisoDeLaLista) => void;
}

/** Las secciones de `/panel/alumnos/{id}` a las que lleva el menú, con el `id` con que la página las marca (criterio 20). */
const SECCIONES = {
  ficha: 'Ficha',
  progreso: 'Progreso',
  mensualidad: 'Mensualidad',
  'uso-de-imagen': 'Uso de imagen',
  fotos: 'Fotos',
  'clases-recuperables': 'Clases recuperables',
  asistencia: 'Asistencia',
} as const;

/** La fila lleva a la ficha con este estado: «← Volver a la lista de alumnos» vuelve con los filtros que tenía (criterio 20). */
export const ESTADO_DESDE_LA_LISTA = { desdeLista: true } as const;

/**
 * El menú «Acciones» de una fila y los diálogos que abre (spec 025a, criterios 18 y 19; P13). Cada opción sale solo si el rol de la sesión la puede usar
 * (`puede` y `alcanceDe`, con las mismas condiciones con que `PaginaCarnetAlumno` muestra cada sección): esconderla es comodidad, porque cada acción
 * la sigue decidiendo su ruta de la API. Al terminar un diálogo con cambios, la lista se vuelve a pedir y la página muestra el aviso.
 */
export function AccionesDeLaFila({ alumno, alAvisar }: Propiedades) {
  const { rol } = useUsuario();
  const cliente = useQueryClient();
  const claves = useClavesListaAlumnos();
  const [accion, setAccion] = useState<AccionDeLaFila | null>(null);
  const nombre = `${alumno.nombres} ${alumno.apellidos}`;

  const volverAPedirLaLista = useCallback(
    () => cliente.invalidateQueries({ queryKey: claves.todas }),
    [cliente, claves.todas],
  );
  const alCerrar = useCallback(() => setAccion(null), []);
  const alHecho = useCallback(
    (texto: string) => {
      setAccion(null);
      alAvisar({ tipo: 'exito', texto });
      void volverAPedirLaLista();
    },
    [alAvisar, volverAPedirLaLista],
  );
  const alNoDisponible = useCallback(() => {
    setAccion(null);
    alAvisar({ tipo: 'error', texto: TEXTO_ALUMNO_NO_DISPONIBLE });
    void volverAPedirLaLista();
  }, [alAvisar, volverAPedirLaLista]);

  const puedeCobrar = puede(rol, 'REGISTRAR_INSCRIPCION_Y_COBRO');
  const veFicha = alcanceDe(rol, 'VER_FICHA_ALUMNO') === 'TODO';
  const dialogos: OpcionDeMenu[] = [];
  const elegir = (clave: AccionDeLaFila, texto: string) =>
    dialogos.push({ tipo: 'boton', clave, texto, alElegir: () => setAccion(clave) });
  if (alcanceDe(rol, 'VER_CARNET') === 'TODO') elegir('carnet', 'Ver carnet');
  if (puedeCobrar) elegir('foto', alumno.tieneFoto ? 'Cambiar foto' : 'Agregar foto');
  if (puedeCobrar && alumno.estado !== 'INACTIVO') elegir('renovar', 'Renovar');
  if (puede(rol, 'MODIFICAR_HORARIO_ALUMNO')) elegir('horario', 'Cambiar horario');
  if (puede(rol, 'MODIFICAR_HORARIO_ALUMNO')) elegir('nivel', 'Cambiar nivel');
  if (puedeCobrar) elegir('qr', 'Regenerar QR');

  const secciones: (keyof typeof SECCIONES)[] = [];
  if (veFicha) secciones.push('ficha', 'progreso');
  if (puedeCobrar) secciones.push('mensualidad', 'uso-de-imagen');
  if (veFotosDelAlumno(rol)) secciones.push('fotos');
  if (puede(rol, 'AGENDAR_RECUPERACION')) secciones.push('clases-recuperables');
  if (alcanceDe(rol, 'VER_REPORTES_ASISTENCIA') === 'TODO') secciones.push('asistencia');
  const enlaces: OpcionDeMenu[] = secciones.map((id) => ({
    tipo: 'enlace',
    clave: id,
    texto: SECCIONES[id],
    a: `/panel/alumnos/${encodeURIComponent(alumno.id)}#${id}`,
    estado: ESTADO_DESDE_LA_LISTA,
  }));

  return (
    <>
      <MenuDeAcciones etiqueta={`Acciones de ${nombre}`} grupos={[dialogos, enlaces]} />
      {accion
        ? // En el `body` y no dentro de la tarjeta: al pasar el cursor la tarjeta sube con una transformación y un diálogo `fixed` dentro de ella
          // se acomodaría a la tarjeta y no a la ventana.
          createPortal(
            <DialogosDeLaFila
              alumnoId={alumno.id}
              nombres={alumno.nombres}
              apellidos={alumno.apellidos}
              tieneFoto={alumno.tieneFoto}
              nivel={alumno.nivel}
              accion={accion}
              alCerrar={alCerrar}
              alHecho={alHecho}
              alNoDisponible={alNoDisponible}
            />,
            document.body,
          )
        : null}
    </>
  );
}
