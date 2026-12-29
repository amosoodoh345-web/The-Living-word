const DB_NAME = 'shekina-offline-v1';
const STORE = 'downloads';
const DB_VERSION = 1;

export function canShowOfflineItem(item, userId) {
  return !item?.userId || item.userId === userId;
}

export function shouldKeepRemoteLearningProgress(remote, local, savedAt) {
  if (!remote) return false;
  const remoteTime = new Date(remote.updated_at || remote.completed_at || 0).getTime();
  const localTime = new Date(local.updated_at || local.completed_at || savedAt || 0).getTime();
  return remoteTime >= localTime;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Offline storage request failed.'));
  });
}

function openDatabase() {
  if (!('indexedDB' in globalThis)) return Promise.reject(new Error('This browser does not support offline storage.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE)) {
        const store = database.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('category', 'category', { unique: false });
        store.createIndex('userId', 'userId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open offline storage.'));
    request.onblocked = () => reject(new Error('Offline storage is busy in another app tab. Close other tabs and retry.'));
  });
}

export async function saveOfflineItem(item) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE, 'readwrite');
    transaction.objectStore(STORE).put({ ...item, savedAt: item.savedAt || new Date().toISOString() });
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error('Could not save offline content.'));
      transaction.onabort = () => reject(transaction.error || new Error('Offline save was cancelled.'));
    });
  } catch (error) {
    if (error?.name === 'QuotaExceededError') throw new Error('Device storage is full. Remove downloads and try again.');
    throw error;
  } finally {
    database.close();
  }
}

export async function getOfflineItem(id) {
  const database = await openDatabase();
  try { return await requestResult(database.transaction(STORE, 'readonly').objectStore(STORE).get(id)) || null; }
  finally { database.close(); }
}

export async function listOfflineItems(category) {
  const database = await openDatabase();
  try {
    const store = database.transaction(STORE, 'readonly').objectStore(STORE);
    return await requestResult(category ? store.index('category').getAll(category) : store.getAll());
  } finally { database.close(); }
}

export async function deleteOfflineItem(id) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE, 'readwrite');
    transaction.objectStore(STORE).delete(id);
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error('Could not remove offline content.'));
    });
  } finally { database.close(); }
}

export async function clearOfflineCategory(category, userId) {
  const rows = await listOfflineItems(category);
  await Promise.all(rows.filter((item) => !userId || item.userId === userId).map((item) => deleteOfflineItem(item.id)));
}

export function estimateItemBytes(item) {
  if (item?.blob instanceof Blob) return item.blob.size;
  try { return new Blob([JSON.stringify(item?.content ?? null)]).size; }
  catch { return 0; }
}

export async function getOfflineStorageSummary() {
  const rows = await listOfflineItems();
  const categories = rows.reduce((summary, item) => {
    const bytes = Number(item.sizeBytes) || estimateItemBytes(item);
    summary[item.category] = (summary[item.category] || 0) + bytes;
    return summary;
  }, {});
  let estimate = null;
  try { if (navigator.storage?.estimate) estimate = await navigator.storage.estimate(); } catch { /* estimate is optional */ }
  return { totalBytes: Object.values(categories).reduce((sum, bytes) => sum + bytes, 0), categories, quotaBytes: estimate?.quota ?? null, usageBytes: estimate?.usage ?? null, itemCount: rows.length };
}

export async function syncPendingLearningProgress(client, userId) {
  if (!client || !userId || !navigator.onLine) return { synced: 0, keptRemote: 0 };
  const queued = await listOfflineItems('learning-progress');
  let synced = 0;
  let keptRemote = 0;
  for (const item of queued.filter((entry) => entry.userId === userId)) {
    const local = item.content;
    const { data: remote, error } = await client.from('learning_progress').select('completed,completed_at,updated_at').eq('user_id', userId).eq('lesson_id', local.lesson_id).maybeSingle();
    if (error) throw error;
    if (shouldKeepRemoteLearningProgress(remote, local, item.savedAt)) {
      keptRemote += 1;
      await deleteOfflineItem(item.id);
      continue;
    }
    const { error: saveError } = await client.from('learning_progress').upsert({ ...local, user_id: userId, updated_at: new Date().toISOString() }, { onConflict: 'user_id,lesson_id' });
    if (saveError) throw saveError;
    synced += 1;
    await deleteOfflineItem(item.id);
  }
  return { synced, keptRemote };
}
