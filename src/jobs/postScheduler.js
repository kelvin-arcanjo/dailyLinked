const cron = require('node-cron');
const fs = require('fs');
const db = require('../config/db');
const { publishPostToLinkedIn } = require('../services/linkedinService');
const { getSocialAccount } = require('../services/socialAccountService');
const { publishPostToTikTok, fetchTikTokPublishStatus, refreshTikTokAccessToken } = require('../services/tiktokService');

const pollingAttempts = new Map(); // postId -> tentatives
const MAX_POLL_ATTEMPTS = 10;      // 10 * 30s = until ~5 minutes
let isSchedulerRunning = false;

async function getValidTikTokAccessToken(account) {
    const expiresAt = account.token_expires_at
        ? new Date(account.token_expires_at).getTime()
        : 0;
    const fiveMinutesFromNow = Date.now() + 5 * 60 * 1000;

    if (expiresAt > fiveMinutesFromNow) {
        return account.access_token;
    }

    if (!account.refresh_token) {
        throw new Error('Token do TikTok expirado e sem refresh_token. Reconecte a conta.');
    }

    const refreshed = await refreshTikTokAccessToken(account.refresh_token);
    const newExpiresAt = new Date(Date.now() + refreshed.expiresIn * 1000);

    await db.query(
        `UPDATE social_accounts
         SET access_token = $1,
             refresh_token = $2,
             token_expires_at = $3,
             updated_at = NOW()
         WHERE user_id = $4 AND provider = 'tiktok'`,
        [refreshed.accessToken, refreshed.refreshToken, newExpiresAt, account.user_id]
    );

    return refreshed.accessToken;
}

async function pollTikTokProcessingPosts(pool) {
    const { rows: candidates } = await pool.query(`
        SELECT p.id, p.user_id, p.external_post_id, sa.access_token
        FROM posts p
        JOIN social_accounts sa
          ON sa.user_id = p.user_id AND sa.provider = 'tiktok'
        WHERE p.platform = 'tiktok'
          AND p.status = 'published'
          AND p.external_post_id IS NOT NULL
          AND p.scheduled_at >= NOW() - INTERVAL '15 minutes'
        ORDER BY p.scheduled_at DESC
        LIMIT 10
    `);

    for (const post of candidates) {
        const attempts = pollingAttempts.get(post.id) || 0;
        if (attempts >= MAX_POLL_ATTEMPTS) continue;

        try {
            const statusData = await fetchTikTokPublishStatus({
                accessToken: post.access_token,
                publishId: post.external_post_id,
            });

            const tiktokStatus = statusData.status;

            if (tiktokStatus === 'PUBLISH_COMPLETE') {
                pollingAttempts.set(post.id, MAX_POLL_ATTEMPTS);

                console.log(`[Scheduler] Post #${post.id} confirmado no TikTok (PUBLISH_COMPLETE).`);

            } else if (tiktokStatus === 'FAILED') {
                const reason = statusData.fail_reason || 'Falha reportada pelo TikTok durante o processamento.';
                await pool.query(
                    `UPDATE posts SET status = 'failed', error_message = $1 WHERE id = $2`,
                    [reason, post.id]
                );
                pollingAttempts.delete(post.id);
                console.error(`[Scheduler] Post #${post.id} falhou no TikTok: ${reason}`);
            } else {

                // PROCESSING_UPLOAD, PROCESSING_DOWNLOAD, SEND_TO_USER_INBOX...

                pollingAttempts.set(post.id, attempts + 1);
                console.log(`[Scheduler] Post #${post.id} ainda em processamento (${tiktokStatus}) — tentativa ${attempts + 1}/${MAX_POLL_ATTEMPTS}.`);
            }
        } catch (err) {
            pollingAttempts.set(post.id, attempts + 1);
            console.warn(`[Scheduler] Erro ao consultar status do post #${post.id}:`, err.message);
        }
    }
}

const cleanUpMedia = (mediaPath) => {
    if (mediaPath && fs.existsSync(mediaPath)) {
        fs.unlinkSync(mediaPath);
    }
};

const processScheduledPosts = async () => {
    try {
        const queryText = `
            SELECT
                p.id,
                p.user_id,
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
            
            const platform = (post.platform || 'linkedin').toLowerCase();

            try {

                //  ------To TikTok-------

                if (post.platform === 'tiktok') {
                    const account = await getSocialAccount({
                        userId: post.user_id,
                        provider: 'tiktok'
                    });

                    if (!account || !account.access_token) {
                        throw new Error('Conta do TikTok não conectada.');
                    }
                    
                    const validAccessToken = await getValidTikTokAccessToken(account);

                    const result = await publishPostToTikTok({
                        accessToken: validAccessToken,
                        openId: account.provider_account_id,
                        content: post.content,
                        mediaPath: post.media_path,
                        mediaType: post.media_type,
                    });

                    
                    await db.query(
                        `UPDATE posts
                        SET status = 'published',
                            external_post_id = $1,
                            error_message = NULL,
                            updated_at = NOW()
                        WHERE id = $2`,
                        [result.externalPostId, post.id]
                    )

                    pollingAttempts.set(post.id, 0);
                    cleanUpMedia(post.media_path);
                    console.log(`[Scheduler] Post #${post.id} publicado com sucesso (TikTok ID: ${result.externalPostId}).`);

                    continue;
                }

                //-----To LINKEDIN-----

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
                );

                await db.query(
                    `UPDATE posts
                     SET status = 'published',
                        linkedin_post_id = $1,
                        error_message = NULL,
                        updated_at = NOW()
                     WHERE id = $2`,
                    [linkedinPostId, post.id]
                );


                cleanUpMedia(post.media_path);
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

const runSchedulerTick = async () => {
    if (isSchedulerRunning ) return;
    isSchedulerRunning = true;
    try {
        await processScheduledPosts();
        await pollTikTokProcessingPosts(db);

    } finally {
        isSchedulerRunning = false;
    }
}

const startScheduler = () => {
    console.log('[Scheduler] Motor de agendamento iniciado (verificação a cada 30s).');
    runSchedulerTick();
    cron.schedule('*/30 * * * * *', runSchedulerTick);
};

module.exports = { startScheduler };