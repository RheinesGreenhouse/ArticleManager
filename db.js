const mysql = require('mysql2/promise');

function requiredEnv(name) {
  const v = process.env[name];
  if (!v) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return v;
}

const pool = mysql.createPool({
  host: requiredEnv('DB_HOST'),
  user: requiredEnv('DB_USER'),
  password: process.env.DB_PASSWORD || '',
  database: requiredEnv('DB_NAME'),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  timezone: 'Z'
});

module.exports = { pool };

