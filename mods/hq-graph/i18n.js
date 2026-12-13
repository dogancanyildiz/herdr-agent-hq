// HQ's language (shared "hq.lang", English by default) for the vendored graph's text.
import { shared } from "herdr";
import { translate } from "./i18n-tr.js";

export const t = (en) => translate(en, shared("hq.lang"));
