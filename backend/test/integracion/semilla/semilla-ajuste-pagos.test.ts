// Actualizada por la 039b (spec 039-cobro, criterios 15 y 17, aprobada por Bryan): el ajuste editado es el del cobro. No cambia lo que se comprueba.
import { beforeEach, describe, expect, it } from 'vitest';
import { ejecutarComo, limpiarBase } from '../../utilidades/base-datos';
import { ejecutarComando } from '../../utilidades/comandos';
import { leerAcademias } from '../../utilidades/datos';
import { leerAlumnos, leerMatriculas } from '../../utilidades/inscripciones';

// Spec 007, criterio 57 (parte de la 007a; tarea T24; prueba no protegida): la semilla deja en `delfines` un ajuste de monto con su motivo
// en la solicitud de ejemplo del DNI 20000001; repetirla no lo duplica ni pisa un ajuste editado; `tiburones` queda sin pagos (el Yape pendiente
// de la 007b está en otra solicitud: ver `semilla-pago-007b.test.ts`). Desde la 039a (criterio 14) la semilla trae además una renovación con rebaja,
// la de la alumna de ejemplo sin entrenador (DNI 20000005), cobrada en efectivo: es el único pago confirmado.
// Desde la 043a (criterio 21), además, el de la cuenta de ejemplo por reactivar (`semilla-cuentas.test.ts`): son dos pagos confirmados.

const TIMEOUT = 120_000;
const VARIABLES = {
  SUPERADMIN_CORREO: 'superadmin@aquagestion.test',
  SUPERADMIN_NOMBRE: 'Superadmin de desarrollo',
  SUPERADMIN_CLAVE: 'clave-de-desarrollo-123',
};
const DNI_CON_AJUSTE = '20000001';
const MOTIVO_DE_EJEMPLO = 'Descuento de ejemplo autorizado por la dirección';
const RENOVACION_CON_REBAJA = {
  dni: '20000005',
  monto: '100.00',
  motivo: 'Rebaja de ejemplo por hermanos',
  estado: 'VIGENTE',
};

async function idDe(nombreCorto: string): Promise<string> {
  const academia = (await leerAcademias()).find((fila) => fila.nombre_corto === nombreCorto);
  if (!academia) throw new Error(`Falta la academia ${nombreCorto}.`);
  return academia.id;
}

async function contarPagos(academiaId: string): Promise<number> {
  const { rows } = await ejecutarComo(
    'propietario',
    `SELECT count(*)::int AS n FROM pagos WHERE academia_id = $1::uuid AND estado <> 'PENDIENTE_VERIFICACION'::estado_pago`,
    [academiaId],
    { academiaId },
  );
  return (rows[0] as { n: number }).n;
}

async function matriculasConAjuste(academiaId: string) {
  const alumnos = await leerAlumnos(academiaId);
  const matriculas = await leerMatriculas(academiaId);
  return matriculas
    .filter((matricula) => matricula.monto_ajustado !== null)
    .map((matricula) => ({
      dni: alumnos.find((alumno) => alumno.id === matricula.alumno_id)?.dni,
      monto: matricula.monto_ajustado,
      motivo: matricula.motivo_ajuste,
      estado: matricula.estado,
    }))
    .sort((a, b) => String(a.dni).localeCompare(String(b.dni)));
}

describe('semilla: ajustes de ejemplo y pagos (criterio 57, 007a; 039, criterio 14)', () => {
  beforeEach(limpiarBase);

  it(
    'delfines queda con el ajuste de ejemplo de la solicitud y con la renovación con rebaja; tiburones sin pagos',
    async () => {
      const resultado = ejecutarComando('db:semilla', VARIABLES);

      expect(resultado.estado, resultado.salida).toBe(0);
      const delfinesId = await idDe('delfines');
      expect(await matriculasConAjuste(delfinesId)).toEqual([
        { dni: DNI_CON_AJUSTE, monto: '60.00', motivo: MOTIVO_DE_EJEMPLO, estado: 'RESERVADA' },
        RENOVACION_CON_REBAJA,
      ]);
      expect(await contarPagos(delfinesId), 'los de la renovación con rebaja y de la cuenta por reactivar').toBe(2);
      const tiburonesId = await idDe('tiburones');
      expect(await contarPagos(tiburonesId), 'tiburones queda sin pagos').toBe(0);
      const { rows } = await ejecutarComo(
        'propietario',
        'SELECT count(*)::int AS n FROM pagos WHERE academia_id = $1::uuid',
        [tiburonesId],
        { academiaId: tiburonesId },
      );
      expect((rows[0] as { n: number }).n, 'tiburones queda sin ningún pago').toBe(0);
      expect(await matriculasConAjuste(tiburonesId)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'repetir la semilla no duplica el ajuste ni pisa un ajuste editado',
    async () => {
      expect(ejecutarComando('db:semilla', VARIABLES).estado).toBe(0);
      const delfinesId = await idDe('delfines');
      const sinEditar = await matriculasConAjuste(delfinesId);
      const segunda = ejecutarComando('db:semilla', VARIABLES);
      expect(segunda.estado, segunda.salida).toBe(0);
      expect(await matriculasConAjuste(delfinesId)).toEqual(sinEditar);

      // El administrador edita el ajuste: la semilla no lo vuelve a pisar.
      await ejecutarComo(
        'propietario',
        `UPDATE cobros m SET monto_ajustado = 70::numeric(10,2), motivo_ajuste = 'Ajuste editado por el administrador', ajustado_por = (SELECT id FROM usuarios WHERE academia_id = m.academia_id AND rol = 'ADMIN' ORDER BY creado_en, id LIMIT 1), ajustado_en = now()
           FROM alumnos a
          WHERE m.academia_id = $1::uuid AND a.academia_id = m.academia_id AND a.id = m.alumno_id AND a.dni = $2`,
        [delfinesId, DNI_CON_AJUSTE],
        { academiaId: delfinesId },
      );
      const tercera = ejecutarComando('db:semilla', VARIABLES);

      expect(tercera.estado, tercera.salida).toBe(0);
      expect(await matriculasConAjuste(delfinesId)).toEqual([
        { dni: DNI_CON_AJUSTE, monto: '70.00', motivo: 'Ajuste editado por el administrador', estado: 'RESERVADA' },
        RENOVACION_CON_REBAJA,
      ]);
      expect(await contarPagos(delfinesId)).toBe(2);
    },
    TIMEOUT,
  );
});
