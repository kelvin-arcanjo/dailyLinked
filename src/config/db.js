const { Pool } = require('pg'); // Pool from Package pg imported...
require('dotenv').config();

const isProduction = process.env.NODE_ENV === 'production' || process.env.DB_SSL === 'true';

const pool = new Pool(
    process.env.DATABASE_URL
        ? {
            connectionString: process.env.DATABASE_URL,
            ssl: isProduction ? { rejectUnauthorized: false } : false,
          }
        : {
            host: process.env.DB_HOST,
            user: process.env.DB_USER,
            password: process.env.DB_PASS,
            database: process.env.DB_NAME,
            port: process.env.DB_PORT,
            ssl: isProduction ? { rejectUnauthorized: false } : false,
          }
)

module.exports = {
    // Export query helper method to execute database commands via pool connection...
    query: (text, params) => pool.query(text, params),
}