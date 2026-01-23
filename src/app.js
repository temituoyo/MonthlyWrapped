const SPOTIFY_CLIENT_ID = "544fcd2cc7034ad6a4d00613ceb32665"; // from dashboard
const REDIRECT_URI = "http://127.0.0.1:5500/src/callback.html";
const SCOPES = "user-read-email user-top-read user-read-recently-played";

function getAT()  { return sessionStorage.getItem("access_token")      || localStorage.getItem("access_token"); }
function getEXP() { return sessionStorage.getItem("access_expires_at") || localStorage.getItem("access_expires_at"); }

let page = 0;
const PAGE_SIZE = 10;
let timeRange = "short_term";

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

			// Load First Page
            await safeLoad(loadTopTracksPage);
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

	// Reset track list and page UI
    page = 0;
    const out = document.getElementById("out");
    if (out) out.innerHTML = "";
    const label = document.getElementById("pagelabel");
    if (label) label.textContent = "Page 1";
    const prevBtn = document.getElementById("prev");
    const nextBtn = document.getElementById("next");
    if (prevBtn) prevBtn.disabled = true;
    if (nextBtn) nextBtn.disabled = true;

	// Reset time range toggle to default state
	timeRange = "short_term";
	isTermToggled = false;
	const toggleBtn = document.getElementById("toggle_term");
	if (toggleBtn) toggleBtn.textContent = "Past 6 months"; // action: switch to medium

    // Update UI
    const logEl = document.getElementById("log");
    if (logEl) logEl.textContent = "You are logged out.";
    renderAuthButtons();

    // Keep you on the main page and ensure a clean URL
    history.replaceState({}, "", "/src/index.html");
}

async function spotifyGet(path, accessToken, { retry401 = true } = {}) {
	const res = await fetch(`https://api.spotify.com/v1${path}`, {
		headers: { Authorization: `Bearer ${accessToken}` }
	});
	if (res.status === 429) {
		const retry = Number(res.headers.get("Retry-After") || "1") * 1000;
		await new Promise(r => setTimeout(r, retry));
		// Retry after waiting
		return spotifyGet(path, accessToken, { retry401 });
	}
	if (res.status === 401 && retry401) {
		// Likely Token Expired, Refresh Once
		await ensureFreshAccessToken();
		// Read latest token
		const at = getAT();
		if (!at) throw new Error("No access token after refresh");
		// Retry Once
		return spotifyGet(path, at, { retry401: false });
	}
	if (!res.ok) {
		const body = await res.text();
		throw new Error(`GET ${path} -> ${res.status}: ${body}`);
	}
	return res.json();
}

async function getTopTracks({ time_range = timeRange, limit = 10, offset = 0 } = {}){
	const at = getAT();
	if (!at) throw new Error("Not logged in");
	const qs = new URLSearchParams({ time_range, limit: String(limit), offset: String(offset) });
	return spotifyGet(`/me/top/tracks?${qs}`, at);
}

async function getTopArtists({ time_range = timeRange, limit = 10, offset = 0 } = {}) {
	const at = getAT();
	if(!at) throw new Error("Not Logged In!");
	const qs = new URLSearchParams({ time_range, limit: String(limit), offset: String(offset) });
	return spotifyGet(`/me/top/artists?${qs}`, at);
}

function renderList(items, type = "tracks") {
	const out = document.getElementById("out");
	if (!out) return;
	if (!items?.length) {
		out.innerHTML = "<p>(No Items)</p>";
		return;
	}

	// continuous numbering based on current page
    const startIndex = page * PAGE_SIZE;

	const html = items.map((it, i) => {
		if (type === "tracks") {
			const artists = it.artists.map(a => a.name).join(", ");
			return `<li>${it.name} - ${artists}</li>`;
		} else {
			return `<li>${it.name}</li>`;
		}
	}).join("");
	out.innerHTML = `<ol start="${startIndex + 1}">${html}</ol>`;
}

async function loadTopTracksPage() {
	const btnPrev = document.getElementById("prev");
	const btnNext = document.getElementById("next");
	const label = document.getElementById("pagelabel");

	try {
		const resp = await getTopTracks({
			// time_range: timeRange,
			limit: PAGE_SIZE,
			offset: page * PAGE_SIZE,
		});
		renderList(resp.items, "tracks");
		if (label) label.textContent = `Page ${page + 1}`;
		// Disable previous on first page
		if (btnPrev) btnPrev.disabled = page === 0;
		if (btnNext) btnNext.disabled = (page + 1) * PAGE_SIZE >= (resp.total ?? Infinity);
	} catch (e) {
		console.error(e);
		const out = document.getElementById("out");
		if (out) out.textContent = "Failed to load top tracks.";
	}
}

const termToggleButton = document.getElementById("toggle_term");
let isTermToggled = false;

termToggleButton?.addEventListener("click", () => {
	isTermToggled = !isTermToggled;
	
	if (isTermToggled) {
		// Approx last 6 months
		timeRange = "medium_term";
		// When on medium term, show button for short term
		termToggleButton.textContent = 'Past 4 weeks';
	} else {
		// Approx last 4 weeks
		timeRange = "short_term";
		// When on short term, show button for medium term
		termToggleButton.textContent = 'Past 6 months';
	}

	// Reset page after click
	page = 0;
	// Reload list
	safeLoad(loadTopTracksPage);
});

document.getElementById("first")?.addEventListener("click", () => {
    page = 0;
    loadTopTracksPage();
});

document.getElementById("last")?.addEventListener("click", async () => {
    // Compute last page based on total items
    try {
        const resp = await getTopTracks({ time_range: timeRange, limit: PAGE_SIZE, offset: 0 });
        const total = resp.total ?? 0;
        page = Math.floor((total - 1) / PAGE_SIZE);
        loadTopTracksPage();
    } catch (e) {
        console.error(e);
    }
});


document.getElementById("prev")?.addEventListener("click", () => {
	page = Math.max(0, page - 1);
	loadTopTracksPage();
});

document.getElementById("next")?.addEventListener("click", () => {
	page = page + 1;
	loadTopTracksPage();
});

async function safeLoad(loadFn) {
	const out = document.getElementById("out");
	out.textContent = "Loading...";
	try {
		await loadFn();
	} catch (e) {
		console.error(e);
		out.innerHTML = `<p>Something went wrong.</p><button id="retry">Retry</button>`;
    	document.getElementById("retry").onclick = () => safeLoad(loadFn);
	}
}