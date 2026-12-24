import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const DEFAULT_PRIVATE_COOKIE_FILE = path.join(
  rootDir,
  "tests",
  "private",
  "bilibili-cookies.json"
);

function isPlaceholder(value) {
  const text = String(value ?? "").trim();
  return !text || /^(?:YOUR_|PASTE_|<)/i.test(text);
}

function normalizeSameSite(value) {
  const text = String(value || "").trim().toLowerCase();
  if (text === "strict") return "Strict";
  if (text === "lax") return "Lax";
  if (text === "none") return "None";
  return undefined;
}

function normalizeCookieList(list) {
  if (!Array.isArray(list)) return [];
  const cookies = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const name = String(item.name || "").trim();
    const value = String(item.value ?? "").trim();
    if (!name || isPlaceholder(value)) continue;
    const cookie = {
      name,
      value,
      domain: String(item.domain || ".bilibili.com"),
      path: String(item.path || "/"),
    };
    if (Number.isFinite(Number(item.expires)) && Number(item.expires) > 0) {
      cookie.expires = Number(item.expires);
    }
    if (typeof item.httpOnly === "boolean") cookie.httpOnly = item.httpOnly;
    cookie.secure = typeof item.secure === "boolean" ? item.secure : true;
    const sameSite = normalizeSameSite(item.sameSite);
    if (sameSite) cookie.sameSite = sameSite;
    cookies.push(cookie);
  }
  return cookies;
}

function parseCookieHeader(header) {
  return String(header || "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const index = part.indexOf("=");
      if (index <= 0) return null;
      return {
        name: part.slice(0, index).trim(),
        value: part.slice(index + 1).trim(),
        domain: ".bilibili.com",
        path: "/",
        secure: true,
        sameSite: "Lax",
      };
    })
    .filter(Boolean);
}

export function parsePrivateCookies(raw) {
  if (Array.isArray(raw)) return normalizeCookieList(raw);
  if (raw && typeof raw === "object") {
    if (Array.isArray(raw.cookies)) return normalizeCookieList(raw.cookies);
    if (typeof raw.cookie === "string") return normalizeCookieList(parseCookieHeader(raw.cookie));
  }
  return [];
}

export async function loadPrivateCookies(filePath) {
  const target = filePath || process.env.BTE_E2E_COOKIES_FILE || DEFAULT_PRIVATE_COOKIE_FILE;
  let text;
  try {
    text = await readFile(target, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") return [];
    throw error;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (_error) {
    throw new Error(`Invalid private cookie JSON at ${target}`);
  }
  return parsePrivateCookies(parsed);
}

export async function applyPrivateCookies(context, filePath) {
  const cookies = await loadPrivateCookies(filePath);
  if (cookies.length) await context.addCookies(cookies);
  return cookies.length;
}
