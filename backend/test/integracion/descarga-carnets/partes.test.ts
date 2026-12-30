// spec: 047-carnets (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { crearAcademiaDePrueba } from '../../utilidades/academias';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { cookieDeUsuario, crearUsuarioDePrueba } from '../../utilidades/usuarios';
import { crearUsuario, type Escenario035 } from '../asistencia-entrenadores/utilidades';
import {
  ACCION_DESCARGA,
  AHORA,
  type AlumnoSembrado,
  type AppLote,
  codigoDe,
  contexto,
  crearApp047b,
  enA,
  GeneradorDeCarnetsEspia,
  idDeTarjeta,
  personaDeTarjeta,
  prepararEscenario047b,
  RUTA_PDF,
  RUTA_RESUMEN,
  resumenDe,
  rutaPdf,
  sembrarAlumnos,
  sesiones,
  TOPE,
} from './utilidades';

// Criterio 36 (crítico), las partes: hasta 180 carnets por archivo, en un orden fijo (alumnos por apellidos, nombres e id; después entrenadores, igual).

const numero = (i: number) => String(i).padStart(3, '0');
const enMasa = (cantidad: number) =>
  Array.from({ length: cantidad }, (_, i) => ({ apellidos: `Masa ${numero(i + 1)}` }));

