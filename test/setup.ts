import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

const createMemoryStorage = (): Storage => {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(String(key)) ?? null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(String(key));
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };
};

const ensureStorage = (prop: "localStorage" | "sessionStorage") => {
  if (typeof window === "undefined") {
    return;
  }
  const existing = window[prop];
  if (!existing || typeof existing.setItem !== "function") {
    const memory = createMemoryStorage();
    Object.defineProperty(window, prop, {
      configurable: true,
      writable: true,
      value: memory,
    });
    Object.defineProperty(globalThis, prop, {
      configurable: true,
      writable: true,
      value: memory,
    });
  }
};

ensureStorage("localStorage");
ensureStorage("sessionStorage");

const clearAllCookies = () => {
  if (typeof document === "undefined") {
    return;
  }
  const cookies = document.cookie.split(";");
  for (const cookie of cookies) {
    const eqIndex = cookie.indexOf("=");
    const name = (eqIndex >= 0 ? cookie.slice(0, eqIndex) : cookie).trim();
    if (name) {
      document.cookie = `${name}=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; Path=/`;
    }
  }
};

afterEach(() => {
  cleanup();
  clearAllCookies();
  if (typeof window !== "undefined") {
    window.localStorage.clear();
    window.sessionStorage.clear();
  }
});
