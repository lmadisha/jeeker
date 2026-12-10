FROM postgis/postgis:16-3.4@sha256:44126d872ac91993766c341e369c539e8196614321765d36a6f1bab0419a5fa5

# PGDG moved Bullseye packages to its archive. Remove this rewrite when the
# base image uses a Debian release still served by apt.postgresql.org.
RUN sed -i '/bullseye-pgdg/s|https\?://apt.postgresql.org/pub/repos/apt/|https://apt-archive.postgresql.org/pub/repos/apt/|' /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-16-cron postgresql-16-pgtap \
    && rm -rf /var/lib/apt/lists/*

CMD ["postgres", "-c", "shared_preload_libraries=pg_cron", "-c", "cron.database_name=jeeker_dev", "-c", "cron.timezone=UTC", "-c", "cron.use_background_workers=on"]
