require('dotenv').config();
const bcrypt = require('bcrypt');
const { pool } = require('./db');

async function ensureTables() {
  // users
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(190) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  // categories (nested)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS categories (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(190) NOT NULL,
      description TEXT NULL,
      parent_id INT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_categories_parent
        FOREIGN KEY (parent_id) REFERENCES categories(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  // articles
  await pool.query(`
    CREATE TABLE IF NOT EXISTS articles (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(190) NOT NULL,
      description TEXT NULL,
      price DECIMAL(10,2) NOT NULL DEFAULT 0.00,
      purchase_price DECIMAL(10,2) NOT NULL DEFAULT 0.00,
      image_path VARCHAR(512) NULL,
      category_id INT NULL,
      active TINYINT(1) NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_articles_category
        FOREIGN KEY (category_id) REFERENCES categories(id)
        ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  // Migration: purchase_price Spalte hinzufügen (falls Tabelle bereits existiert)
  await pool.query(`
    ALTER TABLE articles ADD COLUMN IF NOT EXISTS purchase_price DECIMAL(10,2) NOT NULL DEFAULT 0.00 AFTER price;
  `).catch(() => {
    // Spalte existiert bereits oder MySQL < 8.0 ohne IF NOT EXISTS – ignorieren.
  });

  // Helpful index/constraint for CSV upserts
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_articles_name_category
    ON articles (name, category_id);
  `).catch(() => {
    // MySQL < 8.0 doesn't support IF NOT EXISTS for indexes; ignore if already exists.
  });
}

async function ensureAdminUser() {
  const username = process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD || 'admin';

  const [rows] = await pool.query('SELECT id FROM users WHERE username = ? LIMIT 1', [username]);
  if (rows.length > 0) {
    console.log(`Admin user '${username}' exists. Skipping creation.`);
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await pool.query('INSERT INTO users (username, password_hash) VALUES (?, ?)', [username, passwordHash]);
  console.log(`Created admin user '${username}'.`);
}

async function main() {
  try {
    await ensureTables();
    await ensureAdminUser();
    console.log('Setup complete.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

