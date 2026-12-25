/** Where a branch's cart is kept in the browser. */
export const cartKey = (branchId: string) => `dishpatch.cart.${branchId}`;

/** The order whose cart is being paid for: the cart is emptied once that payment went through. */
const PAYING_KEY = 'dishpatch.paying';

export const startPaying = (orderId: string) => localStorage.setItem(PAYING_KEY, orderId);

/** Call once an order is paid; does nothing for any other order than the one last sent to pay. */
export function finishPaying(orderId: string, branchId: string) {
  if (localStorage.getItem(PAYING_KEY) !== orderId) return;
  localStorage.removeItem(PAYING_KEY);
  localStorage.removeItem(cartKey(branchId));
}
