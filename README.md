# Educación del Futuro

La aplicación usa un servidor Node.js compartido. Los usuarios, cursos y cambios de contraseña se leen y guardan desde `/api/data`, no desde `localStorage`.

## Ejecutar localmente

```powershell
npm install
npm start
```

Abra `http://localhost:3000`.

## Desplegar en Render y conservar datos

1. Cree un **Web Service** conectado a este repositorio.
2. Configure **Build Command**: `npm install`
3. Configure **Start Command**: `npm start`
4. Cree un **Persistent Disk**.
5. Configure el directorio del disco, por ejemplo: `/var/data`
6. Agregue la variable `DATA_FILE=/var/data/state.json`
7. Desplegue la aplicación.

En Render, el servidor se niega a iniciar si falta `DATA_FILE`; así no se guardan datos nuevos en el almacenamiento temporal del contenedor por error. El disco persistente debe estar montado en la ruta indicada y conservarse al desplegar versiones nuevas. No elimine ni reemplace ese disco al actualizar.

Cada navegador se autentica contra el mismo servidor y recibe las cuentas creadas por el administrador. El servidor escribe los cambios de forma atómica para evitar archivos incompletos si se interrumpe una escritura.
