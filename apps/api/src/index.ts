import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 3001);

createServer((_request, response) => {
  response.writeHead(404).end();
}).listen(port);
