const express = require('express');
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 3000;
const CONFIG_FILE = path.join(__dirname, 'config.json');

app.use(express.json());
app.use(express.static('public'));

function loadConfig() {
  if (fs.existsSync(CONFIG_FILE)) {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  }
  return { target_ip: '', target_port: 9876 };
}

function saveConfig(data) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(data, null, 2));
}

app.get('/ping', (req, res) => res.send('ok'));

app.get('/api/config', (req, res) => res.json(loadConfig()));

app.post('/api/config', (req, res) => {
  const { target_ip, target_port } = req.body;
  if (!target_ip) return res.status(400).json({ error: 'IP requise' });
  saveConfig({ target_ip, target_port: target_port || 9876 });
  res.json({ success: true, message: 'Config mise a jour' });
});

app.get('/api/status', (req, res) => {
  const config = loadConfig();
  if (!config.target_ip) return res.json({ status: 'unconfigured' });
  const socket = new net.Socket();
  socket.setTimeout(3000);
  socket.connect(config.target_port, config.target_ip, () => {
    socket.destroy();
    res.json({ status: 'online', ip: config.target_ip, port: config.target_port });
  });
  socket.on('error', () => res.json({ status: 'offline', ip: config.target_ip, port: config.target_port }));
  socket.on('timeout', () => { socket.destroy(); res.json({ status: 'offline', ip: config.target_ip, port: config.target_port }); });
});

// WebSocket tunnel sur /tunnel — même port que HTTP
const wss = new WebSocketServer({ server, path: '/tunnel' });

wss.on('connection', (ws) => {
  const config = loadConfig();
  if (!config.target_ip) { ws.close(1013, 'Non configure'); return; }

  console.log(`[WS] Connexion entrante → ${config.target_ip}:${config.target_port}`);

  const tcp = net.createConnection(config.target_port, config.target_ip);

  ws.on('message', (data) => { if (tcp.writable) tcp.write(data); });
  tcp.on('data', (data) => { if (ws.readyState === WebSocket.OPEN) ws.send(data); });

  ws.on('close', () => tcp.destroy());
  ws.on('error', () => tcp.destroy());
  tcp.on('close', () => ws.close());
  tcp.on('error', (err) => { console.log(`[TCP ERR] ${err.message}`); ws.close(); });
});

server.listen(PORT, () => {
  console.log(`[HTTP+WS] Serveur actif sur port ${PORT}`);
  console.log(`[WS] Tunnel sur wss://ton-domaine.onrender.com/tunnel`);
});