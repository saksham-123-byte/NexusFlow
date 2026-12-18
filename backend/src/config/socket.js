
const { Server } = require("socket.io");
const { lastValueFrom } = require("rxjs");

const { storeTelemetry } = require("../services/telemetry.service");

const {
    createTelemetryDocument
} = require("../models/telemetry.model");

const {
    createTelemetryObservable
} = require("../services/rxjs.service");

const {
    executeWorkflow
} = require("../services/workflow-engine.service");

let io;

// Store IDs of currently connected clients
const connectedClients = new Set();

const initializeSocket = (
    httpServer,
    {
        storeTelemetryFn = storeTelemetry,
        processTelemetryFn = createTelemetryObservable,
        executeWorkflowFn = executeWorkflow,
        dispatchWebhookEventFn = null
    } = {}
) => {
    io = new Server(httpServer, {
        cors: {
            origin: process.env.FRONTEND_URL || "*",
            methods: ["GET", "POST"]
        }
    });

    io.on("connection", (socket) => {
        console.log(`Client connected: ${socket.id}`);

        // Track the newly connected client
        connectedClients.add(socket.id);

        console.log(
            `Active connected clients: ${connectedClients.size}`
        );

        // Handle telemetry data
        socket.on("telemetry:send", async (payload, acknowledge) => {
            try {
                // Step 1: Validate and normalize incoming telemetry
                const normalizedPayload =
                    createTelemetryDocument(payload);

                // Step 2: Process telemetry through RxJS
                const processedPayload = await lastValueFrom(
                    processTelemetryFn(normalizedPayload)
                );

                // Step 3: Store processed telemetry in MongoDB
                const result = await storeTelemetryFn(processedPayload);

                console.log(
                    `Telemetry received successfully from client: ${socket.id}`
                );

                if (typeof acknowledge === "function") {
                    acknowledge({
                        success: true,
                        message: "Telemetry data received successfully",
                        insertedId: result.insertedId
                    });
                }
            } catch (error) {
                console.error(
                    "Socket telemetry error:",
                    error.message
                );

                if (typeof acknowledge === "function") {
                    acknowledge({
                        success: false,
                        message: "Failed to process telemetry data"
                    });
                }
            }
        });

        // Handle workflow execution requests
        socket.on("workflow:execute", async (workflow, acknowledge) => {
            try {
                // Step 1: Execute workflow through the workflow engine
                const result = await lastValueFrom(
                    executeWorkflowFn(workflow)
                );

                // Step 2: Prepare workflow execution result
                const response = {
                    success: true,
                    workflowName: workflow?.name || "Unknown workflow",
                    executionOrder: result.executionOrder,
                    nodeResults: result.nodeResults,
                    executionHistory: result.executionHistory,
                    executionSummary: result.executionSummary,
                    finalOutput: result.finalOutput
                };

                // Step 3: Dispatch webhook event after successful execution
                if (typeof dispatchWebhookEventFn === "function") {
                    try {
                        response.webhookDispatch =
                            await dispatchWebhookEventFn(
                                "workflow.completed",
                                response
                            );
                    } catch (webhookError) {
                        // Webhook failure must not invalidate workflow execution
                        response.webhookDispatch = {
                            success: false,
                            message: webhookError.message
                        };

                        console.error(
                            "Workflow webhook dispatch error:",
                            webhookError.message
                        );
                    }
                }

                // Step 4: Broadcast result to all connected clients
                io.emit("workflow:result", response);

                // Step 5: Acknowledge the requesting client
                if (typeof acknowledge === "function") {
                    acknowledge({
                        success: true,
                        message: "Workflow executed successfully",
                        result: response
                    });
                }

                console.log(
                    `Workflow executed successfully: ${response.workflowName}`
                );
            } catch (error) {
                console.error(
                    "Workflow execution error:",
                    error.message
                );

                const failureResponse = {
                    success: false,
                    workflowName: workflow?.name || "Unknown workflow",
                    message: error.message,
                    nodeId: error.nodeId || null,
                    nodeType: error.nodeType || null,
                    executionHistory: error.executionHistory || [],
                    executionSummary: error.executionSummary || null
                };

                // Broadcast workflow failure to connected clients
                io.emit("workflow:result", failureResponse);

                if (typeof acknowledge === "function") {
                    acknowledge({
                        success: false,
                        message: "Workflow execution failed",
                        result: failureResponse
                    });
                }
            }
        });

        socket.on("disconnect", (reason) => {
            // Remove the disconnected client
            connectedClients.delete(socket.id);

            console.log(
                `Client disconnected: ${socket.id}, Reason: ${reason}`
            );

            console.log(
                `Active connected clients: ${connectedClients.size}`
            );
        });

        socket.on("error", (error) => {
            console.error(
                `Socket error for ${socket.id}:`,
                error.message
            );
        });
    });

    console.log("Socket.IO server initialized successfully");

    return io;
};

const getIO = () => {
    if (!io) {
        throw new Error("Socket.IO has not been initialized");
    }

    return io;
};

// Return the number of currently connected clients
const getConnectedClientCount = () => {
    return connectedClients.size;
};

// Return the IDs of currently connected clients
const getConnectedClientIds = () => {
    return Array.from(connectedClients);
};

module.exports = {
    initializeSocket,
    getIO,
    getConnectedClientCount,
    getConnectedClientIds
};
