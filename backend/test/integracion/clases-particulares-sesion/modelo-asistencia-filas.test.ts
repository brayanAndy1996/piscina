// spec: 016-clases-particulares (pruebas protegidas)
// Actualizada por la 038a (spec 038-cupo-por-hora, criterio 6; D-43 punto 9 y P4, aprobada por Bryan el 22/12/2026): una fila de grupo exige `nivel` y `hora_inicio`, y la clase solo en `RECUPERACION` y `FUERA_HORARIO` (una asistencia normal sin clase se acepta; antes la clase era obligatoria); la particular tampoco lleva nivel ni hora. No se quitó ninguna otra comprobación.
import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RolPruebas } from '../../utilidades/base-datos';
import { crearCajaDePrueba, enLima } from '../../utilidades/caja';
import {
  type ClaseSembrada,
  leerClasePorId,
  sembrarClase,
  sembrarPersona,
} from '../../utilidades/escenario-clases-particulares';
import { crearEscenarioDePagos, type EscenarioPagos } from '../../utilidades/escenario-pagos';
import {
  type Columnas,
  exigirModeloDeAsistenciaParticular,
  filaDeAsistenciaDeClase,
  leerAsistenciasConClase,
  pasoARealizada,
  sembrarClaseRealizada,
  sqlInsertarAsistenciaDeClase,
} from '../../utilidades/escenario-sesion-particular';
import { crearMatriculaDeApoyo, ejecutarTransaccion } from '../../utilidades/pagos';

// Criterio 29 (crítico, D-07, RN-16), parte del comportamiento: un `INSERT` directo en `asistencias`, como app y como dueño de las tablas (los `CHECK`, los únicos, las llaves y el trigger diferido valen también para el dueño):
//   - con `clase_particular_id` y matrícula, o con `clase_particular_id` y clase grupal, o con un tipo distinto de `PARTICULAR`: 23514 (`asistencias_particular_coherente`); sin `clase_particular_id`, sin matrícula, nivel u hora, o sin clase en `RECUPERACION` y `FUERA_HORARIO`: 23514;
//   - dos asistencias de la misma clase: 23505 (`asistencias_una_por_clase_particular_key`);
//   - de una clase de otra academia, de otra persona o que no existe: 23503;
//   - una clase `REALIZADA` sin asistencia, o una asistencia de una clase que no queda `REALIZADA`: 23514 al confirmar (o en la misma sentencia con `SET CONSTRAINTS clases_particulares_asistencia_coherente IMMEDIATE`);
//   - lo que se acepta: la asistencia y el paso de la clase a `REALIZADA` en una transacción (en cualquier orden); dos clases de la misma persona el mismo día, cada una con su asistencia; una `NORMAL` del mismo día junto a una `PARTICULAR`; y las filas `PARTICULAR` con matrícula y clase y sin
//     `clase_particular_id` que ya usan las pruebas de la 009 (DT-14).
// Lecturas estrictas elegidas: (1) «al confirmar» es el `COMMIT` (o la sentencia, con `SET CONSTRAINTS … IMMEDIATE`); (2) una asistencia de una clase se escribe junto con el `UPDATE` de la clase a `REALIZADA` en la misma transacción, porque una clase `PAGADA` con asistencia no pasa la restricción diferida; (3) el pago de la clase ya
// está confirmado cuando se siembra (la restricción de pago de la 016a se cumple), así que lo único que se prueba aquí es la asistencia; (4) la fila de otra academia se escribe con el contexto de A: la clase de B no se ve y responde la llave (23503); (5) cada rol corre con su propia base de filas.

const ROLES: readonly RolPruebas[] = ['propietario', 'app'];

