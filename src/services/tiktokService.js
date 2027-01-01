const fs = require('fs');
const path = require('path');

const TIKTOK_ENDPOINTS = {
    direct: 'https://open.tiktokapis.com/v2/post/publish/video/init/',
    inbox: 'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/'
};

/**
 * Publishes a video to TikTok using the Content Posting API (FILE_UPLOAD).
 * Supports 'direct' (default) and 'inbox' (drafts) modes via TIKTOK_PUBLISH_MODE.
 * Returns the publish_id as an external identifier.
 */
async function publishPostToTikTok({ accessToken, openId, content, mediaPath, mediaType }) {
    if (!accessToken) {
        throw new Error('Access token do TikTok em falta.');
    }

    if (!mediaPath || mediaType !== 'video') {
        throw new Error('Publicações no TikTok requerem um ficheiro de vídeo.');
    }

    const resolvedPath = path.resolve(mediaPath);
    if (!fs.existsSync(resolvedPath)) {
        throw new Error(`Ficheiro de vídeo não encontrado em: ${resolvedPath}`);
    }

    const mode = (process.env.TIKTOK_PUBLISH_MODE || 'direct').toLowerCase();
    const initUrl = TIKTOK_ENDPOINTS[mode];
    if (!initUrl) {
        throw new Error(`Modo TIKTOK_PUBLISH_MODE inválido: "${mode}". Use "direct" ou "inbox".`);
    }

    const fileBuffer = fs.readFileSync(resolvedPath);
    const videoSize = fileBuffer.length;

    const payload = {
        source_info: {
            source: 'FILE_UPLOAD',
            video_size: videoSize,
            chunk_size: videoSize,
            total_chunk_count: 1,
        },
    };

    if (mode === 'direct') {
        payload.post_info = {
            title: (content || '').slice(0, 2200),
            privacy_level: 'SELF_ONLY',
            disable_duet: false,
            disable_comment: false,
            disable_stitch: false,
        };
    }

    //  Initiate video upload ...

    const initResponse = await fetch(initUrl, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify(payload)
    });

    const initData = await initResponse.json();

    if (!initResponse.ok || (initData.error && initData.error.code !== 'ok')) {
        const msg = initData?.error?.message || `HTTP ${initResponse.status}`;
        const code = initData?.error?.code ? ` [${initData.error.code}]` : '';
        throw new Error(`Falha ao inicializar publicação no TikTok (${mode})${code}: ${msg}`);
    }

    const publishId = initData?.data?.publish_id;
    const uploadUrl = initData?.data?.upload_url;

    if (!publishId || !uploadUrl) {
        throw new Error('Resposta do TikTok sem publish_id ou upload_url.');
    }

    // Send the video binary to the upload_url ...

    const uploadResponse = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
            'Content-Type': 'video/mp4',
            'Content-Length': String(videoSize),
            'Content-Range': `bytes 0-${videoSize - 1}/${videoSize}`,
        },
        body: fileBuffer,
    });

    if (!uploadResponse.ok) {
        throw new Error(`Falha no upload do vídeo para o TikTok: HTTP ${uploadResponse.status}`);
    }

    return {
        externalPostId: publishId,
        publishMode: mode,
        raw: initData.data
    };
}

async function fetchTikTokPublishStatus({ accessToken, publishId }) {
    if (!accessToken) {
        throw new Error('Access token do TikTok em falta.');
    }
    if (!publishId) {
        throw new Error('publishId do TikTok em falta.');
    }

    const res = await fetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify({ publish_id: publishId }),
    });

    const data = await res.json();

    if (!res.ok || (data.error && data.error.code !== 'ok')) {
        const msg = data?.error?.message || `HTTP ${res.status}`;
        const code = data?.error?.code ? ` [${data.error.code}]` : '';
        throw new Error(`Falha ao consultar status no TikTok${code}: ${msg}`);
    }

    return data.data || {};
}

async function refreshTikTokAccessToken(refreshToken) {
    if (!refreshToken) {
        throw new Error('Refresh token do TikTok em falta.');
    }

    const params = new URLSearchParams({
        client_key: process.env.TIKTOK_CLIENT_KEY,
        client_secret: process.env.TIKTOK_CLIENT_SECRET,
        grant_type: 'refresh_token',
        refresh_token: refreshToken
    })

    const res = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
    });

    const data = await res.json();

    if (!res.ok || data.error) {
        const msg = data.error_description || data.error || `HTTP ${res.status}`;
        throw new Error(`Falha ao atualizar token do TikTok: ${msg}`);
    }

    return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || refreshToken,
        expiresIn: data.expires_in,
        refreshExpiresIn: data.refresh_expires_in
    }
}

module.exports = {
    publishPostToTikTok,
    fetchTikTokPublishStatus,
    refreshTikTokAccessToken
};

