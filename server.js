const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = __dirname;
const port = Number(process.env.PORT || 3000);
if (process.env.RENDER === "true" && !process.env.DATA_FILE) {
    throw new Error("DATA_FILE debe apuntar al disco persistente de Render (por ejemplo, /var/data/state.json).");
}
const dataFile = process.env.DATA_FILE || path.join(root, "data", "state.json");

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

fs.mkdirSync(path.dirname(dataFile), { recursive: true });
if (!fs.existsSync(dataFile)) {
    const previousDataFile = path.join(root, "data", "state.json");
    if (path.resolve(previousDataFile) !== path.resolve(dataFile) && fs.existsSync(previousDataFile)) {
        fs.copyFileSync(previousDataFile, dataFile);
    } else {
        fs.writeFileSync(dataFile, JSON.stringify(defaultState, null, 2));
    }
}

let writeQueue = Promise.resolve();

function writeState(state) {
    const temporaryFile = `${dataFile}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    fs.writeFileSync(temporaryFile, JSON.stringify(state, null, 2));
    fs.renameSync(temporaryFile, dataFile);
}

function queueStateWrite(state) {
    const write = () => writeState(state);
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

function readState() {
    return JSON.parse(fs.readFileSync(dataFile, "utf8"));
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
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8"
};

const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, `http://${request.headers.host}`);

    if (url.pathname === "/api/auth/login" && request.method === "POST") {
        try {
            const credentials = await readRequestJson(request);
            const state = readState();
            const user = state.users.find(item =>
                item.username === String(credentials.username || "").trim()
                && verifyPassword(String(credentials.passwordHash || ""), item.password)
            );

            if (!user) {
                sendJson(response, 401, { error: "Credenciales incorrectas." });
                return;
            }

            if (typeof user.password === "string" && !user.password.startsWith("scrypt$")) {
                user.password = hashPassword(String(credentials.passwordHash));
                await queueStateWrite(state);
            }

            const safeUser = { ...user };
            delete safeUser.password;
            sendJson(response, 200, { ok: true, user: safeUser });
        } catch (error) {
            sendJson(response, 400, { error: error.message });
        }
        return;
    }

    if (url.pathname === "/api/data" && request.method === "GET") {
        try {
            sendJson(response, 200, readState());
        } catch {
            sendJson(response, 500, { error: "No se pudo leer el estado." });
        }
        return;
    }

    if (url.pathname === "/api/data" && request.method === "PUT") {
        try {
            const state = await readRequestJson(request);
            if (!Array.isArray(state.users) || !Array.isArray(state.courses)) {
                sendJson(response, 400, { error: "Formato de datos inválido." });
                return;
            }

            await queueStateWrite(state);
            sendJson(response, 200, { ok: true });
        } catch (error) {
            sendJson(response, 400, { error: error.message });
        }
        return;
    }

    const requestedPath = url.pathname === "/" ? "/index.html" : url.pathname;
    if (!["/index.html", "/app.js", "/styles.css"].includes(requestedPath)) {
        response.writeHead(404).end("Not found");
        return;
    }
    const filePath = path.resolve(root, `.${requestedPath}`);
    if (!filePath.startsWith(root + path.sep)) {
        response.writeHead(403).end("Forbidden");
        return;
    }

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
        response.writeHead(200, { "Content-Type": contentTypes[path.extname(filePath)] || "application/octet-stream" });
        response.end(body);
    });
});

server.listen(port, "0.0.0.0", () => {
    console.log(`Servidor iniciado en el puerto ${port}`);
});
