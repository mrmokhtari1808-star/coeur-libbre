const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, "public")));

// --- salons disponibles
const ROOMS = [
  { id: "coeur", name: "💗 COEUR", desc: "Discussions chill, bienveillance et vibes positives." },
  { id: "marseille", name: "🌊 Marseille", desc: "Parle de ta ville, de tes vibes, de tout." },
  { id: "musique", name: "🎧 Musique", desc: "Partage tes sons, albums, artistes, concerts." },
  { id: "confidences", name: "🕯️ Confidences", desc: "Parler vrai, sans jugement. Respect obligatoire." },
  { id: "debat", name: "🔥 Débat", desc: "Débat d’idées (calme) : respect avant tout." }
];

// --- stockage en RAM (simple)
// Pour un vrai produit, on mettrait une base (MongoDB/SQLite)
const usersBySocket = new Map(); // socket.id -> user
const socketIdByUserId = new Map(); // user.id -> socket.id

function publicUser(u) {
  return { id: u.id, pseudo: u.pseudo, age: u.age, genre: u.genre, ville: u.ville };
}
function getOnlineUsers() {
  return Array.from(usersBySocket.values()).map(publicUser);
}

io.on("connection", (socket) => {
  // login
  socket.on("auth:login", (user, ack) => {
    try {
      if (!user?.id || !user?.pseudo || !user?.age || !user?.genre || !user?.ville) {
        return ack?.({ ok: false, error: "Profil incomplet" });
      }
      usersBySocket.set(socket.id, user);
      socketIdByUserId.set(user.id, socket.id);

      // envoie la liste des salons + users connectés
      ack?.({ ok: true, rooms: ROOMS, me: publicUser(user), online: getOnlineUsers() });

      io.emit("presence:update", { online: getOnlineUsers() });
    } catch (e) {
      ack?.({ ok: false, error: "Erreur serveur" });
    }
  });

  // rejoindre un salon
  socket.on("room:join", (roomId, ack) => {
    const user = usersBySocket.get(socket.id);
    if (!user) return ack?.({ ok: false, error: "Non authentifié" });

    const room = ROOMS.find(r => r.id === roomId);
    if (!room) return ack?.({ ok: false, error: "Salon introuvable" });

    socket.join(roomId);
    ack?.({ ok: true, room });

    io.to(roomId).emit("room:sys", {
      roomId,
      text: `${user.pseudo} a rejoint le salon.`
    });
  });

  // message salon
  socket.on("room:msg", ({ roomId, text }, ack) => {
    const user = usersBySocket.get(socket.id);
    if (!user) return ack?.({ ok: false, error: "Non authentifié" });
    if (!roomId || typeof text !== "string") return ack?.({ ok: false, error: "Message invalide" });

    const clean = text.trim().slice(0, 400);
    if (!clean) return ack?.({ ok: false, error: "Message vide" });

    io.to(roomId).emit("room:msg", {
      roomId,
      at: new Date().toISOString(),
      user: publicUser(user),
      text: clean
    });

    ack?.({ ok: true });
  });

  // DM : envoyer à un userId
  socket.on("dm:send", ({ toUserId, text }, ack) => {
    const from = usersBySocket.get(socket.id);
    if (!from) return ack?.({ ok: false, error: "Non authentifié" });

    const clean = (text || "").trim().slice(0, 400);
    if (!clean) return ack?.({ ok: false, error: "Message vide" });

    const toSocketId = socketIdByUserId.get(toUserId);
    if (!toSocketId) return ack?.({ ok: false, error: "Utilisateur hors-ligne" });

    const payload = {
      at: new Date().toISOString(),
      from: publicUser(from),
      toUserId,
      text: clean
    };

    io.to(toSocketId).emit("dm:receive", payload);
    socket.emit("dm:receive", payload); // copie côté émetteur aussi
    ack?.({ ok: true });
  });

  // déconnexion
  socket.on("disconnect", () => {
    const user = usersBySocket.get(socket.id);
    if (user) {
      usersBySocket.delete(socket.id);
      socketIdByUserId.delete(user.id);
      io.emit("presence:update", { online: getOnlineUsers() });
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`COEUR LIBRE en ligne : http://localhost:${PORT}`);
});
