//  node server.js 
// http://localhost:8080

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = 8080;

//  подключается к правильному адресу
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res);
});

const wss = new WebSocketServer({ server });

const users = new Map();

// отправить JSON всем клиентам 
function broadcast(data, except = null) {
  const raw = JSON.stringify(data);
  for (const client of wss.clients) {
    if (client !== except && client.readyState === 1) client.send(raw); // 1 = соединение открыто
  }
}

// Разослать всем актуальный список присутствующих 
function sendUserList() {
  broadcast({ type: 'userlist', users: [...users.values()] });
}

wss.on('connection', (ws) => {
  ws.user = null; // пока пользователь не представился - сообщения не принимаем 

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return; // некорректный кадр игнорируется
    }

    //первое сообщение - представление 
    if (!ws.user) {
      if (msg.type !== 'hello') return;

      const name = String(msg.name || '').trim().slice(0, 30);
      if (!name) return;

      // Если имя уже занято - добавляем номер, чтобы список оставался однозначным
      const taken = new Set([...users.values()].map((u) => u.name));
      let finalName = name;
      for (let i = 2; taken.has(finalName); i++) finalName = name + ' (' + i + ')';

      ws.user = {
        name: finalName,
        // предпочитаемый цвет
        color: /^#[0-9a-fA-F]{6}$/.test(msg.color || '') ? msg.color : '#000000',
      };
      users.set(ws, ws.user);

      // Приветствие новичку
      const others = [...users.values()].filter((u) => u !== ws.user).map((u) => u.name);
      const text = others.length
        ? 'Добро пожаловать. В чате уже присутствуют: ' + others.join(', ') + '.'
        : 'Добро пожаловать. Вы первый в чате.';
      ws.send(JSON.stringify({ type: 'system', text: text }));

      // Остальным — о новом участнике
      broadcast({ type: 'system', text: 'К нам присоединился ' + finalName + '.' }, ws);
      sendUserList();
      return;
    }

    // рассылка сообщения всем 
    if (msg.type === 'message' && msg.text) {
      const text = String(msg.text).slice(0, 500);
      broadcast({ type: 'message', from: ws.user.name, color: ws.user.color, text: text });
      return;
    }

    //  личное сообщение конкретному пользователю
    if (msg.type === 'private' && msg.text) {
      const text = String(msg.text).slice(0, 500);
      for (const [client, u] of users) {
        if (u.name === msg.to && client.readyState === 1) {
          client.send(JSON.stringify({
            type: 'private',
            from: ws.user.name,
            color: ws.user.color,
            text: text,
          }));
          break;
        }
      }
    }
  });

  // уход из чата 
  ws.on('close', () => {
    if (!ws.user) return;
    users.delete(ws);
    broadcast({ type: 'system', text: ws.user.name + ' нас покинул.' });
    sendUserList();
  });
});

server.listen(PORT, () => {
  console.log('Сервер чата запущен. Открой в браузере: http://localhost:' + PORT);
});
