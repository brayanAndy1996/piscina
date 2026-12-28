import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { ejecutarComando } from '../../utilidades/comandos';
import { leerAcademias } from '../../utilidades/datos';
import { type AppCarnet, crearAppCarnet } from '../../utilidades/escenario-carnet';

// Spec 043a, criterio 21 (prueba no protegida): la semilla deja en `delfines` una cuenta con aviso, una bloqueada y una por reactivar, comprobadas por HTTP con el reloj real (la semilla calcula desde hoy), y
// repetirla no las duplica ni las cambia. Los DNI son los de la semilla (inventados); la contraseña inicial es el DNI.

const TIMEOUT = 120_000;
const AVISO = '20000008';
const BLOQUEADA = '20000009';
const POR_REACTIVAR = '20000010';

let ctx: AppCarnet;
let delfinesId: string;

async function ejecutar(consulta: string, parametros: unknown[] = []) {
  const { rows } = await ejecutarComo('propietario', consulta, parametros, { academiaId: delfinesId });
  return rows as Record<string, unknown>[];
}

/** Entra con su DNI y, como la semilla deja el cambio de contraseña obligatorio, lo quita antes para ver su panel. */
async function entrar(dni: string) {
  await ejecutar('UPDATE usuarios SET debe_cambiar_clave = false WHERE academia_id = $1::uuid AND dni = $2', [
    delfinesId,
    dni,
  ]);
  const respuesta = await ctx.http.post('/api/a/delfines/sesion', { usuario: dni, clave: dni });
  expect(respuesta.status, respuesta.texto).toBe(200);
  const cookie = respuesta.headers.get('set-cookie')?.split(';')[0] ?? '';
  return { cookie, usuario: respuesta.body?.['usuario'] as Record<string, unknown> };
}

/** La alumna de la clase recuperable, con el permiso para asistir sin pagar (043b, criterio 39). */
const CON_PERMISO = '20000004';
const permisosDe = (dni: string) =>
  ejecutar(
    `SELECT p.tope::int AS tope, p.usadas::int AS usadas,
            (p.anio * 100 + p.mes = to_char(now() AT TIME ZONE 'America/Lima', 'YYYYMM')::int) AS del_mes_en_curso,
            (SELECT count(*)::int FROM asistencias_sin_pago s
              WHERE s.academia_id = p.academia_id AND s.permiso_id = p.id AND s.avisado_en IS NULL AND s.descontada_en IS NULL) AS por_avisar
       FROM permisos_sin_pago p JOIN alumnos a ON a.academia_id = p.academia_id AND a.id = p.alumno_id
      WHERE p.academia_id = $1::uuid AND a.dni = $2`,
    [delfinesId, dni],
  );

const contar = async (dni: string) =>
  (
    await ejecutar(
      `SELECT (SELECT count(*)::int FROM matriculas m WHERE m.academia_id = a.academia_id AND m.alumno_id = a.id) AS matriculas,
              (SELECT count(*)::int FROM pagos p WHERE p.academia_id = a.academia_id AND p.alumno_id = a.id AND p.estado = 'CONFIRMADO') AS pagos,
              (SELECT count(*)::int FROM bloqueos_cuenta b WHERE b.academia_id = a.academia_id AND b.alumno_id = a.id) AS bloqueos
         FROM alumnos a WHERE a.academia_id = $1::uuid AND a.dni = $2`,
      [delfinesId, dni],
    )
  )[0];

