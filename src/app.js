const SPOTIFY_CLIENT_ID = "544fcd2cc7034ad6a4d00613ceb32665"; // from dashboard
const REDIRECT_URI = "http://127.0.0.1:5500/src/callback.html";
const SCOPES = "user-read-email user-top-read user-read-recently-played";

function getAT()  { return sessionStorage.getItem("access_token")      || localStorage.getItem("access_token"); }
function getEXP() { return sessionStorage.getItem("access_expires_at") || localStorage.getItem("access_expires_at"); }

// Convert bytes -> base64url string
const b64url = (buf) =>
    btoa(String.fromCharCode(...new Uint8Array(buf)))
        .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// Make a high-entropy verifier
const randomString = (len = 64) => {
    const bytes = new Uint8Array(len);
    crypto.getRandomValues(bytes);
    return b64url(bytes).slice(0,96);
}

// Hash for challenge
async function sha256(str) {
    const data = new TextEncoder().encode(str);
    return await crypto.subtle.digest("SHA-256", data);
}

// function log(msg) {
//     document.getElementById("log")?.append((msg + "\n"));
// }

document.getElementById("connect")?.addEventListener("click", startLogin);

async function startLogin() {
    // Generate values
    const verifier = randomString(64);
    const challenge = b64url(await sha256(verifier));
    const state = randomString(24);

    // Remember verifier + state across the redirect
    sessionStorage.setItem("pkce_verifier", verifier);
    sessionStorage.setItem("oauth_state", state);

    // Build the authorize URL querystring safely
    const p =new URLSearchParams({
        response_type: "code",
        client_id: SPOTIFY_CLIENT_ID,
        redirect_uri: REDIRECT_URI,
        scope: SCOPES,
        code_challenge_method: "S256",
        code_challenge: challenge,
        state,
    });

    // Go to Spotify consent page (User logs in)
    const authURL = `https://accounts.spotify.com/authorize?${p.toString()}`
    location.href = authURL;
}

function showError(msg) {
    const logEl = document.getElementById("log");
    logEl.textContent = `⚠️ ${msg}\n`;
    const btn = document.createElement("button");
    btn.textContent = "Try again";
    btn.onclick = () => startLogin();
    logEl.appendChild(btn);
}

// Read code and state on Callback page, then exchange for tokens
if (location.pathname.endsWith("/src/callback.html")) {
    (async () => {
    const params = new URLSearchParams(location.search);

    // Prevent double-exchange for the same authorization code
    const currentCode = params.get("code");
    const lastExchanged = sessionStorage.getItem("exchanged_code");
    if (lastExchanged && currentCode && lastExchanged === currentCode) {
        history.replaceState({}, "", "/src/callback.html");
        return location.replace("/src/index.html");
    }

    // User denied
    const error = params.get("error");
    if (error) {
        const logEl = document.getElementById("log");
        logEl.textContent = `❌ Login cancelled or failed: ${error}`;
        const btn = document.createElement("button");
        btn.textContent = "Try again";
        btn.onclick = () => location.replace("/src/index.html");
        logEl.appendChild(btn);
        return;
    }

    const code  = params.get("code");
    const state = params.get("state");
    const saved = sessionStorage.getItem("oauth_state");

    if (!code || !state || state !== saved) {
        showError("State mismatch or missing code; aborting.");
        return;
    }

    try {
        const data = await exchangeCodeForToken(code);
        localStorage.setItem("access_token", data.access_token);
        const expiresAt = Date.now() + (data.expires_in - 60) * 1000;
        localStorage.setItem("access_expires_at", String(expiresAt));
        if (data.refresh_token) localStorage.setItem("refresh_token", data.refresh_token);
        // Remember that we've exchanged this specific code
        if (currentCode) sessionStorage.setItem("exchanged_code", currentCode);

        // Clean one-time values
        sessionStorage.removeItem("oauth_state");
        sessionStorage.removeItem("pkce_verifier");

        // Go back to app, and remove query noise on the callback url
        history.replaceState({}, "", "/src/callback.html");
        location.replace("/src/index.html");

    } catch (e) {
        showError("Token exchange failed");
        console.error(e);
    }
    })();
}

