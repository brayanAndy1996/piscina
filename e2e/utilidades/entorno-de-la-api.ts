// El entorno con el que las E2E arrancan la API: lo usan `playwright.config.ts` y las pruebas que levantan su propia API (035b).

/** El secreto que fijó `playwright.config.ts` en el entorno. */
export function jwtSecretoE2E(): string {
  const secreto = process.env['JWT_SECRETO'];
  if (!secreto) throw new Error('Falta JWT_SECRETO: lo fija e2e/playwright.config.ts.');
  return secreto;
}

/**
 * La API se conecta como el rol aquagestion_app (DATABASE_URL_APP): su usuario y contraseña, sobre la base de pruebas.
 * Sin DATABASE_URL_APP en el .env se usa la credencial de desarrollo inventada de .env.example.
 */
export function urlAppSobrePruebas(baseDatosPruebas: string): string {
  const url = new URL(baseDatosPruebas);
  const app = new URL(
    process.env['DATABASE_URL_APP'] ?? 'postgresql://aquagestion_app:aquagestion_app@127.0.0.1:5432/aquagestion',
  );
  url.username = app.username;
  url.password = app.password;
  return url.toString();
}
