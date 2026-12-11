
const { Server } = require("socket.io");
const { lastValueFrom } = require("rxjs");

const { storeTelemetry } = require("../services/telemetry.service");

const {
    createTelemetryDocument
} = require("../models/telemetry.model");

const {
    createTelemetryObservable
} = require("../services/rxjs.service");

let io;

const initializeSocket = (
    httpServer,
    {
        storeTelemetryFn = storeTelemetry,
        processTelemetryFn = createTelemetryObservable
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

        socket.on("disconnect", (reason) => {
            console.log(
                `Client disconnected: ${socket.id}, Reason: ${reason}`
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

module.exports = {
    initializeSocket,
    getIO
};
