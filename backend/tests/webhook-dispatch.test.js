const test = require("node:test");
const assert = require("node:assert/strict");

const {
    createWebhookDispatchService
} = require("../src/services/webhook-dispatch.service");

const eventPayload = {
    eventId: "event-001",
    workflowName: "Temperature Monitoring",
    data: {
        temperature: 35
    }
};

// Test 1: Successful delivery to one webhook
test("Should deliver an event to one active webhook", async () => {
    const dispatcher = createWebhookDispatchService({
        getActiveWebhooksFn: async (eventType) => {
            assert.equal(eventType, "workflow.completed");

            return [
                { id: "webhook-1", url: "https://example.com/hook" }
            ];
        },
        deliverWebhookFn: async () => ({
            success: true,
            attempts: 1,
            statusCode: 200,
            message: "Webhook delivered successfully"
        })
    });

    const result = await dispatcher.dispatchWebhookEvent(
        "workflow.completed",
        eventPayload
    );

    assert.equal(result.totalWebhooks, 1);
    assert.equal(result.successfulDeliveries, 1);
    assert.equal(result.failedDeliveries, 0);
    assert.equal(result.results[0].success, true);

    console.log("PASS: Single webhook delivery");
});

// Test 2: Delivery to multiple webhooks
test("Should deliver an event to multiple active webhooks", async () => {
    const deliveredUrls = [];

    const dispatcher = createWebhookDispatchService({
        getActiveWebhooksFn: async () => [
            { id: "webhook-1", url: "https://example.com/one" },
            { id: "webhook-2", url: "https://example.com/two" },
            { id: "webhook-3", url: "https://example.com/three" }
        ],
        deliverWebhookFn: async (url) => {
            deliveredUrls.push(url);

            return {
                success: true,
                attempts: 1,
                statusCode: 200,
                message: "Delivered"
            };
        }
    });

    const result = await dispatcher.dispatchWebhookEvent(
        "workflow.completed",
        eventPayload
    );

    assert.equal(result.totalWebhooks, 3);
    assert.equal(result.successfulDeliveries, 3);
    assert.equal(result.failedDeliveries, 0);
    assert.equal(deliveredUrls.length, 3);

    console.log("PASS: Multiple webhook deliveries");
});

// Test 3: One failure should not stop other deliveries
test("Should continue delivery when one webhook fails", async () => {
    const dispatcher = createWebhookDispatchService({
        getActiveWebhooksFn: async () => [
            { id: "webhook-1", url: "https://example.com/one" },
            { id: "webhook-2", url: "https://example.com/two" },
            { id: "webhook-3", url: "https://example.com/three" }
        ],
        deliverWebhookFn: async (url) => {
            if (url.endsWith("/two")) {
                return {
                    success: false,
                    attempts: 3,
                    statusCode: 500,
                    message: "Server error"
                };
            }

            return {
                success: true,
                attempts: 1,
                statusCode: 200,
                message: "Delivered"
            };
        }
    });

    const result = await dispatcher.dispatchWebhookEvent(
        "workflow.completed",
        eventPayload
    );

    assert.equal(result.totalWebhooks, 3);
    assert.equal(result.successfulDeliveries, 2);
    assert.equal(result.failedDeliveries, 1);
    assert.equal(result.results[1].success, false);

    console.log("PASS: Partial webhook delivery failure");
});

// Test 4: No matching active webhooks
test("Should return an empty summary when no webhooks match", async () => {
    const dispatcher = createWebhookDispatchService({
        getActiveWebhooksFn: async () => [],
        deliverWebhookFn: async () => {
            throw new Error("Should not be called");
        }
    });

    const result = await dispatcher.dispatchWebhookEvent(
        "workflow.completed",
        eventPayload
    );

    assert.equal(result.totalWebhooks, 0);
    assert.equal(result.successfulDeliveries, 0);
    assert.equal(result.failedDeliveries, 0);
    assert.deepEqual(result.results, []);

    console.log("PASS: No matching webhooks");
});

// Test 5: Invalid webhook URL configuration
test("Should report invalid webhook configurations", async () => {
    const dispatcher = createWebhookDispatchService({
        getActiveWebhooksFn: async () => [
            { id: "webhook-1", url: "" }
        ],
        deliverWebhookFn: async () => {
            throw new Error("Should not be called");
        }
    });

    const result = await dispatcher.dispatchWebhookEvent(
        "workflow.completed",
        eventPayload
    );

    assert.equal(result.failedDeliveries, 1);
    assert.equal(result.results[0].success, false);
    assert.equal(
        result.results[0].message,
        "Webhook configuration has an invalid URL"
    );

    console.log("PASS: Invalid webhook configuration");
});

// Test 6: Delivery function throws an error
test("Should handle unexpected webhook delivery errors", async () => {
    const dispatcher = createWebhookDispatchService({
        getActiveWebhooksFn: async () => [
            { id: "webhook-1", url: "https://example.com/hook" }
        ],
        deliverWebhookFn: async () => {
            throw new Error("Unexpected network failure");
        }
    });

    const result = await dispatcher.dispatchWebhookEvent(
        "workflow.completed",
        eventPayload
    );

    assert.equal(result.failedDeliveries, 1);
    assert.equal(result.results[0].success, false);
    assert.equal(
        result.results[0].message,
        "Unexpected network failure"
    );

    console.log("PASS: Unexpected delivery error handling");
});

// Test 7: Reject invalid event type
test("Should reject an empty event type", async () => {
    const dispatcher = createWebhookDispatchService({
        getActiveWebhooksFn: async () => []
    });

    await assert.rejects(
        dispatcher.dispatchWebhookEvent("", eventPayload),
        /Event type must be a non-empty string/
    );

    console.log("PASS: Event type validation");
});

// Test 8: Reject invalid event payload
test("Should reject an invalid event payload", async () => {
    const dispatcher = createWebhookDispatchService({
        getActiveWebhooksFn: async () => []
    });

    await assert.rejects(
        dispatcher.dispatchWebhookEvent("workflow.completed", null),
        /Event payload must be a valid object/
    );

    console.log("PASS: Event payload validation");
});
