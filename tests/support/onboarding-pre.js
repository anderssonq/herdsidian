// Side-effect module of onboarding-kit.js, imported before sidebar-kit.js loads the mods. The mods bind
// herdr.theme, appHome and keys once, at load, so a later assignment would never reach them. Here each one is an
// accessor: reading it gives a fixed forwarder (what the mods bind), and assigning a function changes what the
// forwarder calls. Assigning the forwarder back (the save and restore of a test) undoes the last assignment.
import { state } from "./mod-stubs.js";

const { herdr } = globalThis.__herdsidianStubs;

function forward(name, base) {
  const stack = [base];
  const forwarder = (...args) => stack[stack.length - 1](...args);
  Object.defineProperty(herdr, name, {
    configurable: true,
    enumerable: true,
    get: () => forwarder,
    set(fn) {
      if (fn === forwarder) { if (stack.length > 1) stack.pop(); } else if (typeof fn === "function") stack.push(fn);
    },
  });
}

forward("theme", herdr.theme);
forward("keys", () => state.keys);
forward("appHome", () => "/herdr-home");
