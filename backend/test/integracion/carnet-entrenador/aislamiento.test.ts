// spec: 047-carnets (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AppCarnet } from '../../utilidades/escenario-carnet';
import { AlmacenDeFallosDePrueba, archivosBajo, png } from '../../utilidades/inscripciones-005b';
import { dniInventado, type UsuarioDePrueba } from '../../utilidades/usuarios';
import { crearUsuario, sembrarQr } from '../asistencia-entrenadores/utilidades';
import {
  AHORA_047,
  carnetEntrenadorDe,
  claveDeFoto,
  codigoDe,
  comoData,
  crearApp047,
  type Escenario047,
  fotosDe,
  instantanea047,
  listaDeCarnetsDe,
  prepararEscenario047,
  RUTA_CARNETS_ENTRENADORES,
  RUTA_MI_CARNET_ENTRENADOR,
  RUTA_MI_FOTO_ENTRENADOR,
  rutaCarnetEntrenador,
  rutaCarnetEntrenadorPdf,
  rutaFotoEntrenador,
  sembrarFoto,
  sesiones,
  subirFotoDeEntrenador,
} from './utilidades';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 6 (crítico, D-23): dos academias, también con la misma persona (el mismo DNI) de entrenadora en las dos. Cada carnet lleva el QR, la foto y el
// nombre de su academia; con sesión de A nada de B sale ni se escribe; el archivo se pide al almacén con la academia de la sesión. La parte de RLS está en
// `tabla.test.ts`.

