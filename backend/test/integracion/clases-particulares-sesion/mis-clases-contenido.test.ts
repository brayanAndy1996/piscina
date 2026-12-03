// spec: 016-clases-particulares (pruebas protegidas)
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { enLima } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  cancelarClaseApi,
  codigoDe,
  cuerpoCancelacion,
  cuerpoReprogramacion,
  reprogramarClaseApi,
  sembrarClase,
  sesionesEn,
} from '../../utilidades/escenario-clases-particulares';
import {
  CLAVES_DE_LA_PERSONA_DE_MI_CLASE,
  CLAVES_DE_MI_CLASE,
  CLAVES_DE_MIS_CLASES,
  type Escenario016b,
  misClasesDe,
  misClasesParticularesApi,
  type OpcionesDePersonaConDatos,
  type PersonaConDatos,
  prepararEscenarioDe016b,
  registrarAsistenciaApi,
  RUTA_MI_HORARIO,
  rutaMiAlumno,
  rutaMiAsistenciaDeAlumno,
  sembrarClaseRealizada,
  sembrarPersonaConDatos,
} from '../../utilidades/escenario-sesion-particular';
import { cookieDeUsuario } from '../../utilidades/usuarios';

// Criterio 36, parte de contenido (crítico, RN-18, RN-21, DR-10): `GET /api/mi-horario/clases-particulares` responde `{ hoy, clasesParticulares }`: las del entrenador de la sesión `AUTORIZADA`, `PAGADA` o `REALIZADA` con `fecha ≥ hoy`, ordenadas, cada una con `id`, `fecha`, `horaInicio`, `horaFin`, `estado` y `alumno: { nombres, apellidos, edad, nivel, avisoMedico }` (el booleano de la 012). Sin precio, pago, DNI, ficha ni contacto. El entrenador sale de la sesión: las de otro
// entrenador nunca aparecen. «Sus alumnos» (`leerAlumnoDelEntrenador`) no cambia: la ficha de una persona que solo tiene particulares con él responde 404, como hoy.
// Lecturas estrictas elegidas: (1) `hoy` es la fecha de Lima del reloj de la API (`YYYY-MM-DD`); «`fecha ≥ hoy`» compara fechas, no horas: una clase de hoy que ya terminó sigue en la lista; (2) «ordenadas» es por `fecha` y después por `horaInicio`, de la más próxima a la más lejana; (3) `horaInicio` y `horaFin` son `HH:MM` (la hora fin es el inicio más la duración de la clase); (4) `edad` es la de la 012 (`edadEnFecha` con hoy en Lima, en años cumplidos);
// (5) `avisoMedico` es `true` si la ficha médica tiene `alergias`, `enfermedades` o `medicamentos` con texto (el seguro no cuenta) y `false` sin ficha médica; (6) la respuesta no trae ninguna clave que no sea de las listadas (ni `precio`, `pago`, `dni`, `entrenadorId`, `alumnoId`, `claveIdempotencia`), ni un texto sembrado en el teléfono, el correo, la dirección, la ficha médica, el contacto de emergencia o el apoderado; (7) todo se prueba con el proceso en UTC y en
// Asia/Tokyo; (8) «sus alumnos» no cambia: ni `GET /api/mis-alumnos/{id}` ni `GET /api/mis-alumnos/{id}/asistencias` responden 200 para una persona que solo tiene clases particulares con el entrenador (con la clase `AUTORIZADA`, `PAGADA` o `REALIZADA`), y `GET /api/mi-horario` no la nombra; (9) una clase que se cancela deja de aparecer y una que se registra sigue apareciendo con el estado `REALIZADA`.

const ZONA_ORIGINAL = process.env['TZ'];

