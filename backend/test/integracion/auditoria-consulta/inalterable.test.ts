// spec: 036-auditoria-avanzada (pruebas protegidas)
import { randomUUID } from 'node:crypto';
import { RequestMethod } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conTransaccionRevertida, ejecutarComo, type Contexto, type RolPruebas } from '../../utilidades/base-datos';
import { type AppReportes } from '../../utilidades/reportes';
import { rutasRegistradas } from '../../utilidades/usuarios';
import {
  cerrarApp036,
  cookieDe,
  crearApp036,
  crearEscenario036,
  type Escenario036,
  exigirRutas036,
  RUTA_AUDITORIA,
  sembrar,
} from './utilidades';

// Criterio 1 (crítico; D-42 punto 6, RN-22): el registro no se cambia ni se borra. Como app, 42501 (como hoy); como dueño de las tablas, 23514 por un
// disparador nuevo, en `auditoria`, `auditoria_plataforma` y `cambios_datos_alumno`. Insertar sigue igual. La API no tiene ninguna ruta que escriba.

const TABLAS = ['auditoria', 'auditoria_plataforma', 'cambios_datos_alumno'] as const;
type Tabla = (typeof TABLAS)[number];

const SENTENCIAS: Record<Tabla, string[]> = {
  auditoria: [
    "UPDATE auditoria SET accion = 'OTRA_COSA'",
    'UPDATE auditoria SET accion = accion',
    "UPDATE auditoria SET fecha_hora = fecha_hora - interval '1 day'",
    'UPDATE auditoria SET actor_id = NULL',
    "UPDATE auditoria SET datos_despues = '{}'::jsonb",
    'UPDATE auditoria SET motivo = NULL, ip = NULL',
    'DELETE FROM auditoria',
  ],
  auditoria_plataforma: [
    "UPDATE auditoria_plataforma SET accion = 'OTRA_COSA'",
    "UPDATE auditoria_plataforma SET datos_antes = '{}'::jsonb",
    'DELETE FROM auditoria_plataforma',
  ],
  cambios_datos_alumno: [
    "UPDATE cambios_datos_alumno SET valores_antes = '{}'::jsonb",
    'UPDATE cambios_datos_alumno SET creado_en = now()',
    'DELETE FROM cambios_datos_alumno',
  ],
};

let academiaId = '';
let registroId = '';
let plataformaId = '';
let cambioId = '';

const contexto = (tabla: Tabla): Contexto => (tabla === 'auditoria_plataforma' ? { plataforma: true } : { academiaId });

