"use strict";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MAXB = 2 * 1024 * 1024;

let user = null, mode = "login", muted = false;
let listings = [], counts = {}, filter = "All", query = "", live = false;
let qrFile = null, qrPreview = null, busy = false, es = null, searchTimer = null;

/* ---------- helpers ---------- */
async function api(path, opts = {}) {
  const o = { credentials: "same-origin", ...opts };
  if (o.body && !(o.body instanceof FormData)) { o.headers = { "Content-Type": "application/json" }; o.body = JSON.stringify(o.body); }
  const r = await fetch(path, o);
  let data = {}; try { data = await r.json(); } catch (e) {}
  if (!r.ok) { const e = new Error(data.error || "Request failed"); e.status = r.status; throw e; }
  return data;
}
function snd(f = 520) {
  if (muted) return;
  try {
    const c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain();
    o.frequency.value = f; g.gain.value = .04; o.connect(g); g.connect(c.destination); o.start();
    g.gain.exponentialRampToValueAtTime(.0001, c.currentTime + .2); o.stop(c.currentTime + .21);
  } catch (e) {}
}
function toast(m) { snd(740); const d = document.createElement("div"); d.textContent = m; $("#toast").append(d); setTimeout(() => d.remove(), 3500); }
const fmt = (iso) => new Date(iso).toLocaleString();
const brand = (c) => `<div class="brand${c ? " c" : ""}"><h1>SMM PRIVATE LIMITED</h1><p>TRUSTED SELLING PLATFORM</p></div>`;
const bar = () => `<div class="top">${brand()}<div class="row">
  <button class="s sm" data-a="mute" aria-label="Toggle sound">${muted ? "Sound off" : "Sound on"}</button>
  <button class="s sm" data-a="logout">Log out</button></div></div>`;
const tag = (s) => `<span class="tag ${esc(s)}">${esc(s)}</span>`;

/* ---------- render ---------- */
function render() {
  const A = $("#app"); A.style.animation = "none"; A.offsetWidth; A.style.animation = "";
  A.innerHTML = !user ? authView() : user.role === "admin" ? adminView() : sellerView();
  if (user && user.role === "admin") renderRows();
}
function authView() {
  const adm = mode === "admin", reg = mode === "reg";
  return `<div class="auth">${brand(1)}<form class="g" data-form="auth" novalidate><h3 style="margin:0 0 18px">${adm ? "Admin sign in" : reg ? "Create account" : "Sign in"}</h3>
  ${reg ? `<label for="nm">Full name</label><input id="nm" type="text" maxlength="60" autocomplete="name">` : ""}
  <label for="em">Email</label><input id="em" type="email" maxlength="120" autocomplete="username">
  <label for="pw">Password${reg ? " (8+ characters)" : ""}</label><input id="pw" type="password" maxlength="100" autocomplete="${reg ? "new-password" : "current-password"}">
  <button style="width:100%" type="submit">${reg ? "Register" : "Continue"}</button>
  <p class="mu" style="text-align:center;margin:16px 0 0;font-size:13px">
  ${adm ? `<a href="#" class="mu" data-a="mode" data-m="login">Back to seller sign in</a>`
    : `<a href="#" class="mu" data-a="mode" data-m="${reg ? "login" : "reg"}">${reg ? "Already have an account? Sign in" : "New here? Create account"}</a><br><br><a href="#" class="mu" data-a="mode" data-m="admin">Admin</a>`}</p></form></div>`;
}

/* ---- seller ---- */
function qrBlock() {
  return `<div class="lb">Upload Personal UPI QR Code</div>
  <p class="mu" style="font-size:12px;margin:2px 0 8px">PNG, JPG or JPEG, up to 2 MB.</p>
  ${qrPreview ? `<img class="qrb" src="${qrPreview}" alt="QR preview">` : ""}
  <input id="qrf" type="file" accept="image/png,image/jpeg" hidden>
  <div class="row" style="margin-bottom:18px">${qrPreview
    ? `<button type="button" class="s sm" data-a="pick">Replace QR</button><button type="button" class="no sm" data-a="rmqr">Remove QR</button>`
    : `<button type="button" class="s" data-a="pick">Upload Your QR Code</button>`}</div>`;
}
function sellerView() {
  return bar() + `<form class="g form" data-form="listing" novalidate><h3 style="margin:0 0 18px">Gmail Selling Form</h3>
  <label for="sn">Seller Name</label><input id="sn" type="text" value="${esc(user.name)}" readonly>
  <label for="gm">Gmail Address</label><input id="gm" type="email" maxlength="120" placeholder="name@gmail.com" autocomplete="off">
  <div class="lb">Gmail Ownership Verification</div>
  <label class="chk"><input type="checkbox" id="ow"><span>I confirm that I am the rightful owner of this Gmail account.</span></label>
  <div class="price"><span class="mu">Listing price</span><b>₹20</b></div>
  <div id="qrc">${qrBlock()}</div>
  <button style="width:100%" type="submit" id="sub">Submit Listing</button>
  <p class="mu" style="font-size:12px;margin:14px 0 0">We never ask for passwords, recovery codes or OTPs.</p></form>`;
}
const qrUp = () => { const c = $("#qrc"); if (c) c.innerHTML = qrBlock(); };

