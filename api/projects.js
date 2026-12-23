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
            const rows = await sql`SELECT data FROM app_state WHERE id = 1`;
            return res.status(200).json(rows.length ? rows[0].data : null);
        }

        if (req.method === 'POST') {
            const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
            const projects = Array.isArray(body.projects) ? body.projects : [];
            const jsonData = JSON.stringify(projects);

            await sql`
                INSERT INTO app_state (id, data)
                VALUES (1, ${jsonData}::jsonb)
                ON CONFLICT (id) DO UPDATE SET data = ${jsonData}::jsonb
            `;
            return res.status(200).json({ success: true });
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
