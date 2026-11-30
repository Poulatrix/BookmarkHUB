// Bookmark Manager IA — Service Worker (Manifest V3)

chrome.runtime.onInstalled.addListener(() => {
  // Context menu for quick clipping
  chrome.contextMenus.create({
    id: "save-to-bookmark-manager-ia",
    title: "Sauvegarder dans Bookmark Manager IA",
    contexts: ["page", "link"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "save-to-bookmark-manager-ia") {
    const targetUrl = info.linkUrl || info.pageUrl || tab?.url;
    if (!targetUrl) return;

    // Get config
    chrome.storage.sync.get(["appUrl", "userId"], async (items) => {
      const appUrl = items.appUrl;
      const userId = items.userId;

      if (!appUrl || !userId) {
        chrome.action.openPopup();
        return;
      }

      try {
        await fetch(`${appUrl}/api/extension/clip`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId,
            url: targetUrl,
            title: tab?.title || targetUrl,
            description: "",
            source: "chrome_extension_context_menu",
          }),
        });

        // Set badge indicator
        chrome.action.setBadgeText({ text: "✓" });
        chrome.action.setBadgeBackgroundColor({ color: "#10b981" });
        setTimeout(() => {
          chrome.action.setBadgeText({ text: "" });
        }, 2500);
      } catch (err) {
        console.error("Context menu clip error:", err);
        chrome.action.setBadgeText({ text: "!" });
        chrome.action.setBadgeBackgroundColor({ color: "#ef4444" });
      }
    });
  }
});
