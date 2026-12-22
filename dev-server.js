import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import handler from './api/projects.js';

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

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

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
            const body = await readJsonBody(req);
            if (body && typeof body.databaseUrl === 'string' && body.databaseUrl.trim()) {
                const cleanUrl = body.databaseUrl.trim();
                fs.writeFileSync(ENV_PATH, `DATABASE_URL="${cleanUrl}"\n`, 'utf-8');
                process.env.DATABASE_URL = cleanUrl;
                return res.status(200).json({ ok: true });
            }
            return res.status(400).json({ error: 'URL inválida' });
        }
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

    // Servir archivos estáticos
    let filePath = pathname === '/' ? path.join(__dirname, 'index.html') : path.join(__dirname, pathname);
    if (!filePath.startsWith(__dirname)) {
        return res.status(403).send('Forbidden');
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath).toLowerCase();
        res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
        fs.createReadStream(filePath).pipe(res);
    } else {
        res.status(404).send('Not Found');
    }
});

server.listen(PORT, () => {
    console.log(`Servidor local Priel Musical activo en http://localhost:${PORT}`);
});
