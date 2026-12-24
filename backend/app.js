import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { errorHandler } from "./middlewares/error.middleware.js";

const app = express();

// Only these websites may call the API (and use the cookie).
const allowedOrigins = [
  "http://localhost:5173",              // your computer (Vite)
  "http://127.0.0.1:5173",
  "http://192.168.100.17:5173",         // testing from a phone on your wifi (delete if not needed)
  "https://voice-restaurant-ai.vercel.app", // your live website
  process.env.FRONTEND_URL?.replace(/\/$/, ""), // optional extra address from Render settings
].filter(Boolean);

const corsOptions = {
  origin: (origin, callback) => {
    // No origin = tools like Postman, or the Vercel proxy: allow
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    console.warn("CORS blocked this origin:", origin);
    return callback(null, false);
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true,
};

app.use(cors(corsOptions));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ limit: "10mb", extended: true }));
app.use(cookieParser());
app.use(express.static("public"));

// ROUTES

import { authRouter } from "./routes/auth.routes.js";
app.use("/api/auth", authRouter);

import { menuRouter } from "./routes/menu.js";
app.use("/api/menu", menuRouter);

import { cartRouter } from "./routes/cart.js";
app.use("/api/cart", cartRouter);

import { orderRouter } from "./routes/orders.js";
app.use("/api/orders", orderRouter);

import { aiRouter } from "./routes/ai.js";
app.use("/api/ai", aiRouter);

app.use(errorHandler);

export { app };