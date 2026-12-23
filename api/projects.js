import { neon } from '@neondatabase/serverless';
import { sesionValida } from './acceso.js';

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (!sesionValida(req)) {
        return res.status(401).json({ error: 'Falta ingresar la clave de acceso.' });
    }

    if (!process.env.DATABASE_URL) {
        return res.status(503).json({
            error: 'DATABASE_URL no configurada en el entorno (.env).',
            offline: true
        });
    }

    try {
        const sql = neon(process.env.DATABASE_URL);

        // Inicializa automáticamente la tabla si la base de datos en Neon es recién creada
        await sql`
            CREATE TABLE IF NOT EXISTS app_state (
                id INT PRIMARY KEY,
                data JSONB NOT NULL DEFAULT '[]'::jsonb,
                updated_at TIMESTAMPTZ DEFAULT NOW()
            )
        `;

        if (req.method === 'GET') {
            const rows = await sql`SELECT data, md5(data::text) AS revision FROM app_state WHERE id = 1`;
            if (rows.length) res.setHeader('X-Revision', rows[0].revision);
            return res.status(200).json(rows.length ? rows[0].data : null);
        }

        if (req.method === 'POST') {
            let body = req.body;
            if (typeof body === 'string') {
                try { body = JSON.parse(body); } catch { body = null; }
            }
            // Un guardado mal formado no puede vaciar la lista
            if (!Array.isArray(body?.projects) || !body.projects.every(p => p && typeof p === 'object' && p.id != null)) {
                return res.status(400).json({ error: 'La lista de canciones no es válida.' });
            }
            const jsonData = JSON.stringify(body.projects);
            const base = typeof body.base === 'string' ? body.base : null;

            // Solo guarda si la lista sigue como la leyó este dispositivo. Si otro guardó antes, responde 409
            const saved = base
                ? await sql`
                    UPDATE app_state SET data = ${jsonData}::jsonb, updated_at = NOW()
                    WHERE id = 1 AND md5(data::text) = ${base}
                    RETURNING md5(data::text) AS revision
                `
                : await sql`
                    INSERT INTO app_state (id, data)
                    VALUES (1, ${jsonData}::jsonb)
                    ON CONFLICT (id) DO NOTHING
                    RETURNING md5(data::text) AS revision
                `;
            if (!saved.length) {
                return res.status(409).json({ error: 'La lista cambió desde otro dispositivo.' });
            }
            return res.status(200).json({ success: true, revision: saved[0].revision });
        }

        return res.status(405).json({ error: 'Method Not Allowed' });
    } catch (err) {
        console.error('Error en /api/projects:', err);
        return res.status(500).json({
            error: 'Error al consultar la base de datos Neon.',
            details: err.message
        });
    }
}