// Token exchange
async function exchangeCodeForToken(code) {
    const verifier = sessionStorage.getItem("pkce_verifier");
    if (!verifier) throw new Error("Missing PKCE verifier");

    const body = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: SPOTIFY_CLIENT_ID,
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
    });

    const res = await fetch("https://accounts.spotify.com/api/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
    });

    // Helpful for debugging
    if (!res.ok) {
        const txt = await res.text();
        console.error("Token error body:", txt);
        throw new Error(`Token HTTP ${res.status}: ${txt}`);
    }

    // { access_token, expires_in, refresh_token? }
    return await res.json();
}

// Token Expiry Countdown
let expiryTimerId = null;

function showExpiryCountdown() {
    const logEl = document.getElementById("log");
    const exp = Number(getEXP());
    if (!exp) {
        logEl.textContent = "No expiry set (not logged in yet)";
        return;
    }

    clearInterval(expiryTimerId);
    expiryTimerId = setInterval(() => {
        const remaining = Math.floor((exp - Date.now()) / 1000);
        if (remaining <= 0) {
        clearInterval(expiryTimerId);
        logEl.textContent = "Access token expired ⏰";
        } else {
        logEl.textContent = `Expires in: ${remaining}s`;
        }
    }, 1000);
}

function stopExpiryCountdown() {
    clearInterval(expiryTimerId);
    expiryTimerId = null;
}

async function ensureFreshAccessToken() {
    const rt = localStorage.getItem("refresh_token")
    //Not logged in
    if (!rt) return;
    // Else fetch token
    const exp = Number(getEXP() || 0);
    if (Date.now() < exp - 30_000) return; // 30s buffer

    const body = new URLSearchParams({
        grant_type: "refresh_token",
        client_id: SPOTIFY_CLIENT_ID,
        refresh_token: rt
    });
    const res = await fetch("https://accounts.spotify.com/api/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body
    });
    if (!res.ok) {
        console.error("Refresh failed:", await res.text());
        return;
    }
    const data = await res.json();
    if (data.access_token) {
        localStorage.setItem("access_token", data.access_token);
        const expiresAt = Date.now() + (data.expires_in - 60) * 1000;
        localStorage.setItem("access_expires_at", String(expiresAt));
        // Spotify may or may not rotate RT; if provided, update it:
        if (data.refresh_token) localStorage.setItem("refresh_token", data.refresh_token);
    }
}

if (location.pathname.endsWith("/src/index.html")) {
    renderAuthButtons();

    // Only try to use the API if logged in
    setTimeout(async () => {
        // Nothing happens if there is no Refresh Token
        await ensureFreshAccessToken();
        if (!isLoggedIn()) {
            const logEl = document.getElementById("log");
            if (logEl) logEl.textContent = "Not logged in";
            return;
        }

        showExpiryCountdown();

        const at = getAT();
        try {
            const me = await spotifyGet("/me", at);
            const logEl = document.getElementById("log");
            if (logEl) logEl.textContent = `Hello, ${me.display_name}`;
            renderAuthButtons();
        } catch (e) {
            console.error(e);
        }
    }, 300);
}

document.getElementById("logout")?.addEventListener("click", logout);

function isLoggedIn() {
    const at  = getAT();
    const exp = Number(getEXP() || 0);
    return !!at && Date.now() < exp;
}

function renderAuthButtons() {
    const loginBtn  = document.getElementById("connect");
    const logoutBtn = document.getElementById("logout");
    if (!loginBtn || !logoutBtn) return;

    if (isLoggedIn()) {
        loginBtn.hidden  = true;
        logoutBtn.hidden = true;   // will show once we know tokens are valid
        // optional: show after /me succeeds if you prefer
        logoutBtn.hidden = false;
    } else {
        loginBtn.hidden  = false;
        logoutBtn.hidden = true;
    }
}

async function logout() {
    stopExpiryCountdown();

    // Clear all client-side auth state
    sessionStorage.removeItem("access_token");
    sessionStorage.removeItem("access_expires_at");
    localStorage.removeItem("access_token");
    localStorage.removeItem("access_expires_at");
    sessionStorage.removeItem("oauth_state");
    sessionStorage.removeItem("pkce_verifier");
    localStorage.removeItem("refresh_token");

    // Update UI
    const logEl = document.getElementById("log");
    if (logEl) logEl.textContent = "You are logged out.";
    renderAuthButtons();

    // Keep you on the main page and ensure a clean URL
    history.replaceState({}, "", "/src/index.html");
}
