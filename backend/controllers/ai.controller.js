import { Order } from "../models/Order.js";
import { Cart } from "../models/Cart.js";
import { Menu } from "../models/Menu.js";
import { User } from "../models/User.js";
import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { formatOrderHistoryForAI } from "../utils/aiContextFormatter.js";
import { generateGeminiJSON } from "../utils/gemini.js";

// Word numbers → integer (English + Roman Urdu + Urdu script support)
const WORD_TO_NUM = {
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  a: 1, an: 1, single: 1, double: 2, couple: 2,
  ek: 1, do: 2, teen: 3, char: 4, paanch: 5,
  chhe: 6, chay: 6, saat: 7, aath: 8, nau: 9, das: 10,
  ایک: 1, دو: 2, تین: 3, چار: 4, پانچ: 5,
  چھ: 6, سات: 7, آٹھ: 8, نو: 9, دس: 10,
};

const parseQty = (rawQty) => {
  let qty = parseInt(rawQty, 10);
  if (isNaN(qty) || qty <= 0) {
    qty = WORD_TO_NUM[String(rawQty || "").toLowerCase().trim()] || 1;
  }
  return Math.max(1, qty);
};

/**
 * Fuzzy matches a dish name against a list of dishes (Menu docs or Cart items).
 */
const findMatchingDish = (rawName, dishList, getName = (m) => m.name) => {
  const cleanName = (rawName || "").toLowerCase().trim();
  if (!cleanName) return null;

  const rWords = cleanName.split(/\s+/);

  // Prefer exact/substring match before word-prefix match
  const exact = dishList.find((m) => {
    const mName = getName(m).toLowerCase().trim();
    return (
      mName === cleanName ||
      mName === cleanName.replace(/s$/, "") ||
      cleanName === mName.replace(/s$/, "") ||
      mName.includes(cleanName) ||
      cleanName.includes(mName)
    );
  });
  if (exact) return exact;

  return dishList.find((m) => {
    const mWords = getName(m).toLowerCase().trim().split(/\s+/);
    return rWords.some((rw) =>
      mWords.some((mw) => mw === rw || mw.startsWith(rw) || rw.startsWith(mw))
    );
  });
};

/**
 * Recalculates cart total price using live Menu pricing
 */
const recalculateCartTotal = async (cart) => {
  let total = 0;
  for (const item of cart.items) {
    const dish = await Menu.findById(item.menuItem);
    if (dish) {
      total += Number(dish.price) * item.quantity;
    }
  }
  return total;
};

/**
 * Resolves user's stored delivery address from User profile or most recent order.
 */
const resolveStoredAddress = (user, userOrders) => {
  const profileAddr = user?.deliveryAddress;
  if (profileAddr?.street?.trim() && profileAddr?.city?.trim()) {
    return {
      street: profileAddr.street.trim(),
      city: profileAddr.city.trim(),
      phone: (profileAddr.phone || user.phone || "").trim(),
    };
  }
  const orderWithAddr = userOrders.find(
    (o) => o.deliveryAddress?.street?.trim() && o.deliveryAddress?.city?.trim()
  );
  if (orderWithAddr) {
    return {
      street: orderWithAddr.deliveryAddress.street.trim(),
      city: orderWithAddr.deliveryAddress.city.trim(),
      phone: (orderWithAddr.deliveryAddress.phone || user?.phone || "").trim(),
    };
  }
  return null;
};

/**
 * @desc    Process user voice transcript with Gemini AI (Conversational Draft + Address-Aware Checkout)
 * @route   POST /api/ai/process-voice
 * @access  Private (Authenticated Users)
 */
