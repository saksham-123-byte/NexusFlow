
require("dotenv").config();

const http = require("http");
const app = require("./src/app");
const { initializeSocket } = require("./src/config/socket");

const {
    connectDB,
    initializeTimeSeriesCollection
} = require("./src/config/database");

const PORT = process.env.PORT || 3000;

const startServer = async () => {
    try {
        await connectDB();
        await initializeTimeSeriesCollection();

        // Create HTTP server using the existing Express app
        const httpServer = http.createServer(app);

        // Attach Socket.IO to the HTTP server
        initializeSocket(httpServer);

        httpServer.listen(PORT, () => {
            console.log(`NexusFlow server running on port ${PORT}`);
        });

    } catch (error) {
        console.error("Server startup failed:", error.message);
        process.exit(1);
    }
};

startServer();
