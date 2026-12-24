# The Flowistry database module: Postgres 16 with init scripts.
FROM postgres:16-alpine

# Runs on first initialization of a fresh volume.
COPY init/ /docker-entrypoint-initdb.d/