function onPick(f) {
  if (!f) return;
  if (!["image/png", "image/jpeg"].includes(f.type) || !/\.(png|jpe?g)$/i.test(f.name)) return toast("Only PNG, JPG or JPEG files are allowed");
  if (f.size > MAXB) return toast("File is larger than 2 MB");
  if (qrPreview) URL.revokeObjectURL(qrPreview);
  qrFile = f; qrPreview = URL.createObjectURL(f); qrUp();
}
function clearQR() { if (qrPreview) URL.revokeObjectURL(qrPreview); qrFile = qrPreview = null; }

async function submitListing() {
  if (busy) return;
  const gmail = $("#gm").value.trim().toLowerCase();
  if (!/^[a-z0-9._%+\-]+@(gmail|googlemail)\.com$/.test(gmail)) return toast("Enter a valid Gmail address");
  if (!qrFile) return toast("Upload your UPI QR code first");
  if (!$("#ow").checked) return toast("Please confirm ownership");
  const fd = new FormData();
  fd.append("gmail", gmail); fd.append("ownership", "true"); fd.append("qr", qrFile);
  busy = true; $("#sub").disabled = true; $("#sub").textContent = "Uploading…";
  try {
    const { listing } = await api("/api/listings", { method: "POST", body: fd });
    clearQR(); snd(880); toast(`Listing ${listing.id} submitted. Status: ${listing.status}`);
    busy = false; render();
  } catch (e) { busy = false; toast(e.message); const b = $("#sub"); if (b) { b.disabled = false; b.textContent = "Submit Listing"; } }
}

/* ---- admin ---- */
function adminView() {
  const tab = (k) => `<button class="s sm${filter === k ? " on" : ""}" data-a="filter" data-f="${k}">${k}${k !== "All" ? ` (${counts[k] || 0})` : ""}</button>`;
  return bar() + `<div class="g"><div class="tools"><h3 style="margin:0"><span class="live${live ? "" : " off"}" id="dot"></span>Submissions</h3>
  <input type="search" id="q" placeholder="Search seller, Gmail or listing ID" value="${esc(query)}" aria-label="Search seller"></div>
  <div class="row" style="margin-bottom:14px">${["All", "Pending", "Approved", "Rejected"].map(tab).join("")}</div>
  <table><thead><tr><th>Seller</th><th>Gmail</th><th>Listing ID</th><th>QR Code</th><th>Submitted</th><th>Price</th><th>Status</th><th>Actions</th></tr></thead>
  <tbody id="rows"></tbody></table></div>`;
}
function renderRows() {
  const tb = $("#rows"); if (!tb) return;
  tb.innerHTML = listings.map((s) => `<tr>
    <td data-l="Seller">${esc(s.sellerName)}</td>
    <td data-l="Gmail">${esc(s.gmail)}</td>
    <td data-l="Listing ID" class="mono">${esc(s.id)}</td>
    <td data-l="QR"><img class="qrt" src="${esc(s.qrUrl)}" alt="QR of ${esc(s.sellerName)}" loading="lazy" data-a="view" data-id="${esc(s.id)}"></td>
    <td data-l="Submitted" class="mu">${esc(fmt(s.createdAt))}</td>
    <td data-l="Price">₹${esc(s.price)}</td>
    <td data-l="Status">${tag(s.status)}</td>
    <td data-l="Actions"><div class="actions"><button class="s sm" data-a="view" data-id="${esc(s.id)}">View QR</button>${s.status === "Pending"
      ? `<button class="ok sm" data-a="decide" data-d="Approved" data-id="${esc(s.id)}">Approve</button><button class="no sm" data-a="decide" data-d="Rejected" data-id="${esc(s.id)}">Reject</button>` : ""}</div></td></tr>`).join("")
    || `<tr><td colspan="8" class="mu">No submissions found.</td></tr>`;
  document.querySelectorAll("[data-a=filter]").forEach((b) => {
    const k = b.dataset.f; b.classList.toggle("on", k === filter);
    b.textContent = k + (k !== "All" ? ` (${counts[k] || 0})` : "");
  });
  const d = $("#dot"); if (d) d.classList.toggle("off", !live);
}
async function loadListings() {
  const p = new URLSearchParams(); if (filter !== "All") p.set("status", filter); if (query) p.set("q", query);
  try { const r = await api("/api/admin/listings?" + p); listings = r.listings; counts = r.counts; renderRows(); }
  catch (e) { if (e.status === 401 || e.status === 403) return sessionLost(); toast(e.message); }
}
function viewQR(id) {
  const s = listings.find((x) => x.id === id); if (!s) return;
  const m = document.createElement("div"); m.id = "mod";
  m.innerHTML = `<div class="g" style="max-width:380px;width:100%;text-align:center"><h3 style="margin:0">${esc(s.sellerName)}</h3>
  <p class="mu" style="margin:2px 0 4px">${esc(s.gmail)}</p><p class="mu mono" style="margin:0 0 12px">${esc(s.id)}</p>
  <img src="${esc(s.qrUrl)}" alt="Seller QR" style="width:100%;max-width:320px;background:#fff;border-radius:14px;padding:6px">
  <div class="row" style="justify-content:center;margin-top:14px"><button class="s" data-a="close">Close</button></div></div>`;
  m.addEventListener("click", (e) => { if (e.target === m) m.remove(); });
  document.body.append(m);
}
async function decide(id, d) {
  try { await api(`/api/admin/listings/${encodeURIComponent(id)}/decision`, { method: "POST", body: { decision: d } }); snd(660); toast(`Listing ${d.toLowerCase()}`); loadListings(); }
  catch (e) { toast(e.message); loadListings(); }
}

