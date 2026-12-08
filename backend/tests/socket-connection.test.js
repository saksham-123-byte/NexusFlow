
const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { io: createClient } = require("socket.io-client");
const { initializeSocket } = require("../src/config/socket");

test("Socket.IO server accepts and disconnects a client", async () => {
    const httpServer = http.createServer();
    const socketServer = initializeSocket(httpServer);

    await new Promise((resolve) => {
        httpServer.listen(0, "127.0.0.1", resolve);
    });

    const address = httpServer.address();
    const client = createClient(
        `http://127.0.0.1:${address.port}`,
        {
            transports: ["websocket"]
        }
    );

    try {
        await new Promise((resolve, reject) => {
            client.once("connect", resolve);
            client.once("connect_error", reject);
        });

        assert.equal(client.connected, true);

        client.disconnect();
        assert.equal(client.connected, false);
    } finally {
        client.disconnect();
        socketServer.close();
    }
});
