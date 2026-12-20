const db = require('../config/db')

// Get the most recent account ...

async function getSocialAccount({userId, provider}) {
    const queryText = `
        SELECT
            id,
            user_id,
            provider,provider_account_id,
            account_name,
            avatar_url,
            access_token,
            token_expires_at,
            refresh_expires_at
            scopes
        FROM social_accounts
        WHERE user_id = $1
            AND provider = $2
        ORDER BY updated_at DESC
        LIMIT 1
    `;

    const { rows } = await db.query(queryText, [userId, provider]);
    return rows[0] || null;
}

module.exports = {
    getSocialAccount
};