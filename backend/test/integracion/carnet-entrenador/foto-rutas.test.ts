// spec: 047-carnets (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import type { AppCarnet } from '../../utilidades/escenario-carnet';
import { instantaneaDeTodasLasTablas } from '../../utilidades/escenario-panel';
import { archivosBajo, existeArchivoDeClave, jpeg, leerArchivoDeClave, png } from '../../utilidades/inscripciones-005b';
import { cookieDeSesion } from '../../utilidades/superadmins';
import {
  ACCION_FOTO_ENTRENADOR,
  AHORA_047,
  archivosDelEntrenador,
  carnetEntrenadorDe,
  claveDeFoto,
  codigoDe,
  comoData,
  crearApp047,
  type Escenario047,
  fotoDe,
  fotosDe,
  instantanea047,
  patronDeClaveEntrenador,
  prepararEscenario047,
  RUTA_MI_CARNET_ENTRENADOR,
  RUTA_MI_FOTO_ENTRENADOR,
  rutaCarnetEntrenador,
  rutaFotoEntrenador,
  sesiones,
  subirFotoDeEntrenador,
} from './utilidades';

// Criterios 9, 10 y 14 (críticos; D-44.2, D-45.12, RN-22, RNF-06): el entrenador sube la suya sin aprobación; el personal, la de cualquier entrenador de su
// academia; cada subida correcta deja una auditoría `ENTRENADOR_FOTO_ACTUALIZADA` sin la imagen, la clave ni el DNI. Lo que fija esta prueba y la spec no
// dice con todas las letras: la auditoría es de la entidad `usuario` (el entrenador), `tieneFoto` va en el antes y en el después, y `origen` en el después.

const IP_RE = /^[0-9a-f.:]+$/i;

