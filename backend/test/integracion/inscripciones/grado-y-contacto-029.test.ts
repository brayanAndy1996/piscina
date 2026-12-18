// spec: 029-ajustes-pruebas
import { GRADOS_COLEGIO } from '@aquagestion/contratos';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import {
  type AppInscripciones,
  AHORA_005,
  crearAppInscripciones,
  crearEscenarioInscripcion,
  cuerpoInscripcion,
  EnviadorDePrueba,
  type EscenarioInscripcion,
  exigirTablasDeInscripcion,
  leerAlumnos,
  leerFichas,
  type Objeto,
  rutaPublica,
  sembrarSolicitud,
  variante,
} from '../../utilidades/inscripciones';

// Lote 029, criterio 1.2 (grado «Superior técnico» y «Universidad»: la base y la API) y criterios 4.1 a 4.3 (contacto de emergencia opcional: contrato, CHECK y reemplazo de la ficha). No protegidas.

describe('grado de estudios y contacto de emergencia opcional (lote 029, cambios 1 y 4)', () => {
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

  const enviar = (cuerpo: unknown) => ctx.http.post(rutaPublica('academia-a', '/inscripcion'), cuerpo);

  it('1.2: los valores de grado_colegio en la base son exactamente GRADOS_COLEGIO, en orden', async () => {
    const { rows } = await ejecutarComo(
      'propietario',
      `SELECT e.enumlabel AS valor
         FROM pg_catalog.pg_type t
         JOIN pg_catalog.pg_enum e ON e.enumtypid = t.oid
         JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typname = 'grado_colegio'
        ORDER BY e.enumsortorder`,
    );
    expect((rows as { valor: string }[]).map((fila) => fila.valor)).toEqual([...GRADOS_COLEGIO]);
    expect(GRADOS_COLEGIO.slice(-3)).toEqual(['SUPERIOR_TECNICO', 'UNIVERSIDAD', 'NO_ESTUDIA']);
  });

  it.each(['SUPERIOR_TECNICO', 'UNIVERSIDAD'])(
    '1.2: una inscripción con %s responde 201 y lo guarda',
    async (grado) => {
      const respuesta = await enviar(await cuerpoInscripcion(e, { sobre: { alumno: { gradoColegio: grado } } }));

      expect(respuesta.status, respuesta.texto).toBe(201);
      expect((await leerAlumnos(e.A.id))[0]).toMatchObject({ grado_colegio: grado });
    },
  );

  it('4.1 y 4.3: sin contacto de emergencia responde 201 y la ficha guarda NULL en los dos campos', async () => {
    const cuerpo = await cuerpoInscripcion(e, { sobre: { fichaMedica: { contactoEmergencia: undefined } } });
    expect((cuerpo['fichaMedica'] as Objeto)['contactoEmergencia']).toBeUndefined();

    const respuesta = await enviar(cuerpo);

    expect(respuesta.status, respuesta.texto).toBe(201);
    const fichas = await leerFichas(e.A.id);
    expect(fichas).toHaveLength(1);
    expect(fichas[0]).toMatchObject({ contacto_emergencia_nombre: null, contacto_emergencia_telefono: null });
  });

  it('4.1: con el contacto completo se guarda como siempre', async () => {
    const respuesta = await enviar(
      await cuerpoInscripcion(e, {
        sobre: { fichaMedica: { contactoEmergencia: { nombre: 'Rosa Pérez', telefono: '987654321' } } },
      }),
    );

    expect(respuesta.status, respuesta.texto).toBe(201);
    expect((await leerFichas(e.A.id))[0]).toMatchObject({
      contacto_emergencia_nombre: 'Rosa Pérez',
      contacto_emergencia_telefono: '987654321',
    });
  });

  it.each([null, {}, { nombre: 'Rosa Pérez' }, { telefono: '987654321' }])(
    '4.1: un contacto %j (null, vacío o a medias) responde 400 SOLICITUD_INVALIDA y no escribe',
    async (contacto) => {
      // `variante` mezcla los objetos con los de la base: el contacto se reemplaza entero sobre el cuerpo ya armado.
      const cuerpo = await cuerpoInscripcion(e, {});
      (cuerpo['fichaMedica'] as Objeto)['contactoEmergencia'] = contacto;

      const respuesta = await enviar(cuerpo);

      expect(respuesta.status, respuesta.texto).toBe(400);
      expect(respuesta.body?.['codigo']).toBe('SOLICITUD_INVALIDA');
      expect(await leerAlumnos(e.A.id)).toEqual([]);
    },
  );

  it('4.3: una nueva inscripción del mismo DNI sin contacto reemplaza la ficha y deja el contacto en NULL', async () => {
    const previo = await sembrarSolicitud(e.A.id, {
      planId: e.plan.id,
      claseIds: [e.lunes.id, e.miercoles.id, e.viernes.id],
      estado: 'VENCIDA',
    });
    expect((await leerFichas(e.A.id))[0]?.contacto_emergencia_nombre).not.toBeNull();

    const respuesta = await enviar(
      await cuerpoInscripcion(e, {
        sobre: variante({ alumno: { dni: previo.dni } }, { fichaMedica: { contactoEmergencia: undefined } }),
      }),
    );

    expect(respuesta.status, respuesta.texto).toBe(201);
    const fichas = await leerFichas(e.A.id);
    expect(fichas).toHaveLength(1);
    expect(fichas[0]).toMatchObject({
      alumno_id: previo.alumnoId,
      contacto_emergencia_nombre: null,
      contacto_emergencia_telefono: null,
    });
  });

  it('4.2: la base rechaza (23514) una ficha con solo uno de los dos campos del contacto', async () => {
    await enviar(await cuerpoInscripcion(e, {}));
    const ficha = (await leerFichas(e.A.id))[0];
    expect(ficha?.contacto_emergencia_nombre).not.toBeNull();

    for (const columna of ['contacto_emergencia_nombre', 'contacto_emergencia_telefono']) {
      await expect(
        ejecutarComo(
          'propietario',
          `UPDATE fichas_medicas SET ${columna} = NULL WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
          [e.A.id, ficha?.alumno_id],
          { academiaId: e.A.id },
        ),
        columna,
      ).rejects.toMatchObject({ code: '23514' });
    }
    await expect(
      ejecutarComo(
        'propietario',
        `UPDATE fichas_medicas SET contacto_emergencia_nombre = NULL, contacto_emergencia_telefono = NULL
          WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
        [e.A.id, ficha?.alumno_id],
        { academiaId: e.A.id },
      ),
    ).resolves.toBeDefined();
  });
});
