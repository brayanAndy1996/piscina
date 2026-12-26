import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AlumnoDeAsistencia, enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, cambiarAlumno, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { DICIEMBRE_012, type EscenarioDelEntrenador, sesionesDe012 } from '../../utilidades/escenario-entrenador';
import { sembrarMatriculaDelMes } from '../../utilidades/escenario-renovacion';
import {
  archivosDeMultimedia,
  crearAlumnoDe014,
  exigirFuncionalidadDe014,
  listaDe,
  MULTIMEDIA_MAXIMO_POR_MES,
  multimediaDe,
  prepararEscenarioDeMultimedia,
  rutaLista,
  sembrarFotosDelMes,
  subirMultimedia,
} from '../../utilidades/escenario-multimedia';
import { codigoDe, pedirCrudo } from '../../utilidades/escenario-panel';
import { AlmacenDeFallosDePrueba } from '../../utilidades/inscripciones-005b';

// Pruebas de la implementación (no protegidas) del criterio 16 de la 014a (prueba obligatoria, RNF-12, DR-3, DT-10): con `RELOJ` fijo y el proceso en `TZ=Asia/Tokyo` (y en UTC), el 30/11/2026 a las 19:30 de Lima (ya
// es 1/12 en UTC) la foto queda en `2026-11`; a las 23:59:59.999, en noviembre; el 1/12 a las 00:00:00.000, en diciembre. El límite cuenta las del mes de la foto. Si la primera transacción cae el 30/11 y la segunda el 1/12, la
// foto queda en noviembre. Desde la 041b el entrenador sube de cualquier alumno visible, haya renovado o no, y su foto queda `PENDIENTE`. Filtran por la academia A.

const ZONA_ORIGINAL = process.env['TZ'];
const LUNES_30_A_LAS_19_30 = enLima('2026-11-30', '19:30');
const LUNES_30_ULTIMO_INSTANTE = enLima('2026-11-30', '23:59:59.999');
const PRIMERO_DE_DICIEMBRE = enLima('2026-12-01', '00:00:00.000');

