CREATE TABLE api_idempotency_keys (
    idempotency_key VARCHAR(120) NOT NULL,
    endpoint VARCHAR(120) NOT NULL,
    response_status INTEGER NOT NULL,
    response_body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (idempotency_key, endpoint)
);

CREATE INDEX idx_api_idempotency_created_at
    ON api_idempotency_keys (created_at);
