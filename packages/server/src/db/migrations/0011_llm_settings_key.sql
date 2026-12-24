-- The worker looked the connection up under "llm" while the server had saved it as "***".
UPDATE "settings" SET "key" = 'llm' WHERE "key" = '***';