describe('semilla: cuentas de ejemplo de pagos pendientes (043a, criterio 21)', () => {
  beforeAll(async () => {
    await limpiarBase();
    const resultado = ejecutarComando('db:semilla', {});
    expect(resultado.estado, resultado.salida).toBe(0);
    for (const dni of [AVISO, BLOQUEADA, POR_REACTIVAR]) expect(resultado.salida).not.toContain(dni);
    delfinesId = (await leerAcademias()).find((fila) => fila.nombre_corto === 'delfines')!.id;
    ctx = await crearAppCarnet();
    ctx.reloj.fijar(new Date());
  }, TIMEOUT);

  afterAll(async () => {
    await ctx?.app.close();
  });

  it(
    'con aviso: entra sin estar bloqueada y ve que debe renovar',
    async () => {
      const { cookie, usuario } = await entrar(AVISO);

      expect(usuario['cuentaBloqueada']).toBeUndefined();
      const respuesta = await ctx.http.get('/api/mi-cuenta', { cookie });
      expect(respuesta.body).toMatchObject({ estado: 'RENUEVA', pagadoHasta: null, pagoRecibido: false });
    },
    TIMEOUT,
  );

  it(
    'bloqueada: entra, ve solo su cuenta y el panel le responde 403',
    async () => {
      const { cookie, usuario } = await entrar(BLOQUEADA);

      expect(usuario['cuentaBloqueada']).toBe(true);
      const cuenta = await ctx.http.get('/api/mi-cuenta', { cookie });
      expect(cuenta.body).toMatchObject({ estado: 'BLOQUEADA', pagoRecibido: false });
      expect((await ctx.http.get('/api/mi-panel', { cookie })).body).toMatchObject({
        codigo: 'CUENTA_BLOQUEADA_POR_PAGO',
      });
    },
    TIMEOUT,
  );

  it(
    'por reactivar: bloqueada con el pago recibido, sale en «Por reactivar», con su pago en una caja cerrada y cuadrada, y la secretaria la reactiva',
    async () => {
      const { cookie, usuario } = await entrar(POR_REACTIVAR);
      expect(usuario['cuentaBloqueada']).toBe(true);
      const cuenta = await ctx.http.get('/api/mi-cuenta', { cookie });
      expect(cuenta.body).toMatchObject({ estado: 'BLOQUEADA', pagoRecibido: true });

      const secretaria = await entrar('10000002');
      const aparte = await ctx.http.get('/api/mensualidades/aparte', { cookie: secretaria.cookie });
      const porReactivar = (aparte.body?.['porReactivar'] as { alumnos: { alumnoId: string; nombres: string }[] })
        .alumnos;
      expect(porReactivar.map((alumno) => alumno.nombres)).toEqual(['Carla']);
      expect(
        await ejecutar(
          `SELECT c.estado::text AS estado, z.diferencia::text AS diferencia
             FROM pagos p
             JOIN movimientos_caja m ON m.academia_id = p.academia_id AND m.pago_id = p.id
             JOIN cajas c ON c.academia_id = m.academia_id AND c.id = m.caja_id
             JOIN cierres_caja z ON z.academia_id = c.academia_id AND z.caja_id = c.id
             JOIN alumnos a ON a.academia_id = p.academia_id AND a.id = p.alumno_id
            WHERE p.academia_id = $1::uuid AND a.dni = $2`,
          [delfinesId, POR_REACTIVAR],
        ),
      ).toEqual([{ estado: 'CERRADA', diferencia: '0.00' }]);

      const reactivada = await ctx.http.post(
        `/api/alumnos/${porReactivar[0]!.alumnoId}/cuenta/reactivacion`,
        {},
        { cookie: secretaria.cookie },
      );
      expect(reactivada.body).toEqual({ reactivada: true });
      expect((await ctx.http.get('/api/mi-panel', { cookie })).status).toBe(200);
    },
    TIMEOUT,
  );

  it(
    'con permiso (043b): 4 clases del mes en curso, tantas usadas como asistencias por avisar, y repetir la semilla no lo duplica',
    async () => {
      const antes = await permisosDe(CON_PERMISO);
      expect(antes).toHaveLength(1);
      expect(antes[0]).toMatchObject({ tope: 4, del_mes_en_curso: true });
      expect(antes[0]!['usadas']).toBe(antes[0]!['por_avisar']);

      const segunda = ejecutarComando('db:semilla', {});

      expect(segunda.estado, segunda.salida).toBe(0);
      expect(await permisosDe(CON_PERMISO)).toEqual(antes);
    },
    TIMEOUT,
  );

  it(
    'repetir la semilla no duplica matrículas, pagos ni bloqueos, ni vuelve a bloquear a quien se reactivó',
    async () => {
      const antes = await Promise.all([AVISO, BLOQUEADA, POR_REACTIVAR].map(contar));
      expect(antes).toEqual([
        { matriculas: 1, pagos: 0, bloqueos: 0 },
        { matriculas: 1, pagos: 0, bloqueos: 0 },
        { matriculas: 2, pagos: 1, bloqueos: 1 },
      ]);

      const segunda = ejecutarComando('db:semilla', {});

      expect(segunda.estado, segunda.salida).toBe(0);
      expect(await Promise.all([AVISO, BLOQUEADA, POR_REACTIVAR].map(contar))).toEqual(antes);
    },
    TIMEOUT,
  );
});