export const processVoiceCommand = asyncHandler(async (req, res) => {
  const { transcript, draftItems: incomingDraft = [] } = req.body;

  if (!transcript || transcript.trim() === "") {
    throw new ApiError(400, "Voice transcript is required.");
  }

  // Normalize incoming conversational draft
  let draftItems = Array.isArray(incomingDraft)
    ? incomingDraft
        .filter((d) => d && d.menuItemId && d.name && Number(d.quantity) > 0)
        .map((d) => ({
          menuItemId: String(d.menuItemId),
          name: String(d.name),
          price: Number(d.price) || 0,
          quantity: parseInt(d.quantity, 10) || 1,
        }))
    : [];

  // =========================================================================
  // 1. CONTEXT GATHERING (Orders, Address, Cart, Live Menu)
  // =========================================================================
  const [userOrders, availableMenu, cartDoc] = await Promise.all([
    Order.find({ user: req.user._id }).sort({ createdAt: -1 }),
    Menu.find({ available: { $ne: false } }).select("name price category description"),
    Cart.findOne({ user: req.user._id }).populate("items.menuItem"),
  ]);

  const storedAddress = resolveStoredAddress(req.user, userOrders);
  const hasStoredAddress = Boolean(storedAddress);

  const formattedOrderHistory = formatOrderHistoryForAI(userOrders, 3);
  const menuListString = availableMenu
    .map((item) => `- ${item.name} (Rs ${Number(item.price)}) [Category: ${item.category}]`)
    .join("\n");

  const draftString =
    draftItems.length > 0
      ? draftItems.map((d) => `- ${d.quantity}x ${d.name} (Rs ${d.price * d.quantity})`).join("\n")
      : "Empty";

  const cartItemsList = (cartDoc?.items || []).filter((i) => i.menuItem);
  const cartString =
    cartItemsList.length > 0
      ? cartItemsList
          .map((i) => `- ${i.quantity}x ${i.menuItem.name} (Rs ${Number(i.menuItem.price) * i.quantity})`)
          .join("\n")
      : "Empty";

  // =========================================================================
  // 2. SYSTEM PROMPT FOR GEMINI AI
  // =========================================================================
  const systemPrompt = `
You are VoiceBite AI, a polite conversational restaurant waiter.
The customer may speak in English, Roman Urdu (e.g. "mujhe 2 burger chahiye", "aur kuch nahi", "haan confirm kar do"), or Urdu script.

LIVE AVAILABLE MENU:
${menuListString}

CURRENT VOICE ORDER DRAFT (items the user has spoken so far in this voice chat, NOT in cart yet):
${draftString}

USER'S EXISTING SAVED CART ON WEBSITE:
${cartString}

USER RECENT ORDER HISTORY:
${formattedOrderHistory}

USER HAS SAVED DELIVERY ADDRESS: ${hasStoredAddress ? "YES" : "NO"}

USER JUST SAID:
"${transcript}"

INTENT CLASSIFICATION RULES:
1. Classify into ONE exact intent:
   - "ADD_TO_DRAFT": User wants to order/add food or drinks (e.g. "mujhe 2 burger chahiye", "add 1 pizza", "ek coke bhi").
     * DO NOT place the order yet! Ask politely: "Aur kuch chahiye, ya kya main aapka order confirm kar doun?" (in user's language style).
   - "REMOVE_FROM_DRAFT": User wants to remove or reduce an item from the current voice draft.
   - "ASK_CONFIRMATION": User says "nahi", "bas itna hi", "nothing else", "that's all", indicating they are done adding items and haven't explicitly confirmed yet.
     * Summarize the CURRENT VOICE ORDER DRAFT and ask: "Kya main aapka order confirm kar doun?"
   - "CONFIRM_ORDER": User explicitly confirms or asks to place/confirm the order (e.g. "haan confirm kar do", "yes place order", "order kar do", "mere cart mein 2 burgers hain usay confirm kar do aur order place kar do").
     * Set "targetSource":
       - "CART_SPECIFIC": ONLY if the user explicitly refers to specific item(s) in their cart (e.g. "mere cart mein 2 burgers hain usay confirm kar do") — put ONLY those specified items in "items".
       - "CART_ALL": If CURRENT VOICE ORDER DRAFT is Empty and user says "mere cart ka order place kar do" / "checkout my cart" without naming specific items.
       - "VOICE_DRAFT": Default when CURRENT VOICE ORDER DRAFT has items and user confirms.
   - "REORDER_LAST_MEAL": User wants to repeat their previous order.
   - "CANCEL_DRAFT": User wants to cancel/clear the current voice draft.
   - "CHECK_STATUS": User is asking about the status of an already-placed order.
   - "GENERAL_QUERY": Greetings, menu questions, or anything else.
2. Match dish names to the closest dish in LIVE AVAILABLE MENU and extract integer quantities.
3. Write a short, natural, friendly "speechResponse" in the same language style the user spoke (Roman Urdu or English).
4. Respond ONLY with valid raw JSON — no markdown, no backticks, no extra text.

JSON Structure:
{
  "intent": "ADD_TO_DRAFT" | "REMOVE_FROM_DRAFT" | "ASK_CONFIRMATION" | "CONFIRM_ORDER" | "REORDER_LAST_MEAL" | "CANCEL_DRAFT" | "CHECK_STATUS" | "GENERAL_QUERY",
  "targetSource": "VOICE_DRAFT" | "CART_SPECIFIC" | "CART_ALL",
  "items": [
    { "name": "Exact Dish Name from Menu", "quantity": 1 }
  ],
  "speechResponse": "Friendly spoken response"
}
`;

  // =========================================================================
  // 3. CALL GEMINI API
  // =========================================================================
  let aiResponse;
  try {
    aiResponse = await generateGeminiJSON(systemPrompt);
  } catch (error) {
    throw new ApiError(500, `Gemini AI Error: ${error.message}`);
  }

  const {
    intent = "GENERAL_QUERY",
    targetSource = "VOICE_DRAFT",
    items = [],
    speechResponse,
  } = aiResponse;

  let actionTaken = intent;
  let voiceResponse = speechResponse || "Command processed.";
  let updatedCart = null;
  let placedOrder = null;

  // =========================================================================
  // 4. EXECUTE CONVERSATIONAL / DB ACTIONS
  // =========================================================================

  // --- A. ADD_TO_DRAFT (keeps items in voice draft, does NOT touch Cart!) ---
  if (intent === "ADD_TO_DRAFT") {
    let matchedCount = 0;

    for (const aiItem of items) {
      const dish = findMatchingDish(aiItem.name, availableMenu);
      if (!dish) continue;
      matchedCount++;
      const qty = parseQty(aiItem.quantity);

      const idx = draftItems.findIndex((d) => d.menuItemId === dish._id.toString());
      if (idx > -1) {
        draftItems[idx].quantity += qty;
      } else {
        draftItems.push({
          menuItemId: dish._id.toString(),
          name: dish.name,
          price: Number(dish.price),
          quantity: qty,
        });
      }
    }

    if (matchedCount === 0) {
      voiceResponse =
        "Mujhe aap ke bole hue items live menu mein nahi mile. Meherbani karke menu ke mutabiq dobara bolein.";
    }
  }

  // --- B. REMOVE_FROM_DRAFT ---
  else if (intent === "REMOVE_FROM_DRAFT") {
    for (const aiItem of items) {
      const match = findMatchingDish(aiItem.name, draftItems);
      if (!match) continue;
      const qty = parseQty(aiItem.quantity);
      if (aiItem.quantity && match.quantity > qty) {
        match.quantity -= qty;
      } else {
        draftItems = draftItems.filter((d) => d.menuItemId !== match.menuItemId);
      }
    }
  }

  // --- C. CANCEL_DRAFT ---
  else if (intent === "CANCEL_DRAFT") {
    draftItems = [];
  }

  // --- D. REORDER_LAST_MEAL (loads into voice draft, NOT cart) ---
  else if (intent === "REORDER_LAST_MEAL") {
    if (userOrders.length === 0) {
      voiceResponse = "Aap ka koi purana order record nahi mila.";
    } else {
      const lastOrder = userOrders[0];
      draftItems = [];
      for (const item of lastOrder.items) {
        if (!item.menuItem) continue;
        const dish = availableMenu.find((m) => m._id.toString() === item.menuItem.toString());
        if (!dish) continue;
        draftItems.push({
          menuItemId: dish._id.toString(),
          name: dish.name,
          price: Number(dish.price),
          quantity: item.quantity,
        });
      }
    }
  }

  // --- E. ASK_CONFIRMATION ---
  else if (intent === "ASK_CONFIRMATION") {
    if (draftItems.length === 0) {
      voiceResponse = "Abhi aapne koi item select nahi kiya. Aap kya order karna chahenge?";
    }
  }

  // --- F. CHECK_STATUS ---
  else if (intent === "CHECK_STATUS") {
    if (userOrders.length === 0) {
      voiceResponse = "Aap ne abhi tak koi order place nahi kiya hai.";
    } else {
      const latestOrder = userOrders[0];
      const lockNote = latestOrder.locked ? " aur chef cooking kar rahe hain" : "";
      voiceResponse = `Aap ke aakhri order ka status filhal ${latestOrder.orderStatus}${lockNote}.`;
    }
  }

  // --- G. CONFIRM_ORDER ---
  else if (intent === "CONFIRM_ORDER") {
    // Helper to add items to Cart when user has NO stored address
    const pushItemsToCartForCheckout = async (itemsToPush) => {
      let cart = await Cart.findOne({ user: req.user._id });
      if (!cart) {
        cart = new Cart({ user: req.user._id, items: [] });
      }
      for (const it of itemsToPush) {
        const idx = cart.items.findIndex(
          (ci) => ci.menuItem.toString() === it.menuItemId.toString()
        );
        if (idx > -1) {
          cart.items[idx].quantity += it.quantity;
        } else {
          cart.items.push({ menuItem: it.menuItemId, quantity: it.quantity });
        }
      }
      cart.totalAmount = await recalculateCartTotal(cart);
      await cart.save();
      await cart.populate("items.menuItem");
      return cart;
    };

    // Case 1: Specific items requested from Cart (e.g. "mere cart mein 2 burgers hain usay confirm kar do")
    if (targetSource === "CART_SPECIFIC" || (draftItems.length === 0 && items.length > 0)) {
      if (cartItemsList.length === 0) {
        voiceResponse = "Aapka cart abhi khaali hai! Pehle koi item order karein.";
      } else {
        const selectedForOrder = [];
        for (const reqItem of items) {
          const cartMatch = findMatchingDish(
            reqItem.name,
            cartItemsList,
            (ci) => ci.menuItem.name
          );
          if (!cartMatch) continue;
          const requestedQty = parseQty(reqItem.quantity);
          const orderQty = Math.min(requestedQty, cartMatch.quantity);
          selectedForOrder.push({
            cartItem: cartMatch,
            menuItemId: cartMatch.menuItem._id,
            name: cartMatch.menuItem.name,
            price: Number(cartMatch.menuItem.price),
            quantity: orderQty,
          });
        }

        if (selectedForOrder.length === 0) {
          voiceResponse = "Yeh items aapke cart mein nahi mile.";
        } else if (!hasStoredAddress) {
          actionTaken = "NEEDS_ADDRESS_CART";
          updatedCart = cartDoc;
          voiceResponse =
            "Aapka delivery address website par save nahi hai. Meherbani karke cart se apna address aur payment enter karke order complete karein.";
        } else {
          const orderItems = selectedForOrder.map((s) => ({
            menuItem: s.menuItemId,
            name: s.name,
            price: s.price,
            quantity: s.quantity,
          }));
          const totalAmount = orderItems.reduce((sum, i) => sum + i.price * i.quantity, 0);

          const newOrder = await Order.create({
            user: req.user._id,
            items: orderItems,
            totalAmount,
            deliveryAddress: storedAddress,
            source: "VOICE",
            paymentMethod: "COD",
            paymentStatus: "PENDING",
            orderStatus: "PENDING",
          });

          // Decrement or remove ONLY the ordered items from Cart
          for (const s of selectedForOrder) {
            const idx = cartDoc.items.findIndex(
              (ci) => ci.menuItem._id.toString() === s.menuItemId.toString()
            );
            if (idx > -1) {
              if (cartDoc.items[idx].quantity > s.quantity) {
                cartDoc.items[idx].quantity -= s.quantity;
              } else {
                cartDoc.items.splice(idx, 1);
              }
            }
          }
          cartDoc.totalAmount = await recalculateCartTotal(cartDoc);
          await cartDoc.save();
          await cartDoc.populate("items.menuItem");

          const io = req.app.get("io");
          if (io) io.emit("newOrder", newOrder);

          actionTaken = "PLACE_ORDER";
          updatedCart = cartDoc;
          placedOrder = newOrder;
          voiceResponse = `Zabardast! Sirf aapke bataye hue items (${orderItems.map((i) => `${i.quantity}x ${i.name}`).join(", ")}) ka order place ho gaya hai. Total bill Rs ${totalAmount} hai.`;
        }
      }
    }

    // Case 2: Confirming the conversational Voice Draft (did NOT come from Cart)
    else if (draftItems.length > 0 && targetSource !== "CART_ALL") {
      if (!hasStoredAddress) {
        // Address NOT stored -> NOW add draft items to Cart so user can enter address & checkout
        updatedCart = await pushItemsToCartForCheckout(draftItems);
        draftItems = [];
        actionTaken = "NEEDS_ADDRESS_CART";
        voiceResponse =
          "Aapka delivery address website par save nahi hai, is liye maine aapke items cart mein add kar diye hain. Meherbani karke apna address aur payment enter karke checkout complete karein.";
      } else {
        // Address IS stored -> Place order directly WITHOUT touching the Cart!
        const orderItems = draftItems.map((d) => ({
          menuItem: d.menuItemId,
          name: d.name,
          price: d.price,
          quantity: d.quantity,
        }));
        const totalAmount = orderItems.reduce((sum, i) => sum + i.price * i.quantity, 0);

        const newOrder = await Order.create({
          user: req.user._id,
          items: orderItems,
          totalAmount,
          deliveryAddress: storedAddress,
          source: "VOICE",
          paymentMethod: "COD",
          paymentStatus: "PENDING",
          orderStatus: "PENDING",
        });

        const io = req.app.get("io");
        if (io) io.emit("newOrder", newOrder);

        draftItems = [];
        actionTaken = "PLACE_ORDER";
        placedOrder = newOrder;
        voiceResponse = `Zabardast! Aapka voice order confirm aur place ho gaya hai (${storedAddress.street}, ${storedAddress.city}). Total bill Rs ${totalAmount} hai.`;
      }
    }

    // Case 3: Confirming the entire Cart (draftItems was empty)
    else {
      if (cartItemsList.length === 0) {
        voiceResponse =
          "Abhi aapne koi item select nahi kiya aur aapka cart bhi khaali hai. Pehle bataiye kya order karna hai!";
      } else if (!hasStoredAddress) {
        actionTaken = "NEEDS_ADDRESS_CART";
        updatedCart = cartDoc;
        voiceResponse =
          "Aapka delivery address save nahi hai. Meherbani karke cart se apna address aur payment enter karke order complete karein.";
      } else {
        const orderItems = cartItemsList.map((ci) => ({
          menuItem: ci.menuItem._id,
          name: ci.menuItem.name,
          price: Number(ci.menuItem.price),
          quantity: ci.quantity,
        }));
        const totalAmount = cartDoc.totalAmount;

        const newOrder = await Order.create({
          user: req.user._id,
          items: orderItems,
          totalAmount,
          deliveryAddress: storedAddress,
          source: "VOICE",
          paymentMethod: "COD",
          paymentStatus: "PENDING",
          orderStatus: "PENDING",
        });

        cartDoc.items = [];
        cartDoc.totalAmount = 0;
        await cartDoc.save();

        const io = req.app.get("io");
        if (io) io.emit("newOrder", newOrder);

        actionTaken = "PLACE_ORDER";
        updatedCart = cartDoc;
        placedOrder = newOrder;
        voiceResponse = `Zabardast! Aapka order place ho gaya hai. Total bill Rs ${totalAmount} hai.`;
      }
    }
  }

  // =========================================================================
  // 5. RETURN UNIFIED RESPONSE TO FRONTEND
  // =========================================================================
  return res.status(200).json(
    new ApiResponse(
      200,
      {
        transcript,
        actionTaken,
        voiceResponse,
        draftItems,
        hasStoredAddress,
        cart: updatedCart,
        order: placedOrder,
        rawAIIntent: aiResponse,
      },
      "Voice command processed successfully",
    ),
  );
});