describe.each(['UTC', 'Asia/Tokyo'])(
  '«mis clases particulares» del entrenador con el proceso en TZ=%s (criterio 36)',
  (zona) => {
    let ctx: AppCarnet;
    let esc: Escenario016b;

    beforeAll(async () => {
      process.env['TZ'] = zona;
      ctx = await crearAppCarnet();
    });
    beforeEach(async () => {
      process.env['TZ'] = zona;
      esc = await prepararEscenarioDe016b(ctx);
    });
    afterAll(async () => {
      await ctx?.cerrarTodo();
      if (ZONA_ORIGINAL === undefined) delete process.env['TZ'];
      else process.env['TZ'] = ZONA_ORIGINAL;
    });

    const A = () => esc.e.A.id;
    const HOY = '2026-12-03';
    const MEDIODIA = enLima(HOY, '12:00:00.000');
    const persona = (n: number, sobre: Partial<Omit<OpcionesDePersonaConDatos, 'n'>> = {}) =>
      sembrarPersonaConDatos(A(), { n, ...sobre });
    const cookieDeE = (instante: Date = MEDIODIA) => sesionesEn(ctx, esc, instante).entrenador;
    const mias = async (instante?: Date) => misClasesDe(await misClasesParticularesApi(ctx, cookieDeE(instante)));

    interface Sembrado {
      p1: PersonaConDatos;
      p2: PersonaConDatos;
      p3: PersonaConDatos;
      p4: PersonaConDatos;
      ids: Record<'hoy1000' | 'futura' | 'realizada' | 'hoy0800', string>;
      ajenas: string[];
      excluidas: string[];
      todasLasPersonas: PersonaConDatos[];
    }

    /** Cuatro clases del entrenador A que deben salir (con personas distintas) y cinco que no. */
    async function sembrarTodo(): Promise<Sembrado> {
      // Con ficha médica (alergias), 15 años cumplidos hoy.
      const p1 = await persona(1, {
        nombres: 'Lucero',
        apellidos: 'UnoZq',
        fechaNacimiento: '2011-12-03',
        nivel: 'BASICO',
        conApoderado: true,
      });
      // Sin ficha médica, 13 años (cumple 14 el 5/12).
      const p2 = await persona(2, {
        nombres: 'Mateo',
        apellidos: 'DosZq',
        fechaNacimiento: '2012-12-05',
        nivel: 'AVANZADO',
        ficha: null,
      });
      // Con ficha médica pero sin alergias, enfermedades ni medicamentos (solo el seguro de siempre): sin aviso, 14 años (cumple 15 el 4/12).
      const p3 = await persona(3, {
        nombres: 'Renata',
        apellidos: 'TresZq',
        fechaNacimiento: '2011-12-04',
        nivel: 'INTERMEDIO',
        ficha: { alergias: null, enfermedades: null, medicamentos: null },
      });
      // Solo medicamentos: con aviso.
      const p4 = await persona(4, {
        nombres: 'Diego',
        apellidos: 'CuatroZq',
        fechaNacimiento: '2000-01-15',
        ficha: { alergias: null, enfermedades: null, medicamentos: 'MEDICAMENTO-UNICO-4' },
      });
      const p5 = await persona(5, { nombres: 'Pasada', apellidos: 'CincoZq' });
      const p6 = await persona(6, { nombres: 'Creada', apellidos: 'SeisZq' });
      const p7 = await persona(7, { nombres: 'Cancelada', apellidos: 'SieteZq' });
      const p8 = await persona(8, { nombres: 'DeOtro', apellidos: 'OchoZq' });
      const hoy1000 = await sembrarClase(esc, {
        estado: 'AUTORIZADA',
        alumnoId: p1.id,
        fecha: HOY,
        horaInicio: '10:00',
        duracionMinutos: 60,
      });
      const futura = await sembrarClase(esc, {
        estado: 'PAGADA',
        alumnoId: p2.id,
        fecha: '2026-12-05',
        horaInicio: '09:00',
        duracionMinutos: 45,
      });
      const realizada = await sembrarClaseRealizada(esc, {
        alumnoId: p3.id,
        fecha: HOY,
        horaInicio: '06:00',
        duracionMinutos: 60,
      });
      const hoy0800 = await sembrarClase(esc, {
        estado: 'PAGADA',
        alumnoId: p4.id,
        fecha: HOY,
        horaInicio: '08:00',
        duracionMinutos: 60,
      });
      const pasada = await sembrarClase(esc, {
        estado: 'PAGADA',
        alumnoId: p5.id,
        fecha: '2026-11-26',
        horaInicio: '10:00',
      });
      const creada = await sembrarClase(esc, {
        estado: 'CREADA',
        alumnoId: p6.id,
        fecha: '2026-12-05',
        horaInicio: '12:00',
      });
      const cancelada = await sembrarClase(esc, {
        estado: 'CANCELADA',
        alumnoId: p7.id,
        fecha: '2026-12-10',
        horaInicio: '10:00',
        motivoCancelacion: 'La persona no puede asistir',
      });
      const deOtro = await sembrarClase(esc, {
        estado: 'AUTORIZADA',
        alumnoId: p8.id,
        fecha: HOY,
        horaInicio: '10:00',
        entrenadorId: esc.entrenadorA2.id,
      });
      const deB = await sembrarClase(esc, {
        estado: 'PAGADA',
        academia: 'B',
        fecha: HOY,
        horaInicio: '10:00',
        entrenadorId: esc.entrenadorB.id,
      });
      return {
        p1,
        p2,
        p3,
        p4,
        ids: { hoy1000: hoy1000.id, futura: futura.id, realizada: realizada.id, hoy0800: hoy0800.id },
        ajenas: [deOtro.id, deB.id],
        excluidas: [pasada.id, creada.id, cancelada.id],
        todasLasPersonas: [p1, p2, p3, p4],
      };
    }

    it('lista las suyas AUTORIZADA, PAGADA o REALIZADA de hoy en adelante, ordenadas por fecha y hora, con el contenido y las claves exactas', async () => {
      const s = await sembrarTodo();

      const respuesta = await misClasesParticularesApi(ctx, cookieDeE());

      const cuerpo = misClasesDe(respuesta);
      expect(Object.keys(respuesta.body ?? {}).sort()).toEqual(CLAVES_DE_MIS_CLASES);
      expect(cuerpo.hoy).toBe(HOY);
      expect(cuerpo.clasesParticulares.map((c) => c.id)).toEqual([
        s.ids.realizada,
        s.ids.hoy0800,
        s.ids.hoy1000,
        s.ids.futura,
      ]);
      for (const clase of cuerpo.clasesParticulares) {
        expect(Object.keys(clase).sort()).toEqual(CLAVES_DE_MI_CLASE);
        expect(Object.keys(clase.alumno).sort()).toEqual(CLAVES_DE_LA_PERSONA_DE_MI_CLASE);
      }
      expect(cuerpo.clasesParticulares).toEqual([
        {
          id: s.ids.realizada,
          fecha: HOY,
          horaInicio: '06:00',
          horaFin: '07:00',
          estado: 'REALIZADA',
          alumno: { nombres: 'Renata', apellidos: 'TresZq', edad: 14, nivel: 'INTERMEDIO', avisoMedico: false },
        },
        {
          id: s.ids.hoy0800,
          fecha: HOY,
          horaInicio: '08:00',
          horaFin: '09:00',
          estado: 'PAGADA',
          alumno: { nombres: 'Diego', apellidos: 'CuatroZq', edad: 26, nivel: 'BASICO', avisoMedico: true },
        },
        {
          id: s.ids.hoy1000,
          fecha: HOY,
          horaInicio: '10:00',
          horaFin: '11:00',
          estado: 'AUTORIZADA',
          alumno: { nombres: 'Lucero', apellidos: 'UnoZq', edad: 15, nivel: 'BASICO', avisoMedico: true },
        },
        {
          id: s.ids.futura,
          fecha: '2026-12-05',
          horaInicio: '09:00',
          horaFin: '09:45',
          estado: 'PAGADA',
          alumno: { nombres: 'Mateo', apellidos: 'DosZq', edad: 13, nivel: 'AVANZADO', avisoMedico: false },
        },
      ]);
      const texto = respuesta.texto;
      for (const excluida of [...s.excluidas, ...s.ajenas])
        expect(texto, `la clase ${excluida}`).not.toContain(excluida);
    });

    it('no trae precio, pago, DNI, ficha médica ni contacto: ningún texto sembrado ni identificador de más', async () => {
      const s = await sembrarTodo();

      const respuesta = await misClasesParticularesApi(ctx, cookieDeE());

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      const texto = respuesta.texto;
      for (const p of s.todasLasPersonas) {
        for (const prohibido of [p.dni, p.id, ...p.textos])
          expect(texto, `no puede aparecer «${prohibido}»`).not.toContain(prohibido);
      }
      for (const id of [esc.e.entrenadorA.id, esc.entrenadorA2.id, esc.e.A.id, esc.e.adminA.id, esc.e.secretariaA.id]) {
        expect(texto, `ni el identificador ${id}`).not.toContain(id);
      }
      for (const clave of [
        'precio',
        'pago',
        'Pago',
        'dni',
        'telefono',
        'correo',
        'direccion',
        'fichaMedica',
        'apoderado',
        'claveIdempotencia',
        'alumnoId',
        'entrenadorId',
        'cancelacion',
      ]) {
        expect(texto, `ni la clave «${clave}»`).not.toContain(clave);
      }
    });

    it('solo las del entrenador de la sesión: el otro entrenador de A ve solo la suya, el de B solo la de B, y sin clases la lista va vacía', async () => {
      const s = await sembrarTodo();
      sesionesEn(ctx, esc, MEDIODIA);
      const deOtro = misClasesDe(await misClasesParticularesApi(ctx, cookieDeUsuario(esc.entrenadorA2, MEDIODIA)));
      const deB = misClasesDe(await misClasesParticularesApi(ctx, cookieDeUsuario(esc.entrenadorB, MEDIODIA)));

      expect(deOtro.clasesParticulares.map((c) => c.id)).toEqual([s.ajenas[0]]);
      expect(deB.clasesParticulares.map((c) => c.id)).toEqual([s.ajenas[1]]);
      expect(deOtro.clasesParticulares[0]?.alumno.apellidos).toBe('OchoZq');
      expect(deB.hoy).toBe(HOY);
    });

    it('un entrenador sin clases particulares recibe { hoy, clasesParticulares: [] }', async () => {
      const respuesta = await misClasesParticularesApi(ctx, cookieDeE());

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      expect(respuesta.body).toEqual({ hoy: HOY, clasesParticulares: [] });
    });

    describe('hoy es el de America/Lima', () => {
      it('a las 23:59:59.999 de Lima del 3/12 todavía es el 3/12 (en UTC ya es el 4/12): la clase de hoy sigue en la lista y la edad es la de ese día', async () => {
        const s = await sembrarTodo();

        const cuerpo = await mias(enLima(HOY, '23:59:59.999'));

        expect(cuerpo.hoy).toBe(HOY);
        expect(cuerpo.clasesParticulares.map((c) => c.id)).toEqual([
          s.ids.realizada,
          s.ids.hoy0800,
          s.ids.hoy1000,
          s.ids.futura,
        ]);
        expect(cuerpo.clasesParticulares.find((c) => c.id === s.ids.realizada)?.alumno.edad, 'cumple 15 el 4/12').toBe(
          14,
        );
      });

      it('a las 00:00:00.000 de Lima del 4/12 ya es el 4/12: las de ayer salen y la edad sube el día del cumpleaños', async () => {
        const s = await sembrarTodo();

        const el4 = await mias(enLima('2026-12-04', '00:00:00.000'));
        const el5 = await mias(enLima('2026-12-05', '00:00:00.000'));
        const el6 = await mias(enLima('2026-12-06', '00:00:00.000'));

        expect(el4.hoy).toBe('2026-12-04');
        expect(el4.clasesParticulares.map((c) => [c.id, c.alumno.edad])).toEqual([[s.ids.futura, 13]]);
        expect(el5.clasesParticulares.map((c) => [c.id, c.alumno.edad])).toEqual([[s.ids.futura, 14]]);
        expect(el6.clasesParticulares).toEqual([]);
      });
    });

    describe('sigue a la clase', () => {
      it('una clase cancelada o pasada a otro entrenador deja de aparecer; una registrada sigue apareciendo con el estado REALIZADA', async () => {
        const autorizada = await sembrarClase(esc, { estado: 'AUTORIZADA', fecha: HOY, horaInicio: '14:00' });
        const registrable = await sembrarClase(esc, { estado: 'PAGADA', fecha: HOY, horaInicio: '10:00' });
        const quieta = await sembrarClase(esc, { estado: 'PAGADA', fecha: HOY, horaInicio: '08:00' });
        const movida = await sembrarClase(esc, { estado: 'PAGADA', fecha: '2026-12-05', horaInicio: '12:00' });
        const sesiones = sesionesEn(ctx, esc, enLima(HOY, '10:05:00.000'));

        const cancelacion = await cancelarClaseApi(ctx, sesiones.admin, autorizada.id, cuerpoCancelacion());
        const registro = await registrarAsistenciaApi(ctx, sesiones.secretaria, registrable.id);
        const traslado = await reprogramarClaseApi(
          ctx,
          sesiones.admin,
          movida.id,
          cuerpoReprogramacion(esc.entrenadorA2.id, { fecha: '2026-12-05', horaInicio: '12:00', duracionMinutos: 60 }),
        );

        expect(
          [cancelacion.status, registro.status, traslado.status],
          [cancelacion, registro, traslado].map((r) => r.texto.slice(0, 120)).join(' | '),
        ).toEqual([200, 201, 200]);
        const cuerpo = await mias(enLima(HOY, '10:10:00.000'));
        expect(cuerpo.clasesParticulares.map((c) => [c.id, c.estado])).toEqual([
          [quieta.id, 'PAGADA'],
          [registrable.id, 'REALIZADA'],
        ]);
        const delOtro = misClasesDe(
          await misClasesParticularesApi(ctx, cookieDeUsuario(esc.entrenadorA2, enLima(HOY, '10:10:00.000'))),
        );
        expect(delOtro.clasesParticulares.map((c) => c.id)).toEqual([movida.id]);
      });
    });

    describe('«sus alumnos» no cambia', () => {
      it.each(['AUTORIZADA', 'PAGADA', 'REALIZADA'] as const)(
        'una persona que solo tiene una clase particular %s con el entrenador no es su alumno: la ficha y la asistencia responden 404 y el horario no la nombra',
        async (estado) => {
          const p = await persona(20, { nombres: 'Soloparticular', apellidos: 'VeinteZq' });
          if (estado === 'REALIZADA')
            await sembrarClaseRealizada(esc, { alumnoId: p.id, fecha: HOY, horaInicio: '10:00' });
          else await sembrarClase(esc, { estado, alumnoId: p.id, fecha: HOY, horaInicio: '10:00' });
          const cookie = cookieDeE();

          const ficha = await ctx.http.get(rutaMiAlumno(p.id), { cookie });
          const asistencia = await ctx.http.get(rutaMiAsistenciaDeAlumno(p.id), { cookie });
          const horario = await ctx.http.get(RUTA_MI_HORARIO, { cookie });
          const propias = await misClasesParticularesApi(ctx, cookie);

          expect([ficha.status, codigoDe(ficha)], ficha.texto.slice(0, 200)).toEqual([404, 'NO_ENCONTRADO']);
          expect([asistencia.status, codigoDe(asistencia)], asistencia.texto.slice(0, 200)).toEqual([
            404,
            'NO_ENCONTRADO',
          ]);
          expect(horario.status, horario.texto.slice(0, 200)).toBe(200);
          expect(horario.texto).not.toContain('VeinteZq');
          expect(misClasesDe(propias).clasesParticulares.map((c) => c.alumno.apellidos)).toEqual(['VeinteZq']);
        },
      );
    });

    describe('el aviso médico es el de la 012', () => {
      it.each([
        ['alergias', { alergias: 'ALERGIA-UNICA-30', enfermedades: null, medicamentos: null }, true],
        ['enfermedades', { alergias: null, enfermedades: 'ENFERMEDAD-UNICA-31', medicamentos: null }, true],
        ['medicamentos', { alergias: null, enfermedades: null, medicamentos: 'MEDICAMENTO-UNICO-32' }, true],
        [
          'solo el seguro',
          { alergias: null, enfermedades: null, medicamentos: null, seguro: 'SEGURO-UNICO-33' },
          false,
        ],
      ] as const)('con %s en la ficha: avisoMedico %s', async (_nombre, ficha, esperado) => {
        const p = await persona(30, { ficha });
        await sembrarClase(esc, { estado: 'PAGADA', alumnoId: p.id, fecha: HOY, horaInicio: '10:00' });

        const cuerpo = await mias();

        expect(cuerpo.clasesParticulares).toHaveLength(1);
        expect(cuerpo.clasesParticulares[0]?.alumno.avisoMedico).toBe(esperado);
      });

      it('sin ficha médica: avisoMedico false', async () => {
        const p = await persona(34, { ficha: null });
        await sembrarClase(esc, { estado: 'PAGADA', alumnoId: p.id, fecha: HOY, horaInicio: '10:00' });

        const cuerpo = await mias();

        expect(cuerpo.clasesParticulares[0]?.alumno.avisoMedico).toBe(false);
      });
    });
  },
);
