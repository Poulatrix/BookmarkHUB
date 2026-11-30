// Bookmark Manager IA — Popup Controller (Manifest V3)

// Optional pre-configured values baked into downloadable zip
const PRECONFIG_APP_URL = "";
const PRECONFIG_USER_ID = "";

document.addEventListener("DOMContentLoaded", async () => {
  const authSection = document.getElementById("auth-section");
  const clipSection = document.getElementById("clip-section");
  const authBadge = document.getElementById("auth-badge");
  const appUrlInput = document.getElementById("app-url");
  const userIdInput = document.getElementById("user-id");
  const btnSaveAuth = document.getElementById("btn-save-auth");
  const authError = document.getElementById("auth-error");

  const pageLoading = document.getElementById("page-loading");
  const clipForm = document.getElementById("clip-form");
  const clipTitle = document.getElementById("clip-title");
  const clipDomain = document.getElementById("clip-domain");
  const clipUrl = document.getElementById("clip-url");
  const clipDesc = document.getElementById("clip-desc");
  const clipCategory = document.getElementById("clip-category");
  const clipFavorite = document.getElementById("clip-favorite");
  const clipTags = document.getElementById("clip-tags");
  const clipNotes = document.getElementById("clip-notes");
  const previewImage = document.getElementById("preview-image");
  const btnClipSave = document.getElementById("btn-clip-save");
  const saveStatus = document.getElementById("save-status");
  const linkOpenApp = document.getElementById("link-open-app");
  const linkSwitchAuth = document.getElementById("link-switch-auth");

  let currentConfig = {
    appUrl: PRECONFIG_APP_URL || "",
    userId: PRECONFIG_USER_ID || "",
  };

  let currentTab = null;
  let scrapedData = {
    url: "",
    title: "",
    description: "",
    imageUrl: "",
  };

  // Helper to check valid HTTP(S) URL
  const isValidServerUrl = (url) => {
    if (!url || typeof url !== "string") return false;
    const clean = url.trim().toLowerCase();
    return (clean.startsWith("https://") || clean.startsWith("http://")) && !clean.startsWith("chrome-extension://");
  };

  // 1. Load stored configuration
  const loadConfig = async () => {
    // 1.1 First check chrome.storage
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync) {
      const stored = await new Promise((res) => {
        chrome.storage.sync.get(["appUrl", "userId"], res);
      });
      if (isValidServerUrl(stored.appUrl)) {
        currentConfig.appUrl = stored.appUrl;
      }
      if (stored.userId) {
        currentConfig.userId = stored.userId;
      }
    } else {
      const local = localStorage.getItem("bmi_extension_config");
      if (local) {
        try {
          const parsed = JSON.parse(local);
          if (isValidServerUrl(parsed.appUrl)) currentConfig.appUrl = parsed.appUrl;
          if (parsed.userId) currentConfig.userId = parsed.userId;
        } catch {}
      }
    }

    // 1.2 If appUrl or userId still missing, check baked config.json
    if ((!isValidServerUrl(currentConfig.appUrl) || !currentConfig.userId) && typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getURL) {
      try {
        const configResp = await fetch(chrome.runtime.getURL("config.json"));
        if (configResp.ok) {
          const baked = await configResp.json();
          if (isValidServerUrl(baked.appUrl) && !currentConfig.appUrl) {
            currentConfig.appUrl = baked.appUrl;
          }
          if (baked.userId && !currentConfig.userId) {
            currentConfig.userId = baked.userId;
          }
        }
      } catch {}
    }

    // 1.3 Ensure appUrl has no trailing slash
    if (currentConfig.appUrl.endsWith("/")) {
      currentConfig.appUrl = currentConfig.appUrl.slice(0, -1);
    }

    return currentConfig;
  };

  const saveConfig = async (appUrl, userId) => {
    let cleanUrl = appUrl.trim();
    if (cleanUrl.endsWith("/")) cleanUrl = cleanUrl.slice(0, -1);

    if (!isValidServerUrl(cleanUrl)) {
      throw new Error("L'URL doit commencer par https:// ou http:// (pas chrome-extension://)");
    }

    currentConfig.appUrl = cleanUrl;
    currentConfig.userId = userId.trim();

    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync) {
      await chrome.storage.sync.set({ appUrl: currentConfig.appUrl, userId: currentConfig.userId });
    } else {
      localStorage.setItem("bmi_extension_config", JSON.stringify(currentConfig));
    }
  };

  // 2. Scrape metadata from active tab
  const captureActiveTab = async () => {
    pageLoading.classList.remove("hidden");
    clipForm.classList.add("hidden");

    try {
      if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.query) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        currentTab = tab;

        if (tab && tab.url) {
          scrapedData.url = tab.url;
          scrapedData.title = tab.title || "";

          // Execute script to extract meta description and og:image
          try {
            const results = await chrome.scripting.executeScript({
              target: { tabId: tab.id },
              func: () => {
                const getMeta = (prop, attr = "content") => {
                  const el = document.querySelector(`meta[property="${prop}"]`) ||
                             document.querySelector(`meta[name="${prop}"]`);
                  return el ? el.getAttribute(attr) : "";
                };

                const title = getMeta("og:title") || getMeta("twitter:title") || document.title || "";
                const description = getMeta("og:description") || getMeta("description") || getMeta("twitter:description") || "";
                const image = getMeta("og:image") || getMeta("twitter:image") || "";

                return { title, description, image };
              },
            });

            if (results && results[0] && results[0].result) {
              const res = results[0].result;
              if (res.title) scrapedData.title = res.title;
              if (res.description) scrapedData.description = res.description;
              if (res.image) scrapedData.imageUrl = res.image;
            }
          } catch (scriptErr) {
            console.warn("Could not inject script (restricted page):", scriptErr);
          }
        }
      } else {
        // Mock active tab for testing
        scrapedData = {
          url: window.location.href,
          title: document.title || "Page de test",
          description: "Description de la ressource capturée depuis l'onglet.",
          imageUrl: "",
        };
      }

      // Populate form
      clipUrl.value = scrapedData.url;
      clipTitle.value = scrapedData.title;
      clipDesc.value = scrapedData.description;

      try {
        const u = new URL(scrapedData.url);
        clipDomain.textContent = u.hostname;
        if (!scrapedData.imageUrl) {
          scrapedData.imageUrl = `https://www.google.com/s2/favicons?domain=${u.hostname}&sz=128`;
        }
      } catch {
        clipDomain.textContent = "web";
      }

      if (scrapedData.imageUrl) {
        previewImage.src = scrapedData.imageUrl;
        previewImage.classList.remove("hidden");
      } else {
        previewImage.classList.add("hidden");
      }

      pageLoading.classList.add("hidden");
      clipForm.classList.remove("hidden");
    } catch (err) {
      console.error("Tab capture error:", err);
      pageLoading.innerHTML = `<span class="text-red-400">Erreur lors de la capture de l'onglet.</span>`;
    }
  };

  // 3. Init UI state
  await loadConfig();

  const updateAuthUI = () => {
    if (currentConfig.userId && currentConfig.appUrl) {
      authBadge.textContent = "Connecté";
      authBadge.className = "badge badge-connected";
      authSection.classList.add("hidden");
      clipSection.classList.remove("hidden");
      linkOpenApp.href = currentConfig.appUrl;
      captureActiveTab();
    } else {
      authBadge.textContent = "Non connecté";
      authBadge.className = "badge badge-disconnected";
      authSection.classList.remove("hidden");
      clipSection.classList.add("hidden");
      appUrlInput.value = currentConfig.appUrl || "";
      userIdInput.value = currentConfig.userId || "";
    }
  };

  updateAuthUI();

  // Switch Auth / Settings link
  linkSwitchAuth.addEventListener("click", (e) => {
    e.preventDefault();
    if (authSection.classList.contains("hidden")) {
      authSection.classList.remove("hidden");
      clipSection.classList.add("hidden");
      appUrlInput.value = currentConfig.appUrl;
      userIdInput.value = currentConfig.userId;
    } else {
      updateAuthUI();
    }
  });

  // Save Auth Settings
  btnSaveAuth.addEventListener("click", async () => {
    const url = appUrlInput.value.trim();
    const uid = userIdInput.value.trim();

    if (!url || !uid) {
      authError.textContent = "Veuillez remplir l'URL et l'identifiant.";
      authError.classList.remove("hidden");
      return;
    }

    authError.classList.add("hidden");
    btnSaveAuth.disabled = true;
    btnSaveAuth.textContent = "Connexion...";

    try {
      await saveConfig(url, uid);
      btnSaveAuth.textContent = "Connecter l'extension";
      btnSaveAuth.disabled = false;
      updateAuthUI();
    } catch (err) {
      authError.textContent = err.message || "Erreur de sauvegarde de la configuration.";
      authError.classList.remove("hidden");
      btnSaveAuth.disabled = false;
    }
  });

  // Test connection button
  const btnTestAuth = document.getElementById("btn-test-auth");
  if (btnTestAuth) {
    btnTestAuth.addEventListener("click", async () => {
      const url = appUrlInput.value.trim().replace(/\/$/, "");
      if (!isValidServerUrl(url)) {
        authError.textContent = "Saisissez une URL valide commençant par https:// ou http://";
        authError.classList.remove("hidden");
        return;
      }
      authError.classList.remove("hidden");
      authError.style.color = "#a5b4fc";
      authError.textContent = "Test de joignabilité du serveur en cours...";

      try {
        const pingResp = await fetch(`${url}/api/extension/ping`);
        if (pingResp.ok) {
          const data = await pingResp.json();
          authError.style.color = "#34d399";
          authError.textContent = "✓ Serveur joint avec succès ! Vous pouvez connecter l'extension.";
        } else {
          authError.style.color = "#f87171";
          authError.textContent = `Serveur renvoie HTTP ${pingResp.status}. Vérifiez l'URL.`;
        }
      } catch (pingErr) {
        authError.style.color = "#f87171";
        authError.textContent = `Échec de connexion au serveur (${url}). Vérifiez que l'application est en ligne.`;
      }
    });
  }

  // 4. Save Bookmark via Backend API
  btnClipSave.addEventListener("click", async () => {
    btnClipSave.disabled = true;
    saveStatus.className = "save-status status-loading";
    saveStatus.textContent = "⚡ Analyse Gemini 3 Flash & indexation vectorielle...";
    saveStatus.classList.remove("hidden");

    const payload = {
      userId: currentConfig.userId,
      url: clipUrl.value,
      title: clipTitle.value,
      description: clipDesc.value,
      categoryName: clipCategory.value === "auto" ? "" : clipCategory.value,
      favorite: clipFavorite.checked,
      tags: clipTags.value
        .split(",")
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
      notes: clipNotes.value.trim(),
      imageUrl: scrapedData.imageUrl,
      source: "chrome_extension",
    };

    try {
      const response = await fetch(`${currentConfig.appUrl}/api/extension/clip`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `Erreur serveur HTTP ${response.status}`);
      }

      const result = await response.json();
      saveStatus.className = "save-status status-success";
      saveStatus.innerHTML = `✓ Lien sauvegardé & résumé IA généré (${result.categoryName || "Général"}) !`;

      setTimeout(() => {
        if (typeof window !== "undefined" && window.close) {
          window.close();
        }
      }, 1800);
    } catch (err) {
      console.error("Save error:", err);
      saveStatus.className = "save-status status-error";
      let msg = err.message || "Erreur inconnue";
      if (err.name === "TypeError" && (msg.includes("Failed to fetch") || msg.includes("fetch"))) {
        msg = `Impossible de contacter le serveur à "${currentConfig.appUrl}". Vérifiez l'URL dans Paramètres.`;
      }
      saveStatus.textContent = `Erreur : ${msg}`;
      btnClipSave.disabled = false;
    }
  });
});