/* ---------- realtime ---------- */
function connect() {
  if (es) es.close();
  es = new EventSource("/api/stream");
  es.onopen = () => { live = true; renderRows(); };
  es.onerror = () => { live = false; renderRows(); };
  es.addEventListener("listing", (e) => {
    if (!user || user.role !== "admin") return;
    const d = JSON.parse(e.data);
    if (d.type === "new") toast(`New submission from ${d.listing.sellerName}`);
    loadListings();
  });
}
function disconnect() { if (es) es.close(); es = null; live = false; }
function sessionLost() { user = null; disconnect(); mode = "login"; render(); toast("Session expired. Please sign in again."); }

/* ---------- auth ---------- */
async function doAuth() {
  const email = $("#em").value.trim().toLowerCase(), password = $("#pw").value;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast("Enter a valid email");
  try {
    let r;
    if (mode === "reg") {
      if (password.length < 8) return toast("Password needs 8+ characters");
      r = await api("/api/auth/register", { method: "POST", body: { name: $("#nm").value.trim(), email, password } });
    } else r = await api(mode === "admin" ? "/api/admin/login" : "/api/auth/login", { method: "POST", body: { email, password } });
    user = r.user; snd(880); filter = "All"; query = ""; listings = [];
    if (user.role === "admin") { connect(); await loadListings(); }
    render();
  } catch (e) { toast(e.message); }
}
async function logout() {
  try { await api("/api/auth/logout", { method: "POST" }); } catch (e) {}
  user = null; mode = "login"; clearQR(); disconnect(); render();
}

/* ---------- events (no inline handlers; CSP-safe) ---------- */
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-a]"); if (!t) return;
  const a = t.dataset.a;
  if (a === "mode") { e.preventDefault(); mode = t.dataset.m; render(); }
  else if (a === "mute") { muted = !muted; t.textContent = muted ? "Sound off" : "Sound on"; }
  else if (a === "logout") logout();
  else if (a === "pick") $("#qrf").click();
  else if (a === "rmqr") { clearQR(); qrUp(); toast("QR code removed"); }
  else if (a === "filter") { filter = t.dataset.f; loadListings(); }
  else if (a === "view") viewQR(t.dataset.id);
  else if (a === "close") $("#mod")?.remove();
  else if (a === "decide") decide(t.dataset.id, t.dataset.d);
});
document.addEventListener("change", (e) => { if (e.target.id === "qrf") { onPick(e.target.files[0]); e.target.value = ""; } });
document.addEventListener("input", (e) => {
  if (e.target.id === "q") { query = e.target.value.trim(); clearTimeout(searchTimer); searchTimer = setTimeout(loadListings, 250); }
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target.dataset.form;
  if (f === "auth") doAuth(); else if (f === "listing") submitListing();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#mod")?.remove(); });

/* ---------- boot: restore session from the server cookie ---------- */
(async function boot() {
  try {
    const r = await api("/api/me"); user = r.user;
    if (user.role === "admin") { connect(); await loadListings(); }
  } catch (e) { user = null; }
  render();
})();
