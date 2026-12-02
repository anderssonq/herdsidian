// Side-effect module of images-kit.js, imported before any kit that loads a mod: the herdr stubs bind each
// runtime export once, at mod load, so gpui-kit's image() must exist before then. It is a recorded element
// whose arg is the path, like svg().
import "./onboarding-pre.js";
import { element } from "./mod-stubs.js";

globalThis.__herdsidianStubs["gpui-kit"].image = (path) => element("image", path);
