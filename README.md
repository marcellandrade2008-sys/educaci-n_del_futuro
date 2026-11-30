# Educación del Futuro

La aplicación guarda usuarios, credenciales, cursos y asignaciones en PostgreSQL mediante Neon. Render no necesita un disco persistente.

## Ejecutar localmente

1. Cree una base de datos PostgreSQL en Neon.
2. Copie la URL de conexión de Neon a la variable de entorno `DATABASE_URL`. En PowerShell:

   ```powershell
   $env:DATABASE_URL="postgresql://usuario:contraseña@host/base?sslmode=require"
   npm install
   npm start
   ```

3. Abra `http://localhost:3000`.

El servidor crea las tablas e índices automáticamente. En la primera inicialización, si las tablas están vacías, importa `data/state.json` cuando ese archivo esté disponible; de lo contrario, crea los usuarios y cursos iniciales.

## Desplegar en Render

1. Configure el servicio como **Web Service** con este repositorio.
2. Use **Build Command** `npm install` y **Start Command** `npm start`.
3. En **Environment**, cree la variable `DATABASE_URL` y pegue la URL de conexión de Neon. Use la URL recomendada por Neon y asegúrese de que incluya SSL.
4. Despliegue la aplicación.

No agregue la URL de conexión al código ni la suba al repositorio. El archivo `.env.example` solo muestra el nombre de la variable; en Render debe configurarse como variable de entorno.

## Persistencia y migración

Las cuentas nuevas, contraseñas, cursos y asignaciones se guardan en PostgreSQL en una transacción. Si existe el archivo antiguo `data/state.json` al inicializar una base vacía, sus registros se importan una sola vez; una base ya inicializada no se reemplaza en despliegues posteriores.

Al crear un estudiante o cambiar su selección de materias, debe tener entre 2 y 4. Las inscripciones anteriores se conservan; el administrador puede corregirlas gradualmente.
