// spec: 024-clase-varios-dias (pruebas protegidas)
// Actualizada por la 031 (spec 031-inscripcion-anticipada, entrega 031a, criterios 1 y 3 y A3; aprobado por Bryan el 19/12/2026): el `datosDespues` de `CLASE_CREADA` (criterio 15) lleva `vigenciaInicio` y `vigenciaFin`, nulas si no se indican. No se quitó ni se cambió nada más.
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 14; D-43 punto 9 y P3, aprobada por Bryan el 22/12/2026): el lote lleva de 1 a 6 días (sin domingo): los casos de siete días pasan a seis. No se quitó ninguna comprobación.
// Actualizada por la 038b (spec 038-cupo-por-hora, criterios 16 y 31; D-43 punto 9, aprobada por Bryan el 22/12/2026): se retira `aforo` de la clase (criterios 16 y 31): el lote ya no lo lleva ni lo audita. No cambia ninguna otra comprobación.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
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
import { leerAuditoriaDeAcademia } from '../../utilidades/datos';
import { obtenerAuditoria } from '../../utilidades/modulos';
import {
  type ClientePC,
  crearClaseDePrueba,
  crearEntrenadorDePrueba,
  cuerpoClase,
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

// Criterio 9 (crítico, P15): el lote se escribe en una sola transacción. Dada una clase activa de A que choca con uno de los días del
// lote, el ADMIN recibe 409 con el código del choque (CLASE_DUPLICADA o ENTRENADOR_OCUPADO), `detalles` exactamente `{ diaSemana }` y
// un `mensaje` que nombra el día en español; no se crea ninguna clase del lote ni se registra ninguna CLASE_CREADA. Vale igual si el día
// que choca es el primero, uno del medio o el último. Si cualquier otra escritura falla (la auditoría de la segunda clase, simulada
// sustituyendo `registrarEnAcademia` de `AuditoriaService`), responde 500 genérico y tampoco queda ninguna clase ni auditoría.
// Criterio 15 (crítico, RN-22, RNF-06): una CLASE_CREADA por clase, en la misma transacción, con la forma del criterio 16 de 004 y
// `datosDespues` exacto; ninguna con 400, 401, 403 o 409. Los valores esperados están escritos a mano.

describe('criterios 9 y 15: todo o nada y una auditoría por clase', () => {
  let app: NestExpressApplication;
  let http: ClientePC;
  let e: Escenario;
  let e2: UsuarioDePrueba; // un segundo entrenador de A
  let admin: string;

  beforeAll(async () => {
    ({ app } = await crearAppConReloj());
    http = await escucharParaPlanesClases(app);
  });
  beforeEach(async () => {
    exigirRutaDelLote(app);
    e = await crearEscenario();
    e2 = await crearEntrenadorDePrueba(e.A.id, { nombres: 'Segundo', apellidos: 'Entrenador' });
    admin = cookieDeUsuario(e.adminA, AHORA_PRUEBAS);
    // Una clase previa que no choca con nada, y una de B: "idéntico antes y después" tiene que poder verse.
    await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { dia_semana: 2, hora_inicio: '16:00' });
    const entrenadorB = await crearEntrenadorDePrueba(e.B.id);
    await crearClaseDePrueba(e.B.id, entrenadorB.id, { dia_semana: 1, hora_inicio: '10:00' });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await http?.cerrar();
  });

  const enviar = (cuerpo: unknown, cookie = admin) => http.post('/api/clases/lote', cookie, cuerpo);
  const estado = () => estadoDeAcademias(e.A.id, e.B.id);

  type TipoDeChoque = 'nivel' | 'entrenador' | 'ambos';
  const CODIGO_DEL_CHOQUE: Record<TipoDeChoque, string> = {
    nivel: 'CLASE_DUPLICADA',
    entrenador: 'ENTRENADOR_OCUPADO',
    ambos: 'CLASE_DUPLICADA',
  };

  /** Una clase activa de A que choca en el día y las 10:00 con el lote de BASICO y `e.entrenadorA` (el del `cuerpoLote` por defecto). */
  async function crearChoque(dia: number, tipo: TipoDeChoque): Promise<void> {
    if (tipo === 'nivel') {
      await crearClaseDePrueba(e.A.id, e2.id, { nivel: 'BASICO', dia_semana: dia, hora_inicio: '10:00' });
    } else if (tipo === 'entrenador') {
      await crearClaseDePrueba(e.A.id, e.entrenadorA.id, {
        nivel: 'INTERMEDIO',
        dia_semana: dia,
        hora_inicio: '10:00',
      });
    } else {
      await crearClaseDePrueba(e.A.id, e.entrenadorA.id, { nivel: 'BASICO', dia_semana: dia, hora_inicio: '10:00' });
    }
  }

  function exigirChoque(respuesta: RespuestaPC, dia: number, codigo: string): void {
    const detalle = JSON.stringify(respuesta.body);
    expect(respuesta.status, detalle).toBe(409);
    const cuerpo = cuerpoDeLote(respuesta);
    expect(cuerpo?.codigo, detalle).toBe(codigo);
    expect(cuerpo?.detalles, detalle).toEqual({ diaSemana: dia });
    expect(cuerpo?.mensaje?.toLowerCase(), 'el mensaje nombra el día').toContain(nombreDelDia(dia));
    expect(cuerpo?.clases).toBeUndefined();
  }

  describe('criterio 9: si un día choca, no se crea ninguna clase', () => {
    const CASOS = ([1, 3, 6] as const).flatMap((dia) =>
      (['nivel', 'entrenador'] as const).map((tipo) => ({ dia, tipo })),
    );

    it.each(CASOS)(
      'criterio 9: lote [1, 3, 6] con una clase activa que choca el día $dia por $tipo: 409 con ese día y no queda ninguna clase ni auditoría',
      async ({ dia, tipo }) => {
        await crearChoque(dia, tipo);
        const antes = await estado();

        const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3, 6], horaInicio: '10:00' }));

        exigirChoque(respuesta, dia, CODIGO_DEL_CHOQUE[tipo]);
        expect(await estado()).toEqual(antes);
        expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_CREADA)).toEqual([]);
      },
    );

    it('criterio 9: si en ese día chocan el nivel y el entrenador a la vez, responde CLASE_DUPLICADA con ese día y no crea nada', async () => {
      await crearChoque(3, 'ambos');
      const antes = await estado();

      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3, 6], horaInicio: '10:00' }));

      exigirChoque(respuesta, 3, 'CLASE_DUPLICADA');
      expect(await estado()).toEqual(antes);
    });

    it('criterio 9: con los seis días y el sábado chocando, no queda ninguna de las cinco clases anteriores', async () => {
      await crearChoque(6, 'nivel');
      const antes = await estado();

      const respuesta = await enviar(
        cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 2, 3, 4, 5, 6], horaInicio: '10:00' }),
      );

      exigirChoque(respuesta, 6, 'CLASE_DUPLICADA');
      // Solo quedan la clase previa del beforeEach y la que choca: ninguna de las cinco del lote.
      expect(await leerClases(e.A.id)).toHaveLength(2);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 9: con un solo día que choca, el 409 lleva detalles.diaSemana y no crea nada', async () => {
      await crearChoque(5, 'entrenador');
      const antes = await estado();

      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [5], horaInicio: '10:00' }));

      exigirChoque(respuesta, 5, 'ENTRENADOR_OCUPADO');
      expect(await estado()).toEqual(antes);
    });

    it('criterio 9: con los días desordenados en el cuerpo ([6, 1, 3]) y el choque el miércoles, responde con el miércoles y no crea nada', async () => {
      await crearChoque(3, 'nivel');
      const antes = await estado();

      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [6, 1, 3], horaInicio: '10:00' }));

      exigirChoque(respuesta, 3, 'CLASE_DUPLICADA');
      expect(await estado()).toEqual(antes);
    });

    it('criterio 9: la clase de las 19:00 que choca en uno de los días también deja el lote entero sin crear', async () => {
      await crearClaseDePrueba(e.A.id, e2.id, { nivel: 'AVANZADO', dia_semana: 4, hora_inicio: '19:00' });
      const antes = await estado();

      const respuesta = await enviar(
        cuerpoLote(e.entrenadorA.id, { nivel: 'AVANZADO', diasSemana: [2, 4, 6], horaInicio: '19:00' }),
      );

      exigirChoque(respuesta, 4, 'CLASE_DUPLICADA');
      expect(await estado()).toEqual(antes);
    });

    it('criterio 9: tras corregir el lote (sin el día que choca) se crea completo: el 409 no dejó nada a medias', async () => {
      await crearChoque(3, 'nivel');

      const rechazado = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3, 5], horaInicio: '10:00' }));
      const corregido = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 5], horaInicio: '10:00' }));

      expect(rechazado.status).toBe(409);
      exigirLoteCreado(corregido, 2);
      expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_CREADA)).toHaveLength(2);
    });
  });

  describe('criterio 9: si otra escritura de la transacción falla, tampoco queda nada', () => {
    it.each([1, 2, 3])(
      'criterio 9: la auditoría de la clase número %i falla: responde 500 genérico y no queda ninguna clase ni auditoría; sin la falla, el mismo lote se crea',
      async (fallaEn) => {
        const auditoria = await obtenerAuditoria(app);
        const original = auditoria.registrarEnAcademia.bind(auditoria);
        let llamadas = 0;
        const espia = vi.spyOn(auditoria, 'registrarEnAcademia').mockImplementation(async (tx, entrada) => {
          llamadas += 1;
          if (llamadas === fallaEn) throw new Error('Falla simulada de la auditoría del lote');
          return original(tx, entrada);
        });
        const antes = await estado();

        const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3, 5], horaInicio: '10:00' }));

        expect(respuesta.status, JSON.stringify(respuesta.body)).toBe(500);
        expect(JSON.stringify(respuesta.body)).not.toContain('Falla simulada');
        expect(cuerpoDeLote(respuesta)?.clases).toBeUndefined();
        expect(llamadas, 'la auditoría llegó a registrar la clase que falló').toBeGreaterThanOrEqual(fallaEn);
        expect(await leerClases(e.A.id), 'solo queda la clase previa').toHaveLength(1);
        expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_CREADA)).toEqual([]);
        expect(await estado()).toEqual(antes);

        espia.mockRestore();
        const reintento = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3, 5], horaInicio: '10:00' }));
        exigirLoteCreado(reintento, 3);
        expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_CREADA)).toHaveLength(3);
      },
    );
  });

  describe('criterio 15: una CLASE_CREADA por clase, con su forma exacta', () => {
    it('criterio 15: un lote de tres días en otro orden ([5, 1, 3]) deja tres CLASE_CREADA, una por día, con actor, IP y datosDespues exactos', async () => {
      const respuesta = await enviar(
        cuerpoLote(e.entrenadorA.id, { nivel: 'INTERMEDIO', diasSemana: [5, 1, 3], horaInicio: '19:00' }),
      );

      const clases = exigirLoteCreado(respuesta, 3);
      expect(clases.map((clase) => clase.diaSemana)).toEqual([1, 3, 5]);
      const auditoria = await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_CREADA);
      expect(auditoria).toHaveLength(3);
      for (const clase of clases) {
        const fila = auditoria.find((registro) => registro.entidad_id === clase.id);
        expect(fila, `CLASE_CREADA de la clase del día ${clase.diaSemana}`).toBeDefined();
        expect(fila).toMatchObject({
          actor_tipo: 'USUARIO',
          actor_id: e.adminA.id,
          entidad: 'clase',
          entidad_id: clase.id,
          datos_antes: null,
        });
        expect(fila?.ip).toEqual(expect.any(String));
        expect(fila?.datos_despues).toEqual({
          id: clase.id,
          nivel: 'INTERMEDIO',
          diaSemana: clase.diaSemana,
          horaInicio: '19:00',
          horaFin: '20:00',
          entrenadorId: e.entrenadorA.id,
          activo: true,
          vigenciaInicio: null,
          vigenciaFin: null,
        });
      }
      expect(new Set(auditoria.map((fila) => fila.ip)).size, 'la misma IP en las tres').toBe(1);
    });

    it.each([1, 6])(
      'criterio 15: un lote de %i día(s) deja exactamente ese número de CLASE_CREADA y ningún otro registro (no hay uno "del lote")',
      async (dias) => {
        const diasSemana = Array.from({ length: dias }, (_, i) => i + 1);

        const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana, horaInicio: '12:00' }));

        exigirLoteCreado(respuesta, dias);
        const auditoria = await leerAuditoriaDeAcademia(e.A.id);
        expect(auditoria.map((fila) => fila.accion)).toEqual(Array(dias).fill(ACCION_CLASE_CREADA));
      },
    );

    it('criterio 15: ninguna clase del lote queda sin su CLASE_CREADA ni ninguna CLASE_CREADA sin su clase', async () => {
      await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [2, 4], horaInicio: '09:00' }));
      await enviar(cuerpoLote(e.entrenadorA.id, { nivel: 'AVANZADO', diasSemana: [1, 3, 5], horaInicio: '11:00' }));

      const auditoria = await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_CREADA);
      const idsAuditados = auditoria.map((fila) => fila.entidad_id).sort();
      const idsDelLote = (await leerClases(e.A.id))
        .filter((fila) => fila.dia_semana !== 2 || fila.hora_inicio !== '16:00')
        .map((fila) => fila.id)
        .sort();
      expect(auditoria).toHaveLength(5);
      expect(idsAuditados).toEqual(idsDelLote);
    });

    it('criterio 15: con 400, 401, 403 y 409 (choque y entrenador no válido) no se registra ninguna CLASE_CREADA ni cambia nada', async () => {
      await crearChoque(3, 'nivel');
      const antes = await estado();
      const cuerpo = cuerpoLote(e.entrenadorA.id, { diasSemana: [1, 3], horaInicio: '10:00' });

      const respuestas = [
        await enviar({ ...cuerpo, diasSemana: [] }),
        await enviar(cuerpo, 'aq_sesion=no-es-un-token'),
        await enviar(cuerpo, cookieDeUsuario(e.secretariaA, AHORA_PRUEBAS)),
        await enviar(cuerpo),
        await enviar({ ...cuerpo, entrenadorId: e.secretariaA.id }),
      ];

      expect(respuestas.map((respuesta) => respuesta.status)).toEqual([400, 401, 403, 409, 409]);
      expect(camposConErrorDeLote(respuestas[0] as RespuestaPC)).toContain('diasSemana');
      expect(cuerpoDeLote(respuestas[4] as RespuestaPC)?.codigo).toBe('ENTRENADOR_NO_VALIDO');
      expect(await leerAuditoriaDeAcademia(e.A.id, ACCION_CLASE_CREADA)).toEqual([]);
      expect(await estado()).toEqual(antes);
    });

    it('criterio 15: el 201 solo audita las clases del lote; las clases previas no ganan registros', async () => {
      const respuesta = await enviar(cuerpoLote(e.entrenadorA.id, { diasSemana: [4, 6], horaInicio: '13:00' }));

      const clases = exigirLoteCreado(respuesta, 2);
      const auditoria = await leerAuditoriaDeAcademia(e.A.id);
      expect(auditoria.map((fila) => fila.entidad_id).sort()).toEqual(clases.map((clase) => clase.id).sort());
      expect(clasesDeLote(respuesta)).toHaveLength(2);
    });
  });
});

