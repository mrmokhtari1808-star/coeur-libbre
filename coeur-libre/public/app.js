// COEUR LIBRE - vrai temps réel (Socket.io)
const LS_USER = "cl_user";
let socket = null;

function $(sel){ return document.querySelector(sel); }
function escapeHtml(str){
  return (str ?? "").replace(/[&<>"']/g, m => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"
  }[m]));
}

function getUser(){
  const raw = localStorage.getItem(LS_USER);
  return raw ? JSON.parse(raw) : null;
}
function setUser(u){ localStorage.setItem(LS_USER, JSON.stringify(u)); }
function clearUser(){ localStorage.removeItem(LS_USER); }

function connectSocketAndLogin(onReady){
  const user = getUser();
  if(!user) return (location.href="index.html");

  socket = io(); // socket.io client (chargé via script)
  socket.emit("auth:login", user, (res) => {
    if(!res?.ok){
      alert(res?.error || "Connexion refusée");
      clearUser();
      location.href = "index.html";
      return;
    }
    onReady?.(res);
  });
}

function renderMessages(container, items, myId){
  container.innerHTML = "";
  for(const it of items){
    if(it.type === "sys"){
      const el = document.createElement("div");
      el.className = "sys";
      el.textContent = it.text;
      container.appendChild(el);
      continue;
    }
    const el = document.createElement("div");
    el.className = "msg" + (it.user?.id === myId ? " me" : "");
    el.innerHTML = `
      <div class="who">${escapeHtml(it.who || "")}</div>
      <div class="txt">${escapeHtml(it.text || "")}</div>
    `;
    container.appendChild(el);
  }
  container.scrollTop = container.scrollHeight;
}

// ---------- index.html (login)
function initLogin(){
  const form = $("#loginForm");
  if(!form) return;

  if(getUser()) location.href="salons.html";

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const pseudo = $("#pseudo").value.trim();
    const age = parseInt($("#age").value, 10);
    const genre = $("#genre").value;
    const ville = $("#ville").value.trim();

    if(!pseudo || !age || age < 13 || age > 120 || !genre || !ville){
      alert("Remplis correctement : pseudo, âge (13+), genre, ville.");
      return;
    }

    setUser({
      id: crypto.randomUUID(),
      pseudo,
      age,
      genre,
      ville
    });
    location.href="salons.html";
  });
}

// ---------- salons.html (lobby)
function initLobby(){
  const roomsList = $("#roomsList");
  if(!roomsList) return;

  connectSocketAndLogin((res) => {
    const me = res.me;
    $("#userPill").innerHTML = `
      <span class="badge">${escapeHtml(me.pseudo)}</span>
      <span class="badge">${escapeHtml(String(me.age))} ans</span>
      <span class="badge">${escapeHtml(me.genre)}</span>
      <span class="badge">${escapeHtml(me.ville)}</span>
    `;

    roomsList.innerHTML = res.rooms.map(r => `
      <div class="item">
        <div>
          <strong>${escapeHtml(r.name)}</strong>
          <span>${escapeHtml(r.desc)}</span>
        </div>
        <a class="btn secondary" href="salon.html?room=${encodeURIComponent(r.id)}">Entrer</a>
      </div>
    `).join("");

    // online users
    const onlineBox = $("#onlineUsers");
    function renderOnline(list){
      onlineBox.innerHTML = list.map(u => `
        <div class="item">
          <div>
            <strong>${escapeHtml(u.pseudo)}</strong>
            <span>${escapeHtml(u.age + " • " + u.genre + " • " + u.ville)}</span>
          </div>
          <button class="btn secondary" data-dm="${escapeHtml(u.id)}">DM</button>
        </div>
      `).join("");

      onlineBox.querySelectorAll("button[data-dm]").forEach(btn => {
        btn.addEventListener("click", () => {
          const to = btn.getAttribute("data-dm");
          if(to === me.id) return;
          location.href = `prive.html?to=${encodeURIComponent(to)}`;
        });
      });
    }
    renderOnline(res.online);

    socket.on("presence:update", ({ online }) => renderOnline(online));

    $("#logoutBtn").addEventListener("click", () => {
      clearUser();
      location.href="index.html";
    });
  });
}

// ---------- salon.html (room)
function initRoom(){
  const msgBox = $("#messages");
  if(!msgBox) return;

  const params = new URLSearchParams(location.search);
  const roomId = params.get("room") || "coeur";

  const localState = { items: [] };

  connectSocketAndLogin((res) => {
    const me = res.me;
    const room = res.rooms.find(r => r.id === roomId) || res.rooms[0];

    $("#roomName").textContent = room.name;
    $("#roomMeta").textContent = room.desc;

    socket.emit("room:join", roomId, (joinRes) => {
      if(!joinRes?.ok){
        alert(joinRes?.error || "Impossible de rejoindre");
        location.href="salons.html";
      }
    });

    socket.on("room:sys", (p) => {
      if(p.roomId !== roomId) return;
      localState.items.push({ type:"sys", text: p.text });
      renderMessages(msgBox, localState.items, me.id);
    });

    socket.on("room:msg", (p) => {
      if(p.roomId !== roomId) return;
      localState.items.push({
        type:"msg",
        user: p.user,
        who: `${p.user.pseudo} • ${p.user.age} • ${p.user.genre} • ${p.user.ville} • ${new Date(p.at).toLocaleTimeString()}`,
        text: p.text
      });
      renderMessages(msgBox, localState.items, me.id);
    });

    $("#chatForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("#chatInput");
      const text = input.value.trim();
      if(!text) return;

      socket.emit("room:msg", { roomId, text }, (ack) => {
        if(!ack?.ok) alert(ack?.error || "Erreur envoi");
      });
      input.value = "";
    });

    $("#backBtn").addEventListener("click", () => location.href="salons.html");
  });
}

// ---------- prive.html (DM)
function initDM(){
  const msgBox = $("#messages");
  if(!msgBox) return;

  const params = new URLSearchParams(location.search);
  const toUserId = params.get("to");

  const localState = { items: [] };

  connectSocketAndLogin((res) => {
    const me = res.me;
    const target = res.online.find(u => u.id === toUserId);

    $("#dmTitle").textContent = target
      ? `DM avec ${target.pseudo}`
      : `DM (utilisateur hors-ligne)`;
    $("#dmMeta").textContent = target
      ? `${target.age} • ${target.genre} • ${target.ville}`
      : "Tu peux envoyer, mais ça ne livrera pas si hors-ligne.";

    socket.on("dm:receive", (p) => {
      // DM uniquement pour ce thread (moi <-> toUserId)
      const otherId = (p.from.id === me.id) ? p.toUserId : p.from.id;
      if(otherId !== toUserId) return;

      const who = p.from.id === me.id
        ? `${me.pseudo} (toi) • ${new Date(p.at).toLocaleTimeString()}`
        : `${p.from.pseudo} • ${new Date(p.at).toLocaleTimeString()}`;

      localState.items.push({
        type:"msg",
        user: p.from,
        who,
        text: p.text
      });
      renderMessages(msgBox, localState.items, me.id);
    });

    $("#chatForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("#chatInput");
      const text = input.value.trim();
      if(!text) return;

      socket.emit("dm:send", { toUserId, text }, (ack) => {
        if(!ack?.ok) alert(ack?.error || "DM non envoyé");
      });
      input.value = "";
    });

    $("#backBtn").addEventListener("click", () => location.href="salons.html");
  });
}

// boot
document.addEventListener("DOMContentLoaded", () => {
  initLogin();
  initLobby();
  initRoom();
  initDM();
});