describe.each(ROLES)('criterio 29: filas de asistencias de una clase particular, como %s', (rol) => {
  let e: EscenarioPagos;

  beforeAll(async () => {
    e = await crearEscenarioDePagos();
    await crearCajaDePrueba(e.A.id, e.secretariaA.id);
    await crearCajaDePrueba(e.B.id, e.secretariaB.id);
  });
  beforeEach(exigirModeloDeAsistenciaParticular);

  const A = () => e.A.id;
  const contexto = () => ({ academiaId: e.A.id });
  const pagada = (sobre: Parameters<typeof sembrarClase>[1] = {}) =>
    sembrarClase({ e }, { estado: 'PAGADA', ...sobre });
  const fila = (clase: ClaseSembrada, sobre: Columnas = {}) => filaDeAsistenciaDeClase(clase, e.secretariaA.id, sobre);
  const instantanea = async () => JSON.stringify(await leerAsistenciasConClase(A()));

  /** La asistencia de la clase y el paso de la clase a `REALIZADA`, en una transacción del rol de la prueba. */
  const registrar = (clase: ClaseSembrada, columnas: Columnas = fila(clase)) =>
    ejecutarTransaccion(rol, contexto(), [
      sqlInsertarAsistenciaDeClase(clase.academiaId, columnas),
      pasoARealizada(clase.academiaId, clase.id),
    ]);

  /** Un `INSERT` solo en `asistencias`, con el rol de la prueba y el contexto de A, en su propia transacción. */
  const insertar = (columnas: Columnas) =>
    ejecutarTransaccion(rol, contexto(), [sqlInsertarAsistenciaDeClase(A(), columnas)]);

  /** La transacción se rechaza con `code` (y, si se indica, por esa restricción) y no queda ninguna asistencia nueva. */
  async function rechazada(trabajo: Promise<void>, code: string, restriccion?: string): Promise<void> {
    // La transacción ya corre: se atiende el rechazo ahora mismo para que no quede sin manejar mientras se toma la instantánea.
    trabajo.catch(() => undefined);
    const antes = await instantanea();
    await expect(trabajo).rejects.toMatchObject(restriccion ? { code, constraint: restriccion } : { code });
    expect(await instantanea()).toBe(antes);
  }

  describe('lo que se acepta', () => {
    it('la asistencia de una clase PAGADA y su paso a REALIZADA en una transacción: queda con clase particular y sin matrícula ni clase grupal', async () => {
      const clase = await pagada();
      const columnas = fila(clase);

      await registrar(clase, columnas);

      expect((await leerClasePorId(A(), clase.id)).estado).toBe('REALIZADA');
      expect((await leerAsistenciasConClase(A())).find((a) => a.id === columnas['id'])).toMatchObject({
        alumno_id: clase.alumnoId,
        clase_particular_id: clase.id,
        matricula_id: null,
        clase_id: null,
        tipo: 'PARTICULAR',
        metodo: 'MANUAL',
        registro_posterior: false,
      });
    });

    it('el orden de las dos sentencias es libre: primero el paso a REALIZADA y después la asistencia', async () => {
      const clase = await pagada();

      await ejecutarTransaccion(rol, contexto(), [
        pasoARealizada(clase.academiaId, clase.id),
        sqlInsertarAsistenciaDeClase(clase.academiaId, fila(clase)),
      ]);

      expect((await leerClasePorId(A(), clase.id)).estado).toBe('REALIZADA');
      expect((await leerAsistenciasConClase(A())).filter((a) => a.clase_particular_id === clase.id)).toHaveLength(1);
    });

    it('un registro posterior (MANUAL con su motivo) de una clase se acepta', async () => {
      const clase = await pagada();

      await registrar(
        clase,
        fila(clase, {
          registro_posterior: true,
          motivo: 'La secretaria no estaba en la entrada',
          registrado_en: enLima(clase.fecha, '18:00'),
        }),
      );

      expect((await leerAsistenciasConClase(A())).find((a) => a.clase_particular_id === clase.id)).toMatchObject({
        registro_posterior: true,
        motivo: 'La secretaria no estaba en la entrada',
      });
    });

    it('dos clases de la misma persona el mismo día, cada una con su asistencia, se aceptan (RN-16: la PARTICULAR no cuenta para una por día)', async () => {
      const persona = await sembrarPersona(A());
      const una = await pagada({ alumnoId: persona.id, horaInicio: '09:00' });
      const otra = await pagada({ alumnoId: persona.id, horaInicio: '13:00' });

      await registrar(una);
      await registrar(otra);

      expect((await leerAsistenciasConClase(A())).filter((a) => a.alumno_id === persona.id)).toHaveLength(2);
    });

    it('una asistencia NORMAL (con matrícula y clase) del mismo alumno y día junto a la PARTICULAR de su clase se acepta, en cualquier orden', async () => {
      const clase = await pagada();
      const { matriculaId } = await crearMatriculaDeApoyo(A(), clase.alumnoId);
      const normal = (llegada: string) =>
        filaDeAsistenciaDeClase(clase, e.secretariaA.id, {
          matricula_id: matriculaId,
          clase_id: e.lunes.id,
          nivel: 'BASICO',
          hora_inicio: '18:00',
          clase_particular_id: null,
          tipo: 'NORMAL',
          metodo: 'QR',
          llegada_en: enLima(clase.fecha, llegada),
          registrado_en: enLima(clase.fecha, llegada),
        });

      await insertar(normal('08:00'));
      await registrar(clase);
      const otra = await pagada({ alumnoId: clase.alumnoId, horaInicio: '15:00' });
      await registrar(otra);

      expect((await leerAsistenciasConClase(A())).filter((a) => a.alumno_id === clase.alumnoId)).toHaveLength(3);
    });

    it('DT-14: una fila PARTICULAR con matrícula y clase grupal y sin clase_particular_id, como las de las pruebas de la 009, sigue valiendo y no la juzga el trigger diferido', async () => {
      const persona = await sembrarPersona(A());
      const { matriculaId } = await crearMatriculaDeApoyo(A(), persona.id);
      const llegada = new Date('2026-11-16T23:05:00.000Z');

      await insertar({
        id: randomUUID(),
        alumno_id: persona.id,
        matricula_id: matriculaId,
        clase_id: e.lunes.id,
        nivel: 'BASICO',
        hora_inicio: '18:00',
        fecha: '2026-11-16',
        llegada_en: llegada,
        registrado_en: llegada,
        metodo: 'QR',
        tipo: 'PARTICULAR',
        estado_llegada: 'PUNTUAL',
        registrado_por: e.secretariaA.id,
        clave_idempotencia: randomUUID(),
      });

      expect((await leerAsistenciasConClase(A())).find((a) => a.alumno_id === persona.id)).toMatchObject({
        tipo: 'PARTICULAR',
        matricula_id: matriculaId,
        clase_id: e.lunes.id,
        clase_particular_id: null,
      });
    });
  });

  describe('el CHECK asistencias_particular_coherente', () => {
    it('con clase_particular_id y una matrícula (aunque sea de la persona) falla con 23514', async () => {
      const clase = await pagada();
      const { matriculaId } = await crearMatriculaDeApoyo(A(), clase.alumnoId);

      await rechazada(
        registrar(clase, fila(clase, { matricula_id: matriculaId })),
        '23514',
        'asistencias_particular_coherente',
      );
    });

    it('con clase_particular_id y una clase grupal falla con 23514', async () => {
      const clase = await pagada();

      await rechazada(
        registrar(clase, fila(clase, { clase_id: e.lunes.id })),
        '23514',
        'asistencias_particular_coherente',
      );
    });

    it('con clase_particular_id, matrícula y clase grupal a la vez falla con 23514', async () => {
      const clase = await pagada();
      const { matriculaId } = await crearMatriculaDeApoyo(A(), clase.alumnoId);

      await rechazada(
        registrar(clase, fila(clase, { matricula_id: matriculaId, clase_id: e.lunes.id })),
        '23514',
        'asistencias_particular_coherente',
      );
    });

    it.each([
      ['un nivel', { nivel: 'BASICO' }],
      ['una hora', { hora_inicio: '18:00' }],
    ])('con clase_particular_id y %s falla con 23514', async (_nombre, sobre) => {
      const clase = await pagada();

      await rechazada(registrar(clase, fila(clase, sobre)), '23514', 'asistencias_particular_coherente');
    });

    it.each(['NORMAL', 'RECUPERACION', 'FUERA_HORARIO'])(
      'con clase_particular_id y el tipo %s (no PARTICULAR) falla con 23514',
      async (tipo) => {
        const clase = await pagada();

        await rechazada(registrar(clase, fila(clase, { tipo })), '23514', 'asistencias_particular_coherente');
      },
    );

    describe('sin clase_particular_id: matrícula, nivel y hora obligatorios', () => {
      async function padres() {
        const persona = await sembrarPersona(A());
        const { matriculaId } = await crearMatriculaDeApoyo(A(), persona.id);
        const llegada = new Date('2026-11-16T23:05:00.000Z');
        const base: Columnas = {
          id: randomUUID(),
          alumno_id: persona.id,
          matricula_id: matriculaId,
          clase_id: e.lunes.id,
          nivel: 'BASICO',
          hora_inicio: '18:00',
          fecha: '2026-11-16',
          llegada_en: llegada,
          registrado_en: llegada,
          metodo: 'QR',
          estado_llegada: 'PUNTUAL',
          registrado_por: e.secretariaA.id,
          clave_idempotencia: randomUUID(),
        };
        return base;
      }

      it.each([
        ['sin matrícula', { matricula_id: null }],
        ['sin matrícula ni clase grupal', { matricula_id: null, clase_id: null }],
        ['sin nivel', { nivel: null }],
        ['sin hora', { hora_inicio: null }],
        ['RECUPERACION sin clase grupal', { tipo: 'RECUPERACION', clase_id: null }],
        ['FUERA_HORARIO sin clase grupal', { tipo: 'FUERA_HORARIO', clase_id: null }],
      ])(
        'una asistencia %s y sin clase particular falla con 23514 (asistencias_particular_coherente)',
        async (_nombre, sobre) => {
          const base = await padres();
          const antes = await instantanea();

          await expect(insertar({ ...base, ...sobre })).rejects.toMatchObject({
            code: '23514',
            constraint: 'asistencias_particular_coherente',
          });

          expect(await instantanea()).toBe(antes);
        },
      );

      it('una NORMAL sin clase grupal, con su nivel y su hora, se acepta (038a, criterio 6)', async () => {
        const base: Columnas = { ...(await padres()), clase_id: null };

        await insertar(base);

        expect((await leerAsistenciasConClase(A())).some((a) => a.id === base['id'])).toBe(true);
      });

      it('con matrícula y clase grupal se acepta (control)', async () => {
        const base = await padres();

        await insertar(base);

        expect((await leerAsistenciasConClase(A())).some((a) => a.id === base['id'])).toBe(true);
      });
    });
  });

  describe('una sola asistencia por clase (asistencias_una_por_clase_particular_key)', () => {
    it('una segunda asistencia de la misma clase REALIZADA falla con 23505 y no queda', async () => {
      const clase = await sembrarClaseRealizada({ e });

      await rechazada(insertar(fila(clase)), '23505', 'asistencias_una_por_clase_particular_key');
    });

    it('dos asistencias de la misma clase en la misma transacción fallan con 23505', async () => {
      const clase = await pagada();

      await rechazada(
        ejecutarTransaccion(rol, contexto(), [
          sqlInsertarAsistenciaDeClase(A(), fila(clase)),
          sqlInsertarAsistenciaDeClase(A(), fila(clase)),
          pasoARealizada(A(), clase.id),
        ]),
        '23505',
        'asistencias_una_por_clase_particular_key',
      );
    });
  });

  describe('la clase es de la academia y de la persona de la asistencia (llave compuesta, 23503)', () => {
    it('la asistencia de una clase de otra academia falla con 23503', async () => {
      const deB = await sembrarClase({ e }, { academia: 'B', estado: 'PAGADA' });
      const propia = await sembrarPersona(A());
      const clase = { ...deB, academiaId: A(), alumnoId: propia.id };

      await rechazada(
        ejecutarTransaccion(rol, contexto(), [
          sqlInsertarAsistenciaDeClase(A(), filaDeAsistenciaDeClase(clase, e.secretariaA.id)),
        ]),
        '23503',
      );
    });

    it('la asistencia de la clase de otra persona de la academia falla con 23503 (la llave lleva al alumno)', async () => {
      const clase = await pagada();
      const otra = await sembrarPersona(A());

      await rechazada(
        ejecutarTransaccion(rol, contexto(), [
          sqlInsertarAsistenciaDeClase(A(), fila(clase, { alumno_id: otra.id })),
          pasoARealizada(A(), clase.id),
        ]),
        '23503',
      );
    });

    it('la asistencia de una clase que no existe falla con 23503', async () => {
      const clase = await pagada();

      await rechazada(
        ejecutarTransaccion(rol, contexto(), [
          sqlInsertarAsistenciaDeClase(A(), fila(clase, { clase_particular_id: randomUUID() })),
        ]),
        '23503',
      );
    });
  });

  describe('la clase REALIZADA y su asistencia concuerdan al confirmar (trigger diferido clases_particulares_asistencia_coherente)', () => {
    it('una clase PAGADA que pasa a REALIZADA sin asistencia falla con 23514 al confirmar y no cambia', async () => {
      const clase = await pagada();
      const antes = await leerClasePorId(A(), clase.id);

      await expect(ejecutarTransaccion(rol, contexto(), [pasoARealizada(A(), clase.id)])).rejects.toMatchObject({
        code: '23514',
      });

      expect(await leerClasePorId(A(), clase.id)).toEqual(antes);
    });

    it('una asistencia de una clase PAGADA que no pasa a REALIZADA falla con 23514 al confirmar y no queda', async () => {
      const clase = await pagada();

      await rechazada(ejecutarTransaccion(rol, contexto(), [sqlInsertarAsistenciaDeClase(A(), fila(clase))]), '23514');

      expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
    });

    it('una asistencia de una clase AUTORIZADA (que no está pagada) falla con 23514 al confirmar', async () => {
      const clase = await sembrarClase({ e }, { estado: 'AUTORIZADA' });

      await rechazada(ejecutarTransaccion(rol, contexto(), [sqlInsertarAsistenciaDeClase(A(), fila(clase))]), '23514');
    });

    it('con SET CONSTRAINTS clases_particulares_asistencia_coherente IMMEDIATE, pasar la clase a REALIZADA sin asistencia falla con 23514 en el mismo UPDATE', async () => {
      const clase = await pagada();

      await expect(
        ejecutarTransaccion(rol, contexto(), [
          { sql: 'SET CONSTRAINTS clases_particulares_asistencia_coherente IMMEDIATE' },
          pasoARealizada(A(), clase.id),
        ]),
      ).rejects.toMatchObject({ code: '23514' });

      expect((await leerClasePorId(A(), clase.id)).estado).toBe('PAGADA');
    });

    it('con SET CONSTRAINTS … IMMEDIATE, la asistencia antes de pasar la clase a REALIZADA falla con 23514 en el mismo INSERT', async () => {
      const clase = await pagada();

      await rechazada(
        ejecutarTransaccion(rol, contexto(), [
          { sql: 'SET CONSTRAINTS clases_particulares_asistencia_coherente IMMEDIATE' },
          sqlInsertarAsistenciaDeClase(A(), fila(clase)),
          pasoARealizada(A(), clase.id),
        ]),
        '23514',
      );
    });
  });
});
