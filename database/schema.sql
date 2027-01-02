CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    linkedin_id VARCHAR(255) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL,
    avatar_url TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    linkedin_access_token TEXT,
    linkedin_token_expires_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS posts (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    scheduled_at TIMESTAMP NOT NULL,
    status VARCHAR (50) DEFAULT 'pending',
    platform VARCHAR(20) NOT NULL DEFAULT 'linkedin',
    media_path VARCHAR(500),
    media_type VARCHAR(20),
    linkedin_post_id VARCHAR(255),
    external_post_id VARCHAR(255),
    error_message TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_posts_platform_status_schedule
    ON posts (platform, status, scheduled_at)

CREATE TABLE IF NOT EXISTS social_accounts (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider VARCHAR(50) NOT NULL,
    provider_account_id VARCHAR(255) NOT NULL,
    account_name VARCHAR(255),                  
    avatar_url TEXT,                             
    access_token TEXT NOT NULL,                  
    refresh_token TEXT,                  
    token_expires_at TIMESTAMP WITH TIME ZONE,   
    refresh_expires_at TIMESTAMP WITH TIME ZONE, 
    scopes TEXT,                                 
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT unique_user_provider_account UNIQUE (user_id, provider, provider_account_id)
);

-- Index To faster the Queries from scheduler... 

CREATE INDEX IF NOT EXISTS idx_social_accounts_user_provider ON social_accounts (user_id, provider);