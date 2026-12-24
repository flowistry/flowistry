-- Database init for Flowistry.
-- gen_random_uuid() is built in since PG13; pgcrypto kept for future needs.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
