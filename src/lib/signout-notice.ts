const key = 'casa-nova:signout-notice';
export const readSignOutNotice = (): 'local-only' | null => {
  try { return sessionStorage.getItem(key) === 'local-only' ? 'local-only' : null; }
  catch { return null; }
};
export const writeSignOutNotice = (notice: 'local-only' | null) => {
  try {
    if (notice) sessionStorage.setItem(key, notice);
    else sessionStorage.removeItem(key);
  } catch { /* The in-memory notice remains available. */ }
};
