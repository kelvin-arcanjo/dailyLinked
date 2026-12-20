const db = require('../config/db');

const createPost = async (req, res) => {
    const userId = req.user.userId;
    const { content, scheduled_at, platform } = req.body; 

    const allowedPlatforms = ['linkedin', 'tiktok'];
    const normalizedPlatform = String(platform || 'linkedin').toLowerCase();
    const targetPlatform = allowedPlatforms.includes(normalizedPlatform)
    ? normalizedPlatform
    : 'linkedin';

    if (!content || !scheduled_at) {
        return res.status(400).json({ error: 'Conteúdo e data de agendamento são obrigatórios.' });
    }

    const scheduledDate = new Date(scheduled_at);
    if (isNaN(scheduledDate.getTime()) || scheduledDate <= new Date()) {
        return res.status(400).json({ error: 'A data de agendamento deve ser válida e no futuro.' });
    }

    let mediaPath = null;
    let mediaType = null;

    if (req.file) {
        mediaPath = req.file.path;
        mediaType = req.file.mimetype.startsWith('video/') ? 'video' : 'image';
    }

    try {
        const queryText = `
            INSERT INTO posts (user_id, content, scheduled_at, status, platform, media_path, media_type)
            VALUES ($1, $2, $3, 'pending', $4, $5, $6)
            RETURNING id, content, scheduled_at, status, platform, media_type, created_at
        `;
        const { rows } = await db.query(queryText, [
            userId,
            content.trim(),
            scheduledDate.toISOString(),
            targetPlatform,
            mediaPath,
            mediaType
        ]);

        return res.status(201).json({
            message: 'Publicação agendada com sucesso!',
            post: rows[0]
        });
    } catch (err) {
        console.error('Erro ao agendar publicação:', err);
        return res.status(500).json({ error: 'Erro interno ao guardar o agendamento.' });
    }
};

// Lists all posts from the authenticated user...

const getUserPosts = async (req, res) => {
    try {
        const userId = req.user.userId;

        const queryText = `
            SELECT 
                id, 
                content, 
                scheduled_at, 
                status,
                platform, 
                media_type, 
                linkedin_post_id,
                external_post_id, 
                error_message, 
                created_at
            FROM posts
            WHERE user_id = $1
            ORDER BY scheduled_at DESC
            LIMIT 50
        `;

        const result = await db.query(queryText, [userId]);

        return res.status(200).json({
            posts: result.rows
        });
    } catch (err) {
        console.error('Erro ao listar publicações:', err);
        return res.status(500).json({ error: 'Erro interno do servidor ao listar publicações.' });
    }
};

module.exports = {
    createPost,
    getUserPosts
};