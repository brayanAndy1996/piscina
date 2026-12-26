// spec: 014-multimedia (pruebas protegidas)
// Actualizada por la 041b (spec 041-entrenador-aprobaciones, criterios 37, 38 y 46; D-43 y P-4): la secretaria ve las pendientes y las aprobadas; el entrenador ve las aprobadas de cualquier autor y las suyas, de cualquier alumno visible; hay fotos PENDIENTE y RECHAZADA. Los casos «deja de ser su alumno → 404» pasan a «deja de ser visible → 404», y lo que antes era 404 (la foto aprobada de otro autor, el alumno de otra clase) ahora se comprueba que responde 200.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet, fijarQr } from '../../utilidades/escenario-carnet';
import { type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import { enLima } from '../../utilidades/caja';
import {
  crearAlumnoDe014,
  exigirFuncionalidadDe014,
  exigirModeloDe041b,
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

// Criterio 4 de la 014 y criterio 38 de la 041b (crítico, RN-19, sección 2.1, D-43): quién ve cada archivo. Escenario en A: los alumnos X1 y X2 (hermanos, criterio 4 de 011, cada uno con su cuenta), el entrenador E1 con X1 (y X2) en su clase, E2 con X1 en otra clase suya, E3 sin ninguno; fotos `VISIBLE` de X1
// subidas por E1, por E2 y por el administrador; una de X2 de E1; una `PENDIENTE` y una `RECHAZADA` de X1 de E1 y de E2; una `ELIMINADA`, una `SUBIENDO` y una `DESCARTADA` de X1. Y un alumno de B con su foto. Para cada foto y cada sesión (administrador, secretaria, E1, E2, E3, X1, X2, Superadmin, alumno de B):
//   - el administrador y la secretaria ven las `PENDIENTE` y las `VISIBLE` de A; no ven las `RECHAZADA`;
//   - cada entrenador, de cualquier alumno visible, ve las `VISIBLE` de cualquier autor y las suyas `PENDIENTE`; sus `RECHAZADA` salen en su lista, con el motivo y sin imagen, solo durante el mes en que las subió;
//   - X1 ve en `/api/mi-panel/multimedia` las `VISIBLE` de X1 de los tres autores, y ninguna de X2 ni ninguna pendiente; X2, al revés; el alumno de B ve solo la suya;
//   - nadie ve la `ELIMINADA`, la `SUBIENDO` ni la `DESCARTADA`; los alumnos reciben 403 en `/api/multimedia/…`; el Superadmin, 401.
// Si el alumno deja de ser visible (`INACTIVO` o `CLIENTE`), el entrenador recibe 404 en su lista y en sus archivos, también en los suyos; que deje de estar en sus clases no cambia nada.
// Lecturas estrictas elegidas: «ve» un archivo es recibir 200 con los bytes guardados (los de la foto en `archivo`, los de la miniatura en `miniatura`); «no ve» es 404 `NO_ENCONTRADO` (o 403 o 401 según el rol); las listas se comparan como conjuntos de ids y cada foto de la lista lleva su `estado` y su `motivoRechazo` (`null` salvo en la rechazada); X1 está en dos clases de planDos (c1 de E1 y c2 de E2) y X2 en una (c1);
// un cambio de horario a las clases de E2 se hace con la API de 010c; la reasignación de la clase se hace con SQL como dueño; «el día 1 sin renovar» es el 1/12/2026 a las 00:00:00.000 de Lima, con X1 sin matrícula de diciembre.

type Quien = 'admin' | 'secretaria' | 'e1' | 'e2' | 'e3' | 'x1' | 'x2' | 'superadmin' | 'alumnoB';
const PERSONAL: readonly Quien[] = ['admin', 'secretaria', 'e1', 'e2', 'e3', 'superadmin', 'x1', 'x2', 'alumnoB'];
const DEL_PANEL: readonly Quien[] = ['admin', 'secretaria', 'e1', 'e2', 'e3', 'superadmin', 'x1', 'x2', 'alumnoB'];

interface Foto {
  nombre: string;
  de: 'X1' | 'X2' | 'B';
  autor: 'E1' | 'E2' | 'ADMIN' | 'B';
  estado: 'VISIBLE' | 'PENDIENTE' | 'RECHAZADA' | 'ELIMINADA' | 'SUBIENDO' | 'DESCARTADA';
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
    await exigirModeloDe041b();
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
        nombre: 'X1 PENDIENTE de E1',
        de: 'X1',
        autor: 'E1',
        estado: 'PENDIENTE',
        sembrada: await de(x1, esc.E1.id, 'PENDIENTE'),
      },
      {
        nombre: 'X1 PENDIENTE de E2',
        de: 'X1',
        autor: 'E2',
        estado: 'PENDIENTE',
        sembrada: await de(x1, esc.E2.id, 'PENDIENTE'),
      },
      {
        nombre: 'X1 RECHAZADA de E1',
        de: 'X1',
        autor: 'E1',
        estado: 'RECHAZADA',
        sembrada: await de(x1, esc.E1.id, 'RECHAZADA'),
      },
      {
        nombre: 'X1 RECHAZADA de E2',
        de: 'X1',
        autor: 'E2',
        estado: 'RECHAZADA',
        sembrada: await de(x1, esc.E2.id, 'RECHAZADA'),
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
  const AUTOR_DE: Partial<Record<Quien, Foto['autor']>> = { e1: 'E1', e2: 'E2' };
  const esEntrenador = (quien: Quien): boolean => quien === 'e1' || quien === 'e2' || quien === 'e3';

  /** La tabla del criterio 38 para la lista del personal y de los entrenadores (los alumnos del escenario son visibles). */
  const enLaLista = (quien: Quien, foto: Foto): boolean => {
    if (foto.de === 'B') return false;
    const esRecepcion = quien === 'admin' || quien === 'secretaria';
    const esSuya = AUTOR_DE[quien] === foto.autor;
    if (foto.estado === 'VISIBLE') return esRecepcion || esEntrenador(quien);
    if (foto.estado === 'PENDIENTE') return esRecepcion || esSuya;
    if (foto.estado === 'RECHAZADA') return esSuya;
    return false;
  };
  /** La definición «Quién ve un archivo» para las rutas `/api/multimedia/…`: lo de su lista, menos la rechazada (se ve su motivo, no la imagen). */
  const vePersonal = (quien: Quien, foto: Foto): boolean => foto.estado !== 'RECHAZADA' && enLaLista(quien, foto);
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
    const dePersonal = ['admin', 'secretaria', 'e1', 'e2', 'e3'].includes(quien);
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
    const esperadas = (quien: Quien, de: 'X1' | 'X2'): string[] =>
      fotos
        .filter((f) => f.de === de && enLaLista(quien, f))
        .map((f) => f.sembrada!.id)
        .sort();

    it.each(['admin', 'secretaria'] as const)(
      '%s ve las PENDIENTE y las VISIBLE de X1 (de los tres autores) y las de X2, ninguna RECHAZADA, y la lista del alumno de B responde 404 (otra academia)',
      async (quien) => {
        const deX1 = listaDe(await ctx.http.get(rutaLista(x1.alumnoId), { cookie: cookieDe(quien) }));
        const deX2 = listaDe(await ctx.http.get(rutaLista(x2.alumnoId), { cookie: cookieDe(quien) }));

        expect(idsDe(deX1).sort()).toEqual(esperadas(quien, 'X1'));
        expect(idsDe(deX2).sort()).toEqual(esperadas(quien, 'X2'));
        expect(deX1.multimedia).toHaveLength(5);
        for (const foto of fotos.filter((f) => f.de === 'X1' && enLaLista(quien, f))) {
          const enLista = deX1.multimedia.find((m) => m.id === foto.sembrada!.id);
          expect([enLista?.estado, enLista?.motivoRechazo], foto.nombre).toEqual([foto.estado, null]);
        }
        // 3 VISIBLE, 2 PENDIENTE y 1 SUBIENDO: las RECHAZADA, ELIMINADA y DESCARTADA no cuentan (criterios 40 y 46).
        expect(deX1.subidasDelMes).toEqual({ usadas: 6, maximo: 20 });
        const deB = await ctx.http.get(rutaLista(alumnoDeB.alumnoId), { cookie: cookieDe(quien) });
        expect([deB.status, codigoDe(deB)]).toEqual([404, 'NO_ENCONTRADO']);
      },
    );

    it.each([
      ['e1', 'X1'],
      ['e1', 'X2'],
      ['e2', 'X1'],
      ['e2', 'X2'],
      ['e3', 'X1'],
      ['e3', 'X2'],
    ] as const)(
      '%s ve en la lista de %s las VISIBLE de cualquier autor y solo las suyas PENDIENTE y RECHAZADA (con el motivo)',
      async (quien, de) => {
        const alumno = de === 'X1' ? x1 : x2;

        const lista = listaDe(await ctx.http.get(rutaLista(alumno.alumnoId), { cookie: cookieDe(quien) }));

        expect(idsDe(lista).sort()).toEqual(esperadas(quien, de));
        expect(lista.multimedia.length).toBeGreaterThan(0);
        for (const foto of fotos.filter((f) => f.de === de && enLaLista(quien, f))) {
          const enLista = lista.multimedia.find((m) => m.id === foto.sembrada!.id);
          expect([enLista?.estado, enLista?.motivoRechazo], foto.nombre).toEqual([
            foto.estado,
            foto.sembrada!.motivoRechazo,
          ]);
        }
      },
    );

    it('las rechazadas de E1 salen en su lista solo durante el mes en que las subió (Lima): el 30/11 a las 23:59:59.999 sí y el 1/12 a las 00:00:00.000 no', async () => {
      const rechazada = fotos.find((f) => f.nombre === 'X1 RECHAZADA de E1')!.sembrada!.id;
      for (const [instante, esta] of [
        [enLima('2026-11-30', '23:59:59.999'), true],
        [enLima('2026-12-01', '00:00:00.000'), false],
      ] as const) {
        ctx.reloj.fijar(instante);
        const lista = listaDe(await ctx.http.get(rutaLista(x1.alumnoId), { cookie: cookieDe('e1', instante) }));

        expect(idsDe(lista).includes(rechazada), instante.toISOString()).toBe(esta);
        const pendiente = fotos.find((f) => f.nombre === 'X1 PENDIENTE de E1')!.sembrada!.id;
        expect(idsDe(lista), 'la pendiente sigue').toContain(pendiente);
      }
    });

    it('X1, X2 y el alumno de B reciben 403 en la lista, y el Superadmin 401', async () => {
      for (const quien of ['x1', 'x2', 'alumnoB'] as const) {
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

  describe('que X1 salga de las clases de E1 no cambia nada; que deje de ser visible, sí (criterio 38)', () => {
    const sembrada = (nombre: string) => fotos.find((f) => f.nombre === nombre)!.sembrada!;
    const delE1 = () => sembrada('X1 de E1');

    /** E1 sigue viendo las VISIBLE de X1, de cualquier autor, y la suya pendiente; el administrador y X1 siguen igual. */
    async function comprobarQueE1SigueViendo(instante?: Date): Promise<void> {
      const cookieE1 = cookieDe('e1', instante);
      const lista = listaDe(await ctx.http.get(rutaLista(x1.alumnoId), { cookie: cookieE1 }));
      for (const nombre of ['X1 de E1', 'X1 de E2', 'X1 del administrador', 'X1 PENDIENTE de E1']) {
        expect(idsDe(lista), nombre).toContain(sembrada(nombre).id);
        const archivo = await ctx.http.get(rutaArchivo(sembrada(nombre).id), { cookie: cookieE1 });
        expect(archivo.status, nombre).toBe(200);
      }
      expect(idsDe(lista), 'la pendiente de E2 no').not.toContain(sembrada('X1 PENDIENTE de E2').id);
      const propia = galeriaDe(await ctx.http.get(RUTA_MI_GALERIA, { cookie: cookieDe('x1', instante) }));
      expect(propia.multimedia, 'X1 sigue viendo las tres').toHaveLength(3);
    }

    it('un cambio de horario (010c) que lo deja solo en clases de E2: E1 sigue viendo lo mismo', async () => {
      const cambio = await cambiarHorario(ctx, sesiones.secretaria, x1.matriculaId, [esc.c2.id, esc.c2b.id], {
        motivo: 'El alumno pidió otro horario',
      });
      expect(cambio.status, cambio.texto.slice(0, 300)).toBe(200);

      await comprobarQueE1SigueViendo();
    });

    it('la reasignación de las clases de E1 a E3 (004): E1 sigue viendo lo mismo y E3 ve las VISIBLE, no las pendientes de otros', async () => {
      await ejecutarComo(
        'propietario',
        'UPDATE clases SET entrenador_id = $3::uuid WHERE academia_id = $1::uuid AND id = $2::uuid',
        [esc.e.A.id, esc.c1.id, esc.E3.id],
        { academiaId: esc.e.A.id },
      );

      await comprobarQueE1SigueViendo();
      const deE3 = listaDe(await ctx.http.get(rutaLista(x1.alumnoId), { cookie: sesiones.e3 }));
      expect(idsDe(deE3).sort()).toEqual(
        ['X1 de E1', 'X1 de E2', 'X1 del administrador'].map((n) => sembrada(n).id).sort(),
      );
      const archivo = await ctx.http.get(rutaArchivo(delE1().id), { cookie: sesiones.e3 });
      expect(archivo.status, 'la VISIBLE de otro autor').toBe(200);
    });

    it('el día 1 de diciembre a las 00:00:00.000 de Lima, sin matrícula de diciembre: E1 sigue viendo las VISIBLE y la suya pendiente', async () => {
      const instante = enLima('2026-12-01', '00:00:00.000');
      ctx.reloj.fijar(instante);

      await comprobarQueE1SigueViendo(instante);
    });

    it.each(['INACTIVO', 'CLIENTE'] as const)(
      'si X1 pasa a %s, E1 recibe 404 en su lista y en sus archivos (también en los suyos)',
      async (estado) => {
        // Un `CLIENTE` no tiene QR (restricción de la base).
        if (estado === 'CLIENTE') await fijarQr(esc.e.A.id, x1.alumnoId, { token: null });
        await cambiarAlumno(esc.e.A.id, x1.alumnoId, { estado });

        for (const respuesta of [
          await ctx.http.get(rutaLista(x1.alumnoId), { cookie: sesiones.e1 }),
          await ctx.http.get(rutaArchivo(delE1().id), { cookie: sesiones.e1 }),
          await ctx.http.get(rutaMiniatura(delE1().id), { cookie: sesiones.e1 }),
          await ctx.http.get(rutaArchivo(sembrada('X1 PENDIENTE de E1').id), { cookie: sesiones.e1 }),
          await ctx.http.get(rutaArchivo(sembrada('X1 de E2').id), { cookie: sesiones.e1 }),
        ]) {
          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 160)).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
        }
      },
    );
  });
});
