export const SERVER_URL: string =
  import.meta.env.VITE_SERVER_URL || `http://${window.location.hostname}:4000`;
