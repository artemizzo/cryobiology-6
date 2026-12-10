// Thin fetch wrapper. Throws on non-2xx with status + body for clearer errors.
// X-MP-User — ім'я з поля «Хто розмічає» (кирилиця → закодовано): сервер рахує полігони
// анотатора для 🛒 магазину (rewards.py).
import { state } from "./state.js";

export async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json", "X-MP-User": encodeURIComponent(state.user || "") },
    ...opts,
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`${res.status}: ${txt || res.statusText}`);
  }
  return res.json();
}