describe.each(['UTC', 'Asia/Tokyo'])('las fotos y la zona de Lima, con el proceso en TZ=%s', (zona) => {
  let ctx: AppCarnet;
  let fallos: AlmacenDeFallosDePrueba;
  let esc: EscenarioDelEntrenador;
  let renovo: AlumnoDeAsistencia;
  let noRenovo: AlumnoDeAsistencia;

  beforeAll(async () => {
    process.env['TZ'] = zona;
    ctx = await crearAppCarnet({
      envolverAlmacen: (real) => {
        fallos = new AlmacenDeFallosDePrueba(real);
        return fallos;
      },
    });
  });
  beforeEach(async () => {
    process.env['TZ'] = zona;
    esc = await prepararEscenarioDeMultimedia(ctx);
    renovo = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Rita', apellidos: 'RenovoZq' });
    noRenovo = await crearAlumnoDe014(esc, { claseIds: [esc.c1.id], nombres: 'Nora', apellidos: 'NoRenovoZq' });
    await sembrarMatriculaDelMes(esc.e.A.id, esc.planUno.id, [renovo.alumnoId], [esc.c1.id], DICIEMBRE_012);
    await exigirFuncionalidadDe014(ctx);
    fallos.alGuardar = undefined;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
    if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
    else process.env['TZ'] = ZONA_ORIGINAL;
  });

  const A = () => esc.e.A.id;
  const subirComo = (instante: Date, quien: 'e1' | 'admin', alumnoId: string) =>
    subirMultimedia(ctx, alumnoId, { cookie: sesionesDe012(ctx, esc, instante)[quien] });
  const mesDe = (respuesta: { body: unknown }) => (respuesta.body as { multimedia: { mes: string } }).multimedia.mes;

  it('el lunes 30/11 a las 19:30 de Lima (ya es 1/12 en UTC) la foto queda en 2026-11', async () => {
    const respuesta = await subirComo(LUNES_30_A_LAS_19_30, 'e1', renovo.alumnoId);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
    expect(mesDe(respuesta)).toBe('2026-11');
    expect(await multimediaDe(A(), renovo.alumnoId)).toMatchObject([{ anio: 2026, mes: 11, estado: 'PENDIENTE' }]);
  });

  it('el lunes 30/11 a las 23:59:59.999 de Lima sigue siendo noviembre, para el entrenador y el administrador', async () => {
    const delEntrenador = await subirComo(LUNES_30_ULTIMO_INSTANTE, 'e1', noRenovo.alumnoId);
    const delAdministrador = await subirComo(LUNES_30_ULTIMO_INSTANTE, 'admin', noRenovo.alumnoId);

    expect(delEntrenador.status, delEntrenador.texto.slice(0, 300)).toBe(201);
    expect(delAdministrador.status, delAdministrador.texto.slice(0, 300)).toBe(201);
    expect(mesDe(delEntrenador)).toBe('2026-11');
    expect(mesDe(delAdministrador)).toBe('2026-11');
  });

  it('el 1/12 a las 00:00:00.000 la foto queda en 2026-12; el entrenador sube aunque el alumno no haya renovado (sigue visible) y el administrador sube siempre', async () => {
    const deQuienRenovo = await subirComo(PRIMERO_DE_DICIEMBRE, 'e1', renovo.alumnoId);
    const deQuienNoRenovo = await subirComo(PRIMERO_DE_DICIEMBRE, 'e1', noRenovo.alumnoId);
    const delAdministrador = await subirComo(PRIMERO_DE_DICIEMBRE, 'admin', noRenovo.alumnoId);

    expect(deQuienRenovo.status, deQuienRenovo.texto.slice(0, 300)).toBe(201);
    expect(mesDe(deQuienRenovo)).toBe('2026-12');
    expect(deQuienNoRenovo.status, deQuienNoRenovo.texto.slice(0, 300)).toBe(201);
    expect(mesDe(deQuienNoRenovo)).toBe('2026-12');
    expect(delAdministrador.status, delAdministrador.texto.slice(0, 300)).toBe(201);
    expect(mesDe(delAdministrador)).toBe('2026-12');
    expect(await multimediaDe(A(), noRenovo.alumnoId)).toHaveLength(2);
  });

  it('el límite cuenta las fotos del mes de la foto: con 20 de noviembre, el 30/11 no entra otra y el 1/12 sí entra (diciembre está vacío)', async () => {
    await sembrarFotosDelMes(
      ctx,
      { academiaId: A(), alumnoId: renovo.alumnoId, subidoPor: esc.E2.id },
      MULTIMEDIA_MAXIMO_POR_MES,
    );

    const enNoviembre = await subirComo(LUNES_30_ULTIMO_INSTANTE, 'e1', renovo.alumnoId);
    const enDiciembre = await subirComo(PRIMERO_DE_DICIEMBRE, 'e1', renovo.alumnoId);

    expect([enNoviembre.status, codigoDe(enNoviembre)]).toEqual([409, 'LIMITE_DE_MULTIMEDIA']);
    expect(enDiciembre.status, enDiciembre.texto.slice(0, 300)).toBe(201);
    expect(mesDe(enDiciembre)).toBe('2026-12');
  });

  it('la lista sigue el mismo mes: mesEnCurso es 2026-11 hasta el último instante de noviembre y 2026-12 desde el 1/12', async () => {
    const enNoviembre = listaDe(
      await pedirCrudo(ctx.app, 'GET', rutaLista(renovo.alumnoId), {
        cookie: sesionesDe012(ctx, esc, LUNES_30_ULTIMO_INSTANTE).admin,
      }),
    );
    const enDiciembre = listaDe(
      await pedirCrudo(ctx.app, 'GET', rutaLista(renovo.alumnoId), {
        cookie: sesionesDe012(ctx, esc, PRIMERO_DE_DICIEMBRE).admin,
      }),
    );

    expect(enNoviembre.mesEnCurso).toBe('2026-11');
    expect(enDiciembre.mesEnCurso).toBe('2026-12');
  });

  describe('si la primera transacción cae el 30/11 y la segunda el 1/12 (DT-10)', () => {
    /** Cambia el reloj de la aplicación al 1/12 cuando se guarda la miniatura: entre la reserva y la confirmación. */
    const cruzarElMes = () => {
      let llamadas = 0;
      fallos.alGuardar = () => {
        llamadas += 1;
        if (llamadas === 2) ctx.reloj.fijar(PRIMERO_DE_DICIEMBRE);
        return Promise.resolve();
      };
    };

    it('con el alumno renovado en una clase de E1: la foto queda en noviembre (el mes de la reserva) y se sube (201)', async () => {
      cruzarElMes();

      const respuesta = await subirComo(LUNES_30_ULTIMO_INSTANTE, 'e1', renovo.alumnoId);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(mesDe(respuesta)).toBe('2026-11');
      expect(await multimediaDe(A(), renovo.alumnoId)).toMatchObject([{ anio: 2026, mes: 11, estado: 'PENDIENTE' }]);
    });

    it('con el alumno sin renovar: sigue visible en diciembre y la foto queda en noviembre, PENDIENTE (201)', async () => {
      cruzarElMes();

      const respuesta = await subirComo(LUNES_30_ULTIMO_INSTANTE, 'e1', noRenovo.alumnoId);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(201);
      expect(mesDe(respuesta)).toBe('2026-11');
      expect(await multimediaDe(A(), noRenovo.alumnoId)).toMatchObject([{ anio: 2026, mes: 11, estado: 'PENDIENTE' }]);
    });

    it('si al cruzar el mes el alumno deja de ser visible: la segunda transacción responde 404; la fila queda DESCARTADA y no queda ningún archivo', async () => {
      let llamadas = 0;
      fallos.alGuardar = async () => {
        llamadas += 1;
        if (llamadas !== 2) return;
        ctx.reloj.fijar(PRIMERO_DE_DICIEMBRE);
        await cambiarAlumno(A(), noRenovo.alumnoId, { estado: 'INACTIVO' });
      };

      const respuesta = await subirComo(LUNES_30_ULTIMO_INSTANTE, 'e1', noRenovo.alumnoId);

      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 300)).toEqual([404, 'NO_ENCONTRADO']);
      expect((await multimediaDe(A(), noRenovo.alumnoId)).map((fila) => [fila.mes, fila.estado])).toEqual([
        [11, 'DESCARTADA'],
      ]);
      await new Promise((resolver) => setTimeout(resolver, 100));
      expect(archivosDeMultimedia(ctx.raiz, A(), noRenovo.alumnoId)).toEqual([]);
    });
  });
});
