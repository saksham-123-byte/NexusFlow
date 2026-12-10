
const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { io: createClient } = require("socket.io-client");
const { initializeSocket } = require("../src/config/socket");

const validTelemetry = {
    timestamp: "2026-12-09T10:30:00.000Z",
    metadata: {
        deviceId: "device_001",
        sensorType: "temperature",
        source: "sensor"
    },
    value: 28.5,
    unit: "celsius",
    status: "active"
};

const startTestServer = async (storeTelemetryFn) => {
    const httpServer = http.createServer();

    const socketServer = initializeSocket(httpServer, {
        storeTelemetryFn
    });

    await new Promise((resolve, reject) => {
        httpServer.once("error", reject);
        httpServer.listen(0, "127.0.0.1", resolve);
    });

    const client = createClient(
        `http://127.0.0.1:${httpServer.address().port}`,
        {
            transports: ["websocket"]
        }
    );

    await new Promise((resolve, reject) => {
        client.once("connect", resolve);
        client.once("connect_error", reject);
    });

    return { client, socketServer };
};

// Test 1: Successfully receive and normalize telemetry
test("Socket.IO receives telemetry and acknowledges successful storage", async () => {
    let receivedPayload;

    const { client, socketServer } = await startTestServer(
        async (payload) => {
            receivedPayload = payload;

            return {
                insertedId: "test-inserted-id",
                data: payload
            };
        }
    );

    try {
        const response = await new Promise((resolve) => {
            client.emit("telemetry:send", validTelemetry, resolve);
        });

        // Verify timestamp normalization
        assert.ok(receivedPayload.timestamp instanceof Date);
        assert.equal(
            receivedPayload.timestamp.toISOString(),
            validTelemetry.timestamp
        );

        // Verify remaining normalized fields
        assert.deepEqual(
            receivedPayload.metadata,
            validTelemetry.metadata
        );
        assert.equal(receivedPayload.value, validTelemetry.value);
        assert.equal(receivedPayload.unit, validTelemetry.unit);
        assert.equal(receivedPayload.status, validTelemetry.status);

        assert.equal(response.success, true);
        assert.equal(
            response.message,
            "Telemetry data received successfully"
        );
        assert.equal(response.insertedId, "test-inserted-id");
    } finally {
        client.disconnect();
        await new Promise((resolve) => socketServer.close(resolve));
    }
});

// Test 2: Handle telemetry storage failure
test("Socket.IO acknowledges telemetry storage failure", async () => {
    const { client, socketServer } = await startTestServer(
        async () => {
            throw new Error("Database unavailable");
        }
    );

    try {
        const response = await new Promise((resolve) => {
            client.emit("telemetry:send", validTelemetry, resolve);
        });

        assert.equal(response.success, false);
        assert.equal(
            response.message,
            "Failed to process telemetry data"
        );
    } finally {
        client.disconnect();
        await new Promise((resolve) => socketServer.close(resolve));
    }
});

// Test 3: Reject invalid timestamp
test("Socket.IO rejects telemetry with an invalid timestamp", async () => {
    let storageCalled = false;

    const { client, socketServer } = await startTestServer(
        async () => {
            storageCalled = true;
        }
    );

    try {
        const invalidPayload = {
            ...validTelemetry,
            timestamp: "invalid-date"
        };

        const response = await new Promise((resolve) => {
            client.emit("telemetry:send", invalidPayload, resolve);
        });

        assert.equal(response.success, false);
        assert.equal(storageCalled, false);
    } finally {
        client.disconnect();
        await new Promise((resolve) => socketServer.close(resolve));
    }
});

// Test 4: Reject non-numeric telemetry value
test("Socket.IO rejects telemetry with a non-numeric value", async () => {
    let storageCalled = false;

    const { client, socketServer } = await startTestServer(
        async () => {
            storageCalled = true;
        }
    );

    try {
        const invalidPayload = {
            ...validTelemetry,
            value: "28.5"
        };

        const response = await new Promise((resolve) => {
            client.emit("telemetry:send", invalidPayload, resolve);
        });

        assert.equal(response.success, false);
        assert.equal(storageCalled, false);
    } finally {
        client.disconnect();
        await new Promise((resolve) => socketServer.close(resolve));
    }
});

// Test 5: Reject missing metadata
test("Socket.IO rejects telemetry with missing metadata", async () => {
    let storageCalled = false;

    const { client, socketServer } = await startTestServer(
        async () => {
            storageCalled = true;
        }
    );

    try {
        const invalidPayload = {
            ...validTelemetry,
            metadata: undefined
        };

        const response = await new Promise((resolve) => {
            client.emit("telemetry:send", invalidPayload, resolve);
        });

        assert.equal(response.success, false);
        assert.equal(storageCalled, false);
    } finally {
        client.disconnect();
        await new Promise((resolve) => socketServer.close(resolve));
    }
});