describe('la descarga por partes (criterio 36)', () => {
  const generador = new GeneradorDeCarnetsEspia();
  let ctx: AppLote;
  let esc: Escenario035;

  beforeAll(async () => {
    ctx = await crearApp047b({ generador });
  });
  beforeEach(async () => {
    generador.restablecer();
    esc = await prepararEscenario047b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrar();
  });

  const resumen = async (cookie = sesiones(ctx, esc).secretaria) => resumenDe(await ctx.get(RUTA_RESUMEN, cookie));

  async function descargar(ruta = RUTA_PDF) {
    const respuesta = await ctx.get(ruta, sesiones(ctx, esc).secretaria);
    expect(respuesta.status, contexto(respuesta)).toBe(200);
    return { nombre: respuesta.headers.get('content-disposition'), tarjetas: generador.ultima().tarjetas };
  }

  it('criterio 36: el orden es apellidos, nombres e id, con los entrenadores después, igual', async () => {
    const [primero, segundo] = [
      '11111111-1111-4111-8111-111111111111',
      '99999999-9999-4999-8999-999999999999',
    ] as const;
    await sembrarAlumnos(ctx, enA(esc), [
      { apellidos: 'Zapata', nombres: 'Ana' },
      { id: segundo, apellidos: 'Mora', nombres: 'Bea' },
      { apellidos: 'Mora', nombres: 'Carlos' },
      { id: primero, apellidos: 'Mora', nombres: 'Bea' },
      { apellidos: 'Lopez', nombres: 'Zoe' },
    ]);
    await crearUsuario(esc.A.id, 'ENTRENADOR', 'Zulma', 'Flores');
    await crearUsuario(esc.A.id, 'ENTRENADOR', 'Abel', 'Zegarra');

    const { tarjetas } = await descargar();

    expect(tarjetas.map((t) => `${personaDeTarjeta(t).apellidos}, ${personaDeTarjeta(t).nombres}`)).toEqual([
      'Lopez, Zoe',
      'Mora, Bea',
      'Mora, Bea',
      'Mora, Carlos',
      'Zapata, Ana',
      'Flores, Lucia',
      'Flores, Zulma',
      'Quispe, Mario',
      'Zegarra, Abel',
    ]);
    expect(tarjetas.slice(1, 3).map(idDeTarjeta)).toEqual([primero, segundo]);
  });

  it('criterio 36: con 180 justos, una sola parte y `carnets.pdf`; con 181, dos', async () => {
    await sembrarAlumnos(ctx, enA(esc), enMasa(TOPE - 2));

    expect((await resumen()).partes).toEqual([{ parte: 1, cantidad: 180 }]);
    const justos = await descargar();
    expect(justos.nombre).toBe('attachment; filename="carnets.pdf"');
    expect(justos.tarjetas).toHaveLength(180);
    expect((await ctx.get(rutaPdf(2), sesiones(ctx, esc).secretaria)).status).toBe(404);

    await sembrarAlumnos(ctx, enA(esc), [{ apellidos: 'Masa 999' }]);

    expect((await resumen()).partes).toEqual([
      { parte: 1, cantidad: 180 },
      { parte: 2, cantidad: 1 },
    ]);
    const primera = await descargar();
    const segunda = await descargar(rutaPdf(2));
    expect(primera.nombre).toBe('attachment; filename="carnets-1-de-2.pdf"');
    expect(segunda.nombre).toBe('attachment; filename="carnets-2-de-2.pdf"');
    expect(segunda.tarjetas.map((t) => personaDeTarjeta(t).apellidos)).toEqual(['Quispe']);
  });

  it('criterio 36: las partes juntas traen a cada persona una vez, en el orden fijo, y cada una deja su auditoría', async () => {
    const alumnos: AlumnoSembrado[] = await sembrarAlumnos(ctx, enA(esc), enMasa(365));
    const esperados = [...alumnos.map((a) => a.id), esc.e2.id, esc.e1.id];

    const cuerpo = await resumen();
    const primera = await descargar(rutaPdf(1));
    const sinParte = await descargar();
    const segunda = await descargar(rutaPdf(2));
    const tercera = await descargar(rutaPdf(3));

    expect(cuerpo).toMatchObject({ alumnos: 365, entrenadores: 2 });
    expect(cuerpo.partes).toEqual([
      { parte: 1, cantidad: 180 },
      { parte: 2, cantidad: 180 },
      { parte: 3, cantidad: 7 },
    ]);
    expect([primera, segunda, tercera].map((p) => p.tarjetas.length)).toEqual([180, 180, 7]);
    expect([...primera.tarjetas, ...segunda.tarjetas, ...tercera.tarjetas].map(idDeTarjeta)).toEqual(esperados);
    expect(sinParte.tarjetas.map(idDeTarjeta), 'sin `parte` es la 1').toEqual(primera.tarjetas.map(idDeTarjeta));
    expect(sinParte.nombre).toBe('attachment; filename="carnets-1-de-3.pdf"');
    expect(tercera.nombre).toBe('attachment; filename="carnets-3-de-3.pdf"');
    expect((await leerAuditoriaDeAcademia(esc.A.id, ACCION_DESCARGA)).map((f) => f.datos_despues)).toEqual(
      expect.arrayContaining([
        { alumnos: 180, entrenadores: 0, parte: 1, partes: 3 },
        { alumnos: 180, entrenadores: 0, parte: 2, partes: 3 },
        { alumnos: 5, entrenadores: 2, parte: 3, partes: 3 },
      ]),
    );
    expect(await leerAuditoriaDeAcademia(esc.A.id, ACCION_DESCARGA)).toHaveLength(4);
  }, 90_000);

  it.each(['2', '999'])(
    'criterio 36: la parte %s no existe: 404 NO_ENCONTRADO, sin armar ni auditar',
    async (parte) => {
      const respuesta = await ctx.get(rutaPdf(parte), sesiones(ctx, esc).secretaria);

      expect([respuesta.status, codigoDe(respuesta)], contexto(respuesta)).toEqual([404, 'NO_ENCONTRADO']);
      expect(respuesta.headers.get('content-disposition')).toBeNull();
      expect(respuesta.cacheControl).toBe('no-store');
      expect(generador.llamadas).toEqual([]);
      expect(await leerAuditoriaDeAcademia(esc.A.id, ACCION_DESCARGA)).toEqual([]);
    },
  );

  it.each(['0', '-1', '1.5', 'x', '1x', '%201'])('criterio 36: `parte=%s`, 400', async (parte) => {
    const respuesta = await ctx.get(rutaPdf(parte), sesiones(ctx, esc).secretaria);

    expect([respuesta.status, codigoDe(respuesta)], contexto(respuesta)).toEqual([400, 'SOLICITUD_INVALIDA']);
    expect(generador.llamadas).toEqual([]);
    expect(await leerAuditoriaDeAcademia(esc.A.id, ACCION_DESCARGA)).toEqual([]);
  });

  it('criterio 36: sin ningún carnet que imprimir, 404, y el resumen lo dice', async () => {
    const vacia = await crearAcademiaDePrueba({ nombreCorto: 'academia-vacia', nombre: 'Academia Vacia' });
    const admin = await crearUsuarioDePrueba({ academiaId: vacia.id, rol: 'ADMIN' });
    const cookie = cookieDeUsuario(admin, AHORA);

    const cuerpo = await resumen(cookie);
    const respuesta = await ctx.get(RUTA_PDF, cookie);

    expect(cuerpo).toMatchObject({ alumnos: 0, entrenadores: 0, sinFoto: 0, sinQr: 0, partes: [] });
    expect([respuesta.status, codigoDe(respuesta)], contexto(respuesta)).toEqual([404, 'NO_ENCONTRADO']);
    expect(generador.llamadas).toEqual([]);
    expect(await leerAuditoriaDeAcademia(vacia.id, ACCION_DESCARGA)).toEqual([]);
  });
});
