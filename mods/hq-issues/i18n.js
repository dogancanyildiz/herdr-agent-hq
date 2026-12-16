// HQ's language (shared "hq.lang", English by default) for the Issues panel's text.
import { shared } from "herdr";
import { translate } from "./strings.js";

export const t = (key, params) => translate(key, shared("hq.lang"), params);
