
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

const { io } = require("socket.io-client");
const { of, throwError } = require("rxjs");

const {
    initializeSocket
} = require("../src/config/socket");

const createWorkflow = () => ({
    name: "Day 5 Socket Integration Test",
    nodes: [
        {
            id: "source",
            type: "DATA_SOURCE",
            position: { x: 0, y: 0 },
            config: { value: 10 }
        },
        {
            id: "math",
            type: "MATH_OPERATION",
            position: { x: 200, y: 0 },
            config: { operation: "multiply", operand: 5 }
        }
    ],
    edges: [
        {
            id: "e1",
            source: "source",
            target: "math"
        }
    ]
});

const startTestServer = async (
    executeWorkflowFn,
    dispatchWebhookEventFn
) => {
    const httpServer = http.createServer();

    const socketServer = initializeSocket(httpServer, {
        executeWorkflowFn,
        dispatchWebhookEventFn
    });

    await new Promise((resolve) => {
        httpServer.listen(0, resolve);
    });

    const address = httpServer.address();
    const url = `http://localhost:${address.port}`;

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

const waitForEvent = (client, eventName) => {
    return new Promise((resolve) => {
        client.once(eventName, resolve);
    });
};

// Test 1: Successful workflow result broadcast
test("Socket.IO broadcasts successful workflow results to all clients", async () => {
    const workflowResult = {
        success: true,
        executionOrder: ["source", "math"],
        nodeResults: {
            source: { data: 10 },
            math: { data: 50 }
        },
        executionHistory: [],
        executionSummary: {
            totalNodes: 2,
            successfulNodes: 2,
            failedNodes: 0
        },
        finalOutput: { data: 50 }
    };

    const server = await startTestServer(() => of(workflowResult));

    const clients = [];

    try {
        const client1 = await server.createClient();
        const client2 = await server.createClient();

        clients.push(client1, client2);

        const result1 = waitForEvent(client1, "workflow:result");
        const result2 = waitForEvent(client2, "workflow:result");

        const acknowledgement = new Promise((resolve) => {
            client1.emit(
                "workflow:execute",
                createWorkflow(),
                resolve
            );
        });

        const [broadcast1, broadcast2, ack] = await Promise.all([
            result1,
            result2,
            acknowledgement
        ]);

        assert.equal(broadcast1.success, true);
        assert.equal(broadcast2.success, true);

        assert.equal(broadcast1.finalOutput.data, 50);
        assert.equal(broadcast2.finalOutput.data, 50);

        assert.equal(ack.success, true);

        console.log("PASS: Successful workflow broadcast to both clients");
    } finally {
        await server.close(clients);
    }
});

// Test 2: Failed workflow result broadcast
test("Socket.IO broadcasts workflow execution failures to all clients", async () => {
    const workflowError = new Error("Workflow execution failed");
    workflowError.nodeId = "math";
    workflowError.nodeType = "MATH_OPERATION";

    const server = await startTestServer(() =>
        throwError(() => workflowError)
    );

    const clients = [];

    try {
        const client1 = await server.createClient();
        const client2 = await server.createClient();

        clients.push(client1, client2);

        const result1 = waitForEvent(client1, "workflow:result");
        const result2 = waitForEvent(client2, "workflow:result");

        const acknowledgement = new Promise((resolve) => {
            client1.emit(
                "workflow:execute",
                createWorkflow(),
                resolve
            );
        });

        const [broadcast1, broadcast2, ack] = await Promise.all([
            result1,
            result2,
            acknowledgement
        ]);

        assert.equal(broadcast1.success, false);
        assert.equal(broadcast2.success, false);

        assert.equal(broadcast1.message, "Workflow execution failed");
        assert.equal(broadcast1.nodeId, "math");

        assert.equal(ack.success, false);

        console.log("PASS: Workflow failure broadcast to both clients");
    } finally {
        await server.close(clients);
    }
});

// Test 3: Successful workflow triggers webhook dispatch
test("Socket.IO dispatches webhook after successful workflow execution", async () => {
    const workflowResult = {
        success: true,
        executionOrder: ["source", "math"],
        nodeResults: {
            source: { data: 10 },
            math: { data: 50 }
        },
        executionHistory: [],
        executionSummary: {
            totalNodes: 2,
            successfulNodes: 2,
            failedNodes: 0
        },
        finalOutput: { data: 50 }
    };

    let dispatchedEventType = null;
    let dispatchedPayload = null;
    let dispatchCallCount = 0;

    const dispatchWebhookEventFn = async (eventType, payload) => {
        dispatchCallCount++;
        dispatchedEventType = eventType;
        dispatchedPayload = payload;

        return {
            eventType,
            totalWebhooks: 1,
            successfulDeliveries: 1,
            failedDeliveries: 0,
            results: [
                {
                    webhookId: "webhook-1",
                    success: true,
                    attempts: 1,
                    statusCode: 200,
                    message: "Webhook delivered successfully"
                }
            ]
        };
    };

    const server = await startTestServer(
        () => of(workflowResult),
        dispatchWebhookEventFn
    );

    const clients = [];

    try {
        const client = await server.createClient();
        clients.push(client);

        const broadcastPromise = waitForEvent(
            client,
            "workflow:result"
        );

        const acknowledgement = new Promise((resolve) => {
            client.emit(
                "workflow:execute",
                createWorkflow(),
                resolve
            );
        });

        const [broadcast, ack] = await Promise.all([
            broadcastPromise,
            acknowledgement
        ]);

        assert.equal(dispatchCallCount, 1);
        assert.equal(dispatchedEventType, "workflow.completed");

        assert.equal(
            dispatchedPayload.workflowName,
            "Day 5 Socket Integration Test"
        );

        assert.equal(dispatchedPayload.finalOutput.data, 50);

        assert.equal(broadcast.success, true);
        assert.equal(ack.success, true);

        assert.equal(
            broadcast.webhookDispatch.successfulDeliveries,
            1
        );

        assert.equal(
            broadcast.webhookDispatch.failedDeliveries,
            0
        );

        console.log("PASS: Successful workflow webhook dispatch");
    } finally {
        await server.close(clients);
    }
});

// Test 4: Webhook failure must not affect workflow execution
test("Socket.IO preserves workflow success when webhook dispatch fails", async () => {
    const workflowResult = {
        success: true,
        executionOrder: ["source", "math"],
        nodeResults: {
            source: { data: 10 },
            math: { data: 50 }
        },
        executionHistory: [],
        executionSummary: {
            totalNodes: 2,
            successfulNodes: 2,
            failedNodes: 0
        },
        finalOutput: { data: 50 }
    };

    const dispatchWebhookEventFn = async () => {
        throw new Error("Webhook service unavailable");
    };

    const server = await startTestServer(
        () => of(workflowResult),
        dispatchWebhookEventFn
    );

    const clients = [];

    try {
        const client = await server.createClient();
        clients.push(client);

        const broadcastPromise = waitForEvent(
            client,
            "workflow:result"
        );

        const acknowledgement = new Promise((resolve) => {
            client.emit(
                "workflow:execute",
                createWorkflow(),
                resolve
            );
        });

        const [broadcast, ack] = await Promise.all([
            broadcastPromise,
            acknowledgement
        ]);

        // Workflow must remain successful
        assert.equal(broadcast.success, true);
        assert.equal(ack.success, true);

        assert.equal(
            broadcast.finalOutput.data,
            50
        );

        // Webhook failure must be reported separately
        assert.equal(
            broadcast.webhookDispatch.success,
            false
        );

        assert.equal(
            broadcast.webhookDispatch.message,
            "Webhook service unavailable"
        );

        console.log("PASS: Webhook failure does not affect workflow execution");
    } finally {
        await server.close(clients);
    }
});
