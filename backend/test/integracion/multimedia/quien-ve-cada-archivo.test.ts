// spec: 014-multimedia (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import { enLima } from '../../utilidades/caja';
import {
  crearAlumnoDe014,
  exigirFuncionalidadDe014,
  type FotoSembrada,
  galeriaDe,
  idsDe,
  listaDe,
  prepararEscenarioDeMultimedia,
  RUTA_MI_GALERIA,
  rutaArchivo,
  rutaLista,
  rutaMiArchivo,
  rutaMiMiniatura,
  rutaMiniatura,
  sembrarFoto,
} from '../../utilidades/escenario-multimedia';
import { cambiarHorario } from '../../utilidades/escenario-horario';
import { ejecutarComo } from '../../utilidades/base-datos';
import { codigoDe } from '../../utilidades/escenario-panel';
import { cookieDeSesion } from '../../utilidades/superadmins';
import { cookieDeUsuario, crearUsuarioDePrueba } from '../../utilidades/usuarios';

// Criterio 4 (crítico, RN-19, sección 2.1, DR-9): quién ve cada archivo. Escenario en A: los alumnos X1 y X2 (hermanos, criterio 4 de 011, cada uno con su cuenta), el entrenador E1 con X1 (y X2) en su clase, E2 con X1 en otra clase suya, E3 sin ninguno; fotos de X1 subidas por E1, por E2 y por el
// administrador; una de X2 de E1; una `ELIMINADA`, una `SUBIENDO` y una `DESCARTADA` de X1. Y un alumno de B con su foto. Para cada foto y cada sesión (administrador, secretaria, E1, E2, E3, X1, X2, Superadmin, alumno de B), la lista y los dos archivos responden lo que dice la definición «Quién ve un archivo»:
//   - el administrador ve las de X1 y X2, de los tres autores; E1 ve solo las que subió él; E2 solo las suyas; E3 ninguna (404 en la lista de X1 y en cada archivo);
//   - X1 ve en `/api/mi-panel/multimedia` las de X1 de los tres autores, y ninguna de X2; X2, al revés; el alumno de B ve solo la suya;
//   - nadie ve la `ELIMINADA`, la `SUBIENDO` ni la `DESCARTADA`; la secretaria y los alumnos reciben 403 en `/api/multimedia/…`; el Superadmin, 401.
// Si X1 deja de ser alumno de E1 (cambio de horario de 010c, reasignación de la clase de 004, o el día 1 sin renovar), desde la siguiente petición E1 recibe 404 en la lista de X1 y en sus archivos; el administrador y X1 las siguen viendo.
// Lecturas estrictas elegidas: «ve» un archivo es recibir 200 con los bytes guardados (los de la foto en `archivo`, los de la miniatura en `miniatura`); «no ve» es 404 `NO_ENCONTRADO` (o 403 o 401 según el rol); las listas se comparan como conjuntos de ids; X1 está en dos clases de planDos (c1 de E1 y c2 de E2) y X2 en una (c1);
// un cambio de horario a las clases de E2 se hace con la API de 010c; la reasignación de la clase se hace con SQL como dueño; «el día 1 sin renovar» es el 1/12/2026 a las 00:00:00.000 de Lima, con X1 sin matrícula de diciembre.

type Quien = 'admin' | 'secretaria' | 'e1' | 'e2' | 'e3' | 'x1' | 'x2' | 'superadmin' | 'alumnoB';
const PERSONAL: readonly Quien[] = ['admin', 'secretaria', 'e1', 'e2', 'e3', 'superadmin', 'x1', 'x2', 'alumnoB'];
const DEL_PANEL: readonly Quien[] = ['admin', 'secretaria', 'e1', 'e2', 'e3', 'superadmin', 'x1', 'x2', 'alumnoB'];

interface Foto {
  nombre: string;
  de: 'X1' | 'X2' | 'B';
  autor: 'E1' | 'E2' | 'ADMIN' | 'B';
  estado: 'VISIBLE' | 'ELIMINADA' | 'SUBIENDO' | 'DESCARTADA';
  sembrada?: FotoSembrada;
}

