const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");

const root = __dirname;
const port = Number(process.env.PORT || 3000);
if (!process.env.DATABASE_URL) {
    throw new Error("Falta DATABASE_URL. Configura la URL de conexión de Neon.");
}

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
});

pool.on("error", error => {
    console.error("Error inesperado en el pool de PostgreSQL:", error);
});

const defaultState = {
    users: [
        { id: 1, username: "admin", password: "MTIzNF9FRFVfRlVUVVJP", role: "admin", name: "Administrador General" },
        { id: 2, username: "profe1", password: "MTIzNF9FRFVfRlVUVVJP", role: "teacher", name: "Prof. Roberto Méndez" },
        { id: 3, username: "est1", password: "MTIzNF9FRFVfRlVUVVJP", role: "student", name: "Ana Gómez", courseId: 1, grade: 9.2 },
        { id: 4, username: "est2", password: "MTIzNF9FRFVfRlVUVVJP", role: "student", name: "Carlos Ruiz", courseId: 2, grade: 6.5 }
    ],
    courses: [
        { id: 1, name: "Calidad de Software", schedule: "Lunes y Miércoles 08:00 - 10:00" },
        { id: 2, name: "Base de Datos Avanzadas", schedule: "Martes y Jueves 10:00 - 12:00" }
    ]
};

const legacyStateFile = path.join(root, "data", "state.json");
let writeQueue = Promise.resolve();

function validateState(state) {
    if (!state || !Array.isArray(state.users) || !Array.isArray(state.courses)) {
        throw new Error("Formato de datos inválido.");
    }

    for (const user of state.users) {
        if (!user || !Number.isSafeInteger(Number(user.id)) || Number(user.id) < 1
            || typeof user.username !== "string"
            || typeof user.password !== "string"
            || !["admin", "teacher", "student"].includes(user.role)
            || typeof user.name !== "string") {
            throw new Error("Hay un usuario con datos incompletos o inválidos.");
        }
    }

    for (const course of state.courses) {
        if (!course || !Number.isSafeInteger(Number(course.id)) || Number(course.id) < 1
            || typeof course.name !== "string"
            || typeof course.schedule !== "string") {
            throw new Error("Hay una materia con datos incompletos o inválidos.");
        }
    }
}

function readLegacyState() {
    if (!fs.existsSync(legacyStateFile)) return defaultState;

    const state = JSON.parse(fs.readFileSync(legacyStateFile, "utf8"));
    validateState(state);
    console.log("Se importarán los usuarios y materias del state.json anterior a PostgreSQL.");
    return state;
}

