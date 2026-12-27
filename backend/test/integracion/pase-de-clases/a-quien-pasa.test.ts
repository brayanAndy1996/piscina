// spec: 045-clases-extra (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';
import {
  ACCION_RECUPERABLES_ANULADAS,
  ACCION_RECUPERABLES_HABILITADAS,
  anularHabilitacionApi,
  codigoDe,
  contarAuditoriaDeRecuperables,
  cuerpoAnulacionDeRecuperables,
  cuerpoHabilitacion,
  habilitacionDe,
  habilitacionesDe,
  habilitarApi,
  instantaneaSinHabilitaciones,
  leerHabilitaciones,
  resumen,
  sembrarHabilitacion,
} from '../../utilidades/escenario-recuperables';
import { instantaneaTotal } from '../../utilidades/escenario-agenda';
import { IP_RE, type Objeto } from '../../utilidades/inscripciones';
import { auditoriasDe, enLima, type Escenario045, sesiones } from '../clases-extra/utilidades';
import { AHORA_ABRIL, alumnoConMarzoCerrado, cuerpo200, pasar, prepararEscenarioDe045b, VIE30_ABR } from './utilidades';

// Criterio 25 (crítico, D-43 punto 15; reemplaza RN-23 y HU-35): `HABILITAR_CLASES_RECUPERABLES` es de `ADMIN` y `SECRETARIA`: los dos pasan clases y anulan un pase sin usos, con las rutas de la 018a; R13 sigue siendo solo del administrador y muestra quién pasó cada una. Criterio 30 (crítico, RN-22): las auditorías de la 018a, ahora también
// con la secretaria como actor, su IP y el motivo. Los cuatro roles más sin sesión en las dos rutas del pase están en `recuperables/permisos.test.ts` (actualizada por la 045b).

const RUTA_R13 = '/api/reportes/excepciones?desde=2027-04-01&hasta=2027-04-01';