describe('subir la foto del entrenador (criterios 9, 10 y 14)', () => {
  let ctx: AppCarnet;
  let esc: Escenario047;

  beforeAll(async () => {
    ctx = await crearApp047();
  });
  beforeEach(async () => {
    esc = await prepararEscenario047(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const fotoEnElCarnet = async (cookie: string) =>
    carnetEntrenadorDe(await ctx.http.get(RUTA_MI_CARNET_ENTRENADOR, { cookie })).foto;
  const auditorias = () => leerAuditoriaDeAcademia(esc.A.id, ACCION_FOTO_ENTRENADOR);

  async function subirBien(ruta: string, cookie: string, cuerpo: Buffer = png(100, 100), tipo = 'image/png') {
    const respuesta = await subirFotoDeEntrenador(ctx, ruta, cookie, { cuerpo, tipo });
    expect(respuesta.status, respuesta.texto).toBe(204);
    expect(respuesta.texto).toBe('');
    return respuesta;
  }

  /** La fila y el único archivo del entrenador coinciden; devuelve la clave. */
  async function comprobarGuardada(entrenadorId: string): Promise<string> {
    const fila = await fotoDe(esc.A.id, entrenadorId);
    expect(fila, 'falta la fila de la foto').toBeDefined();
    const clave = fila?.clave as string;
    expect(clave).toMatch(patronDeClaveEntrenador(esc.A.id, entrenadorId));
    expect(clave.endsWith(`/foto-${fila?.version}.jpg`)).toBe(true);
    expect(archivosDelEntrenador(ctx.raiz, esc.A.id, entrenadorId)).toEqual([clave]);
    return clave;
  }

  it('criterio 9: el entrenador sube la suya (204) y la ve en su carnet en la petición siguiente; solo cambian fotos_entrenadores y la auditoría', async () => {
    const cookie = sesiones(ctx, esc).e1;
    expect(await fotoEnElCarnet(cookie)).toBeNull();
    const antes = await instantaneaDeTodasLasTablas([esc.A, esc.B]);

    await subirBien(RUTA_MI_FOTO_ENTRENADOR, cookie);

    const despues = await instantaneaDeTodasLasTablas([esc.A, esc.B]);
    const cambiadas = Object.keys(despues).filter(
      (tabla) => JSON.stringify(despues[tabla]) !== JSON.stringify(antes[tabla]),
    );
    expect(cambiadas.sort(), 'sin propuestas ni bandeja de aprobaciones').toEqual(['auditoria', 'fotos_entrenadores']);
    const clave = await comprobarGuardada(esc.e1.id);
    const fila = await fotoDe(esc.A.id, esc.e1.id);
    expect(fila?.actualizado_por).toBe(esc.e1.id);
    expect(fila?.actualizado_en.toISOString()).toBe(AHORA_047.toISOString());
    expect(await fotoEnElCarnet(cookie)).toBe(comoData(leerArchivoDeClave(ctx.raiz, clave)));
    expect(await fotosDe(esc.A.id)).toHaveLength(1);
  });

  it('criterio 9: también con un JPEG, y una segunda foto reemplaza a la primera y borra su archivo', async () => {
    const cookie = sesiones(ctx, esc).e1;
    await subirBien(RUTA_MI_FOTO_ENTRENADOR, cookie, await jpeg(300, 360), 'image/jpeg');
    const primera = await comprobarGuardada(esc.e1.id);

    await subirBien(RUTA_MI_FOTO_ENTRENADOR, cookie, png(200, 240));

    const segunda = await comprobarGuardada(esc.e1.id);
    expect(segunda).not.toBe(primera);
    expect(existeArchivoDeClave(ctx.raiz, primera)).toBe(false);
    expect(await fotosDe(esc.A.id)).toHaveLength(1);
  });

  it('criterio 9: la ruta propia no recibe ningún id: con el id de otro en la dirección o en las cabeceras, cambia solo la de quien tiene la sesión', async () => {
    const cookie = sesiones(ctx, esc).e1;

    for (const consulta of [`?id=${esc.e2.id}`, `?entrenadorId=${esc.e2.id}`, `?academiaId=${esc.B.id}`]) {
      const respuesta = await subirFotoDeEntrenador(ctx, `${RUTA_MI_FOTO_ENTRENADOR}${consulta}`, cookie, {
        headers: { 'x-entrenador-id': esc.e2.id, 'x-academia-id': esc.B.id },
      });
      expect([204, 400], `${consulta}: ${respuesta.texto.slice(0, 200)}`).toContain(respuesta.status);
    }
    await subirBien(RUTA_MI_FOTO_ENTRENADOR, cookie);

    expect((await fotosDe(esc.A.id)).map((f) => f.entrenador_id)).toEqual([esc.e1.id]);
    expect(await fotosDe(esc.B.id)).toEqual([]);
    expect(archivosBajo(ctx.raiz)).toEqual([await claveDeFoto(esc.A.id, esc.e1.id)]);
  });

  it('criterio 9: ADMIN, SECRETARIA y ALUMNO reciben 403 en la ruta propia, y nada cambia', async () => {
    const cookies = sesiones(ctx, esc);
    const antes = await instantanea047(ctx, esc);

    for (const cookie of [cookies.admin, cookies.secretaria, cookies.alumno]) {
      const respuesta = await subirFotoDeEntrenador(ctx, RUTA_MI_FOTO_ENTRENADOR, cookie);
      expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([403, 'SIN_PERMISO']);
      expect(respuesta.cacheControl).toBe('no-store');
    }

    expect(await instantanea047(ctx, esc)).toBe(antes);
  });

  it('criterio 10: ADMIN y SECRETARIA ponen la foto de un entrenador (204) y reemplazan la que puso él, y él la del personal', async () => {
    const cookies = sesiones(ctx, esc);
    await subirBien(RUTA_MI_FOTO_ENTRENADOR, cookies.e1, png(100, 100));
    let anterior = await comprobarGuardada(esc.e1.id);

    for (const [cookie, autor, lado] of [
      [cookies.secretaria, esc.secretaria.id, 130],
      [cookies.admin, esc.admin.id, 160],
      [cookies.e1, esc.e1.id, 190],
    ] as const) {
      const ruta = autor === esc.e1.id ? RUTA_MI_FOTO_ENTRENADOR : rutaFotoEntrenador(esc.e1.id);
      await subirBien(ruta, cookie, png(lado, lado));
      const clave = await comprobarGuardada(esc.e1.id);
      expect(clave).not.toBe(anterior);
      expect(existeArchivoDeClave(ctx.raiz, anterior)).toBe(false);
      expect((await fotoDe(esc.A.id, esc.e1.id))?.actualizado_por).toBe(autor);
      expect(await fotoEnElCarnet(cookies.e1)).toBe(comoData(leerArchivoDeClave(ctx.raiz, clave)));
      const delPersonal = await ctx.http.get(rutaCarnetEntrenador(esc.e1.id), { cookie: cookies.secretaria });
      expect(carnetEntrenadorDe(delPersonal).foto).toBe(comoData(leerArchivoDeClave(ctx.raiz, clave)));
      anterior = clave;
    }
    expect(await fotosDe(esc.A.id)).toHaveLength(1);
  });

  it('criterio 10: ENTRENADOR (también con su propio id) y ALUMNO reciben 403 en la ruta del personal, y nada cambia', async () => {
    const cookies = sesiones(ctx, esc);
    const antes = await instantanea047(ctx, esc);

    for (const cookie of [cookies.e1, cookies.alumno]) {
      for (const id of [esc.e1.id, esc.e2.id, esc.e1B.id, 'no-es-un-uuid']) {
        const respuesta = await subirFotoDeEntrenador(ctx, rutaFotoEntrenador(id), cookie);
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([403, 'SIN_PERMISO']);
      }
    }

    expect(await instantanea047(ctx, esc)).toBe(antes);
  });

  it('criterios 9 y 10: sin sesión o con la del Superadmin, 401 en las dos rutas, y nada cambia', async () => {
    const antes = await instantanea047(ctx, esc);

    for (const cookie of [undefined, cookieDeSesion(esc.superadmin, AHORA_047)]) {
      for (const ruta of [RUTA_MI_FOTO_ENTRENADOR, rutaFotoEntrenador(esc.e1.id)]) {
        const respuesta = await subirFotoDeEntrenador(ctx, ruta, cookie);
        expect([respuesta.status, codigoDe(respuesta)], respuesta.texto).toEqual([401, 'NO_AUTENTICADO']);
      }
    }

    expect(await instantanea047(ctx, esc)).toBe(antes);
  });

  it('criterio 14: cada subida deja una sola auditoría, con quién, la IP, tieneFoto antes y después y el origen, sin la imagen, la clave ni el DNI', async () => {
    const cookies = sesiones(ctx, esc);
    const casos = [
      [RUTA_MI_FOTO_ENTRENADOR, cookies.e1, esc.e1.id, false, 'PROPIA'],
      [rutaFotoEntrenador(esc.e1.id), cookies.secretaria, esc.secretaria.id, true, 'PERSONAL'],
      [rutaFotoEntrenador(esc.e1.id), cookies.admin, esc.admin.id, true, 'PERSONAL'],
      [RUTA_MI_FOTO_ENTRENADOR, cookies.e1, esc.e1.id, true, 'PROPIA'],
    ] as const;
    const claves: string[] = [];
    const vistas = new Set<string>();

    for (const [indice, [ruta, cookie, actor, habia, origen]] of casos.entries()) {
      await subirBien(ruta, cookie, png(100 + indice * 10, 100));
      claves.push((await claveDeFoto(esc.A.id, esc.e1.id)) as string);
      const filas = await auditorias();
      expect(filas).toHaveLength(indice + 1);
      const nueva = filas.find((f) => !vistas.has(f.id));
      vistas.add(nueva?.id as string);
      expect(nueva).toMatchObject({
        actor_tipo: 'USUARIO',
        actor_id: actor,
        accion: ACCION_FOTO_ENTRENADOR,
        entidad: 'usuario',
        entidad_id: esc.e1.id,
        motivo: null,
      });
      expect(nueva?.datos_antes).toEqual({ tieneFoto: habia });
      expect(nueva?.datos_despues).toEqual({ tieneFoto: true, origen });
      expect(nueva?.ip).toMatch(IP_RE);
    }

    const todas = JSON.stringify(await auditorias());
    for (const secreto of [...claves, 'data:image', 'foto-', 'academias/', 'base64', esc.e1.dni]) {
      expect(todas, `la auditoría lleva ${secreto}`).not.toContain(secreto);
    }
    expect(await leerAuditoriaDeAcademia(esc.B.id, ACCION_FOTO_ENTRENADOR)).toEqual([]);
  });

  it('criterio 14: en la auditoría se ve «Cambió la foto de un entrenador», con la foto antes y después y desde dónde', async () => {
    const cookies = sesiones(ctx, esc);
    const vistas = new Set<string>();
    for (const [ruta, cookie, fotoAntes, desde] of [
      [RUTA_MI_FOTO_ENTRENADOR, cookies.e1, 'No', 'Su propio carnet'],
      [rutaFotoEntrenador(esc.e1.id), cookies.secretaria, 'Sí', 'Carnets de entrenadores'],
    ] as const) {
      await subirBien(ruta, cookie);
      const fila = (await auditorias()).find((f) => !vistas.has(f.id));
      vistas.add(fila?.id as string);

      const respuesta = await ctx.http.get(`/api/auditoria/${fila?.id}`, { cookie: cookies.admin });

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      const detalle = respuesta.body as unknown as {
        operacion: string;
        tipo: string;
        datos: { dato: string; antes?: string; despues: string }[];
      };
      expect([detalle.operacion, detalle.tipo]).toEqual(['Cambió la foto de un entrenador', 'Usuarios y contraseñas']);
      expect(detalle.datos).toHaveLength(2);
      expect(detalle.datos.find((d) => /foto/i.test(d.dato))).toMatchObject({ antes: fotoAntes, despues: 'Sí' });
      expect(detalle.datos.find((d) => /desde/i.test(d.dato))?.despues).toBe(desde);
      expect(respuesta.texto).not.toContain(esc.e1.dni);
    }
  });
});
