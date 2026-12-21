ALTER TABLE sales
    ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_sales_created_by_user
    ON sales (created_by_user_id);
