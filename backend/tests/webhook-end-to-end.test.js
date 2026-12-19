
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

const {
    createWebhookDeliveryService
} = require("../src/services/webhook-delivery.service");

const {
    createWebhookDispatchService
} = require("../src/services/webhook-dispatch.service");

const eventPayload = {
    eventId: "event-e2e-001",
    workflowName: "Temperature Monitoring",
    data: {
        temperature: 35,
        unit: "C"
    }
};

const startMockServer = (statusCode) => {
    const receivedRequests = [];

    const server = http.createServer((req, res) => {
        let body = "";

        req.on("data", (chunk) => {
            body += chunk;
        });

        req.on("end", () => {
            receivedRequests.push({
                method: req.method,
                body: JSON.parse(body)
            });

            res.writeHead(statusCode, {
                "Content-Type": "application/json"
            });

            res.end(JSON.stringify({
                message: statusCode === 200
                    ? "Webhook received"
                    : "Webhook rejected"
            }));
        });
    });

    return new Promise((resolve, reject) => {
        server.once("error", reject);

        server.listen(0, "127.0.0.1", () => {
            const address = server.address();

            resolve({
                server,
                url: `http://127.0.0.1:${address.port}/webhook`,
                receivedRequests
            });
        });
    });
};

const closeMockServer = (server) => {
    return new Promise((resolve, reject) => {
        server.closeAllConnections();

        server.close((error) => {
            if (error) {
                reject(error);
                return;
            }

            resolve();
        });
    });
};

test("Should dispatch an event through real HTTP delivery to multiple webhooks", async () => {
    const successfulServer = await startMockServer(200);
    const failedServer = await startMockServer(400);

    try {
        const deliveryService = createWebhookDeliveryService({
            resolveWebhookUrlFn: async (webhookUrl) => ({
                url: new URL(webhookUrl),
                addresses: [
                    {
                        address: "127.0.0.1",
                        family: 4
                    }
                ]
            })
        });

        const dispatcher = createWebhookDispatchService({
            getActiveWebhooksFn: async (eventType) => {
                assert.equal(eventType, "workflow.completed");

                return [
                    {
                        id: "webhook-success",
                        url: successfulServer.url
                    },
                    {
                        id: "webhook-failure",
                        url: failedServer.url
                    }
                ];
            },
            deliverWebhookFn: deliveryService.deliverWebhook
        });

        const result = await dispatcher.dispatchWebhookEvent(
            "workflow.completed",
            eventPayload
        );

        assert.equal(result.totalWebhooks, 2);
        assert.equal(result.successfulDeliveries, 1);
        assert.equal(result.failedDeliveries, 1);

        assert.equal(result.results[0].webhookId, "webhook-success");
        assert.equal(result.results[0].success, true);
        assert.equal(result.results[0].statusCode, 200);

        assert.equal(result.results[1].webhookId, "webhook-failure");
        assert.equal(result.results[1].success, false);
        assert.equal(result.results[1].statusCode, 400);

        assert.equal(successfulServer.receivedRequests.length, 1);
        assert.equal(failedServer.receivedRequests.length, 1);

        assert.deepEqual(
            successfulServer.receivedRequests[0].body,
            eventPayload
        );

        assert.deepEqual(
            failedServer.receivedRequests[0].body,
            eventPayload
        );

        assert.equal(
            successfulServer.receivedRequests[0].method,
            "POST"
        );

        assert.equal(
            failedServer.receivedRequests[0].method,
            "POST"
        );

        console.log("PASS: End-to-end webhook dispatch and HTTP delivery");
    } finally {
        await Promise.all([
            closeMockServer(successfulServer.server),
            closeMockServer(failedServer.server)
        ]);
    }
});
