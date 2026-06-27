# Async Job Performance Lab

Compares two async processing strategies:

- `CRON`: database polling with optional PostgreSQL advisory locks.
- `QUEUE`: Redis-backed BullMQ workers with priority, concurrency, retries, and Bull Board observability.

## Run Everything

```sh
docker-compose up -d
```

Services:

- API: `http://localhost:3000`
- Bull Board: `http://localhost:3000/admin/queues`
- Postgres: `localhost:5432`
- Redis: `localhost:6379`

The API, cron worker, and queue worker run migrations automatically on startup.

## Submit Jobs

```sh
curl -X POST http://localhost:3000/api/export \
  -H "content-type: application/json" \
  -d '{"type":"QUEUE","priority":1,"user_id":"demo-user"}'
```

Use `"type":"CRON"` to submit work for the polling path.

To force queue retry behavior:

```sh
curl -X POST http://localhost:3000/api/export \
  -H "content-type: application/json" \
  -d '{"type":"QUEUE","priority":1,"user_id":"FORCE_FAIL"}'
```

## Benchmark

After the services are healthy:

```sh
docker-compose --profile benchmark run --rm benchmark
```

The benchmark writes:

```txt
output/benchmarking.json
```

with average latency, p95 latency, and throughput for both strategies.

## Useful Checks

```sh
docker-compose ps
docker-compose logs -f cron-worker
docker-compose logs -f queue-worker
```

Run multiple cron workers to verify advisory locking:

```sh
docker-compose up -d --scale cron-worker=2
```
