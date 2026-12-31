// spec: 047-carnets (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cambiarAlumno } from '../../utilidades/escenario-carnet';
import { pngSolido, sembrarLogo } from '../../utilidades/escenario-logo';
import { crearUsuario, type Escenario035 } from '../asistencia-entrenadores/utilidades';
import { jpegDeColor, sembrarFoto } from '../carnet-entrenador/utilidades';
import {
  ACCION_DESCARGA,
  type AlumnoSembrado,
  type AppLote,
  bytesDeData,
  codigoDe,
  color,
  contexto,
  crearApp047b,
  enA,
  enB,
  GeneradorDeCarnetsEspia,
  idDeTarjeta,
  medirImagen,
  mismoColor,
  personaDeTarjeta,
  prepararEscenario047b,
  RUTA_PDF,
  RUTA_RESUMEN,
  resumenDe,
  sembrarAlumnos,
  sesiones,
} from './utilidades';

// Criterio 33 (crítico; D-23): con la misma persona en A y en B, S de A recibe solo tarjetas, cantidades, logo y nombre de A.

const DE_A = color(0);
const DE_B = color(2);

describe('dos academias en la descarga de todos (criterio 33)', () => {
  const generador = new GeneradorDeCarnetsEspia();
  let ctx: AppLote;
  let esc: Escenario035;
  let enLaA: AlumnoSembrado[];
  let enLaB: AlumnoSembrado[];
  let entrenadorAmbasA: string;
  let entrenadorAmbasB: string;

  beforeAll(async () => {
    ctx = await crearApp047b({ generador });
  });
  beforeEach(async () => {
    generador.restablecer();
    esc = await prepararEscenario047b(ctx);
    const fotoA = await jpegDeColor(600, 720, DE_A);
    const fotoB = await jpegDeColor(600, 720, DE_B);
    const persona = { dni: '70112233', nombres: 'Lia', apellidos: 'Compartida Rojas' };
    enLaA = await sembrarAlumnos(ctx, enA(esc), [
      { ...persona, foto: fotoA },
      { apellidos: 'Solo de A', foto: fotoA },
    ]);
    enLaB = await sembrarAlumnos(ctx, enB(esc), [
      { ...persona, foto: fotoB },
      { apellidos: 'Solo de B', foto: fotoB },
      { apellidos: 'Otro de B' },
    ]);
    const enAmbas = { dni: '70445566' };
    entrenadorAmbasA = (await crearUsuario(esc.A.id, 'ENTRENADOR', 'Noa', 'Doble', enAmbas)).id;
    entrenadorAmbasB = (await crearUsuario(esc.B.id, 'ENTRENADOR', 'Noa', 'Doble', enAmbas)).id;
    await sembrarFoto(ctx, esc.A.id, entrenadorAmbasA, DE_A);
    await sembrarFoto(ctx, esc.B.id, entrenadorAmbasB, DE_B);
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const idsDeA = () => [...enLaA.map((a) => a.id), esc.e1.id, esc.e2.id, entrenadorAmbasA].sort();
  const idsDeB = () => [...enLaB.map((a) => a.id), esc.e1B.id, entrenadorAmbasB].sort();

  async function descargar(cookie: string) {
    const respuesta = await ctx.get(RUTA_PDF, cookie);
    expect(respuesta.status, contexto(respuesta)).toBe(200);
    return generador.ultima();
  }

  it('criterio 33: cada academia recibe solo sus tarjetas, con su nombre, sus fotos, sus QR y su logo', async () => {
    const logoA = await sembrarLogo(ctx.raiz, esc.A.id, { png: await pngSolido(120, 80) });
    const logoB = await sembrarLogo(ctx.raiz, esc.B.id, { png: await pngSolido(80, 80, DE_B) });
    const cookies = sesiones(ctx, esc);

    for (const caso of [
      { cookie: cookies.secretaria, nombre: 'Academia A', ids: idsDeA(), tono: DE_A, logo: logoA.png, qr: enLaA },
      { cookie: cookies.secretariaB, nombre: 'Academia B', ids: idsDeB(), tono: DE_B, logo: logoB.png, qr: enLaB },
    ]) {
      const datos = await descargar(caso.cookie);

      expect(datos.tarjetas.map(idDeTarjeta).sort()).toEqual(caso.ids);
      expect(datos.tarjetas.map((t) => t.carnet.academia.nombre)).toEqual(caso.ids.map(() => caso.nombre));
      expect((datos.logo as Buffer).equals(caso.logo)).toBe(true);
      for (const tarjeta of datos.tarjetas) {
        if (tarjeta.carnet.foto) {
          const { color: tono } = await medirImagen(bytesDeData(tarjeta.carnet.foto));
          expect(mismoColor(tono, caso.tono), `foto de ${personaDeTarjeta(tarjeta).apellidos}`).toBe(true);
        }
        const sembrado = caso.qr.find((a) => a.id === idDeTarjeta(tarjeta));
        if (sembrado) expect(tarjeta.contenidoQr).toBe(sembrado.contenidoQr);
      }
    }
    const tokensDeB = [...enLaB.map((a) => a.contenidoQr), esc.qr.e1B];
    const deA = await descargar(cookies.secretaria);
    for (const tarjeta of deA.tarjetas) expect(tokensDeB).not.toContain(tarjeta.contenidoQr);
  });

  it('criterio 33: A sin logo no recibe el de B', async () => {
    await sembrarLogo(ctx.raiz, esc.B.id);

    const datos = await descargar(sesiones(ctx, esc).secretaria);

    expect(datos.logo ?? null).toBeNull();
    expect(resumenDe(await ctx.get(RUTA_RESUMEN, sesiones(ctx, esc).secretaria)).conDorso).toBe(false);
    expect(ctx.almacen.lecturas.filter((l) => l.academiaId === esc.B.id)).toEqual([]);
  });

  it('criterio 33: las cantidades del resumen son solo las de la academia, y cada descarga se audita en la suya', async () => {
    const cookies = sesiones(ctx, esc);

    const deA = resumenDe(await ctx.get(RUTA_RESUMEN, cookies.secretaria));
    const deB = resumenDe(await ctx.get(RUTA_RESUMEN, cookies.adminB));
    await descargar(cookies.secretaria);

    expect(deA).toMatchObject({ alumnos: 2, entrenadores: 3, sinFoto: 2, sinQr: 1 });
    // Sin foto: «Otro de B» y E1B. Sin QR: la cuenta «Noa Doble».
    expect(deB).toMatchObject({ alumnos: 3, entrenadores: 2, sinFoto: 2, sinQr: 1 });
    expect(await leerAuditoriaDeAcademia(esc.A.id, ACCION_DESCARGA)).toHaveLength(1);
    expect(await leerAuditoriaDeAcademia(esc.B.id, ACCION_DESCARGA)).toEqual([]);
  });

  it('criterio 33: `?academiaId=`, un parámetro que no es `parte` o `parte` repetido, 400 sin armar nada', async () => {
    const { secretaria } = sesiones(ctx, esc);

    for (const consulta of [
      `academiaId=${esc.B.id}`,
      `academiaId=${esc.A.id}`,
      'academiaId=',
      `parte=1&academiaId=${esc.B.id}`,
      'parte=1&parte=1',
      'parte=1&parte=2',
      'pagina=1',
      `alumnoId=${randomUUID()}`,
      'parte[]=1',
    ]) {
      const respuesta = await ctx.get(`${RUTA_PDF}?${consulta}`, secretaria);

      expect([respuesta.status, codigoDe(respuesta)], `?${consulta} -> ${contexto(respuesta)}`).toEqual([
        400,
        'SOLICITUD_INVALIDA',
      ]);
      expect(respuesta.headers.get('content-disposition')).toBeNull();
    }
    expect(generador.llamadas).toEqual([]);
    expect(await leerAuditoriaDeAcademia(esc.A.id, ACCION_DESCARGA)).toEqual([]);
  });

  it('criterio 33: ningún parámetro del resumen cambia la academia', async () => {
    const { secretaria } = sesiones(ctx, esc);
    const sinParametros = resumenDe(await ctx.get(RUTA_RESUMEN, secretaria));

    const respuesta = await ctx.get(`${RUTA_RESUMEN}?academiaId=${esc.B.id}`, secretaria);

    if (respuesta.status === 200) expect(respuesta.body).toEqual(sinParametros);
    else expect(respuesta.status, contexto(respuesta)).toBe(400);
  });

  it('criterio 33: una clave de foto que apunta a la carpeta de B no se lee y sale «Foto pendiente»', async () => {
    const ajeno = enLaB[1]!;
    expect(ajeno.claveFoto).toContain(`academias/${esc.B.id}/`);
    await cambiarAlumno(esc.A.id, enLaA[1]!.id, { foto_clave: ajeno.claveFoto });

    const datos = await descargar(sesiones(ctx, esc).secretaria);

    expect(datos.tarjetas.find((t) => idDeTarjeta(t) === enLaA[1]!.id)?.carnet.foto).toBeNull();
    expect(ctx.almacen.lecturas.filter((l) => l.academiaId !== esc.A.id)).toEqual([]);
  });
});
