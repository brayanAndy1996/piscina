// spec: 012-panel-entrenador (pruebas protegidas)
import { edadEnFecha } from '@aquagestion/contratos';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ejecutarComo } from '../../utilidades/base-datos';
import { type AlumnoDeAsistencia } from '../../utilidades/escenario-asistencia';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  CLAVES_DE_LA_CLASE_DE_LA_FICHA,
  CLAVES_DE_LA_FICHA_DEL_ENTRENADOR,
  CLAVES_DE_LA_FICHA_MEDICA,
  CLAVES_DEL_ALUMNO_DE_LA_FICHA,
  CLAVES_DEL_APODERADO_DEL_ENTRENADOR,
  CLAVES_DEL_CONTACTO_DE_EMERGENCIA,
  crearAlumnoDe012,
  crearAlumnoSinFicha,
  type EscenarioDelEntrenador,
  fichaDelEntrenadorDe,
  HOY_012,
  MES_012,
  MES_ANTERIOR_012,
  ordenar,
  prepararEscenarioDelEntrenador,
  prohibidosEnLaFichaDelEntrenador,
  rutaMiAlumno,
  sesionesDe012,
  sinNinguno,
} from '../../utilidades/escenario-entrenador';
import { clavesDe, pedirCrudo, sembrarDatosSensibles } from '../../utilidades/escenario-panel';

// Criterio 14 (crítico, HU-20, RN-21, DR-1): `GET /api/mis-alumnos/{id}` responde 200 con `fichaDelEntrenadorSchema` (estricto): `hoy`, `mesesDeAsistencia` (`[M, M−1]`), `alumno` (`id`, `nombres`, `apellidos`, `edad`, `esMenor`, `nivel`, `foto`), `fichaMedica` (`tipoSangre`, `alergias`, `enfermedades`, `medicamentos`, `seguro`, `contactoEmergencia` con `nombre` y `telefono`; o `null` si no tiene), `apoderado` (`nombres`, `apellidos`,
// `parentesco`, `telefono`; o `null`) y `clases` (las clases del entrenador que el alumno tiene en su matrícula de M: `id`, `nivel`, `diaSemana`, `horaInicio`, `horaFin`, ordenadas por día y hora). Prueba de las claves exactas para un adulto sin apoderado y para un menor con apoderado y ficha completa.
// Criterio 15 (crítico, RNF-05, Ley 29733, DR-1): no aparecen el DNI, la fecha de nacimiento, el teléfono, el correo, la dirección ni el grado del alumno; ni el DNI ni el correo del apoderado; ni consentimientos, `qr_token` o contenido del QR, `foto_clave`, código o token de seguimiento, plan, montos, pagos, método o número de operación, ajuste de monto o su motivo, motivo de un registro posterior, quién registró una asistencia, ni las clases del
// alumno con otros entrenadores.
// Lecturas estrictas elegidas: las claves se comprueban a toda profundidad (`clavesDe`): las de la ficha, las del alumno, las de la ficha médica, las del contacto de emergencia, las del apoderado y las de la clase, y nada más; el adulto tiene dos clases (c1 de E1 y c2 de E2) y su ficha trae solo c1; el menor tiene c1, c1b (de E1) y c2 (de E2) y su ficha trae c1 y c1b en ese orden (lunes y miércoles); la ficha médica y el apoderado que DR-1 le da a E1 sí
// salen (alergias, enfermedades, medicamentos, seguro, contacto, nombre, apellidos, parentesco y teléfono del apoderado); `foto` es `null` porque el almacén de la prueba no tiene la foto de la clave sembrada (el criterio 17, la foto con datos, no es de ruta crítica y lo prueba quien implementa); `mesesDeAsistencia` es `[2026-11, 2026-10]` con el reloj en el 15/11/2026; un alumno sin ficha médica trae `fichaMedica: null`.

const DATOS = 3;

