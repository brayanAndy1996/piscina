// Actualizada por la 031 (spec 031-inscripcion-anticipada, entrega 031a, criterios 1 y 3 y A3; aprobado por Bryan el 19/12/2026): la respuesta del lote (criterio 1) lleva `vigenciaInicio` y `vigenciaFin` en cada clase, nulas si no se indican. No se quitó ni se cambió nada más.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): el lote lleva de 1 a 6 días (sin domingo): los casos de siete días pasan a seis. No se quitó ninguna comprobación.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ACCION_CLASE_ACTUALIZADA,
  ACCION_CLASE_CREADA,
  camposConErrorDeLote,
  clasesDeLote,
  cuerpoDeLote,
  cuerpoLote,
  estadoDeAcademias,
  exigirLoteCreado,
  exigirRutaDelLote,
  nombreDelDia,
} from '../../utilidades/clases-lote';
import { insertarAuditoria, leerAuditoriaDeAcademia } from '../../utilidades/datos';
import {
  type ClaseApi,
  type ClientePC,
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  cuerpoClase,
  escucharParaPlanesClases,
  leerClases,
  sinCampo,
} from '../../utilidades/planes-clases';
import {
  AHORA_PRUEBAS,
  cookieDeUsuario,
  crearAppConReloj,
  crearEscenario,
  crearUsuarioDePrueba,
  type Escenario,
  type UsuarioDePrueba,
} from '../../utilidades/usuarios';

// Clases en varios días (spec 024, criterios 1, 2, 3, 8, 10, 11, 14 y 16): respuesta y orden, validación de `diasSemana` y del resto del
// cuerpo, entrenador no válido sin `detalles`, qué choca y qué no, varios días que chocan, entrenador desactivado a la vez y lo que ya
// existía. Lo crítico (aforo, permisos, actor vigente, aislamiento, todo o nada y carreras) está en las pruebas protegidas.

