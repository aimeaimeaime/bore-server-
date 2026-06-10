const express = require('express');
const net = require('net');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const CONFIG_FILE = path.join(__dirname, 'config.json');

app.use(express.json());
app.use(express.static('public'));

// Charger config
function loadConfig() {
  if (fs.existsSync(CONFIG_FILE)) {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  }
  return { target_ip: '', target_port: 9876 };
}

// Sauvegarder config
function saveConfig(data) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(data, null, 2));
}

// API - obtenir config actuelle
app.get('/api/config', (req, res) => {
  res.json(loadConfig());
});

// API - mettre à jour IP
app.post('/api/config', (req, res) => {
  const { target_ip, target_port } = req.body;
  if (!target_ip) return res.status(400).json({ error: 'IP requise' });
  saveConfig({ target_ip, target_port: target_port || 9876 });
  res.json({ success: true, message: 'Config mise à jour' });
});

// API - status connexion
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
  socket.on('timeout', () => res.json({ status: 'offline', ip: config.target_ip, port: config.target_port }));
});

// Proxy TCP - toutes les connexions entrantes sur /proxy sont redirigées vers la cible
app.get('/proxy', (req, res) => {
  const config = loadConfig();
  if (!config.target_ip) return res.status(503).send('Non configuré');
  res.redirect(`http://${config.target_ip}:${config.target_port}`);
});

// Tunnel TCP générique
const TCP_PORT = process.env.TCP_PORT || 9000;
const tcpServer = net.createServer((clientSocket) => {
  const config = loadConfig();
  if (!config.target_ip) {
    clientSocket.destroy();
    return;
  }

  const targetSocket = net.createConnection(config.target_port, config.target_ip, () => {
    console.log(`[TUNNEL] ${clientSocket.remoteAddress} → ${config.target_ip}:${config.target_port}`);
  });

  clientSocket.pipe(targetSocket);
  targetSocket.pipe(clientSocket);

  clientSocket.on('error', () => targetSocket.destroy());
  targetSocket.on('error', () => clientSocket.destroy());
});

tcpServer.listen(TCP_PORT, () => {
  console.log(`[TCP] Tunnel actif sur port ${TCP_PORT}`);
});

app.listen(PORT, () => {
  console.log(`[HTTP] Serveur actif sur port ${PORT}`);
});
