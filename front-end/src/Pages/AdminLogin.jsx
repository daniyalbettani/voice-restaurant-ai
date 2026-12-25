import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const ADMIN_ROLES = ["staff", "sub_admin", "super_admin"];

const AdminLogin = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const { user, isLoggedIn, login, logout } = useAuth();

  // A normal customer is currently logged in on this browser
  const isCustomerLoggedIn = isLoggedIn && !ADMIN_ROLES.includes(user?.role);

  // Already logged in as staff/admin? Go straight to the dashboard.
  useEffect(() => {
    if (isLoggedIn && ADMIN_ROLES.includes(user?.role)) {
      navigate("/admin", { replace: true });
    }
  }, [isLoggedIn, user, navigate]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");

    // 🔒 GUARD: Prevent admin login if a customer is logged in
    if (isCustomerLoggedIn) {
      setError(
        "⛔ You are currently logged in as a customer. Please log out of your customer account first.",
      );
      return;
    }

    setLoading(true);
    try {
      const loggedInUser = await login(email.trim().toLowerCase(), password);

      if (!ADMIN_ROLES.includes(loggedInUser?.role)) {
        // Wrong kind of account: undo the login so they don't stay signed in as a customer
        await logout();
        setError(
          "⛔ Access denied. You don't have administrative permissions. Contact the owner.",
        );
        return;
      }

      navigate("/admin");
    } catch (err) {
      console.error("Admin login error:", err);
      setError(err.message || "Login failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-logo gradient-text">🍽️ VoiceBite</div>
        <p className="login-subtitle">
          Staff & Admin Portal — Restricted Access
        </p>

        {/* 🔒 ACTIVE CUSTOMER SESSION BLOCKER */}
        {isCustomerLoggedIn ? (
          <div
            style={{
              background: "rgba(239, 68, 68, 0.08)",
              border: "1px solid rgba(239, 68, 68, 0.3)",
              borderRadius: "10px",
              padding: "14px 16px",
              marginBottom: "24px",
              fontSize: "13px",
              color: "var(--red)",
              lineHeight: 1.6,
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: "4px" }}>
              ⚠️ Customer Session Active
            </div>
            You are logged in as <strong>{user?.name || user?.email}</strong>.
            You cannot sign into the Admin Portal while a customer account is
            logged in.
            <button
              type="button"
              onClick={logout}
              style={{
                marginTop: "12px",
                width: "100%",
                padding: "8px 12px",
                borderRadius: "8px",
                background: "var(--red)",
                color: "#fff",
                border: "none",
                fontWeight: 700,
                cursor: "pointer",
                fontFamily: "Inter, sans-serif",
                fontSize: "13px",
              }}
            >
              🚪 Log Out Customer Account
            </button>
          </div>
        ) : (
          <div
            style={{
              background: "rgba(249,115,22,0.08)",
              border: "1px solid rgba(249,115,22,0.2)",
              borderRadius: "10px",
              padding: "12px 16px",
              marginBottom: "24px",
              fontSize: "13px",
              color: "var(--orange-light)",
              lineHeight: 1.6,
            }}
          >
            🔒 Only authorised restaurant staff can access this panel. Contact
            the owner to get access.
          </div>
        )}

        <form onSubmit={handleLogin}>
          <div className="form-group">
            <label className="form-label">Email Address</label>
            <input
              type="email"
              className="form-input"
              placeholder="your@email.com"
              value={email}
              disabled={isCustomerLoggedIn}
              onChange={(e) => {
                setEmail(e.target.value);
                setError("");
              }}
              autoFocus
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">Password</label>
            <input
              type="password"
              className="form-input"
              placeholder="Enter your password"
              value={password}
              disabled={isCustomerLoggedIn}
              onChange={(e) => {
                setPassword(e.target.value);
                setError("");
              }}
              required
            />
          </div>

          {error && <p className="form-error">⚠️ {error}</p>}

          <button
            type="submit"
            className="btn btn-primary"
            style={{
              width: "100%",
              justifyContent: "center",
              marginTop: "24px",
              opacity: isCustomerLoggedIn ? 0.5 : 1,
              cursor: isCustomerLoggedIn ? "not-allowed" : "pointer",
            }}
            disabled={loading || isCustomerLoggedIn}
          >
            {loading ? "⏳ Verifying…" : "🔐 Login to Dashboard"}
          </button>
        </form>

        <div style={{ marginTop: "24px", textAlign: "center" }}>
          <Link
            to="/"
            style={{
              color: "var(--text3)",
              fontSize: "13px",
              textDecoration: "none",
            }}
          >
            ← Back to Restaurant
          </Link>
        </div>
      </div>
    </div>
  );
};

export default AdminLogin;
