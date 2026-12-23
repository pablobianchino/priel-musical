// Acceso con una sola clave (variable de entorno APP_CLAVE).
// POST /api/acceso { clave } deja una cookie de sesión HttpOnly de 90 días.
import crypto from 'node:crypto';

const COOKIE = 'priel_sesion';
const DURACION_S = 90 * 24 * 60 * 60;

function claveConfigurada() {
    return (process.env.APP_CLAVE || '').trim();
}

// La firma depende de la clave: al cambiarla se cierran todas las sesiones
function firmar(vence, clave) {
    return crypto.createHmac('sha256', clave).update(`priel-sesion|${vence}`).digest('hex');
}

function iguales(a, b) {
    const resumen = (t) => crypto.createHash('sha256').update(t).digest();
    return crypto.timingSafeEqual(resumen(a), resumen(b));
}

// Sin APP_CLAVE configurada nadie entra
export function sesionValida(req) {
    const clave = claveConfigurada();
    if (!clave) return false;
    const cookie = (req.headers.cookie || '')
        .split(';')
        .map((c) => c.trim())
        .find((c) => c.startsWith(`${COOKIE}=`));
    const [, vence, firma] = cookie?.slice(COOKIE.length + 1).match(/^(\d+)\.([0-9a-f]{64})$/) || [];
    if (!firma || !iguales(firma, firmar(vence, clave))) return false;
    return Number(vence) > Date.now() / 1000;
}

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method Not Allowed' });
    }

    const clave = claveConfigurada();
    if (!clave) {
        return res.status(503).json({ error: 'Falta configurar la clave de acceso (APP_CLAVE).' });
    }

    let body;
    try {
        body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    } catch {
        body = null;
    }
    const intento = typeof body?.clave === 'string' ? body.clave.trim() : '';
    if (!iguales(intento, clave)) {
        await new Promise((listo) => setTimeout(listo, 700)); // demora los intentos repetidos
        return res.status(401).json({ error: 'La clave no es correcta.' });
    }

    const vence = Math.floor(Date.now() / 1000) + DURACION_S;
    // En Vercel siempre hay HTTPS; el servidor local usa HTTP
    const segura = process.env.VERCEL ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${COOKIE}=${vence}.${firmar(vence, clave)}; Path=/api; Max-Age=${DURACION_S}; HttpOnly; SameSite=Strict${segura}`);
    return res.status(200).json({ ok: true });
}
