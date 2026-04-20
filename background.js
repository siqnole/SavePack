// SavePack background script

// Returns the cookieStoreId for a container named `name`,
// creating it (with a stable colour) if it doesn't exist yet.
async function getOrCreateContainer(name) {
  try {
    const all = await browser.contextualIdentities.query({});
    const existing = all.find(c => c.name === name);
    if (existing) return existing.cookieStoreId;

    const colours = ["blue", "turquoise", "green", "yellow", "orange", "red", "pink", "purple"];
    let hash = 0;
    for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    const colour = colours[hash % colours.length];

    const created = await browser.contextualIdentities.create({
      name,
      color: colour,
      icon: "briefcase"
    });
    return created.cookieStoreId;
  } catch (_) {
    return null;
  }
}

browser.runtime.onMessage.addListener((message) => {
  if (message.action === "openLinks") {
    const { urls, newWindow, packName } = message;

    // Return the Promise directly — correct pattern for non-persistent
    // background scripts. Using sendResponse + return true risks the
    // background being suspended before the response is sent.
    return (async () => {
      const cookieStoreId = packName ? await getOrCreateContainer(packName) : null;

      if (newWindow) {
        // browser.windows.create does NOT support cookieStoreId.
        // Open a blank window first, then add all tabs as container tabs,
        // then close the initial blank tab Firefox creates automatically.
        const win = await browser.windows.create({});
        const windowId = win.id;
        const blankTabId = win.tabs[0].id;

        for (const url of urls) {
          await browser.tabs.create({
            url,
            windowId,
            active: false,
            ...(cookieStoreId ? { cookieStoreId } : {})
          });
        }

        await browser.tabs.remove(blankTabId);
      } else {
        for (const url of urls) {
          await browser.tabs.create({
            url,
            active: false,
            ...(cookieStoreId ? { cookieStoreId } : {})
          });
        }
      }

      return { ok: true };
    })();
  }
});
