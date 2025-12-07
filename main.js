require('dotenv').config();
const { program } = require('commander');
const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const swaggerJsdoc = require('swagger-jsdoc'); 
const swaggerUi = require('swagger-ui-express');
const db = require('./db');

// Налаштування параметрів командного рядка
program
  .requiredOption('-h, --host <host>', 'Server host address')
  .requiredOption('-p, --port <port>', 'Server port')
  .requiredOption('-c, --cache <path>', 'Path to cache directory');

program.parse(process.argv);
const options = program.opts();

// Створення директорії кешу
if (!fs.existsSync(options.cache)) {
  fs.mkdirSync(options.cache, { recursive: true });
  console.log(`Cache directory created: ${options.cache}`);
}

// Swagger конфігурація
const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Inventory Service API',
      version: '2.0.0',
      description: 'API для управління інвентарем з PostgreSQL',
    },
    servers: [
      {
        url: `http://${options.host}:${options.port}`,
        description: 'Development server',
      },
    ],
  },
  apis: ['./main.js'],
};

const swaggerSpec = swaggerJsdoc(swaggerOptions);

// Ініціалізація Express
const app = express();

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// Налаштування multer для завантаження файлів
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, options.cache);
  },
  filename: (req, file, cb) => {
    const uniqueName = `${Date.now()}-${file.originalname}`;
    cb(null, uniqueName);
  }
});

const upload = multer({ storage: storage });