const foto = async (tabla: Tabla): Promise<string> => {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id), '[]')::text AS f FROM ${tabla} t`,
    [],
    contexto(tabla),
  );
  return (rows[0] as { f: string }).f;
};

async function sembrarFilas(e: Escenario036): Promise<void> {
  academiaId = e.A.id;
  registroId = await sembrar({
    academiaId,
    accion: 'CAJA_ABIERTA',
    actorId: e.adminA.id,
    despues: { fecha: '2027-03-08' },
  });
  plataformaId = randomUUID();
  await ejecutarComo(
    'propietario',
    `INSERT INTO auditoria_plataforma (id, fecha_hora, actor_tipo, accion, entidad) VALUES ($1::uuid, now(), 'SISTEMA', 'PRUEBA_036', 'prueba')`,
    [plataformaId],
    { plataforma: true },
  );
  cambioId = randomUUID();
  const alumnoId = e.x.alumnoId;
  const auditoriaId = await sembrar({
    academiaId,
    accion: 'ALUMNO_DATOS_EDITADOS',
    entidad: 'alumno',
    entidadId: alumnoId,
  });
  await ejecutarComo(
    'propietario',
    `INSERT INTO cambios_datos_alumno (id, academia_id, auditoria_id, alumno_id, valores_antes, valores_despues, creado_en)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, '{"alumno.direccion": null}', '{"alumno.direccion": "Jr. Uno 1"}', now())`,
    [cambioId, academiaId, auditoriaId, alumnoId],
    { academiaId },
  );
}

let ctx: AppReportes | undefined;
let e: Escenario036;

beforeAll(async () => {
  ctx = await crearApp036();
});
afterAll(async () => {
  await cerrarApp036(ctx);
});
beforeEach(async () => {
  e = await crearEscenario036();
  await sembrarFilas(e);
});

/**
 * El código con el que falla la sentencia, en una transacción que se revierte. `cambios_datos_alumno` no tiene política de `UPDATE` ni `DELETE`: un dueño
 * que no es superusuario no ve las filas y la sentencia no toca ninguna. Para probar el disparador en cualquier entorno, como dueño se abre una política
 * provisional dentro de la misma transacción (que se revierte).
 */
async function codigoDelError(rol: RolPruebas, tabla: Tabla, sentencia: string): Promise<string> {
  return conTransaccionRevertida(rol, contexto(tabla), async (cliente) => {
    if (rol === 'propietario' && tabla === 'cambios_datos_alumno') {
      await cliente.query(`CREATE POLICY zz_solo_de_la_prueba ON ${tabla} FOR ALL USING (true) WITH CHECK (true)`);
    }
    try {
      const resultado = await cliente.query(sentencia);
      return `sin error (${resultado.rowCount ?? 0} filas)`;
    } catch (error) {
      return (error as { code?: string }).code ?? 'sin código';
    }
  });
}

describe('criterio 1: nadie cambia ni borra el registro', () => {
  it.each(TABLAS)('%s: como app, cambiar o borrar falla con 42501', async (tabla) => {
    for (const sentencia of SENTENCIAS[tabla]) {
      expect(await codigoDelError('app', tabla, sentencia), sentencia).toBe('42501');
    }
  });

  it.each(TABLAS)('%s: como dueño de las tablas, cambiar o borrar falla con 23514 y nada cambia', async (tabla) => {
    const antes = await foto(tabla);
    for (const sentencia of SENTENCIAS[tabla]) {
      expect(await codigoDelError('propietario', tabla, sentencia), sentencia).toBe('23514');
      // Y confirmada de verdad, sin la política provisional: o falla igual o no alcanza ninguna fila.
      const hecho = await ejecutarComo('propietario', sentencia, [], contexto(tabla)).then(
        (resultado) => String(resultado.rowCount ?? 0),
        (error: unknown) => (error as { code?: string }).code,
      );
      expect(['0', '23514'], sentencia).toContain(hecho);
    }
    expect(await foto(tabla)).toBe(antes);
  });

  it('como dueño, tampoco un INSERT ... ON CONFLICT DO UPDATE cambia una fila', async () => {
    const antes = await foto('auditoria');
    await expect(
      ejecutarComo(
        'propietario',
        `INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, accion, entidad)
         VALUES ($1::uuid, $2::uuid, now(), 'SISTEMA', 'OTRA_COSA', 'prueba')
         ON CONFLICT (id) DO UPDATE SET accion = EXCLUDED.accion`,
        [registroId, academiaId],
        { academiaId },
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect(await foto('auditoria')).toBe(antes);
  });

  it('el error del disparador no lleva datos de la fila', async () => {
    const error = await ejecutarComo(
      'propietario',
      "UPDATE auditoria SET motivo = 'x' WHERE id = $1::uuid",
      [registroId],
      {
        academiaId,
      },
    ).then(
      () => null,
      (causa: unknown) => causa as { code?: string; message: string; detail?: string },
    );
    expect(error?.code).toBe('23514');
    expect(`${error?.message} ${error?.detail ?? ''}`).not.toMatch(/CAJA_ABIERTA|2027|192\.0\.2/);
  });

  it('insertar sigue funcionando como app y como dueño', async () => {
    for (const rol of ['app', 'propietario'] as const) {
      await ejecutarComo(
        rol,
        `INSERT INTO auditoria (id, academia_id, fecha_hora, actor_tipo, accion, entidad)
         VALUES ($1::uuid, $2::uuid, now(), 'SISTEMA', 'PRUEBA_036', 'prueba')`,
        [randomUUID(), academiaId],
        { academiaId },
      );
    }
  });

  it('POST, PUT, PATCH y DELETE en /api/auditoria y lo que cuelga de ella son 404 y no cambian nada; no hay ninguna ruta de escritura', async () => {
    const app = ctx!;
    exigirRutas036(app.app);
    const escrituras = rutasRegistradas(app.app).filter(
      ([metodo, ruta]) => metodo !== 'GET' && /^\/api\/auditoria(\/|$)/.test(ruta),
    );
    expect(escrituras).toEqual([]);

    const antes = await foto('auditoria');
    const admin = cookieDe(e.adminA);
    for (const metodo of [RequestMethod.POST, RequestMethod.PUT, RequestMethod.PATCH, RequestMethod.DELETE]) {
      for (const ruta of [RUTA_AUDITORIA, `${RUTA_AUDITORIA}/${registroId}`, `${RUTA_AUDITORIA}/opciones`]) {
        const respuesta = await app.http.enviar(RequestMethod[metodo], ruta, admin, {});
        expect(respuesta.status, `${RequestMethod[metodo]} ${ruta}: ${respuesta.texto}`).toBe(404);
      }
    }
    expect(await foto('auditoria')).toBe(antes);
  });
});
