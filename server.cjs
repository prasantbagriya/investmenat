// Hostinger Passenger CommonJS Wrapper for InvestMant
const fs = require('fs');
const path = require('path');

const logPath = path.join(__dirname, 'passenger_debug.log');

try {
    fs.writeFileSync(logPath, `=== InvestMant Passenger Debug Started ${new Date().toISOString()} ===\n`);
} catch (e) {
    console.error('Failed to initialize passenger_debug.log:', e);
}

function redactSensitive(text) {
    return String(text)
        .replace(/-----BEGIN [A-Z0-9\s]+ PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9\s]+ PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
        .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]')
        .replace(/((?:api[_-]?key|token|secret|password|authorization)\s*[:=]\s*["']?)[^\s"',&}]+/gi, '$1[REDACTED]');
}

const MAX_LOG_BYTES = 2 * 1024 * 1024;

function appendToLog(prefix, args) {
    const time = new Date().toISOString();
    const message = redactSensitive(args.map(arg => {
        if (arg instanceof Error) return arg.stack || arg.toString();
        if (typeof arg === 'object') {
            try { return JSON.stringify(arg, null, 2); } catch (e) { return String(arg); }
        }
        return String(arg);
    }).join(' '));
    
    try {
        if (fs.existsSync(logPath) && fs.statSync(logPath).size > MAX_LOG_BYTES) {
            fs.writeFileSync(logPath, `=== Log rotated ${time} ===\n`);
        }
        fs.appendFileSync(logPath, `[${time}] [${prefix}] ${message}\n`);
    } catch (e) {
        // Fallback
    }
}

const originalLog = console.log;
const originalError = console.error;

console.log = (...args) => {
    originalLog.apply(console, args);
    appendToLog('LOG', args);
};
console.error = (...args) => {
    originalError.apply(console, args);
    appendToLog('ERROR', args);
};

const http = require('http');
const server = http.createServer();
const PORT = process.env.PORT || 3000;
server.listen(PORT);

server.on('error', (err) => {
    console.error('[CRITICAL] Server Listen Error:', err);
});

process.env.IS_WRAPPER = 'true';
process.env.NODE_ENV = 'production';

let expressApp = null;
let appLoadError = null;

server.on('request', (req, res) => {
    if (expressApp) {
        expressApp(req, res);
    } else if (appLoadError) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Service failed to start. Check server logs.' }));
    } else {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Service is starting. Please retry shortly.' }));
    }
});

async function startApp() {
    try {
        console.log('[Info] Loading server.js ESM module...');
        const appModule = await import('./server.js');
        expressApp = appModule.app;
        console.log('[Info] server.js ESM module loaded successfully.');
    } catch (err) {
        console.error("Failed to load server.js:", err);
        appLoadError = err;
    }
}

startApp();
