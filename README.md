# Educación del Futuro

La aplicación usa un servidor Node.js compartido. Los usuarios, cursos y cambios de contraseña se leen y guardan desde `/api/data`, no desde `localStorage`.

## Ejecutar localmente

```powershell
npm install
npm start
```

Abra `http://localhost:3000`.

## Desplegar en Render

1. Cree un **Web Service** conectado a este repositorio.
2. Configure **Build Command**: `npm install`
3. Configure **Start Command**: `npm start`
4. Cree un **Persistent Disk**.
5. Configure el directorio del disco, por ejemplo: `/var/data`
6. Agregue la variable `DATA_FILE=/var/data/state.json`
7. Desplegue la aplicación.

Sin el disco persistente, Render puede recrear el contenedor y restaurar los datos al iniciar. Cada navegador se autentica contra el mismo servidor y recibe las cuentas creadas por el administrador.