// Middleware для перевірки методів
app.use((req, res, next) => {
  const allowedMethods = ['GET', 'POST', 'PUT', 'DELETE'];
  if (!allowedMethods.includes(req.method)) {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  next();
});

/**
 * @swagger
 * /register:
 *   post:
 *     summary: Реєстрація нового пристрою
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - inventory_name
 *             properties:
 *               inventory_name:
 *                 type: string
 *               description:
 *                 type: string
 *               photo:
 *                 type: string
 *                 format: binary
 *     responses:
 *       201:
 *         description: Пристрій успішно зареєстровано
 */
app.post('/register', upload.single('photo'), async (req, res) => {
  const { inventory_name, description } = req.body;

  if (!inventory_name) {
    return res.status(400).json({ error: 'Inventory name is required' });
  }

  try {
    const result = await db.query(
      'INSERT INTO inventory (inventory_name, description, photo) VALUES ($1, $2, $3) RETURNING *',
      [inventory_name, description || '', req.file ? req.file.filename : null]
    );

    res.status(201).json({
      message: 'Item registered successfully',
      item: result.rows[0]
    });
  } catch (error) {
    console.error('Database error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * @swagger
 * /inventory:
 *   get:
 *     summary: Отримання списку всіх пристроїв
 *     responses:
 *       200:
 *         description: Список пристроїв
 */
app.get('/inventory', async (req, res) => {
  try {
    const result = await db.query('SELECT * FROM inventory ORDER BY id');
    
    const inventoryWithPhotos = result.rows.map(item => ({
      ...item,
      photo_url: item.photo 
        ? `http://${options.host}:${options.port}/inventory/${item.id}/photo` 
        : null
    }));

    res.status(200).json(inventoryWithPhotos);
  } catch (error) {
    console.error('Database error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * @swagger
 * /inventory/{id}:
 *   get:
 *     summary: Отримання інформації про конкретний пристрій
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Інформація про пристрій
 *       404:
 *         description: Пристрій не знайдено
 */
app.get('/inventory/:id', async (req, res) => {
  const id = parseInt(req.params.id);

  try {
    const result = await db.query('SELECT * FROM inventory WHERE id = $1', [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }

    const item = result.rows[0];
    const itemWithPhoto = {
      ...item,
      photo_url: item.photo 
        ? `http://${options.host}:${options.port}/inventory/${item.id}/photo` 
        : null
    };

    res.status(200).json(itemWithPhoto);
  } catch (error) {
    console.error('Database error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * @swagger
 * /inventory/{id}:
 *   put:
 *     summary: Оновлення імені або опису пристрою
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               inventory_name:
 *                 type: string
 *               description:
 *                 type: string
 *     responses:
 *       200:
 *         description: Пристрій успішно оновлено
 */
app.put('/inventory/:id', async (req, res) => {
  const id = parseInt(req.params.id);
  const { inventory_name, description } = req.body;

  try {
    // Перевіряємо чи існує запис
    const checkResult = await db.query('SELECT * FROM inventory WHERE id = $1', [id]);
    
    if (checkResult.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }

    // Оновлюємо поля
    const updates = [];
    const values = [];
    let paramCount = 1;

    if (inventory_name !== undefined) {
      updates.push(`inventory_name = $${paramCount}`);
      values.push(inventory_name);
      paramCount++;
    }

    if (description !== undefined) {
      updates.push(`description = $${paramCount}`);
      values.push(description);
      paramCount++;
    }

    updates.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(id);

    const query = `UPDATE inventory SET ${updates.join(', ')} WHERE id = $${paramCount} RETURNING *`;
    const result = await db.query(query, values);

    res.status(200).json({
      message: 'Item updated successfully',
      item: result.rows[0]
    });
  } catch (error) {
    console.error('Database error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * @swagger
 * /inventory/{id}/photo:
 *   get:
 *     summary: Отримання фото пристрою
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Зображення пристрою
 *       404:
 *         description: Пристрій або фото не знайдено
 */
app.get('/inventory/:id/photo', async (req, res) => {
  const id = parseInt(req.params.id);

  try {
    const result = await db.query('SELECT photo FROM inventory WHERE id = $1', [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }

    const item = result.rows[0];

    if (!item.photo) {
      return res.status(404).json({ error: 'Photo not found' });
    }

    const photoPath = path.join(__dirname, options.cache, item.photo);

    if (!fs.existsSync(photoPath)) {
      return res.status(404).json({ error: 'Photo file not found' });
    }

    res.setHeader('Content-Type', 'image/jpeg');
    res.sendFile(photoPath);
  } catch (error) {
    console.error('Database error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * @swagger
 * /inventory/{id}/photo:
 *   put:
 *     summary: Оновлення фото пристрою
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               photo:
 *                 type: string
 *                 format: binary
 *     responses:
 *       200:
 *         description: Фото успішно оновлено
 */
app.put('/inventory/:id/photo', upload.single('photo'), async (req, res) => {
  const id = parseInt(req.params.id);

  try {
    const result = await db.query('SELECT photo FROM inventory WHERE id = $1', [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }

    const oldPhoto = result.rows[0].photo;

    // Видалення старого фото
    if (oldPhoto) {
      const oldPhotoPath = path.join(options.cache, oldPhoto);
      if (fs.existsSync(oldPhotoPath)) {
        fs.unlinkSync(oldPhotoPath);
      }
    }

    // Оновлення фото
    const newPhoto = req.file ? req.file.filename : null;
    const updateResult = await db.query(
      'UPDATE inventory SET photo = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
      [newPhoto, id]
    );

    res.status(200).json({
      message: 'Photo updated successfully',
      item: updateResult.rows[0]
    });
  } catch (error) {
    console.error('Database error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * @swagger
 * /inventory/{id}:
 *   delete:
 *     summary: Видалення пристрою
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Пристрій успішно видалено
 */
app.delete('/inventory/:id', async (req, res) => {
  const id = parseInt(req.params.id);

  try {
    const result = await db.query('SELECT photo FROM inventory WHERE id = $1', [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }

    const item = result.rows[0];

    // Видалення фото
    if (item.photo) {
      const photoPath = path.join(options.cache, item.photo);
      if (fs.existsSync(photoPath)) {
        fs.unlinkSync(photoPath);
      }
    }

    // Видалення зі БД
    await db.query('DELETE FROM inventory WHERE id = $1', [id]);

    res.status(200).json({
      message: 'Item deleted successfully',
      id: id
    });
  } catch (error) {
    console.error('Database error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Веб форми
app.get('/RegisterForm.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'RegisterForm.html'));
});

app.get('/SearchForm.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'SearchForm.html'));
});

/**
 * @swagger
 * /search:
 *   post:
 *     summary: Пошук пристрою за ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/x-www-form-urlencoded:
 *           schema:
 *             type: object
 *             required:
 *               - id
 *             properties:
 *               id:
 *                 type: integer
 *               has_photo:
 *                 type: string
 *     responses:
 *       200:
 *         description: Пристрій знайдено
 */
app.post('/search', async (req, res) => {
  const id = parseInt(req.body.id);
  const hasPhoto = req.body.has_photo === 'true';

  try {
    const result = await db.query('SELECT * FROM inventory WHERE id = $1', [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }

    const item = result.rows[0];
    let description = item.description;

    // Додати посилання на фото до опису, якщо потрібно
    if (hasPhoto && item.photo) {
      const photoUrl = `http://${options.host}:${options.port}/inventory/${item.id}/photo`;
      description += ` [Фото: ${photoUrl}]`;
    }

    const resultItem = {
      id: item.id,
      inventory_name: item.inventory_name,
      description: description,
      photo_url: item.photo 
        ? `http://${options.host}:${options.port}/inventory/${item.id}/photo` 
        : null
    };

    res.status(200).json(resultItem);
  } catch (error) {
    console.error('Database error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Запуск сервера з перевіркою БД
async function startServer() {
  try {
    // Тестуємо з'єднання з БД
    const dbConnected = await db.testConnection();
    
    if (!dbConnected) {
      console.error('Failed to connect to database. Exiting...');
      process.exit(1);
    }

    // Запускаємо сервер
    app.listen(options.port, options.host, () => {
      console.log(`Server running at http://${options.host}:${options.port}/`);
      console.log(`Swagger docs available at http://${options.host}:${options.port}/docs`);
      console.log(`Debugger listening on port 9229`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

startServer();