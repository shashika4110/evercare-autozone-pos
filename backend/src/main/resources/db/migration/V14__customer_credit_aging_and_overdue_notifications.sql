CREATE TABLE overdue_credit_notifications (
    id BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers(id),
    sale_id BIGINT NOT NULL REFERENCES sales(id),
    invoice_no VARCHAR(40) NOT NULL,
    customer_name VARCHAR(180) NOT NULL,
    customer_phone VARCHAR(50),
    original_credit_date TIMESTAMPTZ NOT NULL,
    outstanding_amount NUMERIC(12, 2) NOT NULL CHECK (outstanding_amount >= 0),
    overdue_days INTEGER NOT NULL CHECK (overdue_days >= 0),
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RESOLVED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_overdue_notifications_active_sale
    ON overdue_credit_notifications (sale_id)
    WHERE status = 'ACTIVE';

CREATE INDEX idx_overdue_notifications_status_days
    ON overdue_credit_notifications (status, overdue_days DESC, original_credit_date ASC);

CREATE INDEX idx_sales_unpaid_customer
    ON sales (customer_id, created_at ASC)
    WHERE customer_id IS NOT NULL AND outstanding_amount > 0;
