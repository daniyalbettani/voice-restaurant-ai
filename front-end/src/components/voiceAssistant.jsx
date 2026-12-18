import { useState } from "react";
import { useSpeechRecognition } from "../hooks/useSpeechRecognition";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";

const API =
  import.meta.env.VITE_API_BASE_URL ||
  `${window.location.protocol}//${window.location.hostname}:5000`;

// Only 2 languages supported: Roman Urdu / Eng & US English
const LANGUAGES = [
  { code: "en-IN", flag: "🇵🇰", label: "Roman Urdu / Eng" },
  { code: "en-US", flag: "🇺🇸", label: "US English" },
];

const VoiceAssistant = () => {
  const [transcript, setTranscript] = useState("");
  const [responseMsg, setResponseMsg] = useState("");
  const [processing, setProcessing] = useState(false);
  const [lang, setLang] = useState("en-IN");
  const [orderNum, setOrderNum] = useState("");
  const [draftItems, setDraftItems] = useState([]);
  const [needsAddress, setNeedsAddress] = useState(false);

  const { isLoggedIn } = useAuth();
  const { setAuthRequired, refreshCart, setCartOpen } = useCart();

  // Get stored JWT token (same key used by CartContext)
  const getToken = () => {
    try {
      const t = localStorage.getItem("vb_token");
      return t && t !== "null" && t !== "undefined" ? t : null;
    } catch { return null; }
  };

  const handleSpeechResult = async (text) => {
    if (text === "__no_speech__") {
      const msg = "I didn't hear anything. Tap the mic again and speak clearly. 🎤";
      setResponseMsg(msg);
      speak(msg);
      return;
    }

    setTranscript(text);
    setProcessing(true);
    setNeedsAddress(false);

    try {
      const token = getToken();
      if (!token) {
        const msg = "🔒 Please sign in first to use voice ordering.";
        setResponseMsg(msg);
        speak(msg);
        setAuthRequired(true);
        return;
      }

      // ── Call the Gemini-powered conversational endpoint ───────────────────
      const res = await fetch(`${API}/api/ai/process-voice`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ transcript: text, draftItems }),
        signal: AbortSignal.timeout(15000),
      });

      const data = await res.json();

      if (!res.ok) {
        const errMsg =
          data?.message ||
          "⚠️ Something went wrong. Please try again.";
        setResponseMsg(errMsg);
        speak(errMsg);
        return;
      }

      // ApiResponse wrapper: data.data = { actionTaken, voiceResponse, draftItems, cart, order }
      const result = data?.data || data;
      const voiceResponse = result?.voiceResponse || "Got it!";
      const actionTaken = result?.actionTaken || "GENERAL_QUERY";

      setResponseMsg(voiceResponse);
      speak(voiceResponse);

      // Update conversational voice draft (items stay here, NOT in Cart)
      if (Array.isArray(result?.draftItems)) {
        setDraftItems(result.draftItems);
      }

      // Only sync CartContext when the backend actually touched the Cart
      if (result?.cart !== null && result?.cart !== undefined) {
        await refreshCart();
      }

      if (actionTaken === "NEEDS_ADDRESS_CART") {
        setNeedsAddress(true);
      }

      // If order was placed via voice, show order number
      if (actionTaken === "PLACE_ORDER" && result?.order?._id) {
        const idStr = result.order._id.toString().slice(-6).toUpperCase();
        setOrderNum(idStr);
        setDraftItems([]);
      } else {
        setOrderNum("");
      }
    } catch (err) {
      const msg =
        err?.name === "TimeoutError"
          ? "⏱️ Request timed out. Please try again."
          : "⚠️ Error connecting to server.";
      setResponseMsg(msg);
      speak(msg);
    } finally {
      setProcessing(false);
    }
  };

  const { listening, startListening, speak } = useSpeechRecognition(
    handleSpeechResult,
    lang,
  );

  const isBusy = listening || processing;

  const handleMicClick = () => {
    if (!isLoggedIn) {
      const msg = "🔒 Please sign in first to place voice orders.";
      setResponseMsg(msg);
      speak(msg);
      setAuthRequired(true);
      return;
    }
    if (!isBusy) startListening();
  };

  const handleViewCart = () => {
    setCartOpen(true);
  };

  const handleReset = () => {
    setTranscript("");
    setResponseMsg("");
    setOrderNum("");
    setDraftItems([]);
    setNeedsAddress(false);
  };

  const draftTotal = draftItems.reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 1),
    0,
  );

  return (
    <section className="section voice-section" id="voice">
      <div className="section-header">
        <h2>
          🎤 <span className="gradient-text">Voice Order</span>
        </h2>
        <p>Speak in Roman Urdu, Hinglish or English</p>
      </div>

      <div className="voice-container">
        {/* Language selector */}
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            gap: "12px",
            flexWrap: "wrap",
            marginBottom: "20px",
          }}
        >
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              onClick={() => setLang(l.code)}
              style={{
                padding: "8px 18px",
                borderRadius: "30px",
                fontSize: "14px",
                fontWeight: 600,
                fontFamily: "Inter,sans-serif",
                cursor: "pointer",
                transition: "all 0.2s",
                border:
                  lang === l.code
                    ? "1px solid var(--orange)"
                    : "1px solid var(--border)",
                background:
                  lang === l.code ? "rgba(249,115,22,0.12)" : "var(--card)",
                color: lang === l.code ? "var(--orange-light)" : "var(--text2)",
              }}
            >
              {l.flag} {l.label}
            </button>
          ))}
        </div>

        {/* Hint text */}
        <p
          style={{
            color: "var(--text3)",
            fontSize: "12px",
            marginBottom: "20px",
            textAlign: "center",
          }}
        >
          {lang === "en-IN"
            ? '🇵🇰 e.g. "mujhe 2 burger chahiye" → then "haan confirm kar do"'
            : '🇺🇸 e.g. "I want two burgers" → then "yes confirm my order"'}
        </p>

        {/* Mic button */}
        <div className="voice-btn-wrap">
          <button
            className={`voice-btn ${processing ? "loading" : listening ? "listening" : "idle"}`}
            onClick={handleMicClick}
            title={
              processing
                ? "Processing…"
                : listening
                  ? "Listening…"
                  : "Click to speak"
            }
          >
            {processing ? "🤖" : listening ? "🔴" : "🎤"}
          </button>
        </div>

        <p
          style={{
            color: "var(--text2)",
            fontSize: "14px",
            marginBottom: "8px",
            textAlign: "center",
          }}
        >
          {processing
            ? "🤖 Understanding your order…"
            : listening
              ? "🎙️ Listening… speak now"
              : draftItems.length > 0
                ? "Tap mic to add more or say 'confirm kar do'"
                : "Tap mic and speak your order"}
        </p>

        {/* Waveform */}
        {listening && (
          <div className="waveform">
            {[...Array(7)].map((_, i) => (
              <div key={i} className="waveform-bar" />
            ))}
          </div>
        )}

        {/* Current Voice Order Draft (NOT in cart) */}
        {draftItems.length > 0 && !orderNum && (
          <div
            className="glass"
            style={{
              marginTop: "20px",
              padding: "16px 18px",
              borderRadius: "14px",
              border: "1px solid rgba(249,115,22,0.35)",
              background: "rgba(249,115,22,0.06)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "10px",
              }}
            >
              <span style={{ fontWeight: 800, fontSize: "14px", color: "var(--orange-light)" }}>
                📝 Voice Order Draft (Not in Cart)
              </span>
              <button
                onClick={() => setDraftItems([])}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--text3)",
                  cursor: "pointer",
                  fontSize: "12px",
                  fontWeight: 600,
                }}
              >
                ✕ Clear
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              {draftItems.map((item) => (
                <div
                  key={item.menuItemId}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: "13px",
                    color: "var(--text2)",
                  }}
                >
                  <span style={{ textTransform: "capitalize", fontWeight: 600 }}>
                    {item.quantity} × {item.name}
                  </span>
                  <span style={{ fontWeight: 700, color: "var(--text)" }}>
                    Rs {item.price * item.quantity}
                  </span>
                </div>
              ))}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  borderTop: "1px solid var(--border)",
                  paddingTop: "8px",
                  marginTop: "4px",
                  fontWeight: 800,
                  fontSize: "14px",
                }}
              >
                <span>Subtotal</span>
                <span style={{ color: "var(--orange-light)" }}>Rs {draftTotal}</span>
              </div>
            </div>
          </div>
        )}

        {/* Transcript display */}
        {transcript && transcript !== "__no_speech__" && (
          <div
            className="chat-bubble bubble-user"
            style={{ marginTop: "24px" }}
          >
            <div className="bubble-label">You said</div>
            <div className="bubble-text">"{transcript}"</div>
          </div>
        )}

        {/* AI response */}
        {responseMsg && (
          <div className="chat-bubble bubble-ai">
            <div className="bubble-label">🤖 AI Waiter</div>
            <div className="bubble-text" style={{ whiteSpace: "pre-line" }}>
              {responseMsg}
            </div>
          </div>
        )}

        {/* Order placed confirmation */}
        {orderNum && (
          <div
            className="glass"
            style={{
              marginTop: "24px",
              padding: "20px",
              borderRadius: "16px",
              textAlign: "center",
            }}
          >
            <div style={{ fontSize: "48px", marginBottom: "10px" }}>🎉</div>
            <div
              style={{
                fontWeight: 900,
                fontSize: "18px",
                marginBottom: "6px",
                color: "var(--orange-light)",
              }}
            >
              Voice Order Placed!
            </div>
            <div
              style={{
                padding: "8px 20px",
                background: "rgba(249,115,22,0.1)",
                border: "1px solid rgba(249,115,22,0.3)",
                borderRadius: "10px",
                fontWeight: 800,
                fontSize: "16px",
                color: "var(--orange-light)",
                letterSpacing: "2px",
                display: "inline-block",
              }}
            >
              #{orderNum}
            </div>
            <button
              className="btn btn-secondary"
              style={{ marginTop: "16px", width: "100%" }}
              onClick={handleReset}
            >
              ✕ Dismiss
            </button>
          </div>
        )}

        {/* Quick actions after AI responds */}
        {responseMsg && !orderNum && (
          <div
            style={{
              display: "flex",
              gap: "10px",
              marginTop: "20px",
              justifyContent: "center",
              flexWrap: "wrap",
            }}
          >
            {needsAddress && (
              <button
                className="btn btn-primary"
                style={{ padding: "10px 20px" }}
                onClick={handleViewCart}
              >
                📍 Add Address & Checkout
              </button>
            )}
            <button
              className="btn btn-secondary"
              style={{
                padding: "10px 20px",
                background: "transparent",
                border: "1px solid var(--border)",
                color: "var(--text2)",
              }}
              onClick={handleReset}
            >
              🔄 Reset
            </button>
          </div>
        )}
      </div>
    </section>
  );
};

export default VoiceAssistant;
