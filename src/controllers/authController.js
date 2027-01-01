const axios = require('axios');
const db = require('../config/db.js');
const jwt = require('jsonwebtoken');
const crypto = require('crypto')

// LinkedIn OAuth 2.0 configuration variables from environment...

const CLIENT_ID = process.env.LINKEDIN_CLIENT_ID;
const CLIENT_SECRET = process.env.LINKEDIN_CLIENT_SECRET;
const REDIRECT_URI = process.env.LINKEDIN_REDIRECT_URI;

// TikTok OAuth 2.0 configuration variables from environment...

const TIKTOK_CLIENT_KEY = process.env.TIKTOK_CLIENT_KEY;
const TIKTOK_CLIENT_SECRET = process.env.TIKTOK_CLIENT_SECRET;
const TIKTOK_REDIRECT_URI = process.env.TIKTOK_REDIRECT_URI;


const stateSecret =
  process.env.OAUTH_STATE_SECRET ||
  process.env.JWT_SECRET ||
  'dev-only-state-secret';

const redirectToLinkedIn = (req, res) => {
    // Standard OAuth 2.0 scopes for OpenID Connect profile & email access...

    const scope = encodeURIComponent('openid profile email w_member_social');
    const state = jwt.sign(
        {
            provider: 'linkedin',
            nonce: crypto.randomBytes(16).toString('hex')
        },
        stateSecret,
        { expiresIn: '10m' }
    );

    const linkedinAuthUrl = `https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&state=${state}&scope=${scope}`;

    res.redirect(linkedinAuthUrl);
};

// Handles the callback from LinkedIn after user authorization...

const handleLinkedInCallback = async (req, res) => {
    const { code, error, state } = req.query;
    
    if (error) {
        return res.status(400).json({ error: 'Authorization failed or denied by user' });
    }
    
    if (!code) {
        return res.status(400).json({ error: 'Authorization code not provided' });
    }

    if (!state) {
        return res.status(400).json({ error: 'State parameter not provided' });
    }
    
    try {
        const decoded = jwt.verify(state, stateSecret);

        if (decoded.provider !== 'linkedin') {
            return res.status(400).json({ error: 'Invalid OAuth state payload' });
        }

    } catch (error) {
        return res.status(400).json({ error: 'Invalid or expired OAuth state' });
    }
    

    try {
       // URL-encoded payload for the access token request...

       const tokenParams = new URLSearchParams({
            grant_type: 'authorization_code', code,
            client_id: CLIENT_ID,
            client_secret: CLIENT_SECRET,
            redirect_uri: REDIRECT_URI
        });

        // Server-to-Server to exchange autorization code for access token...

        const tokenResponse = await axios.post(
            'https://www.linkedin.com/oauth/v2/accessToken',
            tokenParams.toString(),
            {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded'
                }
            }
        );

        const accessToken = tokenResponse.data.access_token;
        const expiresIn = tokenResponse.data.expires_in;
        const tokenExpiresAt = expiresIn
            ? new Date(Date.now() + expiresIn * 1000)
            : null; 

        // Fetch user profile data from Linkedin OpenID endopoint using Bearer Token...

        const profileResponse = await axios.get('https://api.linkedin.com/v2/userinfo' , {
            headers: {
                Authorization: `Bearer ${accessToken}`
            }
        })

        const { sub: linkedinId, name, email, picture } = profileResponse.data

        // Upsert user data into PostgreSQL database...

        const queryText = `
            INSERT INTO users (
                linkedin_id, 
                name, 
                email, 
                avatar_url, 
                linkedin_access_token,
                linkedin_token_expires_at,
                updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, NOW())
            ON CONFLICT (linkedin_id)
            DO UPDATE SET
                name = EXCLUDED.name,
                email = EXCLUDED.email,
                avatar_url = EXCLUDED.avatar_url,
                linkedin_access_token = EXCLUDED.linkedin_access_token,
                linkedin_token_expires_at = EXCLUDED.linkedin_token_expires_at,
                updated_at = NOW()
            RETURNING *
        `;

        const queryValues = [linkedinId, name, email, picture, accessToken, tokenExpiresAt]
        const dbResult = await db.query(queryText, queryValues)
        const user = dbResult.rows[0]

        // Create a JWT for internal session management;
        const token = jwt.sign(
            {
                userId: user.id,
                email: user.email,
                linkedinId: user.linkedin_id
            },
            process.env.JWT_SECRET,
            { expiresIn: process.env.JWT_EXPIRES_IN || '7d'}
        )

        // Redirect back to the frontend with the JWT token in the query string...
        return res.redirect(`/?token=${token}`);

    } catch (err) {
        console.error('Error during LinkedIn authentication:', err);
        return res.status(500).json({ error: 'Internal server error during authentication' });
    }
};


