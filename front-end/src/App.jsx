import { Routes, Route, Navigate, Outlet } from "react-router-dom";
import Home from "./Pages/home";
import Admin from "./Pages/Admin";
import AdminLogin from "./Pages/AdminLogin";
import TrackOrders from "./Pages/TrackOrders";
import OrderHistory from "./Pages/OrderHistory";
import Navbar from "./components/Navbar";
import { useAuth } from "./context/AuthContext";

const ADMIN_ROLES = ["staff", "sub_admin", "super_admin"];

// 🔒 Protected Route for Staff/Admin.
// It does NOT read the browser's storage. It uses the answer the server
// already gave AuthContext ("who am I?"), which nobody can fake.
const AdminProtectedRoute = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <p style={{ padding: "40px", textAlign: "center", color: "var(--text2)" }}>
        🔒 Verifying admin access...
      </p>
    );
  }

  return ADMIN_ROLES.includes(user?.role) ? (
    <Outlet />
  ) : (
    <Navigate to="/admin/login" replace />
  );
};

function App() {
  return (
    <Routes>
      {/* Public Routes */}
      <Route path="/" element={<Home />} />
      <Route path="/admin/login" element={<AdminLogin />} />

      {/* 🔒 Protected Admin Dashboard Route */}
      <Route element={<AdminProtectedRoute />}>
        <Route path="/admin" element={<Admin />} />
      </Route>

      <Route
        path="/track-orders"
        element={
          <div style={{ minHeight: "100vh", background: "var(--bg)" }}>
            <Navbar />
            <TrackOrders />
          </div>
        }
      />
      <Route
        path="/order-history"
        element={
          <div style={{ minHeight: "100vh", background: "var(--bg)" }}>
            <Navbar />
            <OrderHistory />
          </div>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;