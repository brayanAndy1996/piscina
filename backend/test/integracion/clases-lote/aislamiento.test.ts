// spec: 024-clase-varios-dias (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): el lote lleva de 1 a 6 días (sin domingo): los casos de siete días pasan a seis. No se quitó ninguna comprobación.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): se retira `aforo` de la clase (criterios 16 y 31): el lote ya no lo lleva ni lo audita. No cambia ninguna otra comprobación.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  clasesDeLote,
  cuerpoDeLote,
  cuerpoLote,
  estadoDeAcademias,
  exigirLoteCreado,
  exigirRutaDelLote,
} from '../../utilidades/clases-lote';
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { uuidInexistente } from '../../utilidades/modulos';
import {
  type ClaseDePrueba,
  type ClientePC,
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  escucharParaPlanesClases,
  leerClases,
  type RespuestaPC,
} from '../../utilidades/planes-clases';
import {
  AHORA_PRUEBAS,
  cookieDeUsuario,
  crearAppConReloj,
  crearEscenario,
  type Escenario,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

// Criterio 7 (crítico, D-23): dadas clases y entrenadores en A y en B, un ADMIN de A que envía un lote: a) crea las clases con la
// academia de la sesión (A), que aparecen en GET /api/clases de A y nunca en el de B; b) un cuerpo con `academiaId` (de A o de B)
// responde 400 sin escribir; c) un `?academiaId=<id de B>` se ignora: el lote se crea en A y B no cambia; d) un `entrenadorId` de un
// entrenador activo de B responde 409 ENTRENADOR_NO_VALIDO, con el mismo cuerpo que uno que no existe, sin crear nada; e) una clase
// activa de B en el mismo nivel, día y bloque no cuenta como choque; f) las filas, la auditoría y la lista de clases de B quedan
// idénticas antes y después. Los valores esperados están escritos a mano.

describe('criterio 7: aislamiento de POST /api/clases/lote entre academias', () => {
  let app: NestExpressApplication;
  let http: ClientePC;
  let e: Escenario;
  let entrenadorB: UsuarioDePrueba;
  let claseDeB: ClaseDePrueba;
  let claseDeBInactiva: ClaseDePrueba;
  let adminA: string;
  let adminB: string;

  beforeAll(async () => {
    ({ app } = await crearAppConReloj());
    http = await escucharParaPlanesClases(app);
  });
  beforeEach(async () => {
    exigirRutaDelLote(app);
    e = await crearEscenario();
    adminA = cookieDeUsuario(e.adminA, AHORA_PRUEBAS);
    adminB = cookieDeUsuario(e.adminB, AHORA_PRUEBAS);
    entrenadorB = await crearEntrenadorDePrueba(e.B.id, { nombres: 'Entrenador', apellidos: 'De Be' });
    // Una clase activa de B de nivel BASICO, lunes a las 10:00, y otra inactiva del mismo nivel el miércoles.
    claseDeB = await crearClaseDePrueba(e.B.id, entrenadorB.id, {
      nivel: 'BASICO',
      dia_semana: 1,
      hora_inicio: '10:00',
    });
    claseDeBInactiva = await crearClaseDePrueba(e.B.id, entrenadorB.id, {
      nivel: 'INTERMEDIO',
      dia_semana: 3,
      hora_inicio: '10:00',
      activo: false,
    });
    // Una clase previa de A, para que "A no cambia" también tenga qué mirar.
    await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { dia_semana: 2, hora_inicio: '16:00' });
  });
  afterAll(async () => {
    await http?.cerrar();
  });

  const lote = (cuerpo: unknown, ruta = '/api/clases/lote', cookie = adminA) => http.post(ruta, cookie, cuerpo);
  const idsDeLaLista = async (cookie: string) =>
    ((await http.get('/api/clases', cookie)).body?.clases ?? []).map((clase) => clase.id);

  describe('a) las clases nacen en la academia de la sesión', () => {
    it('criterio 7 a: las tres clases se guardan con la academia A, salen en GET /api/clases de A y nunca en el de B', async () => {
      const respuesta = await lote(cuerpoLote(e.entrenadorA.id, { horaInicio: '10:00' }));

      const creadas = exigirLoteCreado(respuesta, 3).map((clase) => clase.id);
      const deA = (await leerClases(e.A.id)).map((fila) => fila.id);
      const deB = (await leerClases(e.B.id)).map((fila) => fila.id);
      for (const id of creadas) {
        expect(deA, 'la clase está en A').toContain(id);
        expect(deB, 'la clase no está en B').not.toContain(id);
      }
      const listaA = await idsDeLaLista(adminA);
      const listaB = await idsDeLaLista(adminB);
      for (const id of creadas) {
        expect(listaA).toContain(id);
        expect(listaB).not.toContain(id);
      }
      expect([...listaB].sort()).toEqual([claseDeB.id, claseDeBInactiva.id].sort());
    });

    it('criterio 7 a: la auditoría de las tres clases queda en A y B no recibe ninguna', async () => {
      await lote(cuerpoLote(e.entrenadorA.id));

      expect(await leerAuditoriaDeAcademia(e.A.id, 'CLASE_CREADA')).toHaveLength(3);
      expect(await leerAuditoriaDeAcademia(e.B.id)).toEqual([]);
    });

    it('criterio 7 a: el ADMIN de B crea un lote con su entrenador y las clases son de B; A no cambia', async () => {
      const antesA = await estadoDeAcademias(e.A.id);

      const respuesta = await lote(
        cuerpoLote(entrenadorB.id, { diasSemana: [4, 6], horaInicio: '17:00' }),
        '/api/clases/lote',
        adminB,
      );

      const creadas = exigirLoteCreado(respuesta, 2).map((clase) => clase.id);
      const deB = (await leerClases(e.B.id)).map((fila) => fila.id);
      for (const id of creadas) expect(deB).toContain(id);
      expect(await estadoDeAcademias(e.A.id)).toEqual(antesA);
      expect(await idsDeLaLista(adminA)).not.toEqual(expect.arrayContaining(creadas));
    });
  });

  describe('b) el cuerpo no trae la academia', () => {
    it.each([
      ['academiaId de A', (e: Escenario) => ({ academiaId: e.A.id })],
      ['academiaId de B', (e: Escenario) => ({ academiaId: e.B.id })],
      ['academia_id de B', (e: Escenario) => ({ academia_id: e.B.id })],
    ])('criterio 7 b: un cuerpo con %s responde 400 sin escribir ni auditar', async (_nombre, extra) => {
      const antes = await estadoDeAcademias(e.A.id, e.B.id);

      const respuesta = await lote({ ...cuerpoLote(e.entrenadorA.id), ...extra(e) });

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(400);
      expect(cuerpoDeLote(respuesta)?.codigo).toBe('SOLICITUD_INVALIDA');
      expect(await estadoDeAcademias(e.A.id, e.B.id)).toEqual(antes);
    });
  });

  describe('c) un ?academiaId en la dirección se ignora', () => {
    it.each([
      ['?academiaId=<id de B>', (id: string) => `?academiaId=${id}`],
      ['?academia_id=<id de B>&academiaId=<id de B>', (id: string) => `?academia_id=${id}&academiaId=${id}`],
    ])('criterio 7 c: con %s el lote se crea en A y B no cambia', async (_nombre, consulta) => {
      const antesB = await estadoDeAcademias(e.B.id);

      const respuesta = await lote(cuerpoLote(e.entrenadorA.id), `/api/clases/lote${consulta(e.B.id)}`);

      const creadas = exigirLoteCreado(respuesta, 3).map((clase) => clase.id);
      const deA = (await leerClases(e.A.id)).map((fila) => fila.id);
      for (const id of creadas) expect(deA).toContain(id);
      expect(await estadoDeAcademias(e.B.id)).toEqual(antesB);
    });
  });

  describe('d) un entrenador de otra academia no es válido', () => {
    it('criterio 7 d: un entrenador activo de B responde 409 ENTRENADOR_NO_VALIDO con el mismo cuerpo que uno que no existe, sin detalles y sin crear nada', async () => {
      const antes = await estadoDeAcademias(e.A.id, e.B.id);

      const deB = await lote(cuerpoLote(entrenadorB.id));
      const inexistente = await lote(cuerpoLote(uuidInexistente()));

      for (const respuesta of [deB, inexistente]) {
        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(409);
        expect(cuerpoDeLote(respuesta)?.codigo).toBe('ENTRENADOR_NO_VALIDO');
        expect(cuerpoDeLote(respuesta)?.detalles).toBeUndefined();
      }
      expect(deB.body).toEqual(inexistente.body);
      expect(await estadoDeAcademias(e.A.id, e.B.id)).toEqual(antes);
    });

    it('criterio 7 d: el entrenador de B responde lo mismo con un día que choca en B y con los seis días: nada se crea', async () => {
      const antes = await estadoDeAcademias(e.A.id, e.B.id);

      const respuesta = await lote(cuerpoLote(entrenadorB.id, { diasSemana: [1, 2, 3, 4, 5, 6], horaInicio: '10:00' }));

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(409);
      expect(cuerpoDeLote(respuesta)?.codigo).toBe('ENTRENADOR_NO_VALIDO');
      expect(await estadoDeAcademias(e.A.id, e.B.id)).toEqual(antes);
    });
  });

  describe('e) una clase de B no cuenta como choque para A', () => {
    it('criterio 7 e: una clase activa de B del mismo nivel, día y bloque no choca: el lote de A se crea', async () => {
      // claseDeB: BASICO, lunes, 10:00, activa. El lote de A pide BASICO, lunes y miércoles, a las 10:00.
      const respuesta = await lote(
        cuerpoLote(e.entrenadorA.id, { nivel: 'BASICO', diasSemana: [1, 3], horaInicio: '10:00' }),
      );

      const clases = exigirLoteCreado(respuesta, 2);
      expect(clases.map((clase) => clase.diaSemana)).toEqual([1, 3]);
      expect(await leerClases(e.A.id)).toHaveLength(3);
    });

    it('criterio 7 e: un lote de A con los seis días del mismo nivel y hora que una clase de B tampoco choca', async () => {
      const respuesta = await lote(
        cuerpoLote(e.entrenadorA.id, { nivel: 'BASICO', diasSemana: [1, 2, 3, 4, 5, 6], horaInicio: '10:00' }),
      );

      exigirLoteCreado(respuesta, 6);
    });

    it('criterio 7 e: un choque real en A sigue siendo choque aunque B tenga otra clase igual: 409 con el día de A', async () => {
      await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { nivel: 'BASICO', dia_semana: 3, hora_inicio: '10:00' });
      const antes = await estadoDeAcademias(e.A.id, e.B.id);

      const respuesta = await lote(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3], horaInicio: '10:00' }));

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(409);
      expect(cuerpoDeLote(respuesta)?.detalles).toEqual({ diaSemana: 3 });
      expect(await estadoDeAcademias(e.A.id, e.B.id)).toEqual(antes);
    });
  });

  describe('f) B queda idéntica antes y después', () => {
    it('criterio 7 f: tras un lote creado, uno rechazado por el cuerpo, uno por el entrenador y uno por un choque, las filas, la auditoría y la lista de B no cambian', async () => {
      const antesB = await estadoDeAcademias(e.B.id);
      const listaAntes = JSON.stringify((await http.get('/api/clases', adminB)).body);
      await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { nivel: 'AVANZADO', dia_semana: 4, hora_inicio: '12:00' });

      const respuestas = [
        await lote(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3], horaInicio: '11:00' })),
        await lote({ ...cuerpoLote(e.entrenadorA.id), academiaId: e.B.id }),
        await lote(cuerpoLote(entrenadorB.id)),
        await lote(cuerpoLote(e.entrenadorA.id, { nivel: 'AVANZADO', diasSemana: [4, 5], horaInicio: '12:00' })),
        await lote(cuerpoLote(e.entrenadorA.id, { diasSemana: [5] }), `/api/clases/lote?academiaId=${e.B.id}`),
      ];

      expect(respuestas.map((r) => r.status)).toEqual([201, 400, 409, 409, 201]);
      expect(cuerpoDeLote(respuestas[3] as RespuestaPC)?.detalles).toEqual({ diaSemana: 4 });
      expect(clasesDeLote(respuestas[0] as RespuestaPC)).toHaveLength(2);
      expect(await estadoDeAcademias(e.B.id)).toEqual(antesB);
      expect(JSON.stringify((await http.get('/api/clases', adminB)).body)).toEqual(listaAntes);
      expect(await leerAuditoriaDeAcademia(e.B.id)).toEqual([]);
    });
  });
});
