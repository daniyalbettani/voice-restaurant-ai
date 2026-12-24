import jwt from "jsonwebtoken";
import { User } from "../models/User.js";
import { ApiError } from "../utils/ApiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const JWT_SECRET = process.env.JWT_SECRET_KEY;

// ─── verifyJWT ────────────────────────────────────────────────────────────────
// Reads the token from the cookie OR the Authorization: Bearer header.
// Checks it, loads the user from the database, and puts it on req.user.
export const verifyJWT = asyncHandler(async (req, _, next) => {
  try {
    const token =
      req.cookies?.token ||
      req.header("Authorization")?.replace(/^Bearer\s+/i, "");

    if (!token) {
      throw new ApiError(401, "Authentication required. Please log in.");
    }

    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch (jwtErr) {
      if (jwtErr.name === "TokenExpiredError") {
        throw new ApiError(401, "Session expired. Please log in again.");
      }
      throw new ApiError(401, "Invalid token. Please log in again.");
    }

    const user = await User.findById(decoded.id).select("-password");
    if (!user) {
      throw new ApiError(401, "User account not found. Please log in again.");
    }

    req.user = user; // full Mongoose doc: has ._id, .role, .name, .email
    next();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(401, error?.message || "Authentication failed.");
  }
});

// ─── verifyAdmin ──────────────────────────────────────────────────────────────
// Runs AFTER verifyJWT. Checks the role of req.user.
export const verifyAdmin = (req, res, next) => {
  const ADMIN_ROLES = ["staff", "sub_admin", "super_admin"];
  if (req.user && ADMIN_ROLES.includes(req.user.role)) {
    return next();
  }
  throw new ApiError(403, "Access denied. Staff or Admin only.");
};

// ─── authorizedRoles ──────────────────────────────────────────────────────────
// Generic role guard. Must run after verifyJWT.
export const authorizedRoles = (...allowedRoles) => {
  return (req, _, next) => {
    if (!req.user) {
      throw new ApiError(401, "Authentication required before authorization.");
    }
    if (!allowedRoles.includes(req.user.role)) {
      throw new ApiError(
        403,
        `Access denied. Role '${req.user.role}' is not authorized.`,
      );
    }
    next();
  };
};

// ─── staffMiddleware / superAdminMiddleware ───────────────────────────────────
// Each one is a list of two checks that run in order:
//   1) verifyJWT        -> who are you? (cookie or header, role read from the database)
//   2) authorizedRoles  -> are you allowed here?
// These MUST stay below authorizedRoles, because JavaScript cannot use it earlier.
export const staffMiddleware = [
  verifyJWT,
  authorizedRoles("staff", "sub_admin", "super_admin"),
];

export const superAdminMiddleware = [
  verifyJWT,
  authorizedRoles("super_admin"),
];