describe('quién ve cada archivo (criterio 4)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let x1: AlumnoDeAsistencia;
  let x2: AlumnoDeAsistencia;
  let alumnoDeB: AlumnoDeAsistencia;
  let fotos: Foto[];

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDeMultimedia(ctx);
    sesiones = sesionesDe012(ctx, esc);
    x1 = await crearAlumnoDe014(esc, {
      claseIds: [esc.c1.id, esc.c2.id],
      plan: esc.planDos,
      clasesTotales: 8,
      nombres: 'Hermana',
      apellidos: 'UnoMultimediaZq',
    });
    x2 = await crearAlumnoDe014(esc, {
      claseIds: [esc.c1.id],
      plan: esc.planUno,
      clasesTotales: 4,
      nombres: 'Hermano',
      apellidos: 'DosMultimediaZq',
    });
    alumnoDeB = await crearAlumnoDe014(esc, { claseIds: [esc.e.lunesB.id], academia: 'B', nombres: 'Bruna' });
    await exigirFuncionalidadDe014(ctx);
    const entrenadoraB = await crearUsuarioDePrueba({ academiaId: esc.e.B.id, rol: 'ENTRENADOR' });
    const A = esc.e.A.id;
    const de = (alumno: AlumnoDeAsistencia, subidoPor: string, estado: Foto['estado']) =>
      sembrarFoto(ctx, { academiaId: A, alumnoId: alumno.alumnoId, subidoPor, estado });
    fotos = [
      { nombre: 'X1 de E1', de: 'X1', autor: 'E1', estado: 'VISIBLE', sembrada: await de(x1, esc.E1.id, 'VISIBLE') },
      { nombre: 'X1 de E2', de: 'X1', autor: 'E2', estado: 'VISIBLE', sembrada: await de(x1, esc.E2.id, 'VISIBLE') },
      {
        nombre: 'X1 del administrador',
        de: 'X1',
        autor: 'ADMIN',
        estado: 'VISIBLE',
        sembrada: await de(x1, esc.e.adminA.id, 'VISIBLE'),
      },
      { nombre: 'X2 de E1', de: 'X2', autor: 'E1', estado: 'VISIBLE', sembrada: await de(x2, esc.E1.id, 'VISIBLE') },
      {
        nombre: 'X1 ELIMINADA',
        de: 'X1',
        autor: 'E1',
        estado: 'ELIMINADA',
        sembrada: await de(x1, esc.E1.id, 'ELIMINADA'),
      },
      {
        nombre: 'X1 SUBIENDO',
        de: 'X1',
        autor: 'E1',
        estado: 'SUBIENDO',
        sembrada: await de(x1, esc.E1.id, 'SUBIENDO'),
      },
      {
        nombre: 'X1 DESCARTADA',
        de: 'X1',
        autor: 'E1',
        estado: 'DESCARTADA',
        sembrada: await de(x1, esc.E1.id, 'DESCARTADA'),
      },
      {
        nombre: 'del alumno de B',
        de: 'B',
        autor: 'B',
        estado: 'VISIBLE',
        sembrada: await sembrarFoto(ctx, {
          academiaId: esc.e.B.id,
          alumnoId: alumnoDeB.alumnoId,
          subidoPor: entrenadoraB.id,
        }),
      },
    ];
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const cookieDe = (quien: Quien, instante?: Date): string => {
    if (quien === 'superadmin')
      return cookieDeSesion(esc.e.superadmin, instante ?? enLima('2026-11-15', '10:00:00.000'));
    const alumnos = { x1, x2, alumnoB: alumnoDeB };
    if (quien === 'x1' || quien === 'x2' || quien === 'alumnoB') {
      const a = alumnos[quien];
      return instante === undefined
        ? a.cookie
        : cookieDeUsuario({ id: a.usuarioId, academiaId: a.academiaId, rol: 'ALUMNO' }, instante);
    }
    if (instante !== undefined) {
      const usuario = { admin: esc.e.adminA, secretaria: esc.e.secretariaA, e1: esc.E1, e2: esc.E2, e3: esc.E3 }[quien];
      return cookieDeUsuario(usuario, instante);
    }
    return sesiones[quien];
  };
  /** ¿`quien` es el entrenador de ese alumno en el mes en curso? E1 tiene a X1 y a X2; E2, solo a X1. */
  const esAlumnoDe = (quien: Quien, foto: Foto): boolean =>
    quien === 'e1' ? foto.de === 'X1' || foto.de === 'X2' : quien === 'e2' ? foto.de === 'X1' : false;

  /** La definición «Quién ve un archivo» para las rutas `/api/multimedia/…`. */
  const vePersonal = (quien: Quien, foto: Foto): boolean => {
    if (foto.estado !== 'VISIBLE' || foto.de === 'B') return false;
    if (quien === 'admin') return true;
    if (quien === 'e1') return foto.autor === 'E1' && esAlumnoDe('e1', foto);
    if (quien === 'e2') return foto.autor === 'E2' && esAlumnoDe('e2', foto);
    return false;
  };
  /** La definición para `/api/mi-panel/multimedia/…`: las del propio alumno, de cualquier autor. */
  const vePanel = (quien: Quien, foto: Foto): boolean => {
    if (foto.estado !== 'VISIBLE') return false;
    return (
      (quien === 'x1' && foto.de === 'X1') ||
      (quien === 'x2' && foto.de === 'X2') ||
      (quien === 'alumnoB' && foto.de === 'B')
    );
  };

  /** El estado y el código esperados de una ruta de la familia `/api/multimedia/…` o `/api/mi-panel/multimedia/…` para esa sesión, cuando la foto no se ve. */
  function sinVer(quien: Quien, familia: 'personal' | 'panel'): [number, string] {
    if (quien === 'superadmin') return [401, 'NO_AUTENTICADO'];
    const dePersonal = ['admin', 'e1', 'e2', 'e3'].includes(quien);
    if (familia === 'personal') return dePersonal ? [404, 'NO_ENCONTRADO'] : [403, 'SIN_PERMISO'];
    return ['x1', 'x2', 'alumnoB'].includes(quien) ? [404, 'NO_ENCONTRADO'] : [403, 'SIN_PERMISO'];
  }

  describe('los dos archivos de cada foto (/api/multimedia/{id}/archivo y /miniatura)', () => {
    it.each(PERSONAL)(
      'con la sesión de %s, cada foto responde 200 con sus bytes si la definición dice que la ve y 404, 403 o 401 si no',
      async (quien) => {
        for (const foto of fotos) {
          const s = foto.sembrada!;
          for (const [ruta, bytes] of [
            [rutaArchivo(s.id), s.bytes],
            [rutaMiniatura(s.id), s.bytesMiniatura],
          ] as const) {
            const respuesta = await ctx.http.get(ruta, { cookie: cookieDe(quien) });
            if (vePersonal(quien, foto)) {
              expect(respuesta.status, `${quien} ${foto.nombre} ${ruta}: ${respuesta.texto.slice(0, 120)}`).toBe(200);
              expect(respuesta.cuerpo.equals(bytes), `${quien} ${foto.nombre}: los bytes guardados`).toBe(true);
            } else {
              expect(
                [respuesta.status, codigoDe(respuesta)],
                `${quien} ${foto.nombre} ${ruta}: ${respuesta.texto.slice(0, 120)}`,
              ).toEqual(sinVer(quien, 'personal'));
            }
          }
        }
      },
    );

    it.each(DEL_PANEL)(
      'con la sesión de %s, cada foto por /api/mi-panel/multimedia responde 200 con sus bytes si es del propio alumno y 404, 403 o 401 si no',
      async (quien) => {
        for (const foto of fotos) {
          const s = foto.sembrada!;
          for (const [ruta, bytes] of [
            [rutaMiArchivo(s.id), s.bytes],
            [rutaMiMiniatura(s.id), s.bytesMiniatura],
          ] as const) {
            const respuesta = await ctx.http.get(ruta, { cookie: cookieDe(quien) });
            if (vePanel(quien, foto)) {
              expect(respuesta.status, `${quien} ${foto.nombre} ${ruta}: ${respuesta.texto.slice(0, 120)}`).toBe(200);
              expect(respuesta.cuerpo.equals(bytes), `${quien} ${foto.nombre}: los bytes guardados`).toBe(true);
            } else {
              expect(
                [respuesta.status, codigoDe(respuesta)],
                `${quien} ${foto.nombre} ${ruta}: ${respuesta.texto.slice(0, 120)}`,
              ).toEqual(sinVer(quien, 'panel'));
            }
          }
        }
      },
    );
  });

  describe('las listas', () => {
    it('el administrador ve las de X1 (de los tres autores) y las de X2, y también la lista del alumno de B responde 404 (otra academia)', async () => {
      const deX1 = listaDe(await ctx.http.get(rutaLista(x1.alumnoId), { cookie: sesiones.admin }));
      const deX2 = listaDe(await ctx.http.get(rutaLista(x2.alumnoId), { cookie: sesiones.admin }));

      expect(idsDe(deX1).sort()).toEqual(
        fotos
          .filter((f) => vePersonal('admin', f) && f.de === 'X1')
          .map((f) => f.sembrada!.id)
          .sort(),
      );
      expect(idsDe(deX2).sort()).toEqual(fotos.filter((f) => f.de === 'X2').map((f) => f.sembrada!.id));
      const deB = await ctx.http.get(rutaLista(alumnoDeB.alumnoId), { cookie: sesiones.admin });
      expect([deB.status, codigoDe(deB)]).toEqual([404, 'NO_ENCONTRADO']);
    });

    it.each([
      ['e1', 'X1'],
      ['e1', 'X2'],
      ['e2', 'X1'],
    ] as const)('%s ve en la lista de %s solo las que subió él', async (quien, de) => {
      const alumno = de === 'X1' ? x1 : x2;

      const lista = listaDe(await ctx.http.get(rutaLista(alumno.alumnoId), { cookie: cookieDe(quien) }));

      expect(idsDe(lista).sort()).toEqual(
        fotos
          .filter((f) => f.de === de && vePersonal(quien, f))
          .map((f) => f.sembrada!.id)
          .sort(),
      );
      expect(lista.multimedia.length).toBeGreaterThan(0);
    });

    it('E2 recibe 404 en la lista de X2 (no es su alumno) y E3 recibe 404 en la de X1 y en la de X2', async () => {
      for (const [quien, alumno] of [
        ['e2', x2],
        ['e3', x1],
        ['e3', x2],
      ] as const) {
        const respuesta = await ctx.http.get(rutaLista(alumno.alumnoId), { cookie: cookieDe(quien) });

        expect([respuesta.status, codigoDe(respuesta)], quien).toEqual([404, 'NO_ENCONTRADO']);
      }
    });

    it('la secretaria, X1, X2 y el alumno de B reciben 403 en la lista, y el Superadmin 401', async () => {
      for (const quien of ['secretaria', 'x1', 'x2', 'alumnoB'] as const) {
        const respuesta = await ctx.http.get(rutaLista(x1.alumnoId), { cookie: cookieDe(quien) });
        expect([respuesta.status, codigoDe(respuesta)], quien).toEqual([403, 'SIN_PERMISO']);
      }
      const superadmin = await ctx.http.get(rutaLista(x1.alumnoId), { cookie: cookieDe('superadmin') });
      expect([superadmin.status, codigoDe(superadmin)]).toEqual([401, 'NO_AUTENTICADO']);
    });

    it.each(['x1', 'x2', 'alumnoB'] as const)(
      'la galería de %s trae las VISIBLE de su propio alumno, de cualquier autor, y ninguna de otro',
      async (quien) => {
        const galeria = galeriaDe(await ctx.http.get(RUTA_MI_GALERIA, { cookie: cookieDe(quien) }));

        expect(idsDe(galeria).sort()).toEqual(
          fotos
            .filter((f) => vePanel(quien, f))
            .map((f) => f.sembrada!.id)
            .sort(),
        );
        expect(galeria.multimedia.length).toBeGreaterThan(0);
      },
    );

    it('el personal recibe 403 en la galería del alumno y el Superadmin 401', async () => {
      for (const quien of ['admin', 'secretaria', 'e1', 'e2', 'e3'] as const) {
        const respuesta = await ctx.http.get(RUTA_MI_GALERIA, { cookie: cookieDe(quien) });
        expect([respuesta.status, codigoDe(respuesta)], quien).toEqual([403, 'SIN_PERMISO']);
      }
      const superadmin = await ctx.http.get(RUTA_MI_GALERIA, { cookie: cookieDe('superadmin') });
      expect([superadmin.status, codigoDe(superadmin)]).toEqual([401, 'NO_AUTENTICADO']);
    });
  });

  describe('cuando X1 deja de ser alumno de E1 (DR-9)', () => {
    const delE1 = () => fotos.find((f) => f.nombre === 'X1 de E1')!.sembrada!;

    /** Lo que pasa después: E1 recibe 404 en la lista de X1 y en sus archivos; E2, el administrador y X1 siguen igual. */
    async function comprobarQueE1YaNoLaVe(instante?: Date): Promise<void> {
      const cookieE1 = cookieDe('e1', instante);
      for (const respuesta of [
        await ctx.http.get(rutaLista(x1.alumnoId), { cookie: cookieE1 }),
        await ctx.http.get(rutaArchivo(delE1().id), { cookie: cookieE1 }),
        await ctx.http.get(rutaMiniatura(delE1().id), { cookie: cookieE1 }),
      ]) {
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 160)).toEqual([404, 'NO_ENCONTRADO']);
      }
      const admin = listaDe(await ctx.http.get(rutaLista(x1.alumnoId), { cookie: cookieDe('admin', instante) }));
      expect(idsDe(admin), 'el administrador sigue viendo las tres').toContain(delE1().id);
      expect(admin.multimedia).toHaveLength(3);
      const propia = galeriaDe(await ctx.http.get(RUTA_MI_GALERIA, { cookie: cookieDe('x1', instante) }));
      expect(idsDe(propia), 'X1 sigue viendo las tres').toContain(delE1().id);
      expect(propia.multimedia).toHaveLength(3);
      const archivo = await ctx.http.get(rutaMiArchivo(delE1().id), { cookie: cookieDe('x1', instante) });
      expect(archivo.status).toBe(200);
    }

    it('un cambio de horario (010c) que lo deja solo en clases de E2: E1 recibe 404 desde la siguiente petición, y E2 sigue viendo las suyas', async () => {
      const antes = listaDe(await ctx.http.get(rutaLista(x1.alumnoId), { cookie: sesiones.e1 }));
      expect(idsDe(antes), 'control: antes del cambio E1 ve la suya').toEqual([delE1().id]);

      const cambio = await cambiarHorario(ctx, sesiones.secretaria, x1.matriculaId, [esc.c2.id, esc.c2b.id], {
        motivo: 'El alumno pidió otro horario',
      });
      expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);

      await comprobarQueE1YaNoLaVe();
      const deE2 = listaDe(await ctx.http.get(rutaLista(x1.alumnoId), { cookie: sesiones.e2 }));
      expect(idsDe(deE2)).toEqual([fotos.find((f) => f.nombre === 'X1 de E2')!.sembrada!.id]);
    });

    it('la reasignación de las clases de E1 a E3 (004): E1 recibe 404 y E3 no ve las fotos de E1 aunque ahora sea su alumno', async () => {
      for (const claseId of [esc.c1.id]) {
        await ejecutarComo(
          'propietario',
          'UPDATE clases SET entrenador_id = $3::uuid WHERE academia_id = $1::uuid AND id = $2::uuid',
          [esc.e.A.id, claseId, esc.E3.id],
          { academiaId: esc.e.A.id },
        );
      }

      await comprobarQueE1YaNoLaVe();
      const deE3 = await ctx.http.get(rutaLista(x1.alumnoId), { cookie: sesiones.e3 });
      expect(deE3.status, 'E3 ahora tiene a X1').toBe(200);
      expect(listaDe(deE3).multimedia, 'pero no las que subió otro').toEqual([]);
      const archivo = await ctx.http.get(rutaArchivo(delE1().id), { cookie: sesiones.e3 });
      expect([archivo.status, codigoDe(archivo)]).toEqual([404, 'NO_ENCONTRADO']);
    });

    it('el día 1 de diciembre a las 00:00:00.000 de Lima, sin matrícula de diciembre: E1 recibe 404, y el administrador y X1 siguen viendo todo', async () => {
      const instante = enLima('2026-12-01', '00:00:00.000');
      ctx.reloj.fijar(instante);

      await comprobarQueE1YaNoLaVe(instante);
    });
  });
});
