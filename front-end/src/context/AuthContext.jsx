import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { apiFetch } from "../services/apiFetch";

const AuthContext = createContext(null);

// One-time cleanup: older versions kept login tokens in localStorage. Remove them.
const clearOldStorage = () => {
  try {
    ["vb_token", "vb_user", "vb_admin_token", "vb_admin_user"].forEach((k) =>
      localStorage.removeItem(k),
    );
  } catch {
    /* ignore */
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Ask the server "who am I?". The browser sends the cookie by itself.
  const loadUser = useCallback(async () => {
    try {
      const res = await apiFetch("/api/auth/me");
      if (res.ok) {
        const data = await res.json();
        setUser(data?.data || data);
      } else if (res.status === 401) {
        setUser(null); // not logged in, or the cookie expired
      }
    } catch {
      /* network error: keep whatever we already have */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    clearOldStorage();
    loadUser();
    // Other components fire this event after something changed (sign-up, profile edit)
    window.addEventListener("vb_auth_change", loadUser);
    return () => window.removeEventListener("vb_auth_change", loadUser);
  }, [loadUser]);

  const login = async (email, password) => {
    const res = await apiFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || "Login failed");

    const newUser = (data.data || data).user;
    setUser(newUser);
    window.dispatchEvent(new Event("vb_user_change")); // tells the cart to reload
    loadUser(); // get the full profile (avatar etc.)
    return newUser;
  };

  const logout = async () => {
    setUser(null);
    try {
      // Only the server can delete an httpOnly cookie
      await apiFetch("/api/auth/log-out", { method: "POST" });
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new Event("vb_user_change"));
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        logout,
        refreshUser: loadUser,
        isLoggedIn: !!user,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
};