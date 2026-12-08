
const { Server } = require("socket.io");

let io;

const initializeSocket = (httpServer) => {
    io = new Server(httpServer, {
        cors: {
            origin: process.env.FRONTEND_URL || "*",
            methods: ["GET", "POST"]
        }
    });

    io.on("connection", (socket) => {
        console.log(`Client connected: ${socket.id}`);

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
