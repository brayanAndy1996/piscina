// spec: 037-ajustes-inscripcion-y-panel (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  actualizarFilas,
  AHORA_005,
  type AppInscripciones,
  camposConError,
  codigoDe,
  crearAppInscripciones,
  crearEscenarioInscripcion,
  cuerpoInscripcion,
  cuerpoInscripcionMenor,
  detallesDe,
  EnviadorDePrueba,
  type EscenarioInscripcion,
  exigirTablasDeInscripcion,
  instanteEnLima,
  instantaneaDeInscripciones,
  leerFichas,
  type Objeto,
  rutaPublica,
  sembrarSolicitud,
  variante,
} from '../../utilidades/inscripciones';
import { contarAuditoria, cookieDeUsuario } from '../../utilidades/usuarios';

// Lote 037a, cambio 4 (D-43, punto 4): ficha médica opcional y contacto de emergencia obligatorio para menores.
//   4.1  `tipoSangre` es opcional (ausente = no lo indicó); `null` o un valor fuera de la lista, 400; `NO_SABE` es una respuesta; `{}` es
//        válido; el nombre del contacto admite 121 caracteres (nombres y apellidos del apoderado, DT-3).
//   4.2  La fila de la ficha se escribe siempre; lo no enviado queda en NULL.
//   4.3  Un menor (con la fecha de Lima) sin contacto: 400 en `fichaMedica.contactoEmergencia`, junto a los demás errores, sin escribir
//        nada; igual desde recepción (la misma ruta). Un mayor sin contacto sigue en 201. La API no copia el apoderado (DT-2). Quien
//        vuelve reemplaza la ficha entera.
// Hoy es 11 de noviembre de 2026 en Lima (`AHORA_005`).

const MENSAJE_CONTACTO =
  'Para una persona menor de edad, el contacto de emergencia es obligatorio; puede ser su apoderado.';
const CAMPO_CONTACTO = 'fichaMedica.contactoEmergencia';
const FICHA_VACIA = { tipoSangre: undefined, contactoEmergencia: undefined };
const COLUMNAS_EN_NULL = {
  tipo_sangre: null,
  enfermedades: null,
  alergias: null,
  medicamentos: null,
  seguro: null,
  contacto_emergencia_nombre: null,
  contacto_emergencia_telefono: null,
};

