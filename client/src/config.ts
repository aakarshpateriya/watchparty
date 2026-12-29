const rawUrl = import.meta.env.VITE_SERVER_URL || `http://${window.location.hostname}:4000`;
export const SERVER_URL: string = rawUrl.replace(/\/+$/, "");
