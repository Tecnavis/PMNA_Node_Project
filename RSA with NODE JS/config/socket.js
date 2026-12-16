const { Server } = require("socket.io")
const http = require("http")
const express = require("express")

const app = express();
const server = http.createServer(app);

// Memory check: only log when memory is getting high (was a log line every 30 s)
setInterval(() => {
    const mb = Math.round(process.memoryUsage().heapUsed / 1024 / 1024);
    if (mb > 350) console.warn(`High memory usage: ${mb}MB`);
}, 60000).unref();

const io = new Server(server, {
    cors: {
        // Same allow-list as the API (CORS_ORIGINS); unset = allow all, as before
        origin: (process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean).length
            ? (process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean)
            : "*",
    },
    // Add connection limits to prevent memory issues
    maxHttpBufferSize: 1e6, // 1MB max payload
    connectTimeout: 45000,
    pingTimeout: 20000,
    pingInterval: 25000
});

const userSocketMap = {};

// Add cleanup mechanism
setInterval(() => {
    // Remove stale connections
    const now = Date.now();
    Object.entries(userSocketMap).forEach(([userId, socketId]) => {
        if (!io.sockets.sockets.has(socketId)) {
            delete userSocketMap[userId];
        }
    });
}, 60000); // Cleanup every minute

exports.getReceiverSocketId = (userId) => {
    return userSocketMap[userId]
}

io.on("connection", (socket) => {
    console.log("A user connected", socket.id);

    const userId = socket.handshake.query.userId;
    if (userId) {
        userSocketMap[userId] = socket.id;
        
        // Set timeout to auto-remove if client doesn't properly disconnect
        socket.connectionTimer = setTimeout(() => {
            if (socket.connected) {
                socket.disconnect(true);
            }
        }, 3600000); // Auto-disconnect after 1 hour
    }

    io.emit('getOnlineUsers', Object.keys(userSocketMap))

    // Admin website joins the Operations room (live driver locations) with its login token
    socket.on('join-ops', (token) => {
        try {
            const decoded = require('jsonwebtoken').verify(String(token || '').replace('Bearer ', ''), process.env.JWT_SECRET);
            const role = decoded?.user?.role || decoded?.role;
            if (['Admin', 'Staff'].includes(role)) {
                socket.join('ops');
                socket.emit('ops-joined');
            }
        } catch (e) { /* invalid token: ignore */ }
    });

    socket.on('authenticate-logger', (token) => {
        if (token === process.env.LOGGER_SECRET) {
            socket.join('logger-room');
            socket.emit('logger-authenticated');
        }
    });

    socket.on("disconnect", (reason) => {
        console.log("User disconnected:", socket.id, "Reason:", reason);
        if (userId) {
            delete userSocketMap[userId];
        }
        clearTimeout(socket.connectionTimer);
        io.emit('getOnlineUsers', Object.keys(userSocketMap))
    });

    // Handle errors
    socket.on("error", (error) => {
        console.error("Socket error:", error);
    });
});

// Handle process errors
process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception:', error);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

/** Push an event to logged-in admin website users only (Operations page). */
const emitOps = (event, data) => {
    try { io.to('ops').emit(event, data); } catch (e) { /* never break the request */ }
};

module.exports = { io, app, server, emitOps };