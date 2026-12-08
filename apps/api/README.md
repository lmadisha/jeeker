# Jeeker API

From the repository root, run `pnpm --filter api dev` for local development
or `pnpm --filter api build` to produce `apps/api/dist/index.js`.

To build the image and check the running API locally, run the first two
commands in one terminal and `curl` in another:

```sh
docker build -f apps/api/Dockerfile -t jeeker-api .
docker run --rm -p 127.0.0.1:3001:3001 jeeker-api
curl --fail --include http://127.0.0.1:3001/health
```

The API listens on port 3001 by default. Set `PORT` to use another port.
The health probe returns HTTP 200 with `{"status":"ok"}` and requires no
database connection.
