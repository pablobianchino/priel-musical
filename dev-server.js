import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import handler from './api/projects.js';
import accesoHandler, { sesionValida } from './api/acceso.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ENV_PATH = path.join(__dirname, '.env');

function loadEnvFile() {
    if (!fs.existsSync(ENV_PATH)) return;
    const content = fs.readFileSync(ENV_PATH, 'utf-8');
    for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
        }
        process.env[key] = val;
    }
}

loadEnvFile();

const PORT = process.env.PORT || 3000;

function augmentRes(res) {
    res.status = (code) => {
        res.statusCode = code;
        return res;
    };
    res.json = (data) => {
        if (!res.headersSent) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
        }
        res.end(JSON.stringify(data));
        return res;
    };
    res.send = (data) => {
        if (typeof data === 'object' && data !== null) {
            return res.json(data);
        }
        res.end(String(data ?? ''));
        return res;
    };
    return res;
}

function readJsonBody(req) {
    return new Promise((resolve) => {
        let raw = '';
        req.on('data', chunk => { raw += chunk; });
        req.on('end', () => {
            if (!raw) return resolve({});
            try {
                resolve(JSON.parse(raw));
            } catch {
                resolve(raw);
            }
        });
    });
}

const server = http.createServer(async (req, res) => {
    augmentRes(res);
    loadEnvFile();

    const urlObj = new URL(req.url, `http://${req.headers.host}`);
    const pathname = urlObj.pathname;

    // Endpoint para el estado y configuración local de .env (DATABASE_URL)
    if (pathname === '/api/local-env') {
        if (req.method === 'GET') {
            return res.status(200).json({
                hasDatabaseUrl: Boolean(process.env.DATABASE_URL)
            });
        }
        if (req.method === 'POST') {
            if (!sesionValida(req)) return res.status(401).json({ error: 'Falta ingresar la clave de acceso.' });
            const body = await readJsonBody(req);
            if (body && typeof body.databaseUrl === 'string' && body.databaseUrl.trim()) {
                const cleanUrl = body.databaseUrl.trim();
                if (/[\r\n"]/.test(cleanUrl)) return res.status(400).json({ error: 'URL inválida' });
                // Cambia solo la línea de la base: el .env también tiene la clave de acceso y el token
                const lines = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf-8').trimEnd().split(/\r?\n/) : [];
                const kept = lines.filter(line => !/^\s*DATABASE_URL\s*=/.test(line));
                fs.writeFileSync(ENV_PATH, [...kept, `DATABASE_URL="${cleanUrl}"`, ''].join('\n'), 'utf-8');
                process.env.DATABASE_URL = cleanUrl;
                return res.status(200).json({ ok: true });
            }
            return res.status(400).json({ error: 'URL inválida' });
        }
    }

    // Ingreso con la clave de acceso
    if (pathname === '/api/acceso') {
        if (req.method === 'POST') req.body = await readJsonBody(req);
        return accesoHandler(req, res);
    }

    // Endpoint principal de producción /api/projects
    if (pathname === '/api/projects') {
        if (req.method === 'POST' || req.method === 'PUT') {
            req.body = await readJsonBody(req);
        }
        return handler(req, res);
    }

    // Análisis de canciones: solo en la PC que tiene la carpeta analisis/ instalada
    if (pathname === '/api/analizar') {
        const servicio = path.join(__dirname, 'analisis', 'servicio.mjs');
        if (!fs.existsSync(servicio)) return res.status(404).json({ error: 'Análisis no instalado' });
        const { atenderAnalisis } = await import(pathToFileURL(servicio).href);
        return atenderAnalisis(req, res);
    }

    // Solo se sirve la app: en esta carpeta también están el .env y los respaldos de canciones
    if (pathname === '/' || pathname === '/index.html') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res);
    } else if (pathname === '/version.json') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        fs.createReadStream(path.join(__dirname, 'version.json')).pipe(res);
    } else {
        res.status(404).send('Not Found');
    }
});

server.listen(PORT, () => {
    console.log(`Servidor local Priel Canciones activo en http://localhost:${PORT}`);
});
