
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

const { io } = require("socket.io-client");

const {
    initializeSocket,
    getConnectedClientCount,
    getConnectedClientIds
} = require("../src/config/socket");

const startTestServer = async () => {
    const httpServer = http.createServer();
    const socketServer = initializeSocket(httpServer);

    await new Promise((resolve) => {
        httpServer.listen(0, "127.0.0.1", resolve);
    });

    const address = httpServer.address();
    const url = `http://127.0.0.1:${address.port}`;

    const createClient = async () => {
        const client = io(url, {
            transports: ["websocket"],
            reconnection: false
        });

        await new Promise((resolve, reject) => {
            client.once("connect", resolve);
            client.once("connect_error", reject);
        });

        return client;
    };

    return {
        createClient,
        close: async (clients) => {
            clients.forEach((client) => client.disconnect());

            await new Promise((resolve) => {
                socketServer.close(resolve);
            });
        }
    };
};

// Test 1: Track multiple connected clients
test("Socket.IO tracks multiple connected clients", async () => {
    const server = await startTestServer();
    const clients = [];

    try {
        assert.equal(getConnectedClientCount(), 0);

        const client1 = await server.createClient();
        clients.push(client1);

        assert.equal(getConnectedClientCount(), 1);

        const client2 = await server.createClient();
        clients.push(client2);

        assert.equal(getConnectedClientCount(), 2);

        const clientIds = getConnectedClientIds();

        assert.equal(clientIds.length, 2);
        assert.ok(clientIds.includes(client1.id));
        assert.ok(clientIds.includes(client2.id));

        console.log("PASS: Multiple connected clients tracked successfully");
    } finally {
        await server.close(clients);
    }
});

// Test 2: Remove disconnected clients
test("Socket.IO removes disconnected clients from tracking", async () => {
    const server = await startTestServer();
    const clients = [];

    try {
        const client1 = await server.createClient();
        const client2 = await server.createClient();

        clients.push(client1, client2);

        assert.equal(getConnectedClientCount(), 2);

        const disconnectedClientId = client1.id;

        // Wait for the server to process the disconnect
        const disconnectHandled = new Promise((resolve) => {
            const checkDisconnect = () => {
                if (!getConnectedClientIds().includes(disconnectedClientId)) {
                    resolve();
                    return;
                }

                setImmediate(checkDisconnect);
            };

            checkDisconnect();
        });

        client1.disconnect();

        await disconnectHandled;

        assert.equal(getConnectedClientCount(), 1);
        assert.ok(!getConnectedClientIds().includes(disconnectedClientId));
        assert.ok(getConnectedClientIds().includes(client2.id));

        console.log("PASS: Disconnected client removed successfully");
    } finally {
        await server.close(clients);
    }
});