// Guarda (criterio 16, no depende de la funcionalidad nueva): `POST /api/clases` sigue respondiendo como hoy. Estas pruebas pasan
// antes y después de implementar el lote; deben seguir pasando.
describe('guarda: POST /api/clases (un día) queda intacto', () => {
  let app: NestExpressApplication;
  let http: ClientePC;
  let e: Escenario;
  let admin: string;

  beforeAll(async () => {
    ({ app } = await crearAppConReloj());
    http = await escucharParaPlanesClases(app);
  });
  beforeEach(async () => {
    e = await crearEscenario();
    admin = cookieDeUsuario(e.adminA, AHORA_PRUEBAS);
  });
  afterAll(async () => {
    await http?.cerrar();
  });

  it('criterio 16 (guarda): crea una sola clase con { clase }, la audita una vez y su 409 no lleva detalles', async () => {
    const creada = await http.post(
      '/api/clases',
      admin,
      cuerpoClase(e.entrenadorA.id, { diaSemana: 3, horaInicio: '10:00' }),
    );
    const choca = await http.post(
      '/api/clases',
      admin,
      cuerpoClase(e.entrenadorA.id, { nivel: 'AVANZADO', diaSemana: 3, horaInicio: '10:00' }),
    );

    expect(creada.status, JSON.stringify(creada.body)).toBe(201);
    expect(creada.body?.clase?.diaSemana).toBe(3);
    expect(creada.body?.clases).toBeUndefined();
    expect(choca.status).toBe(409);
    expect(choca.body?.codigo).toBe('ENTRENADOR_OCUPADO');
    expect(choca.body?.detalles).toBeUndefined();
    expect(await leerAuditoriaDeAcademia(e.A.id, 'CLASE_CREADA')).toHaveLength(1);
  });

  it('criterio 16 (guarda): POST /api/clases sigue sin aceptar una lista de días (diasSemana) ni responde como el lote', async () => {
    const respuesta = await http.post('/api/clases', admin, { ...cuerpoClase(e.entrenadorA.id), diasSemana: [1, 3] });

    expect(respuesta.status).toBe(400);
    expect(respuesta.body?.codigo).toBe('SOLICITUD_INVALIDA');
    expect(await leerClases(e.A.id)).toEqual([]);
  });
});
