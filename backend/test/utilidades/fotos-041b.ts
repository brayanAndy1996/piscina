// spec: 041-entrenador-aprobaciones (pruebas protegidas)
import { expect } from 'vitest';
import { type AlumnoDeAsistencia } from './escenario-asistencia';
import { type AppCarnet } from './escenario-carnet';
import { AHORA_012, type EscenarioDelEntrenador, sesionesDe012 } from './escenario-entrenador';
import {
  crearAlumnoDe014,
  type EstadoFoto,
  type FilaMultimedia,
  fotoPorId,
  type FotoSembrada,
  type OpcionesFotoSembrada,
  prepararEscenarioDeMultimedia,
  sembrarFoto,
} from './escenario-multimedia';
import { cookieDeSesion } from './superadmins';
import { cookieDeUsuario, crearUsuarioDePrueba, type UsuarioDePrueba } from './usuarios';

/**
 * Lo que las pruebas NUEVAS de la 041b necesitan además de `escenario-multimedia.ts` (la siembra en cualquier estado, las rutas y las exigencias están allí):
 * el escenario con un alumno que no es de las clases de E1, la academia B con su entrenador y las claves de la lista del personal. No importa nada de la implementación.
 */

export interface Escenario041b {
  esc: EscenarioDelEntrenador;
  /** Alumno de A que NO es de las clases de E1 (está en c2, de E2): E1 lo atiende solo porque es visible. */
  x: AlumnoDeAsistencia;
  /** Otro alumno de A, de las clases de E1 (c1). */
  otro: AlumnoDeAsistencia;
  /** Alumno de B, con el entrenador de B. */
  xB: AlumnoDeAsistencia;
  EB: UsuarioDePrueba;
  sesiones: ReturnType<typeof sesionesDe012> & { eb: string; superadmin: string };
}

export async function escenario041b(ctx: AppCarnet): Promise<Escenario041b> {
  const esc = await prepararEscenarioDeMultimedia(ctx);
  const x = await crearAlumnoDe014(esc, {
    claseIds: [esc.c2.id],
    conApoderado: true,
    nombres: 'Xiomara',
    apellidos: 'FotoPropuestaZq',
  });
  const otro = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Otelo', apellidos: 'OtroAlumnoZq' });
  const xB = await crearAlumnoDe014(esc, {
    claseIds: [esc.e.lunesB.id],
    academia: 'B',
    nombres: 'Bruna',
    apellidos: 'FotoDeBeZq',
  });
  const EB = await crearUsuarioDePrueba({ academiaId: esc.e.B.id, rol: 'ENTRENADOR' });
  const base = sesionesDe012(ctx, esc);
  return {
    esc,
    x,
    otro,
    xB,
    EB,
    sesiones: {
      ...base,
      eb: cookieDeUsuario(EB, AHORA_012),
      superadmin: cookieDeSesion(esc.e.superadmin, AHORA_012),
    },
  };
}

/** Una foto de A del alumno (por defecto `x`) subida por E1, en el estado pedido; una `VISIBLE` la aprobó la secretaria. */
export const fotoDeE1 = (
  ctx: Pick<AppCarnet, 'raiz'>,
  e: Escenario041b,
  estado: EstadoFoto,
  sobre: Partial<OpcionesFotoSembrada> = {},
): Promise<FotoSembrada> =>
  sembrarFoto(ctx, {
    academiaId: e.esc.e.A.id,
    alumnoId: e.x.alumnoId,
    subidoPor: e.esc.E1.id,
    estado,
    ...(estado === 'VISIBLE' ? { resueltaPor: e.esc.e.secretariaA.id } : {}),
    ...sobre,
  });

export async function filaDeFoto(academiaId: string, id: string): Promise<FilaMultimedia> {
  const fila = await fotoPorId(academiaId, id);
  expect(fila, `la foto ${id} existe`).toBeDefined();
  return fila!;
}
