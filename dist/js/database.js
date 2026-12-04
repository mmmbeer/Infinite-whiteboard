function database(name, version, stores) {
  let opening;
  return () => {
    if (!opening) opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(name, version);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const store of stores) {
          if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: "id" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); opening = null; };
        resolve(db);
      };
      request.onerror = () => { opening = null; reject(request.error); };
    });
    return opening;
  };
}

const openBoards = database("infinite-whiteboard", 2, ["boards", "assets", "history"]);
// Keep the workspace-wide catalog independent of individual boards and open editor tabs.
const openTemplates = database("infinite-whiteboard-templates", 1, ["templates"]);

function recordStore(open, name) {
  async function transact(mode, operation) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(name, mode);
      const request = operation(tx.objectStore(name));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || new Error("Local storage transaction failed."));
    });
  }
  return {
    get: id => transact("readonly", store => store.get(id)),
    put: record => transact("readwrite", store => store.put(record)),
    delete: id => transact("readwrite", store => store.delete(id)),
    all: () => transact("readonly", store => store.getAll()),
  };
}

const boards = recordStore(openBoards, "boards");
export const boardDb = { ...boards, get: (id = "default") => boards.get(id) };
export const historyDb = recordStore(openBoards, "history");
export const assetDb = recordStore(openBoards, "assets");
export const templateDb = recordStore(openTemplates, "templates");

// Publish the board and all its original images together, including on a quota failure.
export async function saveBoardWithAssets(board, assets) {
  const db = await openBoards();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["boards", "assets"], "readwrite");
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error("The board could not be saved locally."));
    tx.objectStore("boards").add(board);
    const store = tx.objectStore("assets");
    for (const asset of assets) store.add({ ...asset, boardId: board.id });
  });
}
