import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AlmacenObservableDePrueba,
  type AppCarnet,
  cambiarAlumno,
  crearAppCarnet,
} from '../../utilidades/escenario-carnet';
import {
  crearAlumnoDe012,
  type EscenarioDelEntrenador,
  fichaDelEntrenadorDe,
  prepararEscenarioDelEntrenador,
  RUTA_MI_HORARIO,
  rutaMiAlumno,
  sesionesDe012,
} from '../../utilidades/escenario-entrenador';
import { pedirCrudo } from '../../utilidades/escenario-panel';
import { jpeg, lineasJson } from '../../utilidades/inscripciones-005b';
import { crearDestinoDeRegistro } from '../../utilidades/modulos';

// Criterio 17 de la 012 (prueba obligatoria, D-24, DR-1): `alumno.foto` de la ficha del entrenador es `data:image/jpeg;base64,…` con la foto del alumno, leída con `leerFotoComoData` después de
// cerrar la transacción, o `null` si no tiene o no se puede leer (con el `warn` de la 008, sin la clave). Un fallo del almacén no cambia el 200. La lista del horario no lee ninguna foto (DT-12).
// Va en su propio archivo, con una sola aplicación: el registro técnico de pino es global del proceso y lo fija la primera aplicación que se crea.

const MENSAJE_DEL_AVISO = 'No se pudo leer la foto del alumno';

describe('la foto de la ficha del entrenador (criterio 17)', () => {
  const { destino, lineas } = crearDestinoDeRegistro();
  let ctx: AppCarnet;
  let observable: AlmacenObservableDePrueba;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;

  beforeAll(async () => {
    ctx = await crearAppCarnet({
      nivelRegistro: 'trace',
      destinoRegistro: destino,
      envolverAlmacen: (real) => {
        observable = new AlmacenObservableDePrueba(real);
        return observable;
      },
    });
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    observable.lecturas.length = 0;
    lineas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const ficha = (alumnoId: string, cookie = sesiones.e1) =>
    pedirCrudo(ctx.app, 'GET', rutaMiAlumno(alumnoId), { cookie });
  const avisos = () =>
    lineasJson(lineas).filter((linea) => String(linea['msg'] ?? linea['message']) === MENSAJE_DEL_AVISO);
  const claveDeFoto = (academiaId: string, alumnoId: string) =>
    `academias/${academiaId}/alumnos/${alumnoId}/foto-${randomUUID()}.jpg`;

  it('sin foto_clave, foto es null, no se lee el almacén y no hay aviso', async () => {
    const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });

    const respuesta = await ficha(alumno.alumnoId);

    expect(fichaDelEntrenadorDe(respuesta).alumno.foto).toBeNull();
    expect(observable.lecturas).toEqual([]);
    expect(avisos()).toEqual([]);
  });

  it('con foto, foto es data:image/jpeg;base64 con los bytes del archivo, leído con la academia de la sesión y fuera de toda transacción; ni la clave viaja en el cuerpo', async () => {
    const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
    const bytes = await jpeg(300, 200);
    const clave = claveDeFoto(esc.e.A.id, alumno.alumnoId);
    await ctx.almacen.guardar(esc.e.A.id, clave, bytes, 'image/jpeg');
    await cambiarAlumno(esc.e.A.id, alumno.alumnoId, { foto_clave: clave });

    const respuesta = await ficha(alumno.alumnoId);

    expect(fichaDelEntrenadorDe(respuesta).alumno.foto).toBe(`data:image/jpeg;base64,${bytes.toString('base64')}`);
    expect(observable.lecturas.map(({ academiaId, clave: leida }) => [academiaId, leida])).toEqual([
      [esc.e.A.id, clave],
    ]);
    expect(
      observable.lecturas.map((lectura) => lectura.transaccionesAbiertas),
      'la foto se lee fuera de toda transacción (DT-12)',
    ).toEqual([0]);
    expect(respuesta.texto, 'ni la clave ni la ruta viajan en la ficha').not.toContain(clave);
    expect(avisos()).toEqual([]);
  });

  it('dos alumnos con fotos distintas reciben cada uno la suya', async () => {
    const uno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
    const otro = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
    const fotos = new Map<string, Buffer>([
      [uno.alumnoId, await jpeg(100, 100)],
      [otro.alumnoId, await jpeg(200, 100)],
    ]);
    for (const [alumnoId, bytes] of fotos) {
      const clave = claveDeFoto(esc.e.A.id, alumnoId);
      await ctx.almacen.guardar(esc.e.A.id, clave, bytes, 'image/jpeg');
      await cambiarAlumno(esc.e.A.id, alumnoId, { foto_clave: clave });
    }

    for (const [alumnoId, bytes] of fotos) {
      expect(fichaDelEntrenadorDe(await ficha(alumnoId)).alumno.foto).toBe(
        `data:image/jpeg;base64,${bytes.toString('base64')}`,
      );
    }
  });

  it('si el archivo no se puede leer, foto es null, la respuesta sigue siendo 200 y queda un warn con la academia y el tipo del error, sin la clave ni la ruta', async () => {
    const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
    const clave = claveDeFoto(esc.e.A.id, alumno.alumnoId);
    await cambiarAlumno(esc.e.A.id, alumno.alumnoId, { foto_clave: clave });

    const respuesta = await ficha(alumno.alumnoId);

    expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
    expect(fichaDelEntrenadorDe(respuesta).alumno.foto).toBeNull();
    const delAviso = avisos();
    expect(delAviso).toHaveLength(1);
    const linea = delAviso[0] as Record<string, unknown>;
    expect(Object.keys(linea['error'] as object)).toEqual(['tipo']);
    expect(JSON.stringify(linea)).toContain(esc.e.A.id);
    expect(lineas.join('\n'), 'la clave no se registra').not.toContain(clave);
  });

  it('una foto_clave que apunta a la carpeta de otra academia da foto null y no devuelve sus bytes', async () => {
    const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
    const bytesDeB = await jpeg(64, 64);
    const claveDeB = claveDeFoto(esc.e.B.id, randomUUID());
    await ctx.almacen.guardar(esc.e.B.id, claveDeB, bytesDeB, 'image/jpeg');
    await cambiarAlumno(esc.e.A.id, alumno.alumnoId, { foto_clave: claveDeB });

    const respuesta = await ficha(alumno.alumnoId);

    expect(fichaDelEntrenadorDe(respuesta).alumno.foto).toBeNull();
    expect(respuesta.texto).not.toContain(bytesDeB.toString('base64'));
    expect(avisos()).toHaveLength(1);
  });

  it('el horario no lee ninguna foto: la lista de la clase no lleva fotos ni toca el almacén', async () => {
    const alumno = await crearAlumnoDe012(esc, { claseIds: [esc.c1.id] });
    const clave = claveDeFoto(esc.e.A.id, alumno.alumnoId);
    await ctx.almacen.guardar(esc.e.A.id, clave, await jpeg(80, 80), 'image/jpeg');
    await cambiarAlumno(esc.e.A.id, alumno.alumnoId, { foto_clave: clave });
    observable.lecturas.length = 0;

    const respuesta = await pedirCrudo(ctx.app, 'GET', RUTA_MI_HORARIO, { cookie: sesiones.e1 });

    expect(respuesta.status).toBe(200);
    expect(observable.lecturas).toEqual([]);
    expect(respuesta.texto).not.toContain('data:image');
    expect(respuesta.texto).not.toContain(clave);
  });
});
