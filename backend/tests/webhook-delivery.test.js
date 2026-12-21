
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

const {
    deliverWebhook: productionDeliverWebhook,
    createWebhookDeliveryService
} = require("../src/services/webhook-delivery.service");

// Test-only resolver for local mock servers.
const testDeliveryService = createWebhookDeliveryService({
    resolveWebhookUrlFn: async (webhookUrl) => {
        const url = new URL(webhookUrl);

        if (!["http:", "https:"].includes(url.protocol)) {
            throw new Error("Webhook URL must use HTTP or HTTPS");
        }

        return {
            url,
            addresses: [{
                address: "127.0.0.1",
                family: 4
            }]
        };
    }
});

const { deliverWebhook } = testDeliveryService;

// Helper: start a local mock HTTP server
const startMockServer = (handler) => {
    return new Promise((resolve, reject) => {
        const server = http.createServer(handler);

        server.once("error", reject);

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
        assert.equal(result.attempts, 1);
        assert.deepEqual(receivedPayload, payload);
        assert.equal(result.response, "Webhook received");

        console.log("PASS: Successful webhook delivery");
    } finally {
        await closeMockServer(server);
    }
});

// Test 2: Non-success HTTP response
test("Should handle failed webhook response", async () => {
    const { server, url } = await startMockServer((req, res) => {
        res.writeHead(500);
        res.end("Internal Server Error");
    });

    try {
        const result = await deliverWebhook(
            url,
            { event: "workflow.failed" },
            5000,
            { maxRetries: 0 }
        );

        assert.equal(result.success, false);
        assert.equal(result.statusCode, 500);
        assert.equal(result.attempts, 1);

        console.log("PASS: Webhook failure handled");
    } finally {
        await closeMockServer(server);
    }
});

// Test 3: Invalid URL
test("Should reject an invalid webhook URL", async () => {
    const result = await productionDeliverWebhook(
        "invalid-url",
        { event: "test" }
    );

    assert.equal(result.success, false);
    assert.equal(result.attempts, 0);

    console.log("PASS: Invalid URL rejected");
});

// Test 4: Unsupported URL protocol
test("Should reject unsupported URL protocols", async () => {
    const result = await productionDeliverWebhook(
        "ftp://example.com/webhook",
        { event: "test" }
    );

    assert.equal(result.success, false);
    assert.equal(result.attempts, 0);

    console.log("PASS: Unsupported protocol rejected");
});

// Test 5: Retry failed delivery and succeed
test("Should retry failed delivery and eventually succeed", async () => {
    let requestCount = 0;

    const { server, url } = await startMockServer((req, res) => {
        requestCount++;

        if (requestCount < 3) {
            res.writeHead(503);
            res.end("Service unavailable");
        } else {
            res.writeHead(200);
            res.end("Delivered");
        }
    });

    try {
        const result = await deliverWebhook(
            url,
            { event: "telemetry.created" },
            2000,
            { maxRetries: 2, retryDelay: 10 }
        );

        assert.equal(result.success, true);
        assert.equal(result.attempts, 3);
        assert.equal(requestCount, 3);

        console.log("PASS: Webhook retry succeeded");
    } finally {
        await closeMockServer(server);
    }
});

// Test 6: Stop after maximum retry attempts
test("Should stop after maximum retry attempts", async () => {
    let requestCount = 0;

    const { server, url } = await startMockServer((req, res) => {
        requestCount++;
        res.writeHead(500);
        res.end("Server error");
    });

    try {
        const result = await deliverWebhook(
            url,
            { event: "workflow.failed" },
            2000,
            { maxRetries: 2, retryDelay: 10 }
        );

        assert.equal(result.success, false);
        assert.equal(result.statusCode, 500);
        assert.equal(result.attempts, 3);
        assert.equal(requestCount, 3);

        console.log("PASS: Maximum retry attempts enforced");
    } finally {
        await closeMockServer(server);
    }
});

// Test 7: Handle webhook timeout
test("Should handle webhook request timeout", async () => {
    const { server, url } = await startMockServer((req, res) => {
        // Intentionally keep the request open.
    });

    try {
        const result = await deliverWebhook(
            url,
            { event: "timeout.test" },
            100,
            { maxRetries: 0 }
        );

        assert.equal(result.success, false);
        assert.equal(result.attempts, 1);

        console.log("PASS: Webhook timeout handled");
    } finally {
        server.closeAllConnections();
        await closeMockServer(server);
    }
});

// Test 8: Reject null resolver output
test("Should reject null resolver output", async () => {
    const service = createWebhookDeliveryService({
        resolveWebhookUrlFn: async () => null
    });

    const result = await service.deliverWebhook(
        "https://example.com/hook",
        { event: "test" }
    );

    assert.equal(result.success, false);
    assert.equal(result.attempts, 0);
    assert.match(result.message, /invalid connection details/i);

    console.log("PASS: Null resolver output rejected");
});

// Test 9: Reject empty resolver addresses
test("Should reject empty resolver addresses", async () => {
    const service = createWebhookDeliveryService({
        resolveWebhookUrlFn: async () => ({
            url: new URL("https://example.com/hook"),
            addresses: []
        })
    });

    const result = await service.deliverWebhook(
        "https://example.com/hook",
        { event: "test" }
    );

    assert.equal(result.success, false);
    assert.equal(result.attempts, 0);

    console.log("PASS: Empty resolver addresses rejected");
});

// Test 10: Reject malformed IP address
test("Should reject malformed resolver IP address", async () => {
    const service = createWebhookDeliveryService({
        resolveWebhookUrlFn: async () => ({
            url: new URL("https://example.com/hook"),
            addresses: [{
                address: "invalid-ip",
                family: 4
            }]
        })
    });

    const result = await service.deliverWebhook(
        "https://example.com/hook",
        { event: "test" }
    );

    assert.equal(result.success, false);
    assert.equal(result.attempts, 0);

    console.log("PASS: Malformed resolver IP rejected");
});

// Test 11: Reject null address entry
test("Should reject null resolver address entries", async () => {
    const service = createWebhookDeliveryService({
        resolveWebhookUrlFn: async () => ({
            url: new URL("https://example.com/hook"),
            addresses: [null]
        })
    });

    const result = await service.deliverWebhook(
        "https://example.com/hook",
        { event: "test" }
    );

    assert.equal(result.success, false);
    assert.equal(result.attempts, 0);

    console.log("PASS: Null resolver address entry rejected");
});