describe('quién pasa las clases al mes siguiente (criterios 25 y 30)', () => {
  let ctx: AppCarnet;
  let esc: Escenario045;

  beforeAll(async () => {
    ctx = await crearAppCarnet();
  });
  beforeEach(async () => {
    esc = await prepararEscenarioDe045b(ctx);
  });
  afterAll(async () => {
    await ctx?.cerrarTodo();
  });

  const A = () => esc.e.A.id;
  const cookies = () => sesiones(ctx, esc, AHORA_ABRIL);

  describe('la secretaria pasa y anula (criterio 25)', () => {
    it('la secretaria pasa 2 clases de marzo: 201, el pase queda a su nombre sobre la matrícula de marzo y no toca matrículas, asistencias, cupos, pagos ni caja', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      const secretaria = cookies().secretaria;
      const antes = await instantaneaSinHabilitaciones(esc);

      const respuesta = await pasar(ctx, secretaria, a.alumnoId, { motivo: 'Viaje familiar' });

      expect(habilitacionDe(respuesta, 201)).toMatchObject({
        mesOrigen: '2027-03',
        cantidad: 2,
        disponibles: 2,
        fechaLimite: VIE30_ABR,
        motivo: 'Viaje familiar',
        autorizadoPor: { nombres: esc.e.secretariaA.nombres, apellidos: esc.e.secretariaA.apellidos },
      });
      expect(await habilitacionesDe(A(), a.alumnoId)).toMatchObject([
        { matricula_origen_id: a.matriculaId, autorizado_por: esc.e.secretariaA.id, cantidad: 2, estado: 'VIGENTE' },
      ]);
      expect(await instantaneaSinHabilitaciones(esc)).toBe(antes);
    });

    it.each([
      ['la secretaria anula el del administrador', 'admin', 'secretaria'],
      ['el administrador anula el de la secretaria', 'secretaria', 'admin'],
      ['la secretaria anula el suyo', 'secretaria', 'secretaria'],
    ] as const)('un pase sin usos: %s; después se puede pasar otra vez', async (_nombre, quienPasa, quienAnula) => {
      const a = await alumnoConMarzoCerrado(esc);
      const pase = habilitacionDe(await pasar(ctx, cookies()[quienPasa], a.alumnoId), 201);

      const anulacion = await anularHabilitacionApi(ctx, cookies()[quienAnula], pase.id);
      const deNuevo = await pasar(ctx, cookies().secretaria, a.alumnoId, { cantidad: 3 });

      expect(habilitacionDe(anulacion, 200).estadoVisible).toBe('ANULADA');
      expect(habilitacionDe(deNuevo, 201).cantidad).toBe(3);
      expect((await habilitacionesDe(A(), a.alumnoId)).map((fila) => fila.estado).sort()).toEqual([
        'ANULADA',
        'VIGENTE',
      ]);
    });

    it('la secretaria no anula un pase con una clase usada: 409 RECUPERABLES_CON_USO, sin escribir', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      const pase = await sembrarHabilitacion(esc, {
        alumnoId: a.alumnoId,
        matriculaOrigenId: a.matriculaId,
        usadas: 1,
        fechaLimite: VIE30_ABR,
        autorizadoEn: enLima('2027-04-01', '09:00'),
      });
      const secretaria = cookies().secretaria;
      const antes = await instantaneaTotal(esc);

      const respuesta = await anularHabilitacionApi(ctx, secretaria, pase.id);

      expect(resumen(respuesta)).toEqual([409, 'RECUPERABLES_CON_USO']);
      expect(await instantaneaTotal(esc)).toBe(antes);
    });
  });

  describe('R13 sigue siendo del administrador (criterio 25)', () => {
    it('R13 muestra que la pasó la secretaria, con su motivo; la secretaria recibe 403 en R13', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      habilitacionDe(await pasar(ctx, cookies().secretaria, a.alumnoId, { motivo: 'Viaje familiar' }), 201);

      const delAdmin = await ctx.http.get(RUTA_R13, { cookie: cookies().admin });
      const deLaSecretaria = await ctx.http.get(RUTA_R13, { cookie: cookies().secretaria });

      const excepciones = cuerpo200(delAdmin)['excepciones'] as Objeto[];
      expect(excepciones.filter((fila) => fila['tipo'] === 'RECUPERABLE')).toMatchObject([
        {
          motivo: 'Viaje familiar',
          registradoPor: { nombres: esc.e.secretariaA.nombres, apellidos: esc.e.secretariaA.apellidos },
        },
      ]);
      expect(resumen(deLaSecretaria)).toEqual([403, 'SIN_PERMISO']);
    });
  });

  describe('aislamiento del pase de la secretaria (criterio 25, D-23)', () => {
    it('la secretaria de A no pasa clases a un alumno de B ni anula un pase de B: el mismo 404 que lo que no existe, sin escribir; la de B sí', async () => {
      const deB = await alumnoConMarzoCerrado(esc, { academia: 'B' });
      const deBConPase = await alumnoConMarzoCerrado(esc, { academia: 'B' });
      const paseB = habilitacionDe(await pasar(ctx, cookies().secretariaB, deBConPase.alumnoId), 201);
      const secretariaA = cookies().secretaria;
      const antes = await instantaneaTotal(esc);

      const pasarAjeno = await pasar(ctx, secretariaA, deB.alumnoId);
      const pasarNada = await pasar(ctx, secretariaA, randomUUID());
      const anularAjeno = await anularHabilitacionApi(ctx, secretariaA, paseB.id);
      const anularNada = await anularHabilitacionApi(ctx, secretariaA, randomUUID());

      expect(resumen(pasarAjeno)).toEqual([404, 'NO_ENCONTRADO']);
      expect(pasarAjeno.body).toEqual(pasarNada.body);
      expect(resumen(anularAjeno)).toEqual([404, 'NO_ENCONTRADO']);
      expect(anularAjeno.body).toEqual(anularNada.body);
      expect(await instantaneaTotal(esc)).toBe(antes);

      const enB = await pasar(ctx, cookies().secretariaB, deB.alumnoId);
      expect(habilitacionDe(enB, 201).cantidad).toBe(2);
      expect(await leerHabilitaciones(A())).toEqual([]);
    });

    it('un pedido con ?academiaId= de B pasa en A; con academiaId en el cuerpo, 400 y no escribe', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      const secretaria = cookies().secretaria;

      const conCampoDeMas = await habilitarApi(
        ctx,
        secretaria,
        a.alumnoId,
        cuerpoHabilitacion({ fechaLimite: VIE30_ABR, academiaId: esc.e.B.id }),
      );
      const conConsulta = await ctx.http.post(
        `/api/alumnos/${a.alumnoId}/clases-recuperables?academiaId=${esc.e.B.id}`,
        cuerpoHabilitacion({ fechaLimite: VIE30_ABR }),
        { cookie: secretaria },
      );

      expect(resumen(conCampoDeMas)).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(conConsulta.status, conConsulta.texto).toBe(201);
      expect(await leerHabilitaciones(A())).toHaveLength(1);
      expect(await leerHabilitaciones(esc.e.B.id)).toEqual([]);
    });
  });

  describe('auditoría con la secretaria como actor (criterio 30)', () => {
    it('pasar deja una fila con la secretaria, su IP, el motivo y la entidad, sin DNI; un reintento (200) no audita otra vez', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      const secretaria = cookies().secretaria;
      const cuerpo = cuerpoHabilitacion({ cantidad: 2, fechaLimite: VIE30_ABR, motivo: 'Viaje familiar' });

      const pase = habilitacionDe(await habilitarApi(ctx, secretaria, a.alumnoId, cuerpo), 201);
      const reintento = await habilitarApi(ctx, secretaria, a.alumnoId, { ...cuerpo });

      expect(habilitacionDe(reintento, 200)).toEqual(pase);
      const filas = await auditoriasDe(A(), ACCION_RECUPERABLES_HABILITADAS);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        entidad: 'clase_recuperable',
        entidad_id: pase.id,
        actor_tipo: 'USUARIO',
        actor_id: esc.e.secretariaA.id,
        motivo: 'Viaje familiar',
      });
      expect(filas[0]?.ip).toMatch(IP_RE);
      expect(JSON.stringify(filas[0])).not.toContain(a.dni);
      expect(await contarAuditoriaDeRecuperables(A())).toBe(1);
    });

    it('anular deja una fila con la secretaria, su IP y el motivo de la anulación; anular otra vez no audita', async () => {
      const a = await alumnoConMarzoCerrado(esc);
      const pase = habilitacionDe(await pasar(ctx, cookies().admin, a.alumnoId), 201);
      const secretaria = cookies().secretaria;
      const cuerpo = cuerpoAnulacionDeRecuperables({ motivo: 'Me equivoqué de alumno' });

      const primera = await anularHabilitacionApi(ctx, secretaria, pase.id, cuerpo);
      const segunda = await anularHabilitacionApi(ctx, secretaria, pase.id, cuerpo);

      expect([primera.status, segunda.status], primera.texto).toEqual([200, 200]);
      const filas = await auditoriasDe(A(), ACCION_RECUPERABLES_ANULADAS);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({
        entidad: 'clase_recuperable',
        entidad_id: pase.id,
        actor_tipo: 'USUARIO',
        actor_id: esc.e.secretariaA.id,
        motivo: 'Me equivoqué de alumno',
      });
      expect(filas[0]?.ip).toMatch(IP_RE);
      expect(JSON.stringify(filas[0])).not.toContain(a.dni);
    });

    it('un rechazo de la secretaria (409 y 400) no audita ni escribe', async () => {
      const a = await alumnoConMarzoCerrado(esc);

      const deMas = await pasar(ctx, cookies().secretaria, a.alumnoId, { cantidad: 4 });
      const sinMotivo = await pasar(ctx, cookies().secretaria, a.alumnoId, { motivo: undefined });

      expect([deMas.status, codigoDe(deMas)]).toEqual([409, 'CANTIDAD_MAYOR_QUE_NO_USADAS']);
      expect([sinMotivo.status, codigoDe(sinMotivo)]).toEqual([400, 'SOLICITUD_INVALIDA']);
      expect(await leerHabilitaciones(A())).toEqual([]);
      expect(await contarAuditoriaDeRecuperables(A())).toBe(0);
    });
  });
});
