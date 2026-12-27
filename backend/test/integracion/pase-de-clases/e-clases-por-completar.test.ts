// spec: 045-clases-extra (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { instantaneaTotal } from '../../utilidades/escenario-agenda';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import { habilitacionDe } from '../../utilidades/escenario-recuperables';
import type { Objeto } from '../../utilidades/inscripciones';
import { cookieDeSesion, crearSuperadminDePrueba } from '../../utilidades/superadmins';
import { actualizarUsuario } from '../../utilidades/usuarios';
import {
  AHORA,
  alumnoDeMarzo,
  cookieDelAlumno,
  type Escenario045,
  resumen,
  sesiones,
} from '../clases-extra/utilidades';
import {
  AHORA_ABRIL,
  alumnoConMarzoCerrado,
  cuerpo200,
  pasar,
  prepararEscenarioDe045b,
  RUTA_POR_COMPLETAR,
} from './utilidades';

// Criterio 31 (crítico el acceso y el aislamiento; P-4, D-08, D-37): `GET /api/clases-por-completar` (`AGENDAR_RECUPERACION`: `ADMIN` y `SECRETARIA`) da `{ hoy, mes, esteMes, mesPasado }`, dos listas con `hayMas`: `esteMes`, los alumnos con F mayor que 0 (nombre, nivel, `restantes`, `enSuHorario`, `extras`, `porAsignar`), y `mesPasado`, los que tienen clases no usadas de M−1 ya cerrado y sin pase vigente (nombre, nivel, `noUsadas`). Sin DNI, teléfonos ni montos.
// Forma que fija esta prueba (la spec no nombra las claves de dentro): cada lista es `{ alumnos, hayMas }`, como las demás listas del sistema; cada fila lleva `alumnoId` (para ir a la ficha, criterio 33), `nombres`, `apellidos`, `nivel` y sus cifras, y nada más. `mes` es `AAAA-MM` de M.

const CLAVES_DE_LA_RESPUESTA = ['esteMes', 'hoy', 'mes', 'mesPasado'];
const CLAVES_DE_ESTE_MES = [
  'alumnoId',
  'apellidos',
  'enSuHorario',
  'extras',
  'nivel',
  'nombres',
  'porAsignar',
  'restantes',
];
const CLAVES_DEL_MES_PASADO = ['alumnoId', 'apellidos', 'nivel', 'noUsadas', 'nombres'];

interface Lista {
  alumnos: Objeto[];
  hayMas: boolean;
}

