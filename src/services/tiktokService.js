const fs = require('fs');
const path = require('path');

/**
 * Publishes a video to TikTok using the Content Posting API (FILE_UPLOAD).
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

    const fileBuffer = fs.readFileSync(resolvedPath);
    const videoSize = fileBuffer.length;

    //  Initiate video upload ...

    const initResponse = await fetch('https://open.tiktokapis.com/v2/post/publish/video/init/', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify({
            post_info: {
                title: (content || '').slice(0, 2200),
                privacy_level: 'SELF_ONLY', // In sandbox/testing environments without auditing, SELF_ONLY prevents rejection.
                disable_duet: false,
                disable_comment: false,
                disable_stitch: false,
            },
            source_info: {
                source: 'FILE_UPLOAD',
                video_size: videoSize,
                chunk_size: videoSize,
                total_chunk_count: 1,
            },
        }),
    });

    const initData = await initResponse.json();

    if (!initResponse.ok || (initData.error && initData.error.code !== 'ok')) {
        const msg = initData?.error?.message || `HTTP ${initResponse.status}`;
        throw new Error(`Falha ao inicializar publicação no TikTok: ${msg}`);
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
        raw: initData.data,
    };
}

module.exports = {
    publishPostToTikTok
};

