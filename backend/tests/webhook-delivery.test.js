
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

const {
    deliverWebhook
} = require("../src/services/webhook-delivery.service");

// Helper: start a local mock HTTP server
const startMockServer = (handler) => {
    return new Promise((resolve) => {
        const server = http.createServer(handler);

        server.listen(0, "127.0.0.1", () => {
            const address = server.address();

            resolve({
                server,
                url: `http://127.0.0.1:${address.port}`
            });
        });
    });
};

// Helper: close the mock server
const closeMockServer = (server) => {
    return new Promise((resolve, reject) => {
        server.close((error) => {
            if (error) reject(error);
            else resolve();
        });
    });
};

// Test 1: Successful webhook delivery
test("Should deliver webhook successfully", async () => {
    let receivedPayload;

    const { server, url } = await startMockServer(
        async (req, res) => {
            let body = "";

            for await (const chunk of req) {
                body += chunk;
            }

            receivedPayload = JSON.parse(body);

            assert.equal(req.method, "POST");
            assert.equal(
                req.headers["content-type"],
                "application/json"
            );

            res.writeHead(200);
            res.end("Webhook received");
        }
    );

    try {
        const payload = {
            event: "telemetry.created",
            deviceId: "device-101",
            value: 25
        };

        const result = await deliverWebhook(url, payload);

        assert.equal(result.success, true);
        assert.equal(result.statusCode, 200);
        assert.deepEqual(receivedPayload, payload);

        console.log("PASS: Successful webhook delivery");
    } finally {
        await closeMockServer(server);
    }
});

// Test 2: Non-success HTTP response
test("Should handle failed webhook response", async () => {
    const { server, url } = await startMockServer(
        (req, res) => {
            res.writeHead(500);
            res.end("Internal Server Error");
        }
    );

    try {
        const result = await deliverWebhook(url, {
            event: "workflow.failed"
        });

        assert.equal(result.success, false);

        console.log("PASS: Webhook failure handled");
    } finally {
        await closeMockServer(server);
    }
});

// Test 3: Invalid URL
test("Should reject an invalid webhook URL", async () => {
    const result = await deliverWebhook(
        "invalid-url",
        { event: "test" }
    );

    assert.equal(result.success, false);

    console.log("PASS: Invalid URL rejected");
});

// Test 4: Unsupported URL protocol
test("Should reject unsupported URL protocols", async () => {
    const result = await deliverWebhook(
        "ftp://example.com/webhook",
        { event: "test" }
    );

    assert.equal(result.success, false);

    console.log("PASS: Unsupported protocol rejected");
});