// ==========================================
// TIKTOK OAUTH 2.0 FLOW
// ==========================================

const redirectToTikTok = (req , res) => {
    try {
        let userId = null;
        if(req.query.token) {
            const decoded  = jwt.verify(req.query.token, process.env.JWT_SECRET);
            userId = decoded.userId;

        } else if (req.user?.userId) {
            userId = req.user.userId;
        }

        const nonce = crypto.randomBytes(16).toString('hex');
        const state = jwt.sign(
            {
                userId: userId,
                provider: 'tiktok',
                nonce
        }, 
        process.env.JWT_SECRET,
        { expiresIn: '10m' }
        );

        const scope = encodeURIComponent('user.info.basic,video.upload,video.publish');

        const tiktokAuthUrl = `https://www.tiktok.com/v2/auth/authorize/?client_key=${TIKTOK_CLIENT_KEY}&scope=${scope}&response_type=code&redirect_uri=${encodeURIComponent(TIKTOK_REDIRECT_URI)}&state=${state}`;

        return res.redirect(tiktokAuthUrl);

    } catch (err) {
        console.error('Error initiating TikTok OAuth:', err);
        return res.status(401).json({ error: 'Invalid or expired session token for TikTok connection' });
    }
}

const handleTikTokCallback = async (req, res) => {
    const { code, state, error, error_description } = req.query;

    if (error) {
        console.log('TikTok OAuth error:', error, error_description);
        return res.redirect(`/?tiktok_error=${encodeURIComponent(error_description || error)}`);
    }

    if (!code || !state) {
        return res.status(400).json({ error: 'Authorization code or state not provided' });
    }

    try {
        const decodedState = jwt.verify(state, process.env.JWT_SECRET);
        const userId = decodedState.userId;

        if (decodedState.provider !== 'tiktok' || !decodedState.nonce) {
            return res.status(400).json({ error: 'Invalid OAuth state payload' });
        }

        const tokenParams = new URLSearchParams({
            client_key: process.env.TIKTOK_CLIENT_KEY || TIKTOK_CLIENT_KEY,
            client_secret: process.env.TIKTOK_CLIENT_SECRET || TIKTOK_CLIENT_SECRET,
            code,
            grant_type: 'authorization_code',
            redirect_uri: process.env.TIKTOK_REDIRECT_URI || TIKTOK_REDIRECT_URI
        });

        const tokenResponse = await axios.post(
            'https://open.tiktokapis.com/v2/oauth/token/',
            tokenParams.toString(),
            {
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'Cache-Control': 'no-cache'
                }
            }
        );

        const {
            open_id: tiktokOpenId,
            access_token: accessToken,
            refresh_token: refreshToken,
            expires_in: expiresIn,
            refresh_expires_in: refreshExpiresIn,
            scope: grantedScope
        } = tokenResponse.data;

        if (!accessToken || !tiktokOpenId) {
            console.log('Unexpected TikTok token response:', tokenResponse.data);
            return res.status(400).json({ error: 'Failed to retrieve TikTok access token', details: tokenResponse.data });
        }

        const tokenExpiresAt = expiresIn
            ? new Date(Date.now() + Number(expiresIn) * 1000)
            : null;

        const refreshTokenExpiresAt = refreshExpiresIn
            ? new Date(Date.now() + Number(refreshExpiresIn) * 1000)
            : null;

        let accountName = 'TikTok Account';
        let avatarUrl = null;

        try {
            const profileResponse = await axios.get(
                'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url',
                {
                    headers: {
                        Authorization: `Bearer ${accessToken}`
                    }
                }
            );

            const userProfile = profileResponse.data?.data?.user;
            if (userProfile) {
                accountName = userProfile.display_name || accountName;
                avatarUrl = userProfile.avatar_url || null;
            }
        } catch (profileErr) {
            console.error('Error fetching TikTok profile:', profileErr.response?.data || profileErr.message);
        }

        const scopesValue = grantedScope || 'user.info.basic,video.upload,video.publish';

        let sessionUserId = userId;

        if (!sessionUserId) {
            const linkedAccount = await db.query(
                `SELECT user_id FROM social_accounts WHERE provider = 'tiktok' AND provider_account_id = $1 LIMIT 1`,
                [tiktokOpenId]
            );
            if (linkedAccount.rows.length > 0 && linkedAccount.rows[0].user_id) {
                sessionUserId = linkedAccount.rows[0].user_id;
            }
        }

        if (!sessionUserId) {
            const syntheticEmail = `tiktok_${tiktokOpenId}@tiktok.local`;
            const upsertedUser = await db.query(
                `
                INSERT INTO users (name, email, avatar_url, updated_at)
                VALUES ($1, $2, $3, NOW())
                ON CONFLICT (email)
                DO UPDATE SET
                    name = EXCLUDED.name,
                    avatar_url = EXCLUDED.avatar_url,
                    updated_at = NOW()
                RETURNING id
                `,
                [accountName, syntheticEmail, avatarUrl]
            );
            sessionUserId = upsertedUser.rows[0].id;
        }

        const queryText = `
            INSERT INTO social_accounts (
                user_id,
                provider,
                provider_account_id,
                account_name,
                avatar_url,
                access_token,
                refresh_token,
                token_expires_at,
                refresh_token_expires_at,
                scopes,
                updated_at
            )
            VALUES ($1, 'tiktok', $2, $3, $4, $5, $6, $7, $8, $9, NOW())
            ON CONFLICT (user_id, provider, provider_account_id)
            DO UPDATE SET
                account_name = EXCLUDED.account_name,
                avatar_url = EXCLUDED.avatar_url,
                access_token = EXCLUDED.access_token,
                refresh_token = EXCLUDED.refresh_token,
                token_expires_at = EXCLUDED.token_expires_at,
                refresh_token_expires_at = EXCLUDED.refresh_token_expires_at,
                scopes = EXCLUDED.scopes,
                updated_at = NOW()
            RETURNING id, provider, account_name;
        `;

        const queryValues = [
            sessionUserId,
            tiktokOpenId,
            accountName,
            avatarUrl,
            accessToken,
            refreshToken,
            tokenExpiresAt,
            refreshTokenExpiresAt,
            scopesValue
        ];

        const dbResult = await db.query(queryText, queryValues);
        console.log('TikTok account saved in social_accounts:', dbResult.rows[0]);

        const token = jwt.sign(
            {
                userId: sessionUserId,
                provider: 'tiktok',
                tiktokOpenId
            },
            process.env.JWT_SECRET,
            { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
        );

        return res.redirect(`/?token=${token}`);

    } catch (err) {
        console.error('Error during TikTok authentication:', err.response?.data || err.message);
        return res.status(500).json({ error: 'Internal server error during TikTok authentication' });
    }
};

async function getProfile(req , res) {
    try {
        const userId = req.user.userId

        const result = await db.query(
            'SELECT id, linkedin_id, name, email, avatar_url, created_at FROM users WHERE id = $1',
            [userId]
        )

        if (result.rows.length > 0) {
            return res.status(200).json({
                user: result.rows[0]
            });
        }

        const tiktokResult = await db.query(
            `
                SELECT user_id AS id, account_name AS name, avatar_url, updated_at AS created_at
                FROM social_accounts
                WHERE user_id = $1 AND provider = 'tiktok'
                LIMIT 1
            `,
            [userId]
        );

        if (tiktokResult.rows.length === 0) {
            return res.status(404).json({ message: 'User not found' });
        }

        return res.status(200).json({
            user: {
                ...tiktokResult.rows[0],
                email: ''
            }
        })

    } catch (err) {
        console.log('Error user profile:', err)
        return res.status(500).json({
            error: 'Internal server error'
        })
    }
}

module.exports = {
    redirectToLinkedIn,
    handleLinkedInCallback,
    redirectToTikTok,
    handleTikTokCallback,
    getProfile
}; 