describe('«Clases por completar»: acceso y aislamiento (criterio 31)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045b(ctx, { rutasDeAvisos: true });
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const pedir = (cookie: string | undefined, consulta = '') =>
    ctx.http.get(`${RUTA_POR_COMPLETAR}${consulta}`, { cookie });

  async function listas(cookie: string): Promise<{ cuerpo: Objeto; esteMes: Lista; mesPasado: Lista; texto: string }> {
    const respuesta = await pedir(cookie);
    const cuerpo = cuerpo200(respuesta);
    return {
      cuerpo,
      esteMes: cuerpo['esteMes'] as Lista,
      mesPasado: cuerpo['mesPasado'] as Lista,
      texto: respuesta.texto,
    };
  }
  const ids = (lista: Lista): unknown[] => lista.alumnos.map((fila) => fila['alumnoId']);
  const filaDe = (lista: Lista, alumnoId: string): Objeto | undefined =>
    lista.alumnos.find((fila) => fila['alumnoId'] === alumnoId);

  describe('acceso', () => {
    it.each(['admin', 'secretaria'] as const)('%s la ve: 200, sin caché y sin escribir', async (rol) => {
      await alumnoDeMarzo(esc, { usadas: 4 });
      const cookie = sesiones(ctx, esc, AHORA)[rol];
      const antes = await instantaneaTotal(esc);

      const respuesta = await pedir(cookie);

      const cuerpo = cuerpo200(respuesta);
      expect(Object.keys(cuerpo).sort()).toEqual(CLAVES_DE_LA_RESPUESTA);
      expect(cuerpo).toMatchObject({ hoy: '2027-03-22', mes: '2027-03' });
      expect(respuesta.cacheControl).toContain('no-store');
      expect(await instantaneaTotal(esc)).toBe(antes);
    });

    it.each(['entrenador', 'alumno'] as const)('%s recibe 403 SIN_PERMISO', async (rol) => {
      const a = await alumnoDeMarzo(esc, { usadas: 4 });
      const deSesion = sesiones(ctx, esc, AHORA);
      const cookie = rol === 'alumno' ? cookieDelAlumno(a, AHORA) : deSesion.entrenador;

      const respuesta = await pedir(cookie);

      expect(resumen(respuesta)).toEqual([403, 'SIN_PERMISO']);
      expect(respuesta.texto).not.toContain(a.alumnoId);
    });

    it('sin sesión y con la del Superadmin, 401', async () => {
      const superadmin = await crearSuperadminDePrueba();
      sesiones(ctx, esc, AHORA);

      for (const cookie of [undefined, cookieDeSesion(superadmin, AHORA), 'aq_sesion=no-es-un-token']) {
        expect(resumen(await pedir(cookie))).toEqual([401, 'NO_AUTENTICADO']);
      }
    });

    it('una secretaria desactivada, 401', async () => {
      const cookie = sesiones(ctx, esc, AHORA).secretaria;
      await actualizarUsuario(A(), esc.e.secretariaA.id, { estado: 'INACTIVO' });

      expect(resumen(await pedir(cookie))).toEqual([401, 'NO_AUTENTICADO']);
    });

    it('HEAD y POST no existen: 404', async () => {
      const cookie = sesiones(ctx, esc, AHORA).secretaria;

      const head = await ctx.http.enviar('HEAD', RUTA_POR_COMPLETAR, { cookie });
      const post = await ctx.http.enviar('POST', RUTA_POR_COMPLETAR, { cookie, cuerpo: {} });

      expect([head.status, post.status]).toEqual([404, 404]);
    });
  });

  describe('aislamiento y datos', () => {
    it('«Este mes»: cada academia ve solo a los suyos, con sus propias cifras; ?academiaId= no cambia nada', async () => {
      const uno = await alumnoDeMarzo(esc, { usadas: 4, nombres: 'Lucia', apellidos: 'Paredes Soto' });
      const otro = await alumnoDeMarzo(esc, { usadas: 6, nombres: 'Mateo', apellidos: 'Rios Vega' });
      const deB = await alumnoDeMarzo(esc, {
        academia: 'B',
        usadas: 2,
        nombres: 'Bruno',
        apellidos: 'Deotra Academia',
      });
      const c = sesiones(ctx, esc, AHORA);

      const enA = await listas(c.secretaria);
      const enB = await listas(c.secretariaB);
      const conConsulta = await pedir(c.secretaria, `?academiaId=${esc.e.B.id}`);

      expect(ids(enA.esteMes).sort()).toEqual([uno.alumnoId, otro.alumnoId].sort());
      expect(ids(enB.esteMes)).toEqual([deB.alumnoId]);
      expect(filaDe(enA.esteMes, uno.alumnoId)).toEqual({
        alumnoId: uno.alumnoId,
        nombres: 'Lucia',
        apellidos: 'Paredes Soto',
        nivel: 'BASICO',
        restantes: 8,
        enSuHorario: 5,
        extras: 0,
        porAsignar: 3,
      });
      expect(filaDe(enA.esteMes, otro.alumnoId)).toMatchObject({ restantes: 6, porAsignar: 1 });
      expect(filaDe(enB.esteMes, deB.alumnoId)).toMatchObject({ restantes: 10, porAsignar: 5 });
      expect(enA.texto).not.toContain('Deotra');
      expect(enB.texto).not.toContain('Paredes');
      expect(cuerpo200(conConsulta)).toEqual(enA.cuerpo);
    });

    it('«Del mes pasado»: solo los de la academia; un pase en A esconde a ese alumno y no toca a B', async () => {
      const uno = await alumnoConMarzoCerrado(esc, { nombres: 'Lucia', apellidos: 'Paredes Soto' });
      const otro = await alumnoConMarzoCerrado(esc, { usadas: 7 });
      const deB = await alumnoConMarzoCerrado(esc, {
        academia: 'B',
        usadas: 5,
        nombres: 'Bruno',
        apellidos: 'Deotra Academia',
      });
      const c = sesiones(ctx, esc, AHORA_ABRIL);
      const antes = await listas(c.secretaria);
      const enB = await listas(c.secretariaB);

      habilitacionDe(await pasar(ctx, c.secretaria, uno.alumnoId), 201);
      const despues = await listas(c.secretaria);
      const enBDespues = await listas(c.secretariaB);

      expect(ids(antes.mesPasado).sort()).toEqual([uno.alumnoId, otro.alumnoId].sort());
      expect(filaDe(antes.mesPasado, uno.alumnoId)).toEqual({
        alumnoId: uno.alumnoId,
        nombres: 'Lucia',
        apellidos: 'Paredes Soto',
        nivel: 'BASICO',
        noUsadas: 3,
      });
      expect(filaDe(antes.mesPasado, otro.alumnoId)).toMatchObject({ noUsadas: 5 });
      expect(ids(enB.mesPasado)).toEqual([deB.alumnoId]);
      expect(filaDe(enB.mesPasado, deB.alumnoId)).toMatchObject({ noUsadas: 7 });
      expect(antes.texto).not.toContain('Deotra');
      expect(ids(despues.mesPasado)).toEqual([otro.alumnoId]);
      expect(enBDespues.cuerpo).toEqual(enB.cuerpo);
    });

    it('las filas no llevan DNI, teléfonos ni montos: solo las claves dichas', async () => {
      const esteMes = await alumnoDeMarzo(esc, { usadas: 4 });
      const c = sesiones(ctx, esc, AHORA);
      const enMarzo = await listas(c.secretaria);
      await alumnoConMarzoCerrado(esc);
      const enAbril = await listas(sesiones(ctx, esc, AHORA_ABRIL).admin);

      expect(Object.keys(enMarzo.esteMes).sort()).toEqual(['alumnos', 'hayMas']);
      expect(Object.keys(enAbril.mesPasado).sort()).toEqual(['alumnos', 'hayMas']);
      expect([enMarzo.esteMes.hayMas, enAbril.mesPasado.hayMas]).toEqual([false, false]);
      expect(Object.keys(enMarzo.esteMes.alumnos[0] ?? {}).sort()).toEqual(CLAVES_DE_ESTE_MES);
      expect(Object.keys(enAbril.mesPasado.alumnos[0] ?? {}).sort()).toEqual(CLAVES_DEL_MES_PASADO);
      for (const texto of [enMarzo.texto, enAbril.texto]) {
        expect(texto).not.toContain(esteMes.dni);
        expect(texto).not.toContain('987654321');
        expect(texto).not.toMatch(/120\.00|monto|precio|telefono|dni/i);
      }
    });
  });
});