async function replaceState(client, state) {
    validateState(state);
    await client.query("BEGIN");
    try {
        await client.query("DELETE FROM edu_courses");
        await client.query("DELETE FROM edu_users");

        for (const user of state.users) {
            await client.query(
                `INSERT INTO edu_users (id, username, password, role, course_id, grade, user_data)
                 VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
                [
                    String(user.id),
                    user.username,
                    user.password,
                    user.role,
                    user.courseId == null ? null : String(user.courseId),
                    user.grade == null ? null : user.grade,
                    JSON.stringify(user)
                ]
            );
        }

        for (const course of state.courses) {
            const teacherId = course.teacherId == null ? null : String(course.teacherId);
            await client.query(
                `INSERT INTO edu_courses (id, teacher_id, course_data)
                 VALUES ($1, $2, $3::jsonb)`,
                [String(course.id), teacherId, JSON.stringify(course)]
            );
        }

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    }
}

async function initializeDatabase() {
    const client = await pool.connect();
    try {
        await client.query(`
            CREATE TABLE IF NOT EXISTS edu_users (
                id BIGINT PRIMARY KEY,
                username TEXT NOT NULL UNIQUE,
                password TEXT NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'student')),
                course_id BIGINT,
                grade DOUBLE PRECISION,
                user_data JSONB NOT NULL
            )
        `);
        await client.query(`
            CREATE TABLE IF NOT EXISTS edu_courses (
                id BIGINT PRIMARY KEY,
                teacher_id BIGINT,
                course_data JSONB NOT NULL
            )
        `);
        await client.query("CREATE INDEX IF NOT EXISTS edu_users_role_idx ON edu_users (role)");

        await client.query("SELECT pg_advisory_lock($1)", [904202611]);
        try {
            const counts = await client.query(`
                SELECT
                    (SELECT COUNT(*) FROM edu_users) AS user_count,
                    (SELECT COUNT(*) FROM edu_courses) AS course_count
            `);
            const { user_count: userCount, course_count: courseCount } = counts.rows[0];
            if (Number(userCount) === 0 && Number(courseCount) === 0) {
                await replaceState(client, readLegacyState());
            }
        } finally {
            await client.query("SELECT pg_advisory_unlock($1)", [904202611]);
        }
    } finally {
        client.release();
    }
}

async function readState() {
    const [users, courses] = await Promise.all([
        pool.query("SELECT user_data FROM edu_users ORDER BY id"),
        pool.query("SELECT course_data FROM edu_courses ORDER BY id")
    ]);
    return {
        users: users.rows.map(row => row.user_data),
        courses: courses.rows.map(row => row.course_data)
    };
}

async function persistState(state) {
    const client = await pool.connect();
    try {
        await replaceState(client, state);
    } finally {
        client.release();
    }
}

function queueStateWrite(state) {
    const write = () => persistState(state);
    writeQueue = writeQueue.then(write, write);
    return writeQueue;
}

function hashPassword(passwordHash) {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(passwordHash, salt, 64).toString("hex");
    return `scrypt$${salt}$${derived}`;
}

function verifyPassword(passwordHash, storedPassword) {
    if (typeof storedPassword !== "string") return false;
    if (!storedPassword.startsWith("scrypt$")) return storedPassword === passwordHash;

    const parts = storedPassword.split("$");
    if (parts.length !== 3) return false;
    const derived = Buffer.from(parts[2], "hex");
    const candidate = crypto.scryptSync(passwordHash, parts[1], 64);
    return derived.length === candidate.length
        && crypto.timingSafeEqual(derived, candidate);
}

function sendJson(response, status, value) {
    response.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
    });
    response.end(JSON.stringify(value));
}

function readRequestJson(request) {
    return new Promise((resolve, reject) => {
        let body = "";
        request.on("data", chunk => {
            body += chunk;
            if (body.length > 2_000_000) {
                reject(new Error("Payload demasiado grande."));
                request.destroy();
            }
        });
        request.on("end", () => {
            try {
                resolve(JSON.parse(body || "{}"));
            } catch {
                reject(new Error("JSON inválido."));
            }
        });
    });
}

const contentTypes = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8"
};

const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, `http://${request.headers.host}`);

    if (url.pathname === "/api/auth/login" && request.method === "POST") {
        try {
            const credentials = await readRequestJson(request);
            const result = await pool.query(
                "SELECT user_data FROM edu_users WHERE username = $1",
                [String(credentials.username || "").trim()]
            );
            const user = result.rows.length ? result.rows[0].user_data : null;
            if (!user || !verifyPassword(String(credentials.passwordHash || ""), user.password)) {
                sendJson(response, 401, { error: "Credenciales incorrectas." });
                return;
            }

            if (!user.password.startsWith("scrypt$")) {
                user.password = hashPassword(String(credentials.passwordHash));
                await pool.query(
                    `UPDATE edu_users
                     SET password = $1, user_data = $2::jsonb
                     WHERE id = $3`,
                    [user.password, JSON.stringify(user), String(user.id)]
                );
            }

            const safeUser = { ...user };
            delete safeUser.password;
            sendJson(response, 200, { ok: true, user: safeUser });
        } catch (error) {
            console.error("Error al autenticar usuario:", error);
            sendJson(response, 500, { error: "No se pudo completar el inicio de sesión." });
        }
        return;
    }

    if (url.pathname === "/api/data" && request.method === "GET") {
        try {
            sendJson(response, 200, await readState());
        } catch (error) {
            console.error("Error al leer los datos de PostgreSQL:", error);
            sendJson(response, 500, { error: "No se pudieron leer los datos." });
        }
        return;
    }

    if (url.pathname === "/api/data" && request.method === "PUT") {
        let state;
        try {
            state = await readRequestJson(request);
            validateState(state);
        } catch (error) {
            sendJson(response, 400, { error: error.message });
            return;
        }

        try {
            await queueStateWrite(state);
            sendJson(response, 200, { ok: true });
        } catch (error) {
            console.error("Error al guardar los datos en PostgreSQL:", error);
            sendJson(response, 500, { error: "No se pudieron guardar los datos." });
        }
        return;
    }

    const requestedPath = url.pathname === "/" ? "/index.html" : url.pathname;
    if (!["/index.html", "/app.js", "/styles.css"].includes(requestedPath)) {
        response.writeHead(404).end("Not found");
        return;
    }
    const filePath = path.resolve(root, `.${requestedPath}`);
    fs.readFile(filePath, (error, content) => {
        if (error) {
            response.writeHead(error.code === "ENOENT" ? 404 : 500).end("Not found");
            return;
        }
        let body = content;
        if (path.extname(filePath) === ".html") {
            const placeholder = '<div id="role-panel"></div>';
            if (content.includes(placeholder)) {
                const roleViews = ["admin", "teacher", "student"]
                    .map(role => fs.readFileSync(path.join(root, "views", `${role}.html`), "utf8"))
                    .join("\n");
                body = content.toString("utf8").replace(placeholder, roleViews);
            }
        }
        response.writeHead(200, {
            "Content-Type": contentTypes[path.extname(filePath)] || "application/octet-stream"
        });
        response.end(body);
    });
});

initializeDatabase()
    .then(() => {
        server.listen(port, "0.0.0.0", () => {
            console.log(`Servidor iniciado en el puerto ${port} con PostgreSQL.`);
        });
    })
    .catch(error => {
        console.error("No se pudo inicializar PostgreSQL:", error);
        process.exitCode = 1;
    });