describe('semilla: la cuenta por reactivar con la secretaria de ejemplo cobrando (043a, criterio 21)', () => {
  beforeAll(limpiarBase);

  it(
    'con su caja abierta no crea la cuenta por reactivar, lo dice y no toca la caja; las otras dos sí se crean',
    async () => {
      const [academia] = (
        await ejecutarComo(
          'propietario',
          `INSERT INTO academias (id, nombre, nombre_corto, estado, creada_en, actualizada_en)
           VALUES (gen_random_uuid(), 'Academia de Natación Los Delfines', 'delfines', 'ACTIVA'::estado_academia, now(), now())
           RETURNING id::text AS id`,
          [],
          { plataforma: true },
        )
      ).rows as { id: string }[];
      delfinesId = academia!.id;
      await ejecutar(
        `INSERT INTO usuarios (id, academia_id, dni, nombres, apellidos, rol, clave_hash, debe_cambiar_clave, estado, version_token, intentos_fallidos, creado_en, actualizado_en)
         VALUES (gen_random_uuid(), $1::uuid, '10000002', 'Lucia', 'Benites Rojas', 'SECRETARIA'::rol_usuario, 'hash-de-prueba', false, 'ACTIVO'::estado_usuario, 0, 0, now(), now())`,
        [delfinesId],
      );
      await ejecutar(
        `INSERT INTO cajas (id, academia_id, fecha, estado, monto_inicial, abierta_por, abierta_en, clave_idempotencia, creado_en, actualizado_en)
         SELECT gen_random_uuid(), academia_id, (now() AT TIME ZONE 'America/Lima')::date, 'ABIERTA'::estado_caja, 10, id, now(), gen_random_uuid(), now(), now()
           FROM usuarios WHERE academia_id = $1::uuid AND dni = '10000002'`,
        [delfinesId],
      );

      const resultado = ejecutarComando('db:semilla', {});

      expect(resultado.estado, resultado.salida).toBe(0);
      expect(resultado.salida).toContain('la secretaria de ejemplo tiene una caja abierta');
      expect(
        await ejecutar('SELECT dni FROM alumnos WHERE academia_id = $1::uuid AND dni = ANY($2::text[]) ORDER BY dni', [
          delfinesId,
          [AVISO, BLOQUEADA, POR_REACTIVAR],
        ]),
      ).toEqual([{ dni: AVISO }, { dni: BLOQUEADA }]);
      expect(
        await ejecutar('SELECT count(*)::int AS n FROM usuarios WHERE academia_id = $1::uuid AND dni = $2', [
          delfinesId,
          POR_REACTIVAR,
        ]),
      ).toEqual([{ n: 0 }]);
      expect(
        await ejecutar("SELECT count(*)::int AS n FROM cajas WHERE academia_id = $1::uuid AND estado = 'ABIERTA'", [
          delfinesId,
        ]),
      ).toEqual([{ n: 1 }]);
    },
    TIMEOUT,
  );

  it(
    'repetirla después de cambiar el DNI de la alumna de la clase recuperable (042) no falla ni la crea otra vez',
    async () => {
      await ejecutar("UPDATE alumnos SET dni = '29999994' WHERE academia_id = $1::uuid AND dni = $2", [
        delfinesId,
        CON_PERMISO,
      ]);

      const resultado = ejecutarComando('db:semilla', {});

      expect(resultado.estado, resultado.salida).toBe(0);
      expect(resultado.salida).toContain('La clase recuperable de ejemplo de delfines ya existía');
      expect(
        await ejecutar('SELECT dni FROM alumnos WHERE academia_id = $1::uuid AND dni = ANY($2)', [
          delfinesId,
          ['29999994', CON_PERMISO],
        ]),
      ).toEqual([{ dni: '29999994' }]);
    },
    TIMEOUT,
  );
});