describe('el carnet del entrenador con dos academias (criterio 6)', () => {
  let ctx: AppCarnet;
  let almacen: AlmacenDeFallosDePrueba;
  let esc: Escenario047;
  let dni: string;
  let enA: UsuarioDePrueba;
  let enB: UsuarioDePrueba;
  let fotoA: { clave: string; bytes: Buffer };
  let fotoB: { clave: string; bytes: Buffer };
  let qrA: string;
  let qrB: string;

  beforeAll(async () => {
    ctx = await crearApp047({
      envolverAlmacen: (real) => {
        almacen = new AlmacenDeFallosDePrueba(real);
        return almacen;
      },
    });
  });
  beforeEach(async () => {
    esc = await prepararEscenario047(ctx);
    dni = dniInventado();
    enA = await crearUsuario(esc.A.id, 'ENTRENADOR', 'Rosa', 'Doblete', { dni });
    enB = await crearUsuario(esc.B.id, 'ENTRENADOR', 'Rosa', 'Doblete', { dni });
    qrA = await sembrarQr(esc.A.id, enA.id);
    qrB = await sembrarQr(esc.B.id, enB.id);
    fotoA = await sembrarFoto(ctx, esc.A.id, enA.id, { r: 200, g: 30, b: 30 });
    fotoB = await sembrarFoto(ctx, esc.B.id, enB.id, { r: 30, g: 30, b: 200 });
    almacen.llamadas.length = 0;
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const deA = () => cookieDeUsuario(enA, AHORA_047);
  const deB = () => cookieDeUsuario(enB, AHORA_047);

  it('criterio 6: cada carnet lleva la academia, el QR y la foto de la suya', async () => {
    const carnetA = carnetEntrenadorDe(await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR, { cookie: deA() }));
    const carnetB = carnetEntrenadorDe(await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR, { cookie: deB() }));

    expect(carnetA.academia).toEqual({ nombre: 'Academia A' });
    expect(carnetA.entrenador).toEqual({ id: enA.id, nombres: 'Rosa', apellidos: 'Doblete', dni });
    expect(carnetA.foto).toBe(comoData(fotoA.bytes));
    expect(carnetA.qr?.contenido).toBe(qrA);
    expect(carnetB.academia).toEqual({ nombre: 'Academia B' });
    expect(carnetB.entrenador.id).toBe(enB.id);
    expect(carnetB.foto).toBe(comoData(fotoB.bytes));
    expect(carnetB.qr?.contenido).toBe(qrB);
  });

  it('criterio 6: el archivo se pide al almacén con la academia de la sesión', async () => {
    const cookies = sesiones(ctx, esc);

    carnetEntrenadorDe(await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR, { cookie: deA() }));
    carnetEntrenadorDe(await ctx.http.get(rutaCarnetEntrenador(enA.id), { cookie: cookies.secretaria }));
    listaDeCarnetsDe(await ctx.http.get(RUTA_CARNETS_ENTRENADORES, { cookie: cookies.admin }));

    expect(almacen.llamadas.length).toBeGreaterThanOrEqual(3);
    for (const llamada of almacen.llamadas) {
      expect(llamada).toEqual({ operacion: 'leer', academiaId: esc.A.id, clave: fotoA.clave });
    }
  });

  it('criterio 6: la lista de A y la de B solo traen a sus entrenadores', async () => {
    const cookies = sesiones(ctx, esc);

    for (const cookie of [cookies.secretaria, cookies.admin]) {
      const respuesta = await ctx.http.get(RUTA_CARNETS_ENTRENADORES, { cookie });
      expect(
        listaDeCarnetsDe(respuesta)
          .map((f) => f.id)
          .sort(),
      ).toEqual([esc.e1.id, esc.e2.id, enA.id].sort());
      for (const ajeno of [enB.id, esc.e1B.id, esc.e1B.dni, 'Zegarra', fotoB.clave]) {
        expect(respuesta.texto).not.toContain(ajeno);
      }
    }
    const deLaB = listaDeCarnetsDe(await ctx.http.get(RUTA_CARNETS_ENTRENADORES, { cookie: cookies.secretariaB }));
    expect(deLaB.map((f) => f.id).sort()).toEqual([esc.e1B.id, enB.id].sort());
  });

  it('criterio 6: un academiaId en la dirección no cambia la academia de la lista ni del carnet', async () => {
    const { secretaria } = sesiones(ctx, esc);

    for (const ruta of [RUTA_CARNETS_ENTRENADORES, rutaCarnetEntrenador(enA.id)]) {
      const respuesta = await ctx.http.get(`${ruta}?academiaId=${esc.B.id}`, {
        cookie: secretaria,
        headers: { 'x-academia-id': esc.B.id },
      });
      expect([200, 400], respuesta.texto.slice(0, 200)).toContain(respuesta.status);
      for (const ajeno of [enB.id, esc.e1B.id, 'Academia B', qrB]) expect(respuesta.texto).not.toContain(ajeno);
    }
  });

  it('criterio 6: con sesión de A, el carnet, el PDF y la foto de un entrenador de B son 404 y nada de B se escribe', async () => {
    const cookies = sesiones(ctx, esc);
    const antes = await instantanea047(ctx, esc);

    for (const cookie of [cookies.secretaria, cookies.admin]) {
      for (const id of [enB.id, esc.e1B.id]) {
        for (const respuesta of [
          await ctx.http.get(rutaCarnetEntrenador(id), { cookie }),
          await ctx.http.get(rutaCarnetEntrenadorPdf(id), { cookie }),
          await subirFotoDeEntrenador(ctx, rutaFotoEntrenador(id), cookie, { cuerpo: png(100, 100) }),
        ]) {
          expect([respuesta.status, codigoDe(respuesta)], respuesta.texto.slice(0, 200)).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
        }
      }
    }

    expect(await instantanea047(ctx, esc)).toBe(antes);
  });

  it('criterio 6: las subidas de A (la suya y la del personal) quedan en la carpeta de A y no tocan la foto de B', async () => {
    const cookies = sesiones(ctx, esc);
    const deLaB = await fotosDe(esc.B.id);

    expect((await subirFotoDeEntrenador(ctx, RUTA_MI_FOTO_ENTRENADOR, deA())).status).toBe(204);
    const propia = (await claveDeFoto(esc.A.id, enA.id)) as string;
    expect((await subirFotoDeEntrenador(ctx, rutaFotoEntrenador(enA.id), cookies.secretaria)).status).toBe(204);

    for (const llamada of almacen.llamadas) {
      expect(llamada.academiaId).toBe(esc.A.id);
      expect(llamada.clave.startsWith(`academias/${esc.A.id}/entrenadores/${enA.id}/`)).toBe(true);
    }
    expect(await claveDeFoto(esc.A.id, enA.id)).not.toBe(propia);
    expect(await fotosDe(esc.B.id)).toEqual(deLaB);
    expect(archivosBajo(ctx.raiz)).toContain(fotoB.clave);
  });
});
