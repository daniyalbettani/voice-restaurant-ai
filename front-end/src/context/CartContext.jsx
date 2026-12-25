import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { apiFetch } from '../services/apiFetch';

const CartContext = createContext(null);

/**
 * Flatten a backend cart document into the flat array the UI expects:
 *   [ { _id, name, price, imageUrl, emoji, category, quantity }, ... ]
 */
const normaliseCart = (backendCart) => {
  if (!backendCart || !Array.isArray(backendCart.items)) return [];
  return backendCart.items
    .filter(i => i.menuItem)
    .map(i => ({
      _id:      i.menuItem._id,
      name:     i.menuItem.name,
      price:    i.menuItem.price,
      imageUrl: i.menuItem.imageUrl || '',
      emoji:    i.menuItem.emoji    || '🍽️',
      category: i.menuItem.category || 'general',
      quantity: i.quantity,
    }));
};

// ─── Provider ─────────────────────────────────────────────────────────────────

export const CartProvider = ({ children }) => {
  const [cart,         setCart]         = useState([]);
  const [cartTotal,    setCartTotal]    = useState(0);
  const [cartOpen,     setCartOpen]     = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [loading,      setLoading]      = useState(false);

  const busy = useRef(false);

  const applyCart = useCallback((backendCart) => {
    setCart(normaliseCart(backendCart));
    setCartTotal(backendCart?.totalAmount ?? 0);
  }, []);

  // The server answered 401 = not logged in (or the cookie expired):
  // open the sign-in window and let AuthContext re-check who we are.
  const needsLogin = useCallback(() => {
    setAuthRequired(true);
    window.dispatchEvent(new Event('vb_auth_change'));
  }, []);

  // ── Fetch cart from backend ────────────────────────────────────────────────
  const fetchCart = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiFetch('/api/cart');
      if (res.status === 401) {
        setCart([]);
        setCartTotal(0);
        return;
      }
      const data = await res.json();
      if (res.ok) applyCart(data.data || data);
    } catch (err) {
      console.error('fetchCart error:', err);
    } finally {
      setLoading(false);
    }
  }, [applyCart]);

  // Re-fetch cart on login/logout events
  useEffect(() => {
    fetchCart();
    const handle = () => fetchCart();
    window.addEventListener('vb_auth_change', handle);
    window.addEventListener('vb_user_change', handle);
    return () => {
      window.removeEventListener('vb_auth_change', handle);
      window.removeEventListener('vb_user_change', handle);
    };
  }, [fetchCart]);

  // ── Add to cart ────────────────────────────────────────────────────────────
  const addToCart = useCallback(async (item, quantity = 1) => {
    if (busy.current) return false;
    busy.current = true;
    try {
      const res = await apiFetch('/api/cart/add', {
        method: 'POST',
        body:   JSON.stringify({ menuItemId: item._id, quantity }),
      });
      if (res.status === 401) { needsLogin(); return false; }
      const data = await res.json();
      if (res.ok) { applyCart(data.data || data); return true; }
      console.error('addToCart failed:', data.message);
      return false;
    } catch (err) { console.error('addToCart error:', err); return false; }
    finally { busy.current = false; }
  }, [applyCart, needsLogin]);

  // ── Remove item completely ─────────────────────────────────────────────────
  const removeFromCart = useCallback(async (menuItemId) => {
    try {
      const res = await apiFetch(`/api/cart/remove/${menuItemId}`, { method: 'DELETE' });
      if (res.status === 401) { needsLogin(); return; }
      const data = await res.json();
      if (res.ok) applyCart(data.data || data);
    } catch (err) { console.error('removeFromCart error:', err); }
  }, [applyCart, needsLogin]);

  // ── Update exact quantity ──────────────────────────────────────────────────
  const updateQty = useCallback(async (menuItemId, newQty) => {
    if (newQty <= 0) { removeFromCart(menuItemId); return; }
    if (busy.current) return;
    busy.current = true;
    try {
      const res = await apiFetch(`/api/cart/update/${menuItemId}`, {
        method: 'PATCH',
        body:   JSON.stringify({ quantity: newQty }),
      });
      if (res.status === 401) { needsLogin(); return; }
      const data = await res.json();
      if (res.ok) applyCart(data.data || data);
    } catch (err) { console.error('updateQty error:', err); }
    finally { busy.current = false; }
  }, [applyCart, removeFromCart, needsLogin]);

  // ── Clear entire cart ──────────────────────────────────────────────────────
  const clearCart = useCallback(async () => {
    try {
      const res = await apiFetch('/api/cart/clear', { method: 'DELETE' });
      if (res.status === 401) { setCart([]); setCartTotal(0); return; }
      const data = await res.json();
      if (res.ok) applyCart(data.data || data);
    } catch (err) { console.error('clearCart error:', err); }
  }, [applyCart]);

  const cartCount = cart.reduce((acc, i) => acc + i.quantity, 0);

  return (
    <CartContext.Provider value={{
      cart, cartTotal, cartOpen, setCartOpen,
      addToCart, removeFromCart, updateQty, clearCart,
      cartCount, loading,
      authRequired, setAuthRequired,
      refreshCart: fetchCart,
    }}>
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
};