describe('lote 037a: ficha médica opcional y contacto de emergencia de los menores', () => {
  let ctx: AppInscripciones;
  let e: EscenarioInscripcion;
  const correo = new EnviadorDePrueba();

  beforeAll(async () => {
    ctx = await crearAppInscripciones({ correo });
  });
  beforeEach(async () => {
    await exigirTablasDeInscripcion();
    ctx.reloj.fijar(AHORA_005);
    correo.mensajes.length = 0;
    e = await crearEscenarioInscripcion();
  });
  afterAll(async () => {
    await ctx?.http.cerrar();
  });

  const enviar = (cuerpo: unknown, cookie?: string) =>
    ctx.http.post(rutaPublica('academia-a', '/inscripcion'), cuerpo, { cookie });

  async function estado() {
    return {
      filas: await instantaneaDeInscripciones(e.A.id),
      filasB: await instantaneaDeInscripciones(e.B.id),
      auditoria: await contarAuditoria(e.A.id),
      correos: correo.mensajes.length,
    };
  }

  /** 400 SOLICITUD_INVALIDA con exactamente esos campos, sin persona, reserva, auditoría ni correo. */
  async function rechazado(cuerpo: unknown, campos: string[], cookie?: string) {
    const antes = await estado();
    const respuesta = await enviar(cuerpo, cookie);
    expect(respuesta.status, respuesta.texto).toBe(400);
    expect(codigoDe(respuesta)).toBe('SOLICITUD_INVALIDA');
    expect(respuesta.cacheControl).toBe('no-store');
    expect([...camposConError(respuesta)].sort()).toEqual([...campos].sort());
    expect(await estado(), 'un 400 no escribe, no audita y no envía correo').toEqual(antes);
    return respuesta;
  }

  async function aceptado(cuerpo: unknown, cookie?: string) {
    const respuesta = await enviar(cuerpo, cookie);
    expect(respuesta.status, respuesta.texto).toBe(201);
    const fichas = await leerFichas(e.A.id);
    expect(fichas, 'la fila de la ficha se escribe siempre, una por alumno').toHaveLength(1);
    return fichas[0];
  }

  const mensajeDelContacto = (respuesta: { body: Objeto | null }) =>
    (detallesDe(respuesta)['errores'] as { campo: string; mensaje: string }[]).find(
      (error) => error.campo === CAMPO_CONTACTO,
    )?.mensaje;

  describe('criterios 4.1 y 4.2: el tipo de sangre es opcional', () => {
    it('4.9: un mayor sin tipo de sangre responde 201 y guarda tipo_sangre en NULL', async () => {
      const cuerpo = await cuerpoInscripcion(e, { sobre: { fichaMedica: { tipoSangre: undefined } } });
      expect(cuerpo['fichaMedica']).not.toHaveProperty('tipoSangre');

      expect(await aceptado(cuerpo)).toMatchObject({
        tipo_sangre: null,
        contacto_emergencia_nombre: 'Rosa Quispe',
        contacto_emergencia_telefono: '912345678',
      });
    });

    it('4.1 y 4.3: un mayor con `fichaMedica: {}` (saltó el paso) responde 201 y la fila queda con todas sus columnas opcionales en NULL', async () => {
      const cuerpo = await cuerpoInscripcion(e, { sobre: { fichaMedica: FICHA_VACIA } });
      expect(cuerpo['fichaMedica']).toEqual({});

      expect(await aceptado(cuerpo)).toMatchObject(COLUMNAS_EN_NULL);
    });

    it('4.9: `NO_SABE` es una respuesta y se guarda como tal, no como NULL (DT-1)', async () => {
      const cuerpo = await cuerpoInscripcion(e, { sobre: { fichaMedica: { tipoSangre: 'NO_SABE' } } });

      expect(await aceptado(cuerpo)).toMatchObject({ tipo_sangre: 'NO_SABE' });
    });

    it.each([
      ['null', null],
      ['un texto vacío', ''],
      ['un valor fuera de la lista', 'Z+'],
    ])('4.9: `tipoSangre` %s responde 400 en fichaMedica.tipoSangre sin escribir', async (_nombre, tipoSangre) => {
      await rechazado(await cuerpoInscripcion(e, { sobre: { fichaMedica: { tipoSangre } } }), [
        'fichaMedica.tipoSangre',
      ]);
    });

    it('4.1: el nombre del contacto admite 121 caracteres (60 + espacio + 60) y se guarda entero', async () => {
      const nombre = `${'a'.repeat(60)} ${'b'.repeat(60)}`;
      const cuerpo = await cuerpoInscripcion(e, { sobre: { fichaMedica: { contactoEmergencia: { nombre } } } });

      expect(await aceptado(cuerpo)).toMatchObject({ contacto_emergencia_nombre: nombre });
    });

    it('4.1: el nombre del contacto de 122 caracteres responde 400 sin escribir', async () => {
      const nombre = `${'a'.repeat(60)} ${'b'.repeat(61)}`;

      await rechazado(await cuerpoInscripcion(e, { sobre: { fichaMedica: { contactoEmergencia: { nombre } } } }), [
        'fichaMedica.contactoEmergencia.nombre',
      ]);
    });
  });

  describe('criterio 4.3: un menor necesita el contacto de emergencia', () => {
    const menorSinContacto = () =>
      cuerpoInscripcionMenor(e, { sobre: { fichaMedica: { contactoEmergencia: undefined } } });

    it('4.9: un menor con apoderado y sin contacto responde 400 en fichaMedica.contactoEmergencia, sin persona, reserva ni auditoría (la API no copia el apoderado)', async () => {
      const respuesta = await rechazado(await menorSinContacto(), [CAMPO_CONTACTO]);

      expect(mensajeDelContacto(respuesta)).toBe(MENSAJE_CONTACTO);
    });

    it('4.3: un menor con `fichaMedica: {}` recibe solo el error del contacto (el tipo de sangre no es obligatorio)', async () => {
      await rechazado(await cuerpoInscripcionMenor(e, { sobre: { fichaMedica: FICHA_VACIA } }), [CAMPO_CONTACTO]);
    });

    it('4.3: el error del contacto sale junto a los demás de ese paso (menor sin apoderado y sin contacto)', async () => {
      const cuerpo = variante(await menorSinContacto(), { apoderado: undefined });

      const respuesta = await rechazado(cuerpo, ['apoderado', CAMPO_CONTACTO]);
      expect(mensajeDelContacto(respuesta)).toBe(MENSAJE_CONTACTO);
    });

    it.each(['secretaria', 'admin'] as const)(
      '4.9: el mismo 400 desde recepción (sesión de %s, la misma ruta), sin escribir',
      async (rol) => {
        const cookie = cookieDeUsuario(rol === 'admin' ? e.adminA : e.secretariaA, AHORA_005);

        const respuesta = await rechazado(await menorSinContacto(), [CAMPO_CONTACTO], cookie);
        expect(mensajeDelContacto(respuesta)).toBe(MENSAJE_CONTACTO);
      },
    );

    it('4.9: un menor con el contacto igual a su apoderado responde 201 y se guarda', async () => {
      const cuerpo = await cuerpoInscripcionMenor(e, {
        sobre: { fichaMedica: { contactoEmergencia: { nombre: 'Rosa Rojas Vega', telefono: '955123456' } } },
      });

      expect(await aceptado(cuerpo)).toMatchObject({
        contacto_emergencia_nombre: 'Rosa Rojas Vega',
        contacto_emergencia_telefono: '955123456',
      });
    });

    it('4.1 y DT-3: el contacto con los nombres y apellidos más largos del apoderado (60 + 60) se acepta', async () => {
      const nombres = 'a'.repeat(60);
      const apellidos = 'b'.repeat(60);
      const nombre = `${nombres} ${apellidos}`;
      const cuerpo = await cuerpoInscripcionMenor(e, {
        sobre: {
          apoderado: { nombres, apellidos },
          fichaMedica: { tipoSangre: undefined, contactoEmergencia: { nombre, telefono: '955123456' } },
        },
      });

      expect(await aceptado(cuerpo)).toMatchObject({ tipo_sangre: null, contacto_emergencia_nombre: nombre });
    });

    it('4.3: quien cumple 18 mañana todavía es menor: sin contacto, 400', async () => {
      const cuerpo = variante(await menorSinContacto(), { alumno: { fechaNacimiento: '2008-11-12' } });

      await rechazado(cuerpo, [CAMPO_CONTACTO]);
    });

    it('4.3: quien cumple 18 hoy ya es mayor: sin contacto y sin apoderado, 201', async () => {
      const cuerpo = await cuerpoInscripcion(e, {
        sobre: { alumno: { fechaNacimiento: '2008-11-11' }, fichaMedica: { contactoEmergencia: undefined } },
      });

      expect(await aceptado(cuerpo)).toMatchObject({ contacto_emergencia_nombre: null });
    });

    it('4.3: la edad es la de Lima: a las 23:59 del 11 (en UTC ya es 12) sigue siendo menor y el contacto es obligatorio', async () => {
      const ahora = instanteEnLima('2026-11-11', '23:59');
      ctx.reloj.fijar(ahora);
      const cuerpo = await cuerpoInscripcionMenor(e, {
        ahora,
        sobre: { alumno: { fechaNacimiento: '2008-11-12' }, fichaMedica: { contactoEmergencia: undefined } },
      });

      await rechazado(cuerpo, [CAMPO_CONTACTO]);
    });

    it('4.3: a las 00:00 del 12 en Lima ya es mayor: sin contacto, 201', async () => {
      const ahora = instanteEnLima('2026-11-12', '00:00');
      ctx.reloj.fijar(ahora);
      const cuerpo = await cuerpoInscripcion(e, {
        ahora,
        sobre: { alumno: { fechaNacimiento: '2008-11-12' }, fichaMedica: { contactoEmergencia: undefined } },
      });

      expect(await aceptado(cuerpo)).toMatchObject({ contacto_emergencia_nombre: null });
    });
  });

  describe('criterio 4.3: quien vuelve reemplaza la ficha entera', () => {
    async function previoConFicha(conApoderado = false) {
      const previo = await sembrarSolicitud(e.A.id, {
        planId: e.plan.id,
        claseIds: [e.lunes.id],
        estado: 'VENCIDA',
        conApoderado,
      });
      await actualizarFilas(
        'propietario',
        'fichas_medicas',
        e.A.id,
        { alumno_id: previo.alumnoId },
        { alergias: 'Alergia anterior' },
      );
      const [ficha] = await leerFichas(e.A.id);
      expect(ficha?.tipo_sangre, 'la ficha sembrada trae tipo de sangre').toEqual(expect.any(String));
      return previo;
    }

    it('4.9: un cliente que vuelve sin tipo de sangre ni datos deja la ficha en NULL (no conserva lo anterior)', async () => {
      const previo = await previoConFicha();
      const cuerpo = await cuerpoInscripcion(e, {
        sobre: { alumno: { dni: previo.dni }, fichaMedica: FICHA_VACIA },
      });

      expect(await aceptado(cuerpo)).toMatchObject({ alumno_id: previo.alumnoId, ...COLUMNAS_EN_NULL });
    });

    it('4.3: un menor que vuelve sin contacto responde 400 y su ficha anterior no cambia', async () => {
      const previo = await previoConFicha(true);
      const cuerpo = await cuerpoInscripcionMenor(e, {
        sobre: { alumno: { dni: previo.dni }, fichaMedica: FICHA_VACIA },
      });

      await rechazado(cuerpo, [CAMPO_CONTACTO]);
    });
  });
});
