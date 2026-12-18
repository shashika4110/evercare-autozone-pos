ALTER TABLE sales
    ADD COLUMN IF NOT EXISTS previous_balance NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (previous_balance >= 0),
    ADD COLUMN IF NOT EXISTS previous_arrears_paid NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (previous_arrears_paid >= 0),
    ADD COLUMN IF NOT EXISTS total_payment_received NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_payment_received >= 0);

UPDATE sales s
SET previous_balance = GREATEST(0, cl.balance_after - cl.debit_amount),
    total_payment_received = s.paid_amount
FROM customer_ledger cl
WHERE cl.reference_type = 'SALE'
  AND cl.transaction_type = 'SALE'
  AND cl.reference_id = s.id
  AND s.customer_id IS NOT NULL;

UPDATE sales
SET total_payment_received = paid_amount
WHERE total_payment_received = 0 AND paid_amount > 0;
