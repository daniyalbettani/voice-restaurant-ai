// In development: talk straight to the backend on your computer.
// In production (Vercel): use relative URLs like "/api/..." so Vercel forwards them to Render.
const DEV_API =
  import.meta.env.VITE_API_BASE_URL ||
  `${window.location.protocol}//${window.location.hostname}:5000`;

export const API = import.meta.env.PROD ? "" : DEV_API;

// Socket.io (live orders) cannot go through the Vercel proxy, so it connects straight to Render.
export const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL ||
  (import.meta.env.PROD ? "https://voice-restaurant-ai.onrender.com" : DEV_API);

// Same as fetch, but it ALWAYS sends the login cookie.
// Use it like:  apiFetch("/api/orders/my-orders")
export const apiFetch = (path, options = {}) => {
  const isForm = options.body instanceof FormData;
  const needsJson = options.body && !isForm; // FormData sets its own Content-Type

  return fetch(`${API}${path}`, {
    ...options,
    credentials: "include", // this is what makes the browser send the cookie
    headers: {
      ...(needsJson ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
  });
};