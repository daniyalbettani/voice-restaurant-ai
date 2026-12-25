import AdminDashboard from "../components/AdminDashboard";
import Navbar from "../components/Navbar";

// The route guard in App.jsx already checked that this person is staff/admin.
const Admin = () => (
  <div style={{ minHeight: "100vh", background: "var(--bg)" }}>
    <Navbar isAdmin />
    <AdminDashboard />
  </div>
);

export default Admin;