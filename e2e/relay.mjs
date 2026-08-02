import { createServer } from "node:http";
import process from "node:process";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.RELAY_PORT ?? 5200);

/**
 * Minimal room relay: echoes every message to the other clients of the same room.
 * The room is bound at connection time from `?room=`, so a client belongs to a room
 * before it sends anything.
 */
const server = createServer((request, response) => {
  if (request.url === "/health") {
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("ok");
    return;
  }

  response.writeHead(404).end();
});

const wss = new WebSocketServer({ server });
const rooms = new WeakMap();

wss.on("connection", (socket, request) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  rooms.set(socket, url.searchParams.get("room") ?? "default");

  socket.on("message", (data) => {
    const text = data.toString();

    try {
      JSON.parse(text);
    }
    catch {
      return;
    }

    const room = rooms.get(socket);

    for (const client of wss.clients) {
      if (client === socket || client.readyState !== client.OPEN)
        continue;
      if (rooms.get(client) !== room)
        continue;

      client.send(text);
    }
  });
});

server.listen(PORT, () => {
  process.stdout.write(`relay listening on ${PORT}\n`);
});
