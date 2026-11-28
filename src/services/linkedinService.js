const axios = require('axios');
const fs = require('fs');

const LINKEDIN_API_URL = 'https://api.linkedin.com/v2';

// Register the upload request on LinkedIn and return it { uploadUrl, asset }...
const registerMediaUpload = async (accessToken, linkedinId, mediaType) => {
    const recipe = mediaType === 'video'
        ? 'urn:li:digitalmediaRecipe:feedshare-video'
        : 'urn:li:digitalmediaRecipe:feedshare-image';

    const payload = {
        registerUploadRequest: {
            recipes: [recipe],
            owner: `urn:li:person:${linkedinId}`,
            serviceRelationships: [
                {
                    relationshipType: 'OWNER',
                    identifier: 'urn:li:userGeneratedContent'
                }
            ]
        }
    };

    const response = await axios.post(
        `${LINKEDIN_API_URL}/assets?action=registerUpload`,
        payload,
        {
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
                'X-Restli-Protocol-Version': '2.0.0'
            }
        }
    );

    const uploadMechanism = response.data.value.uploadMechanism['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest'];
    return {
        uploadUrl: uploadMechanism.uploadUrl,
        asset: response.data.value.asset
    };
};

// Send the bytes from the local file to the temporary LinkedIn URL...
const uploadBinaryFile = async (uploadUrl, filePath, accessToken) => {
    const fileBuffer = fs.readFileSync(filePath);

    await axios.put(uploadUrl, fileBuffer, {
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/octet-stream'
        },
        maxBodyLength: Infinity,
        maxContentLength: Infinity
    });
};

// Publish the post (with or without associated media)...
const publishPostToLinkedIn = async (accessToken, linkedinId, content, mediaPath = null, mediaType = null) => {
    try {
        let shareMediaCategory = 'NONE';
        let mediaArray = [];

        if (mediaPath && mediaType && fs.existsSync(mediaPath)) {
            const { uploadUrl, asset } = await registerMediaUpload(accessToken, linkedinId, mediaType);
            await uploadBinaryFile(uploadUrl, mediaPath, accessToken);

            shareMediaCategory = mediaType === 'video' ? 'VIDEO' : 'IMAGE';
            mediaArray = [
                {
                    status: 'READY',
                    description: { text: content.substring(0, 200) },
                    media: asset,
                    title: { text: 'dailyLinked Media' }
                }
            ];
        }

        const shareContent = {
            shareCommentary: { text: content },
            shareMediaCategory
        };

        if (mediaArray.length > 0) {
            shareContent.media = mediaArray;
        }

        const payload = {
            author: `urn:li:person:${linkedinId}`,
            lifecycleState: 'PUBLISHED',
            specificContent: {
                'com.linkedin.ugc.ShareContent': shareContent
            },
            visibility: {
                'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC'
            }
        };

        const response = await axios.post(`${LINKEDIN_API_URL}/ugcPosts`, payload, {
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
                'X-Restli-Protocol-Version': '2.0.0'
            }
        });

        return response.headers['x-restli-id'] || response.data.id;
    } catch (err) {
        const apiError = err.response?.data ? JSON.stringify(err.response.data) : err.message;
        throw new Error(`Falha na API do LinkedIn: ${apiError}`);
    }
};

module.exports = {
    publishPostToLinkedIn
};