describe('la ficha del alumno para su entrenador (criterios 14 y 15)', () => {
  let ctx: AppCarnet;
  let esc: EscenarioDelEntrenador;
  let sesiones: ReturnType<typeof sesionesDe012>;
  let adulto: AlumnoDeAsistencia;
  let menor: AlumnoDeAsistencia;
  let sensibles: { textos: string[]; identificadores: string[] };

  beforeAll(async () => {
    ctx = await crearAppCarnet();
    esc = await prepararEscenarioDelEntrenador(ctx);
    sesiones = sesionesDe012(ctx, esc);
    adulto = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1.id, esc.c2.id],
      fechaNacimiento: '1990-06-15',
      nombres: 'Bruno',
      apellidos: 'AdultoZq',
    });
    menor = await crearAlumnoDe012(esc, {
      claseIds: [esc.c1b.id, esc.c1.id, esc.c2b.id],
      conApoderado: true,
      fechaNacimiento: '2013-08-17',
      nombres: 'Ana',
      apellidos: 'MenorZq',
    });
    await ejecutarComo(
      'propietario',
      `UPDATE alumnos SET grado_colegio = 'SECUNDARIA_4'::grado_colegio WHERE academia_id = $1::uuid AND id = $2::uuid`,
      [esc.e.A.id, menor.alumnoId],
      { academiaId: esc.e.A.id },
    );
    await ejecutarComo(
      'propietario',
      `UPDATE fichas_medicas SET tipo_sangre = 'O_NEGATIVO'::tipo_sangre WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
      [esc.e.A.id, menor.alumnoId],
      { academiaId: esc.e.A.id },
    );
    await ejecutarComo(
      'propietario',
      `UPDATE apoderados SET parentesco = 'MADRE'::parentesco WHERE academia_id = $1::uuid AND alumno_id = $2::uuid`,
      [esc.e.A.id, menor.alumnoId],
      { academiaId: esc.e.A.id },
    );
    sensibles = await sembrarDatosSensibles(esc, menor, { n: DATOS, conApoderado: true });
    sensibles.textos.push('2013-08-17', 'SECUNDARIA_4');
  }, 120_000);
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const pedir = (id: string, cookie = sesiones.e1) => pedirCrudo(ctx.app, 'GET', rutaMiAlumno(id), { cookie });

  describe('un adulto sin apoderado (criterio 14)', () => {
    it('200 con las claves exactas, `apoderado: null`, su ficha médica, solo la clase de E1 y los dos meses de asistencia', async () => {
      const respuesta = await pedir(adulto.alumnoId);

      const ficha = fichaDelEntrenadorDe(respuesta);
      expect(Object.keys(ficha).sort()).toEqual(CLAVES_DE_LA_FICHA_DEL_ENTRENADOR);
      expect(Object.keys(ficha.alumno).sort()).toEqual(CLAVES_DEL_ALUMNO_DE_LA_FICHA);
      expect(ficha.fichaMedica, 'tiene ficha médica (la de la inscripción)').not.toBeNull();
      expect(Object.keys(ficha.fichaMedica ?? {}).sort()).toEqual(CLAVES_DE_LA_FICHA_MEDICA);
      expect(Object.keys(ficha.fichaMedica?.contactoEmergencia ?? {}).sort()).toEqual(
        CLAVES_DEL_CONTACTO_DE_EMERGENCIA,
      );
      expect(ficha.apoderado).toBeNull();
      expect(ficha.clases).toHaveLength(1);
      expect(Object.keys(ficha.clases[0] ?? {}).sort()).toEqual(CLAVES_DE_LA_CLASE_DE_LA_FICHA);
      expect(ficha.hoy).toBe(HOY_012);
      expect(ficha.mesesDeAsistencia).toEqual([MES_012, MES_ANTERIOR_012]);
      expect(ficha.alumno).toEqual({
        id: adulto.alumnoId,
        nombres: 'Bruno',
        apellidos: 'AdultoZq',
        edad: edadEnFecha('1990-06-15', HOY_012),
        esMenor: false,
        nivel: 'AVANZADO',
        foto: null,
      });
      expect(ficha.clases).toEqual([
        { id: esc.c1.id, nivel: 'AVANZADO', diaSemana: 1, horaInicio: '18:00', horaFin: '19:00' },
      ]);
      expect(clavesDe(ficha)).toEqual(
        ordenar([
          ...CLAVES_DE_LA_FICHA_DEL_ENTRENADOR,
          ...CLAVES_DEL_ALUMNO_DE_LA_FICHA,
          ...CLAVES_DE_LA_FICHA_MEDICA,
          ...CLAVES_DEL_CONTACTO_DE_EMERGENCIA,
          ...CLAVES_DE_LA_CLASE_DE_LA_FICHA,
        ]),
      );
    });

    it('no trae la clase de otro entrenador: ni su id, ni el nombre de E2', async () => {
      const respuesta = await pedir(adulto.alumnoId);

      sinNinguno(respuesta.texto, [esc.c2.id, esc.E2.id, 'Zulema', 'EntrenadoraDosZq', '17:00'], 'ficha del adulto');
    });
  });

  describe('un menor con apoderado y ficha completa (criterio 14)', () => {
    it('200 con las claves exactas, el apoderado recortado, la ficha médica completa, la foto en null y solo las clases de E1 ordenadas por día', async () => {
      const respuesta = await pedir(menor.alumnoId);

      const ficha = fichaDelEntrenadorDe(respuesta);
      expect(Object.keys(ficha).sort()).toEqual(CLAVES_DE_LA_FICHA_DEL_ENTRENADOR);
      expect(Object.keys(ficha.alumno).sort()).toEqual(CLAVES_DEL_ALUMNO_DE_LA_FICHA);
      expect(Object.keys(ficha.fichaMedica ?? {}).sort()).toEqual(CLAVES_DE_LA_FICHA_MEDICA);
      expect(Object.keys(ficha.apoderado ?? {}).sort()).toEqual(CLAVES_DEL_APODERADO_DEL_ENTRENADOR);
      expect(ficha.alumno).toEqual({
        id: menor.alumnoId,
        nombres: 'Ana',
        apellidos: 'MenorZq',
        edad: edadEnFecha('2013-08-17', HOY_012),
        esMenor: true,
        nivel: 'AVANZADO',
        foto: null,
      });
      expect(ficha.fichaMedica).toEqual({
        tipoSangre: 'O_NEGATIVO',
        alergias: `ALERGIA-UNICA-${DATOS}`,
        enfermedades: `ENFERMEDAD-UNICA-${DATOS}`,
        medicamentos: `MEDICAMENTO-UNICO-${DATOS}`,
        seguro: `SEGURO-UNICO-${DATOS}`,
        contactoEmergencia: {
          nombre: `CONTACTO-EMERGENCIA-UNICO-${DATOS}`,
          telefono: `TEL-EMERGENCIA-UNICO-${DATOS}`,
        },
      });
      expect(ficha.apoderado).toEqual({
        nombres: `ApodNombre${DATOS}Zq`,
        apellidos: `ApodApellido${DATOS}Zq`,
        parentesco: 'MADRE',
        telefono: `TEL-APODERADO-UNICO-${DATOS}`,
      });
      expect(
        ficha.clases.map((clase) => clase.id),
        'solo las de E1, lunes y miércoles',
      ).toEqual([esc.c1.id, esc.c1b.id]);
      expect(ficha.clases.map((clase) => [clase.diaSemana, clase.horaInicio, clase.horaFin])).toEqual([
        [1, '18:00', '19:00'],
        [3, '18:00', '19:00'],
      ]);
      expect(ficha.mesesDeAsistencia).toEqual([MES_012, MES_ANTERIOR_012]);
      expect(clavesDe(ficha)).toEqual(
        ordenar([
          ...CLAVES_DE_LA_FICHA_DEL_ENTRENADOR,
          ...CLAVES_DEL_ALUMNO_DE_LA_FICHA,
          ...CLAVES_DE_LA_FICHA_MEDICA,
          ...CLAVES_DEL_CONTACTO_DE_EMERGENCIA,
          ...CLAVES_DEL_APODERADO_DEL_ENTRENADOR,
          ...CLAVES_DE_LA_CLASE_DE_LA_FICHA,
        ]),
      );
    });

    it('E2, que tiene a este menor en c2b, ve la misma ficha con sus clases (solo c2b) y no las de E1', async () => {
      const respuesta = await pedir(menor.alumnoId, sesiones.e2);

      const ficha = fichaDelEntrenadorDe(respuesta);
      expect(ficha.clases.map((clase) => clase.id)).toEqual([esc.c2b.id]);
      sinNinguno(respuesta.texto, [esc.c1.id, esc.c1b.id, esc.E1.id, 'Elena', 'EntrenadoraUnoZq'], 'ficha de E2');
    });
  });

  describe('lo que no lleva la ficha (criterio 15)', () => {
    it('ni el DNI, la fecha de nacimiento, el teléfono, el correo, la dirección ni el grado del alumno; ni el DNI ni el correo del apoderado; ni consentimientos, QR, foto_clave, seguimiento, plan, montos, pagos, número de operación, ajuste o su motivo, motivo de un registro posterior o quién lo registró', async () => {
      const respuesta = await pedir(menor.alumnoId);

      expect(respuesta.status, respuesta.texto.slice(0, 300)).toBe(200);
      const { textos, identificadores } = prohibidosEnLaFichaDelEntrenador(sensibles, menor);
      expect(textos.length, 'se sembraron los textos únicos').toBeGreaterThan(10);
      sinNinguno(respuesta.texto, textos, 'GET /api/mis-alumnos/{id}');
      sinNinguno(respuesta.texto, identificadores, 'GET /api/mis-alumnos/{id}');
    });

    it('ni las clases del alumno con otros entrenadores (ni su id, ni su hora)', async () => {
      const respuesta = await pedir(menor.alumnoId);

      sinNinguno(
        respuesta.texto,
        [esc.c2.id, esc.c2b.id, esc.E2.id, 'Zulema', 'EntrenadoraDosZq', '20:00'],
        'ficha del menor',
      );
    });

    it('lo que sí lleva (la ficha médica y el apoderado de DR-1) está en el cuerpo: la prueba de lo que no lleva no pasa por un cuerpo vacío', async () => {
      const respuesta = await pedir(menor.alumnoId);

      for (const texto of [
        `ALERGIA-UNICA-${DATOS}`,
        `ENFERMEDAD-UNICA-${DATOS}`,
        `MEDICAMENTO-UNICO-${DATOS}`,
        `SEGURO-UNICO-${DATOS}`,
        `CONTACTO-EMERGENCIA-UNICO-${DATOS}`,
        `TEL-EMERGENCIA-UNICO-${DATOS}`,
        `ApodNombre${DATOS}Zq`,
        `TEL-APODERADO-UNICO-${DATOS}`,
      ]) {
        expect(respuesta.texto, `debe aparecer «${texto}»`).toContain(texto);
      }
    });
  });

  describe('un alumno sin ficha médica', () => {
    it('200 con `fichaMedica: null` y el resto de las claves', async () => {
      const sinFicha = await crearAlumnoSinFicha(esc, { claseIds: [esc.c1.id], nombres: 'Sin', apellidos: 'FichaZq' });

      const respuesta = await pedir(sinFicha.alumnoId);

      const ficha = fichaDelEntrenadorDe(respuesta);
      expect(Object.keys(ficha).sort()).toEqual(CLAVES_DE_LA_FICHA_DEL_ENTRENADOR);
      expect(ficha.fichaMedica).toBeNull();
      expect(ficha.apoderado).toBeNull();
      expect(ficha.alumno).toMatchObject({ id: sinFicha.alumnoId, nombres: 'Sin', apellidos: 'FichaZq' });
    });
  });
});
