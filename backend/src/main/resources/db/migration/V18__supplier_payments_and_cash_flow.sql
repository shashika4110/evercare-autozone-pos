-- V18: Supplier Payments and Daily Cash Flow

-- 1. Supplier payment history
CREATE TABLE purchase_payments (
    id BIGSERIAL PRIMARY KEY,
    receipt_id BIGINT NOT NULL REFERENCES purchase_receipts(id),
    amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
    payment_method VARCHAR(30) NOT NULL
        CHECK (payment_method IN ('CASH', 'CARD', 'BANK_TRANSFER')),
    payment_notes VARCHAR(500),
    paid_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_purchase_payments_receipt
    ON purchase_payments (receipt_id);

CREATE INDEX idx_purchase_payments_paid_at
    ON purchase_payments (paid_at);


-- 2. Cash transactions
CREATE TABLE cash_transactions (
    id BIGSERIAL PRIMARY KEY,
    business_date DATE NOT NULL,
    transaction_type VARCHAR(30) NOT NULL
        CHECK (transaction_type IN (
            'EXPENSE',
            'DEPOSIT',
            'WITHDRAWAL',
            'SUPPLIER_REFUND',
            'SUPPLIER_PAYMENT'
        )),
    amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
    description VARCHAR(500) NOT NULL,

    purchase_return_id BIGINT REFERENCES purchase_returns(id),
    purchase_payment_id BIGINT REFERENCES purchase_payments(id),

    transaction_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT chk_cash_transaction_reference CHECK (
        (
            transaction_type = 'SUPPLIER_REFUND'
            AND purchase_return_id IS NOT NULL
            AND purchase_payment_id IS NULL
        )
        OR
        (
            transaction_type = 'SUPPLIER_PAYMENT'
            AND purchase_payment_id IS NOT NULL
            AND purchase_return_id IS NULL
        )
        OR
        (
            transaction_type IN ('EXPENSE', 'DEPOSIT', 'WITHDRAWAL')
            AND purchase_return_id IS NULL
            AND purchase_payment_id IS NULL
        )
    )
);

CREATE UNIQUE INDEX uq_cash_transaction_purchase_payment
    ON cash_transactions (purchase_payment_id)
    WHERE purchase_payment_id IS NOT NULL;

CREATE INDEX idx_cash_transactions_business_date
    ON cash_transactions (business_date);

CREATE INDEX idx_cash_transactions_type_date
    ON cash_transactions (transaction_type, business_date);

CREATE INDEX idx_cash_transactions_purchase_return
    ON cash_transactions (purchase_return_id);


-- 3. Daily cash closing
CREATE TABLE daily_cash_closings (
    id BIGSERIAL PRIMARY KEY,

    business_date DATE NOT NULL UNIQUE,

    opening_cash_balance NUMERIC(18, 2) NOT NULL
        CHECK (opening_cash_balance >= 0),

    actual_cash_count NUMERIC(18, 2)
        CHECK (actual_cash_count IS NULL OR actual_cash_count >= 0),

    notes VARCHAR(1000),

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);