describe('clases en varios días: API de la academia', () => {
  let app: NestExpressApplication;
  let http: ClientePC;
  let e: Escenario;
  let admin: string;
  let entrenador2: UsuarioDePrueba;

  beforeAll(async () => {
    ({ app } = await crearAppConReloj());
    http = await escucharParaPlanesClases(app);
  });
  beforeEach(async () => {
    exigirRutaDelLote(app);
    e = await crearEscenario();
    admin = cookieDeUsuario(e.adminA, AHORA_PRUEBAS);
    entrenador2 = await crearEntrenadorDePrueba(e.A.id, { nombres: 'Nora', apellidos: 'Navarro' });
    await insertarAuditoria(e.A.id, 'ACCION_PREVIA_A');
  });
  afterAll(async () => {
    await http?.cerrar();
  });

  const enviar = (cuerpo: unknown) => http.post('/api/clases/lote', admin, cuerpo);
  const estado = () => estadoDeAcademias(e.A.id, e.B.id);
  const diasDe = (clases: ClaseApi[]) => clases.map((clase) => clase.diaSemana);

  describe('criterio 1: crear un lote', () => {
    it('criterio 1: responde 201 con { clases } ordenadas por día aunque el cuerpo venga desordenado, cada una con su id y sin DNI', async () => {
      const respuesta = await enviar(
        cuerpoLote(e.entrenadorA.id, { nivel: 'INTERMEDIO', diasSemana: [5, 1, 3], horaInicio: '10:00', aforo: 25 }),
      );

      const clases = exigirLoteCreado(respuesta, 3);
      expect(respuesta.cacheControl).toMatch(/no-store/);
      expect(Object.keys(respuesta.body ?? {})).toEqual(['clases']);
      expect(diasDe(clases)).toEqual([1, 3, 5]);
      expect(new Set(clases.map((clase) => clase.id)).size).toBe(3);
      for (const clase of clases) {
        expect(clase).toEqual({
          id: expect.any(String) as string,
          nivel: 'INTERMEDIO',
          diaSemana: clase.diaSemana,
          horaInicio: '10:00',
          horaFin: '11:00',
          aforo: 25,
          activo: true,
          vigenciaInicio: null,
          vigenciaFin: null,
          entrenador: { id: e.entrenadorA.id, nombres: 'Mario', apellidos: 'Castro', activo: true },
        });
      }
      expect(JSON.stringify(respuesta.body)).not.toContain(e.entrenadorA.dni);
      expect(await leerClases(e.A.id)).toHaveLength(3);
    });

    it('criterio 1: un día crea una clase; los seis días crean seis; la clase de las 19:00 termina a las 20:00', async () => {
      const una = exigirLoteCreado(
        await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [4], horaInicio: '19:00' })),
        1,
      );
      const seis = exigirLoteCreado(
        await enviar(
          cuerpoLote(entrenador2.id, { nivel: 'AVANZADO', diasSemana: [6, 5, 4, 3, 2, 1], horaInicio: '19:00' }),
        ),
        6,
      );

      expect(una[0]).toMatchObject({ diaSemana: 4, horaInicio: '19:00', horaFin: '20:00' });
      expect(diasDe(seis)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(await leerClases(e.A.id)).toHaveLength(7);
    });

    it('criterio 1: el entrenador puede venir con el UUID en mayúsculas y GET /api/clases devuelve las clases del lote', async () => {
      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id.toUpperCase(), { diasSemana: [2, 4] }));
      const creadas = exigirLoteCreado(respuesta, 2);

      const lista = await http.get('/api/clases', admin);

      expect(lista.status).toBe(200);
      expect(lista.body?.clases).toEqual(creadas);
    });
  });

  describe('criterio 2: validación de diasSemana', () => {
    const CASOS: [string, unknown, string][] = [
      ['1', 1, 'diasSemana'],
      ['"1,3"', '1,3', 'diasSemana'],
      ['null', null, 'diasSemana'],
      ['{}', {}, 'diasSemana'],
      ['[]', [], 'diasSemana'],
      ['[1, 1]', [1, 1], 'diasSemana'],
      ['[3, 5, 3]', [3, 5, 3], 'diasSemana'],
      ['ocho elementos', [1, 2, 3, 4, 5, 6, 1, 2], 'diasSemana'],
      ['[0]', [0], 'diasSemana.0'],
      ['[1, 7]', [1, 7], 'diasSemana.1'],
      ['[1, 8]', [1, 8], 'diasSemana.1'],
      ['[-1]', [-1], 'diasSemana.0'],
      ['[1.5]', [1.5], 'diasSemana.0'],
      ['["1"]', ['1'], 'diasSemana.0'],
      ['[1, null]', [1, null], 'diasSemana.1'],
      ['[[1]]', [[1]], 'diasSemana.0'],
    ];

    it.each(CASOS)(
      'criterio 2: diasSemana %s responde 400 con el error en %s y no escribe ni audita',
      async (_nombre, dias, campo) => {
        const antes = await estado();

        const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: dias }));

        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(400);
        expect(respuesta.body?.codigo).toBe('SOLICITUD_INVALIDA');
        expect(camposConErrorDeLote(respuesta)).toContain(campo);
        expect(await estado()).toEqual(antes);
      },
    );

    it('criterio 2: sin diasSemana responde 400 con el error en diasSemana y no escribe nada', async () => {
      const antes = await estado();

      const respuesta = await enviar(sinCampo(cuerpoLote(e.entrenadorA.id), 'diasSemana'));

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(400);
      expect(camposConErrorDeLote(respuesta)).toContain('diasSemana');
      expect(await estado()).toEqual(antes);
    });
  });

  describe('criterio 3: los demás campos, como una clase sola', () => {
    it.each(['07:00', '20:00', '08:30', '8:00', '08:00:00'])(
      'criterio 3: la hora de inicio %s responde 400 con el error en horaInicio y no escribe nada',
      async (hora) => {
        const antes = await estado();

        const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { horaInicio: hora }));

        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(400);
        expect(camposConErrorDeLote(respuesta)).toContain('horaInicio');
        expect(await estado()).toEqual(antes);
      },
    );

    it.each([
      ['nivel desconocido', { nivel: 'EXPERTO' }, 'nivel'],
      ['entrenadorId que no es UUID', { entrenadorId: 'no-es-un-uuid' }, 'entrenadorId'],
    ])('criterio 3: %s responde 400 con el error en el campo', async (_nombre, cambio, campo) => {
      const antes = await estado();

      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, cambio));

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(400);
      expect(camposConErrorDeLote(respuesta)).toContain(campo);
      expect(await estado()).toEqual(antes);
    });

    it.each([
      ['diaSemana en singular', { diaSemana: 1 }],
      ['horasInicio', { horasInicio: ['08:00'] }],
      ['activo', { activo: false }],
      ['academiaId', { academiaId: '00000000-0000-4000-8000-000000000000' }],
      ['un campo cualquiera', { otro: 'x' }],
    ])(
      'criterio 3: el esquema es estricto, así que %s responde 400 sin escribir ni auditar',
      async (_nombre, extra) => {
        const antes = await estado();

        const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, extra));

        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(400);
        expect(respuesta.body?.codigo).toBe('SOLICITUD_INVALIDA');
        expect(await estado()).toEqual(antes);
      },
    );
  });

  describe('criterio 8: entrenador válido', () => {
    it('criterio 8: un entrenador que no existe, de otra academia, con otro rol o inactivo responde 409 ENTRENADOR_NO_VALIDO con el mismo cuerpo y sin detalles, sin escribir ni auditar', async () => {
      const deB = await crearEntrenadorDePrueba(e.B.id);
      const inactivo = await crearEntrenadorDePrueba(e.A.id, { estado: 'INACTIVO' });
      const antes = await estado();

      const respuestas = [];
      for (const id of ['00000000-0000-4000-8000-000000000000', deB.id, e.secretariaA.id, inactivo.id]) {
        respuestas.push(await enviar(cuerpoLote(id, { diasSemana: [1, 3] })));
      }

      for (const respuesta of respuestas) {
        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(409);
        expect(respuesta.body?.codigo).toBe('ENTRENADOR_NO_VALIDO');
        expect(cuerpoDeLote(respuesta)?.detalles).toBeUndefined();
        expect(respuesta.body).toEqual(respuestas[0]?.body);
      }
      expect(await estado()).toEqual(antes);
    });

    it('criterio 8: el entrenador no válido se informa antes de mirar los días, aunque un día también choque', async () => {
      const inactivo = await crearEntrenadorDePrueba(e.A.id, { estado: 'INACTIVO' });
      await crearClaseDePrueba(e.A.id, entrenador2.id, { nivel: 'BASICO', dia_semana: 3, hora_inicio: '10:00' });

      const respuesta = await enviar(cuerpoLote(inactivo.id, { diasSemana: [1, 3], horaInicio: '10:00' }));

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(409);
      expect(respuesta.body?.codigo).toBe('ENTRENADOR_NO_VALIDO');
      expect(cuerpoDeLote(respuesta)?.detalles).toBeUndefined();
    });
  });

  describe('criterio 10: qué choca, como una clase sola', () => {
    function exigirChoque(respuesta: { status: number; body: unknown }, dia: number, codigo: string): void {
      const detalle = JSON.stringify(respuesta.body);
      expect(respuesta.status, detalle).toBe(409);
      expect(cuerpoDeLote(respuesta)?.codigo, detalle).toBe(codigo);
      expect(cuerpoDeLote(respuesta)?.detalles, detalle).toEqual({ diaSemana: dia });
      expect(cuerpoDeLote(respuesta)?.mensaje?.toLowerCase(), detalle).toContain(nombreDelDia(dia));
    }

    it('criterio 10 a: clases activas de otros niveles y otros entrenadores en el mismo bloque no chocan', async () => {
      await crearClaseDePrueba(e.A.id, entrenador2.id, { nivel: 'AVANZADO', dia_semana: 3, hora_inicio: '10:00' });

      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3, 5], horaInicio: '10:00' }));

      exigirLoteCreado(respuesta, 3);
    });

    it('criterio 10 b: un día en que el entrenador ya tiene otra clase activa en el bloque responde ENTRENADOR_OCUPADO con ese día', async () => {
      await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { nivel: 'AVANZADO', dia_semana: 3, hora_inicio: '10:00' });
      const antes = await estado();

      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3, 5], horaInicio: '10:00' }));

      exigirChoque(respuesta, 3, 'ENTRENADOR_OCUPADO');
      expect(await estado()).toEqual(antes);
    });

    it('criterio 10 c: un día con una clase activa del mismo nivel en el bloque responde CLASE_DUPLICADA con ese día, aunque sea de otro entrenador', async () => {
      await crearClaseDePrueba(e.A.id, entrenador2.id, { nivel: 'BASICO', dia_semana: 5, hora_inicio: '10:00' });
      const antes = await estado();

      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3, 5], horaInicio: '10:00' }));

      exigirChoque(respuesta, 5, 'CLASE_DUPLICADA');
      expect(await estado()).toEqual(antes);
    });

    it('criterio 10 d: las clases inactivas no chocan', async () => {
      await crearClaseDePrueba(e.A.id, e.entrenadorA.id, {
        nivel: 'BASICO',
        dia_semana: 3,
        hora_inicio: '10:00',
        activo: false,
      });
      await crearClaseDePrueba(e.A.id, entrenador2.id, {
        nivel: 'BASICO',
        dia_semana: 5,
        hora_inicio: '10:00',
        activo: false,
      });

      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3, 5], horaInicio: '10:00' }));

      exigirLoteCreado(respuesta, 3);
    });

    it('criterio 10 e: si en ese día chocan el nivel y el entrenador a la vez, responde CLASE_DUPLICADA', async () => {
      await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { nivel: 'BASICO', dia_semana: 3, hora_inicio: '10:00' });

      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3], horaInicio: '10:00' }));

      exigirChoque(respuesta, 3, 'CLASE_DUPLICADA');
    });

    it('criterio 10 f: una clase del mismo nivel o del mismo entrenador en otro bloque del mismo día no choca', async () => {
      await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { nivel: 'AVANZADO', dia_semana: 3, hora_inicio: '11:00' });
      await crearClaseDePrueba(e.A.id, entrenador2.id, { nivel: 'BASICO', dia_semana: 5, hora_inicio: '09:00' });

      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3, 5], horaInicio: '10:00' }));

      exigirLoteCreado(respuesta, 3);
    });

    it('criterio 10: dos días del mismo lote nunca chocan entre sí (los seis días del mismo entrenador y nivel)', async () => {
      const respuesta = await enviar(
        cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 2, 3, 4, 5, 6], horaInicio: '10:00' }),
      );

      exigirLoteCreado(respuesta, 6);
    });
  });

  describe('criterio 11: si chocan varios días, se nombra el primero', () => {
    it('criterio 11: lote [5, 3, 1] con ENTRENADOR_OCUPADO el miércoles y CLASE_DUPLICADA el viernes responde ENTRENADOR_OCUPADO con el 3', async () => {
      await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { nivel: 'AVANZADO', dia_semana: 3, hora_inicio: '10:00' });
      await crearClaseDePrueba(e.A.id, entrenador2.id, { nivel: 'BASICO', dia_semana: 5, hora_inicio: '10:00' });
      const antes = await estado();

      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [5, 3, 1], horaInicio: '10:00' }));

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(409);
      expect(cuerpoDeLote(respuesta)?.codigo).toBe('ENTRENADOR_OCUPADO');
      expect(cuerpoDeLote(respuesta)?.detalles).toEqual({ diaSemana: 3 });
      expect(await estado()).toEqual(antes);
    });

    it('criterio 11: el resultado es el mismo con cualquier orden del cuerpo y al repetir el envío', async () => {
      await crearClaseDePrueba(e.A.id, entrenador2.id, { nivel: 'BASICO', dia_semana: 2, hora_inicio: '10:00' });
      await crearClaseDePrueba(e.A.id, entrenador2.id, { nivel: 'AVANZADO', dia_semana: 6, hora_inicio: '10:00' });

      for (const dias of [
        [1, 2, 5, 6],
        [6, 5, 2, 1],
        [5, 6, 1, 2],
        [2, 6],
        [6, 2],
        [1, 2, 5, 6],
      ]) {
        const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: dias, horaInicio: '10:00' }));

        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(409);
        expect(cuerpoDeLote(respuesta)?.codigo, JSON.stringify(dias)).toBe('CLASE_DUPLICADA');
        expect(cuerpoDeLote(respuesta)?.detalles, JSON.stringify(dias)).toEqual({ diaSemana: 2 });
      }
    });

    it('criterio 11: al quitar el primer día que chocó, el siguiente 409 nombra el otro y al quitar los dos se crea el lote', async () => {
      await crearClaseDePrueba(e.A.id, entrenador2.id, { nivel: 'BASICO', dia_semana: 3, hora_inicio: '10:00' });
      await crearClaseDePrueba(e.A.id, entrenador2.id, { nivel: 'BASICO', dia_semana: 5, hora_inicio: '10:00' });

      const primero = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3, 5], horaInicio: '10:00' }));
      const segundo = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 5], horaInicio: '10:00' }));
      const creado = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1], horaInicio: '10:00' }));

      expect(cuerpoDeLote(primero)?.detalles).toEqual({ diaSemana: 3 });
      expect(cuerpoDeLote(segundo)?.detalles).toEqual({ diaSemana: 5 });
      expect(diasDe(exigirLoteCreado(creado, 1))).toEqual([1]);
    });
  });

  describe('criterio 14: entrenador desactivado a la vez', () => {
    it('criterio 14: un lote con el entrenador E mientras otro administrador desactiva a E termina con 201 o 409 ENTRENADOR_NO_VALIDO, sin 500 ni interbloqueo', async () => {
      const otroAdmin = await crearUsuarioDePrueba({ academiaId: e.A.id, rol: 'ADMIN', clave: 'Clave-Comun-2026' });
      const cookieOtro = cookieDeUsuario(otroAdmin, AHORA_PRUEBAS);
      for (let ronda = 0; ronda < 6; ronda++) {
        const objetivo = await crearEntrenadorDePrueba(e.A.id);

        const [creado, desactivado, desactivaAlAdmin] = await Promise.all([
          // Una hora distinta por ronda: los lotes de rondas distintas no chocan entre sí.
          enviar(
            cuerpoLote(objetivo.id, {
              diasSemana: [1 + (ronda % 3), 5, 6],
              horaInicio: `${String(8 + ronda).padStart(2, '0')}:00`,
            }),
          ),
          http.post(`/api/usuarios/${objetivo.id}/desactivar`, cookieOtro, {}),
          http.post(`/api/usuarios/${otroAdmin.id}/desactivar`, admin, {}),
        ]);

        expect([201, 409], `ronda ${ronda}: ${JSON.stringify(creado.body)}`).toContain(creado.status);
        if (creado.status === 409) expect(creado.body?.codigo).toBe('ENTRENADOR_NO_VALIDO');
        if (creado.status === 201) expect(clasesDeLote(creado)).toHaveLength(3);
        expect([200, 401], `ronda ${ronda}: ${JSON.stringify(desactivado.body)}`).toContain(desactivado.status);
        expect([200, 401, 409], `ronda ${ronda}: ${JSON.stringify(desactivaAlAdmin.body)}`).toContain(
          desactivaAlAdmin.status,
        );
        // El segundo administrador queda inactivo tras la primera ronda: lo reactiva el primero.
        await http.post(`/api/usuarios/${otroAdmin.id}/reactivar`, admin, {});
      }
    });

    it('criterio 14: un lote con un entrenador ya desactivado responde 409 ENTRENADOR_NO_VALIDO y las clases ya creadas siguen activas', async () => {
      const clase = await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { dia_semana: 2, hora_inicio: '16:00' });
      const desactivado = await http.post(`/api/usuarios/${e.entrenadorA.id}/desactivar`, admin, {});
      expect(desactivado.status, JSON.stringify(desactivado.body)).toBe(200);

      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3] }));

      expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(409);
      expect(respuesta.body?.codigo).toBe('ENTRENADOR_NO_VALIDO');
      expect((await leerClases(e.A.id)).map((fila) => [fila.id, fila.activo])).toEqual([[clase.id, true]]);
    });
  });

  describe('criterio 16: lo que ya existía', () => {
    it('criterio 16: POST /api/clases responde como antes ({ clase }) y sus 409 no llevan detalles', async () => {
      const creada = await http.post('/api/clases', admin, cuerpoClase(e.entrenadorA.id, { diaSemana: 2 }));
      const choca = await http.post('/api/clases', admin, cuerpoClase(e.entrenadorA.id, { diaSemana: 2 }));
      const ocupado = await http.post(
        '/api/clases',
        admin,
        cuerpoClase(e.entrenadorA.id, { diaSemana: 2, nivel: 'AVANZADO' }),
      );

      expect(creada.status, JSON.stringify(creada.body)).toBe(201);
      expect(Object.keys(creada.body ?? {})).toEqual(['clase']);
      expect(choca.status).toBe(409);
      expect(choca.body?.codigo).toBe('CLASE_DUPLICADA');
      expect(choca.body?.detalles).toBeUndefined();
      expect(ocupado.status).toBe(409);
      expect(ocupado.body?.codigo).toBe('ENTRENADOR_OCUPADO');
      expect(ocupado.body?.detalles).toBeUndefined();
    });

    it('criterio 16: POST /api/clases sigue rechazando diasSemana y el lote rechaza diaSemana', async () => {
      const unaConDias = await http.post('/api/clases', admin, { ...cuerpoClase(e.entrenadorA.id), diasSemana: [1] });
      const loteConDia = await enviar({ ...cuerpoLote(e.entrenadorA.id), diaSemana: 1 });

      expect(unaConDias.status).toBe(400);
      expect(loteConDia.status).toBe(400);
      expect(await leerClases(e.A.id)).toHaveLength(0);
    });

    it('criterio 16: las clases de un lote son independientes: un PATCH a la del miércoles no cambia las otras dos', async () => {
      const clases = exigirLoteCreado(await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3, 5] })), 3);
      const [lunes, miercoles, viernes] = clases as [ClaseApi, ClaseApi, ClaseApi];
      const antesDeLasOtras = JSON.stringify((await leerClases(e.A.id)).filter((fila) => fila.id !== miercoles.id));

      const cambioAforo = await http.patch(`/api/clases/${miercoles.id}`, admin, { aforo: 22 });
      const desactiva = await http.patch(`/api/clases/${miercoles.id}`, admin, { activo: false });

      expect(cambioAforo.status, JSON.stringify(cambioAforo.body)).toBe(200);
      expect(desactiva.status, JSON.stringify(desactiva.body)).toBe(200);
      const filas = await leerClases(e.A.id);
      expect(filas.find((fila) => fila.id === miercoles.id)).toMatchObject({ aforo: 22, activo: false });
      expect(JSON.stringify(filas.filter((fila) => fila.id !== miercoles.id))).toBe(antesDeLasOtras);
      expect(
        filas.filter((fila) => fila.id === lunes.id || fila.id === viernes.id).map((f) => [f.aforo, f.activo]),
      ).toEqual([
        [30, true],
        [30, true],
      ]);
      const modificadas = await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_ACTUALIZADA);
      expect(modificadas.map((fila) => fila.entidad_id)).toEqual([miercoles.id, miercoles.id]);
      expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_CREADA)).toHaveLength(3);
    });

    it('criterio 16: GET /api/clases/lote responde 404 y PATCH /api/clases/lote responde 404 NO_ENCONTRADO', async () => {
      const lectura = await http.get('/api/clases/lote', admin);
      const parche = await http.patch('/api/clases/lote', admin, { aforo: 25 });

      expect(lectura.status).toBe(404);
      expect(parche.status).toBe(404);
      expect(parche.body?.codigo).toBe('NO_ENCONTRADO');
    });
  });
});
