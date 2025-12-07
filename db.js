require('dotenv').config();
const { Pool } = require('pg');

// Створюємо пул з'єднань
const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  max: 20, // максимум з'єднань
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});

// Перевірка з'єднання при старті
pool.on('connect', () => {
  console.log('Connected to PostgreSQL database');
});

pool.on('error', (err) => {
  console.error('Unexpected error on idle client', err);
  process.exit(-1);
});

// Тестування з'єднання
async function testConnection() {
  try {
    const client = await pool.connect();
    console.log('Database connection test successful');
    client.release();
    return true;
  } catch (err) {
    console.error('Database connection test failed:', err);
    return false;
  }
}

module.exports = {
  pool,
  testConnection,
  // CRUD операції
  query: (text, params) => pool.query(text, params),
};