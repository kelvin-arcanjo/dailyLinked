const cron = require('node-cron');
const fs = require('fs');
const db = require('../config/db');
const { publishPostToLinkedIn } = require('../services/linkedinService');

const processScheduledPosts = async () => {
    try {
        const queryText = `
            SELECT
                p.id,
                p.content,
                p.media_path,
                p.media_type,
                p.platform,
                u.linkedin_id,
                u.linkedin_access_token,
                u.linkedin_token_expires_at
            FROM posts p
            INNER JOIN users u ON p.user_id = u.id
            WHERE p.status = 'pending'
              AND p.scheduled_at <= NOW()
            ORDER BY p.scheduled_at ASC
        `;

        const { rows: duePosts } = await db.query(queryText);

        for (const post of duePosts) {
            try {
                if (!post.linkedin_access_token) {
                    throw new Error('Utilizador sem token de acesso do LinkedIn.');
                }

                if (post.linkedin_token_expires_at && new Date(post.linkedin_token_expires_at) <= new Date()) {
                    throw new Error('Token do LinkedIn expirado. Faça login novamente.');
                }

                const linkedinPostId = await publishPostToLinkedIn(
                    post.linkedin_access_token,
                    post.linkedin_id,
                    post.content,
                    post.media_path,
                    post.media_type,
                    post.platform
                );

                await db.query(
                    `UPDATE posts
                     SET status = 'published',
                         linkedin_post_id = $1,
                         updated_at = NOW()
                     WHERE id = $2`,
                    [linkedinPostId, post.id]
                );

                // Remove o ficheiro temporário após publicação bem-sucedida
                if (post.media_path && fs.existsSync(post.media_path)) {
                    fs.unlinkSync(post.media_path);
                }

                console.log(`[Scheduler] Post #${post.id} publicado com sucesso (LinkedIn ID: ${linkedinPostId}).`);
            } catch (postErr) {
                console.error(`[Scheduler] Falha ao publicar Post #${post.id}:`, postErr.message);

                await db.query(
                    `UPDATE posts
                     SET status = 'failed',
                         error_message = $1,
                         updated_at = NOW()
                     WHERE id = $2`,
                    [postErr.message, post.id]
                );
            }
        }
    } catch (err) {
        console.error('[Scheduler] Erro ao consultar fila de publicações:', err.message);
    }
};

const startScheduler = () => {
    console.log('[Scheduler] Motor de agendamento iniciado (verificação a cada 30s).');
    processScheduledPosts();
    cron.schedule('*/30 * * * * *', processScheduledPosts);
};

module.exports = { startScheduler };