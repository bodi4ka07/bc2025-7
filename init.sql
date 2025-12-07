-- Створення таблиці inventory
CREATE TABLE IF NOT EXISTS inventory (
    id SERIAL PRIMARY KEY,
    inventory_name VARCHAR(255) NOT NULL,
    description TEXT DEFAULT '',
    photo VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Індекси для покращення продуктивності
CREATE INDEX IF NOT EXISTS idx_inventory_name ON inventory(inventory_name);
CREATE INDEX IF NOT EXISTS idx_created_at ON inventory(created_at DESC);

-- Тригер для автоматичного оновлення updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_inventory_updated_at 
    BEFORE UPDATE ON inventory 
    FOR EACH ROW 
    EXECUTE FUNCTION update_updated_at_column();

-- Тестові дані (опціонально)
INSERT INTO inventory (inventory_name, description) 
VALUES 
    ('Laptop Dell XPS 15', 'High-performance development laptop'),
    ('Monitor LG UltraWide', '34-inch curved monitor')
ON CONFLICT DO NOTHING;